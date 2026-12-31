import { autoAltForProject, type AltSource } from '@marino/content-schema'
import type { ImageRef } from '../api/types'
import type { GalleryBlock, ProjectBlock, StorySection } from '@marino/content-schema'
import type { ProjectServices } from '../api/types'

export type AltForm = {
  title: string
  introHtml: string
  heroBody: string
  heroLead: string
  services: ProjectServices
  categories: string[]
  cardImage: ImageRef | null
  heroImage: ImageRef | null
  heroImageMobile: ImageRef | null
  featureImage: ImageRef | null
  ogImage: ImageRef | null
  gallery: ImageRef[]
  galleryBlocks: GalleryBlock[]
  blocks: ProjectBlock[]
  sections: StorySection[]
}

function altSourceOf(form: AltForm): AltSource {
  return {
    title: form.title,
    introHtml: form.introHtml,
    heroBody: form.heroBody,
    heroLead: form.heroLead,
    services: form.services.selected,
    categories: form.categories,
  }
}

function refreshRef(ref: ImageRef | null | undefined, source: AltSource, total = 1, index = 1): ImageRef | null | undefined {
  if (!ref) return ref
  if (!ref.altIsAuto) return ref
  // Keep the existing "(image N of M)" suffix when refreshing from a new source.
  const match = ref.alt?.match(/ \(image (\d+) of (\d+)\)$/)
  const alt = autoAltForProject(source, {
    index: match ? Number(match[1]) : index,
    total: match ? Number(match[2]) : total,
    caption: ref.caption,
  })
  if (alt === ref.alt) return ref
  return { ...ref, alt }
}

/**
 * Refresh auto-generated alt text when the project's description/title/services
 * change (spec §4.5). Hand-edited alt text (`altIsAuto !== true`) is never
 * touched. Returns the same object reference when nothing changed.
 */
export function refreshAutoAlts<T extends AltForm>(form: T): T {
  const source = altSourceOf(form)
  let changed = false

  const one = (ref: ImageRef | null) => {
    const next = refreshRef(ref, source)
    if (next !== ref) changed = true
    return next as ImageRef | null
  }
  const many = (refs: ImageRef[]) => {
    let did = false
    const out = refs.map((ref, i) => {
      const next = refreshRef(ref, source, refs.length, i + 1)
      if (next !== ref) did = true
      return next as ImageRef
    })
    if (did) changed = true
    return out
  }

  const cardImage = one(form.cardImage)
  const heroImage = one(form.heroImage)
  const heroImageMobile = one(form.heroImageMobile)
  const featureImage = one(form.featureImage)
  const ogImage = one(form.ogImage)
  const gallery = many(form.gallery)
  const galleryBlocks = form.galleryBlocks.map((block) => ({
    ...block,
    items: many(block.items),
  }))
  const blocks = form.blocks.map((block) => {
    if (block.type === 'image') {
      return { ...block, data: { ...block.data, image: one(block.data.image) } }
    }
    if (block.type === 'grid') {
      return { ...block, data: { ...block.data, images: many(block.data.images) } }
    }
    if (block.type === 'beforeAfter') {
      return {
        ...block,
        data: { ...block.data, before: one(block.data.before), after: one(block.data.after) },
      }
    }
    if (block.type === 'video' && block.data.poster) {
      return { ...block, data: { ...block.data, poster: one(block.data.poster) } }
    }
    return block
  })

  if (!changed) return form
  return {
    ...form,
    cardImage,
    heroImage,
    heroImageMobile,
    featureImage,
    ogImage,
    gallery,
    galleryBlocks,
    blocks,
  } as T
}
