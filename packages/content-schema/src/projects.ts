import { z } from 'zod'
import { inlineText } from './primitives'
import { BLOCK_LIMITS, pageStylesSchema, projectBlockSchema } from './project-blocks'
import {
  GALLERY_LAYOUT_IDS,
  GALLERY_RATIO_IDS,
  LAYOUT_LIMITS,
  galleryBlockCountProblems,
  galleryLayout,
} from './project-layout'
import { isServiceSlug, isSubService } from './service-catalog'
import { draftObject } from './shape'
import type { FieldError } from './validate'

/*
 * A case study (cms-projects-spec.md §2–§3).
 *
 * This schema is separate from the legacy `entries` projects collection on
 * purpose: the page has eight sections the generic entry shape cannot express
 * (hero lead/body, highlighted intro HTML, feature block, testimonial, related
 * selection, per-project SEO). Drafts may be incomplete; the publish gate below
 * is the only place requirements are enforced.
 */

// --- Limits (§3) -------------------------------------------------------------

export const PROJECT_LIMITS = {
  title: 120,
  slug: 80,
  heroLead: 200,
  heroBody: 600,
  introHtml: 1200,
  featureHeading: 80,
  featureText: 800,
  gallery: 24,
  testimonialQuote: 800,
  categories: 6,
  related: 12,
  seoTitle: 70,
  seoDescription: 160,
  alt: 300,
  blocks: BLOCK_LIMITS.blocks,
  clientName: 120,
  categorySlug: 40,
  categoryLabel: 40,
  videoUrl: 2048,
  /* Bagel-bar format (§2.1, §4): the new fields' budgets live with the
     layout models so the limits stay next to the types they describe. */
  industry: LAYOUT_LIMITS.industry,
  customTag: LAYOUT_LIMITS.tag,
  sections: LAYOUT_LIMITS.sections,
  galleryBlocks: LAYOUT_LIMITS.galleryBlocks,
  /** Publication year bounds — old enough for any real case study. */
  yearMin: 1990,
  yearMax: 2100,
} as const

// --- Image references --------------------------------------------------------

/**
 * An image slot: a media-library reference plus the alt text and crop focus
 * that apply *in this slot*. `focalX/focalY` are 0–100 (CSS percentages); a
 * missing value means centred.
 */
export const imageRefSchema = z.object({
  mediaId: z.string().regex(/^med_[0-9A-Z]{26}$/, 'Not a media id'),
  alt: inlineText(PROJECT_LIMITS.alt).optional(),
  focalX: z.number().min(0).max(100).optional(),
  focalY: z.number().min(0).max(100).optional(),
})

export type ImageRef = z.infer<typeof imageRefSchema>

/** Focal point as a CSS `object-position` pair, defaulting to centre. */
export function focalPosition(ref: ImageRef | undefined | null): string {
  const x = ref?.focalX ?? 50
  const y = ref?.focalY ?? 50
  return `${clampPercent(x)}% ${clampPercent(y)}%`
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50
  return Math.min(100, Math.max(0, Math.round(value)))
}

// --- Bagel-bar format (§2.1) --------------------------------------------------

/** One story panel: a stable id for reordering, a heading and an HTML body. */
export const storySectionSchema = z.object({
  id: z.string().min(1).max(64),
  heading: inlineText(LAYOUT_LIMITS.sectionHeading),
  /** Sanitised on write with `sanitizeIntroHtml` (same grammar as `introHtml`). */
  body: z.string().max(LAYOUT_LIMITS.sectionBody),
})

export type StorySectionInput = z.infer<typeof storySectionSchema>

/**
 * One gallery block. Whether `items.length` matches `layout` is a PUBLISH-time
 * check (`galleryBlockCountProblems`), not a schema one — an editor mid-drag
 * must still be able to save the half-arranged block it is holding.
 */
export const galleryBlockSchema = z.object({
  id: z.string().min(1).max(64),
  layout: z.enum(GALLERY_LAYOUT_IDS),
  ratio: z.enum(GALLERY_RATIO_IDS),
  items: z.array(imageRefSchema).max(LAYOUT_LIMITS.itemsPerBlock),
})

export type GalleryBlockInput = z.infer<typeof galleryBlockSchema>

// --- Project -----------------------------------------------------------------

export const projectCategorySlug = z
  .string()
  .min(1)
  .max(PROJECT_LIMITS.categorySlug)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single hyphens')

/**
 * The service assignment (§4.2): what the project was delivered under, which
 * one is primary, and the sub-services chosen under each.
 *
 * The two structural rules — primary ∈ selected, sub-service keys ∈ selected —
 * run at DRAFT time because they are *shape*: a picker that produced them is
 * broken, so letting the draft save would only hide the bug. Completeness
 * (at least one service, a valid primary, catalog membership) is publish-gate
 * work, below, so a half-tagged draft still saves.
 */
export const projectServicesSchema = draftObject({
  primary: projectCategorySlug,
  selected: z.array(projectCategorySlug).max(PROJECT_LIMITS.categories),
  subServices: z.record(
    projectCategorySlug,
    z.array(inlineText(LAYOUT_LIMITS.tag)).max(LAYOUT_LIMITS.subServicesPerService),
  ),
}).superRefine((value, ctx) => {
  const selected = value.selected ?? []

  if (value.primary !== undefined && !selected.includes(value.primary)) {
    ctx.addIssue({
      code: 'custom',
      path: ['primary'],
      message: 'The primary service must be one of the selected services',
    })
  }

  for (const slug of Object.keys(value.subServices ?? {})) {
    if (!selected.includes(slug)) {
      ctx.addIssue({
        code: 'custom',
        path: ['subServices', slug],
        message: 'Sub-services can only be chosen under a selected service',
      })
    }
  }
})

export const projectSchema = draftObject({
  title: inlineText(PROJECT_LIMITS.title),
  /**
   * Draft slug. An empty string means "not typed yet" — the create endpoint
   * derives one from the title and the publish gate below requires a real one
   * — so the draft accepts `''` or a URL-safe slug, but never a malformed one
   * that could ship as a broken link.
   */
  slug: z
    .string()
    .max(PROJECT_LIMITS.slug)
    .refine(
      (value) => value === '' || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value),
      'Use lowercase letters, numbers and single hyphens',
    ),
  clientName: inlineText(PROJECT_LIMITS.clientName),
  /** "Food & Beverage" (§1.3) — the old `category` column, relabelled. */
  industry: inlineText(PROJECT_LIMITS.industry),
  /** Publication year (§4.1); the read side falls back to `created_at`. */
  year: z.number().int().min(PROJECT_LIMITS.yearMin).max(PROJECT_LIMITS.yearMax),
  /** Category slugs, in the order the pills render. */
  categories: z.array(projectCategorySlug).max(PROJECT_LIMITS.categories),

  /** The services this project was delivered under (§2.1). */
  services: projectServicesSchema,
  /** Free-text pills the catalog does not cover (§4.2). */
  customTags: z.array(inlineText(PROJECT_LIMITS.customTag)).max(LAYOUT_LIMITS.customTags),

  isFeatured: z.boolean(),
  position: z.number().int().min(0),

  cardImage: imageRefSchema.optional(),

  heroType: z.enum(['image', 'video']),
  heroImage: imageRefSchema.optional(),
  heroImageMobile: imageRefSchema.optional(),
  heroVideoUrl: z.string().max(PROJECT_LIMITS.videoUrl),
  heroLead: inlineText(PROJECT_LIMITS.heroLead),
  heroBody: inlineText(PROJECT_LIMITS.heroBody),

  /** Sanitised HTML (see rich-text.ts). Length checked on the visible text. */
  introHtml: z.string().max(20_000),

  featureHeading: inlineText(PROJECT_LIMITS.featureHeading),
  featureText: inlineText(PROJECT_LIMITS.featureText),
  featureImage: imageRefSchema.optional(),

  /** Story panels (§2.1): 1–4, heading + sanitised HTML body. */
  sections: z.array(storySectionSchema).max(PROJECT_LIMITS.sections),

  gallery: z.array(imageRefSchema).max(PROJECT_LIMITS.gallery),
  /** Gallery blocks (§2.1); `gallery` above stays as their flattened mirror. */
  galleryBlocks: z.array(galleryBlockSchema).max(PROJECT_LIMITS.galleryBlocks),

  /**
   * Ordered content blocks (chuech-project-editor-spec). Empty/absent renders
   * with the legacy layout; the array order IS the page order.
   */
  blocks: z.array(projectBlockSchema).max(PROJECT_LIMITS.blocks),
  /** Page background + gap between blocks (defaults: #ffffff, 0). */
  pageStyles: pageStylesSchema,

  testimonialQuote: inlineText(PROJECT_LIMITS.testimonialQuote),
  testimonialAuthor: inlineText(120),
  testimonialCompany: inlineText(120),

  /** A linked CMS review (forms-reviews spec §11). Rendered instead of the inline fields when set. */
  reviewId: z.string().max(64).nullish(),

  relatedMode: z.enum(['auto', 'manual']),
  relatedIds: z.array(z.string().max(64)).max(PROJECT_LIMITS.related),

  seoTitle: inlineText(PROJECT_LIMITS.seoTitle),
  seoDescription: inlineText(PROJECT_LIMITS.seoDescription),
  ogImage: imageRefSchema.optional(),
})

export type ProjectInput = z.infer<typeof projectSchema>

/** Top-level keys the API accepts. Anything else is rejected. */
export const PROJECT_INPUT_KEYS = [
  'title',
  'slug',
  'clientName',
  'industry',
  'year',
  'categories',
  'services',
  'customTags',
  'isFeatured',
  'position',
  'cardImage',
  'heroType',
  'heroImage',
  'heroImageMobile',
  'heroVideoUrl',
  'heroLead',
  'heroBody',
  'introHtml',
  'featureHeading',
  'featureText',
  'featureImage',
  'sections',
  'gallery',
  'galleryBlocks',
  'blocks',
  'pageStyles',
  'testimonialQuote',
  'testimonialAuthor',
  'testimonialCompany',
  'reviewId',
  'relatedMode',
  'relatedIds',
  'seoTitle',
  'seoDescription',
  'ogImage',
] as const

/** Title → URL slug: lowercase words joined by single hyphens. */
export function slugify(value: string, max: number = PROJECT_LIMITS.slug): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

/** The empty draft a "New project" form starts from. */
export function emptyProject(): ProjectInput {
  return {
    title: '',
    slug: '',
    categories: [],
    isFeatured: false,
    position: 0,
    heroType: 'image',
    gallery: [],
    reviewId: null,
    relatedMode: 'auto',
    relatedIds: [],
    /* A new project starts life in the bagel-bar format (§4.1, §4.5): no
       industry label, the current year, no services yet, two blank panels
       under the template's headings, and an empty gallery. `layoutVersion` is
       deliberately absent — the server sets it to 2 on create. */
    industry: '',
    year: new Date().getFullYear(),
    services: { selected: [], subServices: {} },
    customTags: [],
    sections: [
      { id: 'section-1', heading: 'The Context', body: '' },
      { id: 'section-2', heading: 'The Solution', body: '' },
    ],
    galleryBlocks: [],
    blocks: [],
    pageStyles: {},
  }
}

// --- Publish gate (§3) -------------------------------------------------------

export type PublishChecklistItem = {
  key: string
  label: string
  ok: boolean
  /** Soft problems: shown, but they do not block publishing. */
  warning?: boolean
  /**
   * Field-level wording for the 422 this item produces. Defaults to
   * "Required to publish"; items that can fail for more than one reason set
   * it so the error under the input says which one actually happened.
   */
  message?: string
}

/**
 * The gallery the page actually renders: the blocks when the project has
 * them, otherwise the legacy flat list (§2.3). Every gallery check reads this
 * one choice, so the checklist and the field errors can never disagree about
 * which images they are talking about.
 */
function hasGalleryBlocks(project: Partial<ProjectInput>): boolean {
  return (project.galleryBlocks?.length ?? 0) > 0
}

/** One error per image with no alt text, at the exact slot it lives in (§4.6). */
function galleryAltProblems(project: Partial<ProjectInput>): FieldError[] {
  const errors: FieldError[] = []

  if (hasGalleryBlocks(project)) {
    for (const [index, block] of (project.galleryBlocks ?? []).entries()) {
      for (const [itemIndex, item] of (block?.items ?? []).entries()) {
        if (!filled(item?.alt)) {
          errors.push({
            path: `galleryBlocks[${index}].items[${itemIndex}].alt`,
            message: 'Alt text is required',
          })
        }
      }
    }
    return errors
  }

  for (const [index, item] of (project.gallery ?? []).entries()) {
    if (!filled(item?.alt)) {
      errors.push({ path: `gallery[${index}].alt`, message: 'Alt text is required' })
    }
  }
  return errors
}

/** One error per block whose item count does not match its layout (§4.6). */
function galleryLayoutProblems(project: Partial<ProjectInput>): FieldError[] {
  const blocks = project.galleryBlocks ?? []
  return galleryBlockCountProblems(blocks).map((index) => {
    const layout = galleryLayout(blocks[index]?.layout ?? 'full')
    const noun = layout.items === 1 ? 'image' : 'images'
    return {
      path: `galleryBlocks[${index}]`,
      message: `This layout holds ${layout.items} ${noun}`,
    }
  })
}

/**
 * The itemised checklist the editor's Publish button is disabled by. The
 * server runs the same function, so the tooltip and the 422 can never disagree.
 */
export function projectPublishChecklist(project: Partial<ProjectInput>): PublishChecklistItem[] {
  const services = project.services
  const selected = services?.selected ?? []
  // A project tagged only with a category the catalog does not carry (the
  // seeded `video` row) has no services the picker can show; it still publishes
  // against its `categories`, exactly as it did before this format.
  const usesPicker = selected.length > 0
  const tagged = usesPicker ? selected : (project.categories ?? [])

  const items: PublishChecklistItem[] = [
    { key: 'title', label: 'Title', ok: filled(project.title) },
    {
      key: 'slug',
      label: 'Slug (lowercase, hyphens)',
      ok: typeof project.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.slug),
    },
    {
      key: 'services',
      label: 'At least one service',
      // The picker's selection wins when there is one; a valid primary is
      // required alongside it (§4.2). Legacy callers send `categories` only.
      ok: usesPicker
        ? services?.primary !== undefined && selected.includes(services.primary)
        : tagged.length > 0,
      message: usesPicker
        ? 'Choose one of the selected services as the primary'
        : 'Pick at least one service so this project appears on a Services page',
    },
    {
      key: 'heroImage',
      label: 'Hero image',
      ok: Boolean(project.heroImage?.mediaId),
    },
    {
      key: 'heroImageAlt',
      label: 'Hero image alt text',
      ok: filled(project.heroImage?.alt),
    },
    { key: 'heroLead', label: 'Hero lead sentence', ok: filled(project.heroLead) },
  ]

  if (services) {
    items.push({
      key: 'serviceCatalog',
      label: 'Services come from the catalog',
      ok: selected.every(isServiceSlug),
      message: 'Services must be one of: Branding, Web Design, SEO, PPC',
    })
    items.push({
      key: 'subServices',
      label: 'Sub-services belong to a selected service',
      ok: Object.entries(services.subServices ?? {}).every(
        ([slug, names]) =>
          isServiceSlug(slug) &&
          selected.includes(slug) &&
          names.every((name) => isSubService(slug, name)),
      ),
      message: 'Every sub-service must be in the catalog under a selected service',
    })
  }

  if (project.heroType === 'video') {
    items.push({
      key: 'heroVideoUrl',
      label: 'Hero video URL (https)',
      ok: typeof project.heroVideoUrl === 'string' && /^https:\/\//i.test(project.heroVideoUrl),
    })
  }

  items.push({
    key: 'featureImageAlt',
    label: 'Feature image alt text',
    ok: !project.featureImage?.mediaId || filled(project.featureImage.alt),
  })

  // Blocking, and reported per offending slot by `projectPublishErrors` below
  // — "fix the gallery" is not an instruction an editor can act on (§4.6).
  items.push({
    key: 'galleryAlt',
    label: 'Alt text on every gallery image',
    ok: galleryAltProblems(project).length === 0,
  })

  if (hasGalleryBlocks(project)) {
    items.push({
      key: 'galleryLayout',
      label: 'Every gallery block matches its layout',
      ok: galleryLayoutProblems(project).length === 0,
    })
  }

  // Block-based page (chuech-project-editor-spec): when blocks exist, every
  // image in them needs alt text. A project without blocks is unaffected.
  if ((project.blocks?.length ?? 0) > 0) {
    items.push({
      key: 'blockAlt',
      label: 'Alt text on every block image',
      ok: blockAltProblems(project).length === 0,
      message: 'Add alt text to every block image before publishing',
    })
  }

  return items
}

/** One error per image in a block with no alt text, at its exact slot. */
function blockAltProblems(project: Partial<ProjectInput>): FieldError[] {
  const errors: FieldError[] = []
  for (const [index, block] of (project.blocks ?? []).entries()) {
    if (!block) continue
    const refs: { value: { alt?: string } | undefined; path: string }[] = []
    if (block.type === 'image') {
      refs.push({ value: block.data?.image, path: `blocks[${index}].data.image.alt` })
    }
    if (block.type === 'grid') {
      for (const [imageIndex, image] of (block.data?.images ?? []).entries()) {
        refs.push({
          value: image,
          path: `blocks[${index}].data.images[${imageIndex}].alt`,
        })
      }
    }
    if (block.type === 'beforeAfter') {
      refs.push(
        { value: block.data?.before, path: `blocks[${index}].data.before.alt` },
        { value: block.data?.after, path: `blocks[${index}].data.after.alt` },
      )
    }
    for (const ref of refs) {
      if (!filled(ref.value?.alt)) {
        errors.push({ path: ref.path, message: 'Alt text is required' })
      }
    }
  }
  return errors
}

/** Field errors for the publish request; empty means publishable. */
export function projectPublishErrors(project: Partial<ProjectInput>): FieldError[] {
  const paths: Record<string, string> = {
    title: 'title',
    slug: 'slug',
    services: 'services',
    serviceCatalog: 'services.selected',
    subServices: 'services.subServices',
    heroImage: 'heroImage',
    heroImageAlt: 'heroImage.alt',
    heroLead: 'heroLead',
    heroVideoUrl: 'heroVideoUrl',
    featureImageAlt: 'featureImage.alt',
  }

  const errors = projectPublishChecklist(project)
    .filter((item) => !item.ok && !item.warning)
    // The two gallery items are expanded into one precise error per offender
    // below; a single generic "the gallery is wrong" would point at nothing.
    .filter((item) => item.key !== 'galleryAlt' && item.key !== 'galleryLayout' && item.key !== 'blockAlt')
    .map((item) => ({
      path: paths[item.key] ?? item.key,
      message: item.message ?? 'Required to publish',
    }))

  return [
    ...errors,
    ...galleryAltProblems(project),
    ...galleryLayoutProblems(project),
    ...blockAltProblems(project),
  ]
}

export function isPublishable(project: Partial<ProjectInput>): boolean {
  return projectPublishErrors(project).length === 0
}

// --- Video host allow-list (§3) ---------------------------------------------

export const DEFAULT_VIDEO_HOSTS = ['ik.imagekit.io']

/* This package typechecks without DOM/node libs, but `URL` exists in every
   runtime the schema runs in (Workers, Node, the browser). */
type ParsedUrl = { protocol: string; hostname: string }
declare const URL: { new (url: string): ParsedUrl }

/**
 * `hero_video_url` must be https and its host must be allow-listed. The list
 * comes from the `ALLOWED_VIDEO_HOSTS` env var (comma separated) so the owner
 * can add a CDN without a code change.
 */
export function videoUrlError(url: string | undefined, allowedHosts: readonly string[]): string | null {
  if (!url) return null
  let parsed: ParsedUrl
  try {
    parsed = new URL(url)
  } catch {
    return 'Use a full https:// URL'
  }
  if (parsed.protocol !== 'https:') return 'The video URL must use https://'
  const hosts = allowedHosts.length > 0 ? allowedHosts : DEFAULT_VIDEO_HOSTS
  if (!hosts.includes(parsed.hostname.toLowerCase())) {
    return `The video host must be one of: ${hosts.join(', ')}`
  }
  return null
}

function filled(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}
