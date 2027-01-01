/** The browser could not open the file as a picture. */
export class UnreadablePhoto extends Error {}

/**
 * Makes the copies the site stores: the photo (at most 3000 px), plus 1600 and 400 px wide ones when it is wider.
 * Redrawing also turns phone photos upright and drops camera metadata such as the GPS position.
 */
export async function resizePhoto(file: File): Promise<{ file: Blob; large?: Blob; thumb?: Blob }> {
  const image = await createImageBitmap(file).catch(() => { throw new UnreadablePhoto() })
  try {
    const scale = Math.min(1, 3000 / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(image.width * scale))
    const copy = (w: number) => draw(image, w, Math.max(1, Math.round((image.height * w) / image.width)), w === width ? 0.88 : 0.82)
    return {
      file: await copy(width),
      large: width > 1600 ? await copy(1600) : undefined,
      thumb: width > 400 ? await copy(400) : undefined,
    }
  } finally {
    image.close()
  }
}

async function draw(image: ImageBitmap, width: number, height: number, quality: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  if (!g) throw new UnreadablePhoto()
  g.fillStyle = '#fff'
  g.fillRect(0, 0, width, height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(image, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new UnreadablePhoto()
  return blob
}
