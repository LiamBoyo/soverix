// SPDX-License-Identifier: AGPL-3.0-or-later

import sharp, {type Metadata} from 'sharp';
import {Errors} from '../Errors.ts';

// One libvips worker thread per image, and no operation cache: an upload is decoded once, and a
// cache would only keep decoded pixels of big images in memory after the request is done.
// Uploads are additionally run one at a time by MediaService (WorkQueue), so memory stays bounded.
sharp.concurrency(1);
sharp.cache(false);

type AcceptedFormat = 'jpeg' | 'png' | 'webp';

/**
 * Still JPEG, PNG and WebP only. HEIF and AVIF (sharp reports both as `heif`) are refused before
 * libvips sees the bytes: libheif is a large parser surface, and phones convert to JPEG on upload
 * anyway. GIF arrives with phase 2.
 */
export const ACCEPTED_IMAGE_TYPES: ReadonlyArray<string> = ['image/jpeg', 'image/png', 'image/webp'];

export interface ProcessedImage {
	readonly bytes: Uint8Array;
	readonly mime: 'image/webp';
	readonly width: number;
	readonly height: number;
}

export interface ImageLimits {
	readonly maxDimension: number;
	readonly maxInputPixels: number;
}

/** Recognises the accepted formats by their magic bytes; everything else is `null`. */
export function sniffImageFormat(bytes: Uint8Array): AcceptedFormat | null {
	const starts = (offset: number, signature: ReadonlyArray<number>) =>
		bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);
	if (starts(0, [0xff, 0xd8, 0xff])) {
		return 'jpeg';
	}
	if (starts(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
		return 'png';
	}
	// RIFF....WEBP
	if (starts(0, [0x52, 0x49, 0x46, 0x46]) && starts(8, [0x57, 0x45, 0x42, 0x50])) {
		return 'webp';
	}
	return null;
}

/**
 * Re-encodes every upload to WebP. sharp drops EXIF, XMP, IPTC and ICC data unless asked
 * to keep it, so GPS coordinates and camera details never reach storage. EXIF orientation
 * is applied to the pixels first so photos stay upright.
 */
export async function processImage(input: Uint8Array, limits: ImageLimits): Promise<ProcessedImage> {
	const sniffed = sniffImageFormat(input);
	if (sniffed === null) {
		throw Errors.unsupportedMedia('Only JPEG, PNG and WebP images are accepted');
	}
	let metadata: Metadata;
	try {
		// Header only; nothing is decoded here. The pixel limit is checked explicitly below so an
		// oversized image gets its own error, and enforced again by libvips when decoding.
		metadata = await sharp(input, {limitInputPixels: false}).metadata();
	} catch {
		throw Errors.unsupportedMedia('The file is not a readable image');
	}
	if (metadata.format !== sniffed) {
		throw Errors.unsupportedMedia('Only JPEG, PNG and WebP images are accepted');
	}
	if ((metadata.pages ?? 1) > 1) {
		throw Errors.unsupportedMedia('Animated images are not supported yet');
	}
	// metadata() only reads the header; refuse oversized images before anything is decoded.
	const pixels = (metadata.width ?? 0) * (metadata.height ?? 0);
	if (pixels <= 0) {
		throw Errors.unsupportedMedia('The file is not a readable image');
	}
	if (pixels > limits.maxInputPixels) {
		throw Errors.imageTooManyPixels(limits.maxInputPixels);
	}
	try {
		const {data, info} = await sharp(input, {limitInputPixels: limits.maxInputPixels})
			.rotate()
			.resize({
				width: limits.maxDimension,
				height: limits.maxDimension,
				fit: 'inside',
				withoutEnlargement: true,
			})
			.webp({quality: 85})
			.toBuffer({resolveWithObject: true});
		return {bytes: new Uint8Array(data), mime: 'image/webp', width: info.width, height: info.height};
	} catch {
		throw Errors.unsupportedMedia('The image could not be processed');
	}
}
