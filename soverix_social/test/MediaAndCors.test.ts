// SPDX-License-Identifier: AGPL-3.0-or-later

import sharp from 'sharp';
import {afterAll, beforeAll, beforeEach, describe, expect, test} from 'vitest';
import {createHarness, type Harness, users} from './support/Harness.ts';

let h: Harness;
beforeAll(async () => {
	h = await createHarness({
		SOCIAL_MAX_MEDIA_PER_POST: '2',
		SOCIAL_MAX_IMAGE_BYTES: String(200 * 1024),
		SOCIAL_MAX_IMAGE_DIMENSION: '256',
		SOCIAL_MEDIA_ORPHAN_TTL_SECONDS: '60',
		SOCIAL_RATE_UPLOADS_PER_HOUR: '1000',
	});
});
afterAll(async () => {
	await h.db.close();
});
beforeEach(async () => {
	await h.reset();
	h.storage.objects.clear();
});

const png = (width = 40, height = 20) =>
	sharp({create: {width, height, channels: 3, background: {r: 200, g: 30, b: 30}}})
		.png()
		.toBuffer()
		.then((b) => new Uint8Array(b));

/** A JPEG carrying camera and GPS EXIF plus "rotate 90°" orientation. */
const jpegWithExif = () =>
	sharp({create: {width: 40, height: 20, channels: 3, background: {r: 0, g: 120, b: 200}}})
		.jpeg()
		// sharp manages Orientation itself (withExif would reset it), so set it via withMetadata.
		.withMetadata({orientation: 6})
		.withExifMerge({
			IFD0: {Make: 'SpyCam', Model: 'X1'},
			IFD3: {GPSLatitudeRef: 'N', GPSLatitude: '47/1 29/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '19/1 2/1 0/1'},
		})
		.toBuffer()
		.then((b) => new Uint8Array(b));

async function fetchMedia(url: string, token: string | null = null) {
	// The service sits behind Caddy `handle_path /social/*`, so strip the public prefix.
	return await h.call(token, 'GET', url.replace(/^\/social/u, ''));
}

describe('uploads', () => {
	test('images are re-encoded to WebP, metadata and GPS are removed, orientation is applied', async () => {
		const {a} = users(h, ['a']);
		const input = await jpegWithExif();
		const inputMeta = await sharp(input).metadata();
		expect(inputMeta.exif).toBeDefined();
		expect(inputMeta.orientation).toBe(6);
		expect(Buffer.from(input).includes('SpyCam')).toBe(true);
		const upload = await h.upload(a.token, input, 'photo.jpg');
		expect(upload.status).toBe(201);
		// Orientation 6 rotates 90°, so the stored image is portrait.
		expect(upload.body).toMatchObject({type: 'image', mime: 'image/webp', width: 20, height: 40});
		const stored = [...h.storage.objects.values()][0];
		expect(stored.contentType).toBe('image/webp');
		const meta = await sharp(stored.bytes).metadata();
		expect(meta.format).toBe('webp');
		expect(meta.exif).toBeUndefined();
		expect(meta.xmp).toBeUndefined();
		expect(meta.orientation).toBeUndefined();
		expect(Buffer.from(stored.bytes).includes('SpyCam')).toBe(false);
	});

	test('large images are scaled down to the configured dimension', async () => {
		const {a} = users(h, ['a']);
		const upload = await h.upload(a.token, await png(1000, 500));
		expect(upload.body).toMatchObject({width: 256, height: 128});
	});

	test('non-images, empty files, oversized files and missing fields are rejected', async () => {
		const {a} = users(h, ['a']);
		expect((await h.upload(a.token, new TextEncoder().encode('<svg onload=alert(1)>'))).status).toBe(415);
		expect((await h.upload(a.token, new Uint8Array())).status).toBe(400);
		const big = new Uint8Array(300 * 1024);
		expect((await h.upload(a.token, big)).status).toBe(413);
		const noFile = await h.call(a.token, 'POST', '/v1/media', {file: 'x'});
		expect(noFile.status).toBe(400);
		const gif = await sharp({create: {width: 4, height: 4, channels: 3, background: '#000'}})
			.gif()
			.toBuffer();
		expect((await h.upload(a.token, new Uint8Array(gif))).status).toBe(415);
		expect(h.storage.objects.size).toBe(0);
	});

	test('uploading requires a valid token', async () => {
		expect((await h.upload('nope', await png())).status).toBe(401);
	});
});

describe('attaching media to posts', () => {
	test('media keeps the requested order and is visible to friends through signed URLs', async () => {
		const {a, b, c} = users(h, ['a', 'b', 'c']);
		h.fluxer.befriend(a.id, b.id);
		const m1 = (await h.upload(a.token, await png(10, 10))).body;
		const m2 = (await h.upload(a.token, await png(30, 10))).body;
		const post = (await h.json(a.token, 'POST', '/v1/posts', {body: '', media_ids: [m2.id, m1.id]})).body;
		expect(post.media.map((m: {id: string}) => m.id)).toEqual([m2.id, m1.id]);

		const seen = (await h.json(b.token, 'GET', `/v1/posts/${post.id}`)).body;
		const url: string = seen.media[0].url;
		expect(url).toMatch(/^\/social\/v1\/media\/\d+\?exp=\d+&sig=[\w-]+$/u);
		// <img> sends no Authorization header; the signature is the credential.
		const response = await fetchMedia(url);
		expect(response.status).toBe(200);
		expect(response.headers.get('Content-Type')).toBe('image/webp');
		expect(response.headers.get('Cache-Control')).toMatch(/^private, max-age=\d+, immutable$/u);
		expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect((await sharp(new Uint8Array(await response.arrayBuffer())).metadata()).width).toBe(30);

		// Strangers never get a URL, and forged or expired URLs do not work.
		expect((await h.json(c.token, 'GET', `/v1/posts/${post.id}`)).status).toBe(404);
		expect((await fetchMedia(url.replace(/sig=[\w-]+/u, 'sig=forged'))).status).toBe(404);
		expect((await fetchMedia(url.replace(m2.id, m1.id))).status).toBe(404);
		h.clock.now += 3 * 3600 * 1000;
		expect((await fetchMedia(url)).status).toBe(404);
	});

	test("someone else's, reused, unknown or too many media ids are rejected and nothing is created", async () => {
		const {a, b} = users(h, ['a', 'b']);
		const mine = (await h.upload(a.token, await png())).body;
		const theirs = (await h.upload(b.token, await png())).body;
		const bad = await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [mine.id, theirs.id]});
		expect(bad.body).toMatchObject({code: 'VALIDATION_FAILED', field: 'media_ids'});
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: ['123456789']})).status).toBe(400);
		expect((await h.db.query('SELECT 1 FROM posts')).length).toBe(0);

		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [mine.id]})).status).toBe(201);
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'again', media_ids: [mine.id]})).status).toBe(400);

		const three = [];
		for (let i = 0; i < 3; i++) {
			three.push((await h.upload(a.token, await png())).body.id);
		}
		const tooMany = await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: three});
		expect(tooMany.body).toMatchObject({field: 'media_ids', max_items: 2});
	});

	test('images of deleted posts are hidden at once and removed only after the retention period', async () => {
		const {a} = users(h, ['a']);
		const media = (await h.upload(a.token, await png())).body;
		const post = (await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [media.id]})).body;
		const url = post.media[0].url;
		expect((await fetchMedia(url)).status).toBe(200);
		await h.call(a.token, 'DELETE', `/v1/posts/${post.id}`);
		// Hidden right away, even through a still-valid signed URL...
		expect((await fetchMedia(url)).status).toBe(404);
		// ...but kept in storage during the retention period (default 30 days).
		expect(await h.media.cleanup()).toBe(0);
		await h.db.query("UPDATE post_media SET deleted_at = now() - interval '29 days'");
		expect(await h.media.cleanup()).toBe(0);
		expect(h.storage.objects.size).toBe(1);
		expect((await fetchMedia(url)).status).toBe(404);
		await h.db.query("UPDATE post_media SET deleted_at = now() - interval '31 days'");
		expect(await h.media.cleanup()).toBe(1);
		expect(h.storage.objects.size).toBe(0);
		expect((await h.db.query('SELECT 1 FROM post_media')).length).toBe(0);
	});

	test('the retention period is configurable', async () => {
		const short = await createHarness({SOCIAL_DELETED_MEDIA_RETENTION_DAYS: '0'});
		try {
			const {a} = users(short, ['a']);
			const media = (await short.upload(a.token, await png())).body;
			const post = (await short.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [media.id]})).body;
			await short.call(a.token, 'DELETE', `/v1/posts/${post.id}`);
			await short.db.query("UPDATE post_media SET deleted_at = now() - interval '1 second'");
			expect(await short.media.cleanup()).toBe(1);
		} finally {
			await short.db.close();
		}
	});

	test('the cleanup job removes old unattached uploads and spares fresh and attached ones', async () => {
		const {a} = users(h, ['a']);
		const old = (await h.upload(a.token, await png())).body;
		const attached = (await h.upload(a.token, await png())).body;
		await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [attached.id]});
		await h.db.query("UPDATE post_media SET created_at = now() - interval '2 minutes'");
		const fresh = (await h.upload(a.token, await png())).body;
		expect(await h.media.cleanup()).toBe(1);
		const left = (await h.db.query<{id: string}>('SELECT id::text AS id FROM post_media ORDER BY id')).map((r) => r.id);
		expect(left).toEqual([attached.id, fresh.id].sort());
		expect(h.storage.objects.size).toBe(2);
		// A marked orphan can no longer be attached.
		expect((await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [old.id]})).status).toBe(400);
	});

	test('a failed storage delete is retried on the next run', async () => {
		const {a} = users(h, ['a']);
		const media = (await h.upload(a.token, await png())).body;
		const post = (await h.json(a.token, 'POST', '/v1/posts', {body: 'x', media_ids: [media.id]})).body;
		await h.call(a.token, 'DELETE', `/v1/posts/${post.id}`);
		await h.db.query("UPDATE post_media SET deleted_at = now() - interval '31 days'");
		const original = h.storage.delete.bind(h.storage);
		h.storage.delete = async () => {
			throw new Error('S3 down');
		};
		expect(await h.media.cleanup()).toBe(0);
		h.storage.delete = original;
		expect(await h.media.cleanup()).toBe(1);
		expect(h.storage.objects.size).toBe(0);
	});
});

describe('CORS', () => {
	for (const origin of ['https://web.soverix.chat', 'fluxer-app://app']) {
		test(`preflight from ${origin} is allowed without credentials`, async () => {
			const response = await h.call(null, 'OPTIONS', '/v1/posts', undefined, {
				Origin: origin,
				'Access-Control-Request-Method': 'PATCH',
				'Access-Control-Request-Headers': 'authorization, content-type',
			});
			expect(response.status).toBe(204);
			expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
			expect(response.headers.get('Access-Control-Allow-Methods')).toBe('GET,POST,PUT,PATCH,DELETE');
			expect(response.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toBe('authorization,content-type');
			expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
		});
	}

	test('other origins get no CORS headers, also on real requests', async () => {
		const {a} = users(h, ['a']);
		const preflight = await h.call(null, 'OPTIONS', '/v1/feed', undefined, {
			Origin: 'https://evil.example',
			'Access-Control-Request-Method': 'GET',
		});
		expect(preflight.headers.get('Access-Control-Allow-Origin')).toBeNull();
		const real = await h.call(a.token, 'GET', '/v1/feed', undefined, {Origin: 'https://evil.example'});
		expect(real.headers.get('Access-Control-Allow-Origin')).toBeNull();
		const allowed = await h.call(a.token, 'GET', '/v1/feed', undefined, {Origin: 'fluxer-app://app'});
		expect(allowed.headers.get('Access-Control-Allow-Origin')).toBe('fluxer-app://app');
	});

	test('health and config need no token, unknown routes are JSON 404s', async () => {
		expect((await h.call(null, 'GET', '/_health')).status).toBe(200);
		expect((await h.call(null, 'GET', '/_health/ready')).status).toBe(200);
		expect((await h.json(null, 'GET', '/v1/config')).body).toMatchObject({
			post_max_length: 2000,
			comment_max_length: 1000,
			max_media_per_post: 2,
			comment_policies: ['everyone', 'friends', 'nobody'],
		});
		expect((await h.json(null, 'GET', '/nope')).body.code).toBe('NOT_FOUND');
	});
});
