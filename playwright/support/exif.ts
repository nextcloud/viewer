/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

export interface JpegInfo {
	width: number
	height: number
	/** IFD0 and Exif IFD tags, ASCII values as strings without the trailing NUL */
	tags: Map<number, string | number>
	/** Offset of the thumbnail directory (IFD1), 0 if there is none */
	thumbnailIfd: number
}

/**
 * Read the image size and the Exif tags of a JPEG.
 *
 * @param jpeg the JPEG file
 */
export function readJpegInfo(jpeg: Buffer): JpegInfo {
	const info: JpegInfo = { width: 0, height: 0, tags: new Map(), thumbnailIfd: 0 }
	let at = 2
	while (at + 3 < jpeg.length && jpeg[at] === 0xFF) {
		const marker = jpeg[at + 1]
		const length = jpeg.readUInt16BE(at + 2)
		// SOF0..SOF15 without DHT (C4), JPG (C8) and DAC (CC)
		if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
			info.height = jpeg.readUInt16BE(at + 5)
			info.width = jpeg.readUInt16BE(at + 7)
			break
		}
		if (marker === 0xE1 && jpeg.toString('latin1', at + 4, at + 10) === 'Exif\0\0') {
			readExif(jpeg.subarray(at + 10, at + 2 + length), info)
		}
		at += 2 + length
	}
	return info
}

/**
 * Read the IFD0 and Exif IFD tags of a TIFF block
 *
 * @param tiff the TIFF block of the Exif segment
 * @param info where to store the tags
 */
function readExif(tiff: Buffer, info: JpegInfo): void {
	const little = tiff.toString('latin1', 0, 2) === 'II'
	const u16 = (at: number) => little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at)
	const u32 = (at: number) => little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at)

	const readIfd = (offset: number): number => {
		const count = u16(offset)
		for (let i = 0; i < count; i++) {
			const entry = offset + 2 + i * 12
			const tag = u16(entry)
			const type = u16(entry + 2)
			const length = u32(entry + 4)
			if (type === 2) {
				const start = length <= 4 ? entry + 8 : u32(entry + 8)
				info.tags.set(tag, tiff.toString('latin1', start, start + length).replace(/\0+$/, ''))
			} else if (type === 3) {
				info.tags.set(tag, u16(entry + 8))
			} else if (type === 4) {
				info.tags.set(tag, u32(entry + 8))
			}
		}
		return u32(offset + 2 + count * 12)
	}

	info.thumbnailIfd = readIfd(u32(4))
	const exifIfd = info.tags.get(0x8769)
	if (typeof exifIfd === 'number') {
		readIfd(exifIfd)
	}
}
