// SPDX-License-Identifier: AGPL-3.0-or-later

import sharp, {type Metadata} from 'sharp';
import {Errors} from '../Errors.ts';

/** Phase 1 accepts still images only; GIF arrives with phase 2. */
const ACCEPTED_FORMATS: ReadonlySet<string> = new Set(['jpeg', 'png', 'webp', 'avif', 'heif']);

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

/**
 * Re-encodes every upload to WebP. sharp drops EXIF, XMP, IPTC and ICC data unless asked
 * to keep it, so GPS coordinates and camera details never reach storage. EXIF orientation
 * is applied to the pixels first so photos stay upright.
 */
export async function processImage(input: Uint8Array, limits: ImageLimits): Promise<ProcessedImage> {
	let metadata: Metadata;
	try {
		metadata = await sharp(input, {limitInputPixels: limits.maxInputPixels}).metadata();
	} catch {
		throw Errors.unsupportedMedia('The file is not a readable image');
	}
	if (metadata.format === undefined || !ACCEPTED_FORMATS.has(metadata.format)) {
		throw Errors.unsupportedMedia('Only JPEG, PNG, WebP, AVIF and HEIF images are accepted');
	}
	if ((metadata.pages ?? 1) > 1) {
		throw Errors.unsupportedMedia('Animated images are not supported yet');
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
