// SPDX-License-Identifier: AGPL-3.0-or-later

import {
	CreateBucketCommand,
	DeleteObjectCommand,
	GetObjectCommand,
	HeadBucketCommand,
	PutObjectCommand,
	S3Client,
} from '@aws-sdk/client-s3';

export interface MediaStorage {
	put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
	/** Returns null when the object does not exist. */
	get(key: string): Promise<Uint8Array | null>;
	delete(key: string): Promise<void>;
}

export interface S3StorageOptions {
	readonly endpoint: string;
	readonly region: string;
	readonly bucket: string;
	readonly accessKeyId: string;
	readonly secretAccessKey: string;
	readonly forcePathStyle: boolean;
}

export class S3MediaStorage implements MediaStorage {
	private readonly client: S3Client;
	private readonly bucket: string;

	public constructor(options: S3StorageOptions) {
		this.bucket = options.bucket;
		this.client = new S3Client({
			endpoint: options.endpoint,
			region: options.region,
			forcePathStyle: options.forcePathStyle,
			credentials: {accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey},
		});
	}

	public async ensureBucket(): Promise<void> {
		try {
			await this.client.send(new HeadBucketCommand({Bucket: this.bucket}));
		} catch {
			await this.client.send(new CreateBucketCommand({Bucket: this.bucket}));
		}
	}

	public async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
		await this.client.send(
			new PutObjectCommand({Bucket: this.bucket, Key: key, Body: bytes, ContentType: contentType}),
		);
	}

	public async get(key: string): Promise<Uint8Array | null> {
		try {
			const result = await this.client.send(new GetObjectCommand({Bucket: this.bucket, Key: key}));
			return result.Body ? await result.Body.transformToByteArray() : null;
		} catch (error) {
			if (error instanceof Error && (error.name === 'NoSuchKey' || error.name === 'NotFound')) {
				return null;
			}
			throw error;
		}
	}

	public async delete(key: string): Promise<void> {
		await this.client.send(new DeleteObjectCommand({Bucket: this.bucket, Key: key}));
	}
}

/** For tests and local development. */
export class MemoryMediaStorage implements MediaStorage {
	public readonly objects = new Map<string, {bytes: Uint8Array; contentType: string}>();

	public async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
		this.objects.set(key, {bytes, contentType});
	}

	public async get(key: string): Promise<Uint8Array | null> {
		return this.objects.get(key)?.bytes ?? null;
	}

	public async delete(key: string): Promise<void> {
		this.objects.delete(key);
	}
}
