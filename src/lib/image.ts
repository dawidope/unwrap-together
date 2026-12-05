const NOT_A_PHOTO = 'Please choose a photo'

/**
 * Shrinks a picked photo on the device before upload: longest edge `max` px, JPEG at `quality`.
 * Re-encoding through a canvas drops EXIF (location included); the bitmap is decoded
 * with its EXIF orientation applied, so phone photos stay upright.
 */
export async function prepareImage(file: File, max = 1600, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error(NOT_A_PHOTO)

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(NOT_A_PHOTO) // e.g. HEIC on a browser that cannot decode it
  }

  try {
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error(NOT_A_PHOTO)
    ctx.fillStyle = '#fff' // transparent PNGs would otherwise turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) throw new Error(NOT_A_PHOTO)
    return blob
  } finally {
    bitmap.close()
  }
}
