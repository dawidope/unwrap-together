const NOT_A_PHOTO = 'Please choose a photo'
const UNREADABLE = 'This photo could not be read. Try another one.'

/** Pixel size of the photo as displayed (EXIF orientation applied), read without a full decode where possible. */
async function probeSize(file: File): Promise<{ width: number; height: number } | undefined> {
  if (typeof Image === 'undefined') return undefined
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('probe failed'))
    })
    return img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : undefined
  } catch {
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Decodes the photo upright and, where the browser can, already downscaled, so a 12-megapixel
 * camera shot never sits in memory at full size.
 */
async function decode(file: File, max: number): Promise<ImageBitmap> {
  const size = await probeSize(file)
  if (size) {
    const scale = Math.min(1, max / Math.max(size.width, size.height))
    if (scale < 1) {
      const w = Math.max(1, Math.round(size.width * scale))
      const h = Math.max(1, Math.round(size.height * scale))
      try {
        const small = await createImageBitmap(file, {
          imageOrientation: 'from-image', resizeWidth: w, resizeHeight: h, resizeQuality: 'high',
        })
        // A browser that resizes before rotating would hand back a stretched picture: check the shape.
        if (Math.abs(small.width / small.height - w / h) < 0.02) return small
        small.close()
      } catch { /* resize options unsupported: decode at full size below */ }
    }
  }
  return createImageBitmap(file, { imageOrientation: 'from-image' })
}

/**
 * Shrinks a picked photo on the device before upload: longest edge `max` px, JPEG at `quality`.
 * Re-encoding through a canvas drops EXIF (location included); the bitmap is decoded
 * with its EXIF orientation applied, so phone photos stay upright.
 */
export async function prepareImage(file: File, max = 1600, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error(NOT_A_PHOTO)

  let bitmap: ImageBitmap
  try {
    bitmap = await decode(file, max)
  } catch {
    throw new Error(UNREADABLE) // e.g. HEIC on a browser that cannot decode it
  }

  const canvas = document.createElement('canvas')
  try {
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error(UNREADABLE)
    ctx.fillStyle = '#fff' // transparent PNGs would otherwise turn black in JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) throw new Error(UNREADABLE)
    return blob
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0 // hand the backing store back right away
  }
}
