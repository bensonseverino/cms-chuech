import { z } from 'zod'
import { inlineText } from './primitives'

/*
 * Block-based project page (chuech-project-editor-spec.md).
 *
 * A project may carry an ordered `blocks` stack and `pageStyles`. The block
 * order IS the page order. A project with no blocks keeps rendering with its
 * current layout — the fallback is a presentation concern in the site, not a
 * data rewrite here.
 *
 * Images in blocks keep the platform's existing media-library model: an
 * `ImageRef` (mediaId + alt + focal point) rather than raw URLs, so the public
 * API resolves them to responsive `ImageAsset`s exactly like hero/gallery
 * images already do. The site-side and admin-side copies of the shape are
 * vendored from this schema.
 */

export const BLOCK_LIMITS = {
  /** Blocks per project — a long case study stays cheap to store and render. */
  blocks: 60,
  id: 64,
  textLength: 20_000,
  url: 2048,
  /** Images inside one grid block. */
  gridImages: 8,
} as const

export type BlockAlign = 'left' | 'center' | 'right'

const alignSchema = z.enum(['left', 'center', 'right'])

/**
 * Hosts an `embed` block may point at. Anything else is rejected at validation
 * time so a document cannot smuggle arbitrary third-party script into the page.
 * The list is a deliberate, small allow-list — extend it here only.
 */
export const EMBED_HOSTS = [
  'www.youtube.com',
  'youtube.com',
  'www.youtube-nocookie.com',
  'player.vimeo.com',
  'www.google.com',
  'maps.google.com',
] as const

/** `URL` exists in every runtime this package runs in (Workers, Node, browser). */
type ParsedUrl = { protocol: string; hostname: string }
declare const URL: { new (url: string): ParsedUrl }

export function embedUrlError(url: string | undefined): string | null {
  if (!url) return 'Use a full https:// URL'
  let parsed: ParsedUrl
  try {
    parsed = new URL(url)
  } catch {
    return 'Use a full https:// URL'
  }
  if (parsed.protocol !== 'https:') return 'Embed URLs must use https://'
  if (!(EMBED_HOSTS as readonly string[]).includes(parsed.hostname.toLowerCase())) {
    return `That host cannot be embedded. Allowed hosts: ${EMBED_HOSTS.join(', ')}`
  }
  return null
}

/** Video URLs follow the same rule as the hero video: https + video host allow-list. */
export function videoBlockUrlError(
  url: string | undefined,
  allowedHosts: readonly string[],
): string | null {
  if (!url) return 'Use a full https:// URL'
  let parsed: ParsedUrl
  try {
    parsed = new URL(url)
  } catch {
    return 'Use a full https:// URL'
  }
  if (parsed.protocol !== 'https:') return 'Video URLs must use https://'
  const hosts = allowedHosts.length > 0 ? allowedHosts : ['ik.imagekit.io']
  if (!hosts.includes(parsed.hostname.toLowerCase())) {
    return `The video host must be one of: ${hosts.join(', ')}`
  }
  return null
}

// --- Image references (mirrors imageRefSchema in projects.ts) -----------------

const blockImageRefSchema = z.object({
  mediaId: z.string().regex(/^med_[0-9A-Z]{26}$/, 'Not a media id'),
  alt: inlineText(300).optional(),
  altIsAuto: z.boolean().optional(),
  caption: inlineText(300).optional(),
  focalX: z.number().min(0).max(100).optional(),
  focalY: z.number().min(0).max(100).optional(),
})

export type BlockImageRef = z.infer<typeof blockImageRefSchema>

// --- Blocks -------------------------------------------------------------------

const blockBase = {
  id: z.string().min(1).max(BLOCK_LIMITS.id),
}

export const imageBlockSchema = z.object({
  ...blockBase,
  type: z.literal('image'),
  data: z.object({
    image: blockImageRefSchema,
    width: z.number().int().min(1).max(100).optional(),
    fullWidth: z.boolean().optional(),
  }),
})

export const textBlockSchema = z.object({
  ...blockBase,
  type: z.literal('text'),
  data: z.object({
    /** Restricted rich text; sanitised on write with the intro HTML grammar. */
    html: z.string().max(BLOCK_LIMITS.textLength),
    align: alignSchema.optional(),
  }),
})

export const gridBlockSchema = z.object({
  ...blockBase,
  type: z.literal('grid'),
  data: z.object({
    images: z.array(blockImageRefSchema).max(BLOCK_LIMITS.gridImages),
  }),
})

export const videoBlockSchema = z.object({
  ...blockBase,
  type: z.literal('video'),
  data: z.object({
    /** An uploaded media file reference (`mediaId`) XOR an external video URL. */
    mediaId: z.string().max(64).optional(),
    url: z.string().max(BLOCK_LIMITS.url).optional(),
    poster: blockImageRefSchema.optional(),
    caption: inlineText(300).optional(),
  }),
})

export const embedBlockSchema = z.object({
  ...blockBase,
  type: z.literal('embed'),
  data: z.object({
    url: z.string().max(BLOCK_LIMITS.url),
    caption: inlineText(300).optional(),
  }),
})

export const beforeAfterBlockSchema = z.object({
  ...blockBase,
  type: z.literal('beforeAfter'),
  data: z.object({
    before: blockImageRefSchema,
    after: blockImageRefSchema,
    alt: inlineText(300).optional(),
    caption: inlineText(300).optional(),
  }),
})

export const projectBlockSchema = z.discriminatedUnion('type', [
  imageBlockSchema,
  textBlockSchema,
  gridBlockSchema,
  videoBlockSchema,
  embedBlockSchema,
  beforeAfterBlockSchema,
])

export type ProjectBlock = z.infer<typeof projectBlockSchema>
export type ProjectBlockType = ProjectBlock['type']

// --- Page styles ---------------------------------------------------------------

const hexColor = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, 'Use a hex colour')

export const pageStylesSchema = z.object({
  background: hexColor.optional(),
  blockSpacing: z.number().int().min(0).max(200).optional(),
})

export type PageStyles = z.infer<typeof pageStylesSchema>

/** Spec defaults: white background, no gaps between blocks. */
export const DEFAULT_PAGE_STYLES: Required<PageStyles> = {
  background: '#ffffff',
  blockSpacing: 0,
}

export function withPageStyleDefaults(styles: PageStyles | undefined | null): Required<PageStyles> {
  return {
    background: styles?.background ?? DEFAULT_PAGE_STYLES.background,
    blockSpacing: styles?.blockSpacing ?? DEFAULT_PAGE_STYLES.blockSpacing,
  }
}
