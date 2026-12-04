/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

const SOI = 0xD8
const SOS = 0xDA
const EOI = 0xD9
const APP0 = 0xE0
const APP1 = 0xE1
const APP2 = 0xE2
const APP13 = 0xED

const EXIF_HEADER = 'Exif\0\0'
const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\0'
const ICC_HEADER = 'ICC_PROFILE\0'
const IPTC_HEADER = 'Photoshop 3.0\0'

const TAG_ORIENTATION = 0x0112
const TAG_EXIF_IFD = 0x8769
const TAG_COLOR_SPACE = 0xA001
const TAG_PIXEL_WIDTH = 0xA002
const TAG_PIXEL_HEIGHT = 0xA003
const TAG_STRIP_OFFSETS = 0x0111
const TAG_STRIP_LENGTHS = 0x0117
const TAG_THUMBNAIL_OFFSET = 0x0201
const TAG_THUMBNAIL_LENGTH = 0x0202

let browserConvertsToSrgb: boolean | undefined

/**
 * Read bytes as ASCII
 *
 * @param bytes the whole file
 * @param start the first byte to read
 * @param length how many bytes to read
 */
function ascii(bytes: Uint8Array, start: number, length: number): string {
	let out = ''
	for (let i = 0; i < length && start + i < bytes.length; i++) {
		out += String.fromCharCode(bytes[start + i])
	}
	return out
}

/**
 * Whether a segment holds Exif, XMP, ICC or IPTC metadata
 *
 * @param marker the segment marker
 * @param head the first bytes of its payload
 */
function isMetadata(marker: number, head: string): boolean {
	switch (marker) {
	case APP1:
		return head.startsWith(EXIF_HEADER) || head.startsWith(XMP_HEADER.slice(0, 20))
	case APP2:
		return head.startsWith(ICC_HEADER)
	case APP13:
		return head.startsWith(IPTC_HEADER)
	default:
		return false
	}
}

/**
 * Walk the header segments of a JPEG up to the image scan
 *
 * @param bytes the JPEG file
 * @param visit called with the offset, marker and length of every segment; return false to stop
 * @return the offset where the walk stopped
 */
function eachSegment(bytes: Uint8Array, visit: (at: number, marker: number, length: number) => boolean | void): number {
	let at = 2
	while (at + 3 < bytes.length && bytes[at] === 0xFF) {
		const marker = bytes[at + 1]
		if (marker === SOS || marker === EOI) {
			break
		}
		const length = (bytes[at + 2] << 8) | bytes[at + 3]
		if (visit(at, marker, length) === false) {
			break
		}
		at += 2 + length
	}
	return at
}

/**
 * Whether the browser converts decoded images to sRGB before drawing them on a canvas.
 * Only then the canvas pixels no longer match the colour profile of the source.
 * Browsers supporting wide-gamut canvases are the ones doing that conversion.
 */
function convertsToSrgb(): boolean {
	if (browserConvertsToSrgb === undefined) {
		browserConvertsToSrgb = false
		try {
			const canvas = document.createElement('canvas')
			const context = canvas.getContext('2d', { colorSpace: 'display-p3' })
			browserConvertsToSrgb = context?.getContextAttributes().colorSpace === 'display-p3'
		} catch {
			// unsupported canvas options
		}
	}
	return browserConvertsToSrgb
}

/**
 * Get the metadata segments (Exif, XMP, ICC, IPTC) of a JPEG including their marker and length
 *
 * @param bytes the JPEG file
 * @param icc whether to include the ICC colour profile
 */
function readMetadataSegments(bytes: Uint8Array<ArrayBuffer>, icc: boolean): Uint8Array<ArrayBuffer>[] {
	const segments: Uint8Array<ArrayBuffer>[] = []
	eachSegment(bytes, (at, marker, length) => {
		const head = ascii(bytes, at + 4, 30)
		if (isMetadata(marker, head) && (icc || !head.startsWith(ICC_HEADER))) {
			segments.push(bytes.subarray(at, at + 2 + length))
		}
	})
	return segments
}

/**
 * Adjust an Exif segment to the edited image: the pixels are already
 * upright, the embedded thumbnail shows the unedited image and the
 * recorded pixel size is outdated.
 *
 * @param segment the APP1 Exif segment
 * @param width the width of the edited image
 * @param height the height of the edited image
 * @param srgb whether the edited image is written without a colour profile
 */
function rewriteExif(segment: Uint8Array, width: number, height: number, srgb: boolean): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(segment)
	// marker (2) + length (2) + "Exif\0\0" (6)
	const tiff = 10
	if (out.length < tiff + 8) {
		return out
	}
	const little = ascii(out, tiff, 2) === 'II'
	const view = new DataView(out.buffer, out.byteOffset, out.byteLength)
	const u16 = (at: number) => view.getUint16(at, little)
	const u32 = (at: number) => view.getUint32(at, little)

	const eachEntry = (offset: number, visit: (entry: number, tag: number, type: number) => void): number => {
		const start = tiff + offset
		if (start + 2 > out.length) {
			return start
		}
		const count = u16(start)
		for (let i = 0; i < count && start + 14 + i * 12 <= out.length; i++) {
			const entry = start + 2 + i * 12
			visit(entry, u16(entry), u16(entry + 2))
		}
		return start + 2 + count * 12
	}

	// SHORT or LONG values, stored inline if they fit into 4 bytes
	const entryValues = (entry: number, type: number): number[] => {
		if (type !== 3 && type !== 4) {
			return []
		}
		const width = type === 3 ? 2 : 4
		const count = u32(entry + 4)
		const base = count * width <= 4 ? entry + 8 : tiff + u32(entry + 8)
		const values: number[] = []
		for (let i = 0; i < count && base + (i + 1) * width <= out.length; i++) {
			values.push(width === 2 ? u16(base + i * width) : u32(base + i * width))
		}
		return values
	}

	let exifIfd = 0
	const endOfIfd0 = eachEntry(u32(tiff + 4), (entry, tag) => {
		if (tag === TAG_ORIENTATION) {
			view.setUint16(entry + 8, 1, little)
		} else if (tag === TAG_EXIF_IFD) {
			exifIfd = u32(entry + 8)
		}
	})

	// IFD1 holds the thumbnail of the unedited image: zero its data (removing
	// bytes would break all offsets) and unlink the directory
	if (endOfIfd0 + 4 <= out.length) {
		const ifd1 = u32(endOfIfd0)
		if (ifd1 !== 0) {
			let offsets: number[] = []
			let lengths: number[] = []
			eachEntry(ifd1, (entry, tag, type) => {
				if (tag === TAG_THUMBNAIL_OFFSET || tag === TAG_STRIP_OFFSETS) {
					offsets = entryValues(entry, type)
				} else if (tag === TAG_THUMBNAIL_LENGTH || tag === TAG_STRIP_LENGTHS) {
					lengths = entryValues(entry, type)
				}
			})
			for (let i = 0; i < Math.min(offsets.length, lengths.length); i++) {
				const from = Math.min(tiff + offsets[i], out.length)
				out.fill(0, from, Math.min(from + lengths[i], out.length))
			}
			view.setUint32(endOfIfd0, 0, little)
		}
	}

	if (exifIfd !== 0) {
		eachEntry(exifIfd, (entry, tag, type) => {
			if (tag === TAG_COLOR_SPACE && srgb && type === 3) {
				view.setUint16(entry + 8, 1, little)
				return
			}
			const value = tag === TAG_PIXEL_WIDTH ? width : tag === TAG_PIXEL_HEIGHT ? height : null
			if (value === null) {
				return
			}
			if (type === 3 && value <= 0xFFFF) {
				view.setUint16(entry + 8, value, little)
			} else if (type === 4) {
				view.setUint32(entry + 8, value, little)
			}
		})
	}

	return out
}

/**
 * Copy the metadata of the original JPEG into the JPEG encoded from the edited canvas,
 * as the canvas only holds pixels.
 *
 * @param original the original JPEG file
 * @param edited the JPEG encoded from the canvas
 * @param width the width of the edited image
 * @param height the height of the edited image
 */
export async function copyJpegMetadata(original: ArrayBuffer, edited: Blob, width: number, height: number): Promise<Blob> {
	const source = new Uint8Array(original)
	const encoded = new Uint8Array(await edited.arrayBuffer())
	if (source[0] !== 0xFF || source[1] !== SOI || encoded[0] !== 0xFF || encoded[1] !== SOI) {
		return edited
	}

	const segments = readMetadataSegments(source, !convertsToSrgb())
	if (segments.length === 0) {
		return edited
	}

	// Insert after the encoder's JFIF segment
	const insertAt = eachSegment(encoded, (_at, marker) => marker === APP0)
	const srgb = !segments.some((segment) => ascii(segment, 4, ICC_HEADER.length) === ICC_HEADER)
	const carried = segments.map((segment) => ascii(segment, 4, EXIF_HEADER.length) === EXIF_HEADER
		? rewriteExif(segment, width, height, srgb)
		: segment)

	return new Blob([encoded.subarray(0, insertAt), ...carried, encoded.subarray(insertAt)], { type: edited.type })
}
