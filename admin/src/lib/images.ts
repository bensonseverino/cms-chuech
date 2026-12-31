/*
 * Client-side responsive variants (cms-projects-spec.md §6,
 * chuech-cms-upload-fix-spec.md §2).
 *
 * Large photos are resized in the browser to a 2560px long edge before upload
 * (EXIF orientation respected), then WebP renditions at ~480, 960 and 1600px
 * are generated alongside the native size — never upscaling. Metadata is
 * stripped by re-encoding through canvas. GIF and SVG are stored as-is so
 * animation and vector sharpness are preserved.
 */

export const MAX_LONG_EDGE = 2560
/** Target renditions; widths larger than the source are skipped (never upscale). */
export const VARIANT_WIDTHS = [480, 960, 1600] as const

export type ImageVariant = { width: number; blob: Blob }

export type PreparedImage = {
  variants: ImageVariant[]
  width: number
  height: number
}

export function canResize(file: File): boolean {
  const type = file.type.toLowerCase()
  const resizable =
    type === 'image/jpeg' ||
    type === 'image/png' ||
    type === 'image/webp' ||
    type === 'image/avif' ||
    type === 'image/heic' ||
    type === 'image/heif'
  return resizable && typeof createImageBitmap === 'function' && typeof document !== 'undefined'
}

export async function prepareProjectImage(file: File): Promise<PreparedImage | null> {
  if (!canResize(file)) return null

  let bitmap: ImageBitmap
  try {
    // `from-image` applies the EXIF orientation phones embed in JPEG/HEIC.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    // HEIC on browsers without a native decoder: ask for a JPEG conversion
    // instead of failing with an opaque "invalid file" message.
    if (/heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) {
      throw new Error(
        `This phone photo (${file.name}) is HEIC and this browser cannot decode it. Export it as JPEG or WebP and try again.`,
      )
    }
    return null
  }

  try {
    // Cap the long edge at 2560px; keep aspect ratio and never upscale.
    const scale = Math.min(1, MAX_LONG_EDGE / Math.max(bitmap.width, bitmap.height))
    const baseWidth = Math.max(1, Math.round(bitmap.width * scale))
    const baseHeight = Math.max(1, Math.round(bitmap.height * scale))

    const standards = VARIANT_WIDTHS.filter((width) => width < baseWidth)
    // Up to four parts: the three standard renditions + the capped native size.
    const widths = [...standards, baseWidth]
    const unique = [...new Set(widths)].filter((width) => width > 0).sort((a, b) => a - b)

    const variants: ImageVariant[] = []
    for (const width of unique) {
      const height = Math.max(1, Math.round((baseHeight / baseWidth) * width))
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) return null
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, width, height)

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/webp', 0.82),
      )
      if (!blob) return null
      variants.push({ width, blob })
    }

    return { variants, width: baseWidth, height: baseHeight }
  } finally {
    bitmap.close()
  }
}
