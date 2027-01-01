/**
 * Reads the size from a JPEG's headers. Returns null when it is not a JPEG, or when it still carries
 * Exif/XMP metadata (APP1): camera data often contains GPS coordinates and must not be stored.
 */
export function jpegSize(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  let size: { width: number; height: number } | null = null
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]!
    if (marker === 0xff) { i++; continue }
    if (marker === 0xda) return size // image data starts: all headers were read
    if (marker === 0xe1) return null
    const length = (b[i + 2]! << 8) | b[i + 3]!
    if (length < 2) return null
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      size = { height: (b[i + 5]! << 8) | b[i + 6]!, width: (b[i + 7]! << 8) | b[i + 8]! }
      if (size.width === 0 || size.height === 0) return null
    }
    i += 2 + length
  }
  return null
}
