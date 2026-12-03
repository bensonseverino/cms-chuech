import { SERVICE_CATALOG, isServiceSlug, serviceName, type ServiceSlug } from './service-catalog'

/*
 * The bagel-bar project layout (project-page-bagel-bar-format.md §2.1–§2.3):
 * story panels, gallery blocks and the service assignment — the typed models
 * the CMS editor, the public API and the site renderer share, plus the pure
 * legacy adapter that turns every pre-existing row into that shape.
 *
 * Vendored verbatim in three places that must not drift (same convention as
 * `ImageAsset` in api-kit vs the site's `_lib`):
 *   * CMS `packages/content-schema/src/project-layout.ts`  — CMS editor + admin API,
 *   * site `src/content/project-layout.ts`                 — the renderer,
 *   * this file                                            — the public read side.
 *
 * Deliberately dependency-free: types and pure functions only (no zod), so the
 * file can be copied anywhere. The zod schemas that check these shapes live in
 * `projects.ts`, which owns `imageRefSchema`. Media stays a `{ mediaId }`
 * reference — the APIs resolve it to a URL/srcSet at read time, so a stored
 * block survives a bucket or domain change (content-schema §4.5).
 */

// --- Limits -------------------------------------------------------------------

export const LAYOUT_LIMITS = {
  /** Story panels per project (§4.5: a list of 1–4). */
  sections: 4,
  /** Gallery blocks per project — the bulk drop accepts up to 40 files (§4.6). */
  galleryBlocks: 40,
  /** Media items per block: set by the layout, 1–3 (§1.4). */
  itemsPerBlock: 3,
  /** Free-text pills outside the catalog (§4.2). */
  customTags: 12,
  /** Length of one custom tag or sub-service name. */
  tag: 60,
  /** Sub-services chosen under one service — the catalog tops out at 7. */
  subServicesPerService: 20,
  /** Industry label ("Food & Beverage") (§4.1). */
  industry: 60,
  /** Story panel heading — the old feature-heading budget. */
  sectionHeading: 80,
  /** Story panel body — sanitised HTML, the `introHtml` budget (§1.3). */
  sectionBody: 20_000,
} as const

// --- Gallery blocks (§1.4, §2.1) ---------------------------------------------

export const GALLERY_LAYOUT_IDS = ['full', 'half', 'wide-left', 'wide-right', 'thirds'] as const
export type GalleryLayout = (typeof GALLERY_LAYOUT_IDS)[number]

export const GALLERY_RATIO_IDS = ['natural', '16:9', '4:5', '1:1', '3:4'] as const
export type GalleryRatio = (typeof GALLERY_RATIO_IDS)[number]

/** One gallery image: a media reference plus this slot's alt text and crop. */
export type GalleryItem = {
  mediaId: string
  alt?: string
  focalX?: number
  focalY?: number
}

export type GalleryBlock = {
  /** Stable id — reordering and cross-block drags key off it (§2.1). */
  id: string
  layout: GalleryLayout
  ratio: GalleryRatio
  /** Exactly `layout.items` entries by publish time (§2.1). */
  items: GalleryItem[]
}

export type GalleryLayoutDef = {
  id: GalleryLayout
  /** Label in the CMS layout picker. */
  label: string
  /** How many items the layout holds. */
  items: 1 | 2 | 3
  /**
   * Tailwind grid classes for the block (§1.4). The wide layouts keep their
   * 2fr/1fr proportions at every width, like the reference; `thirds` is
   * two-up below `sm` with the first item spanning the row, three-up above.
   * Literal class strings live here on purpose — Tailwind scans source text,
   * so the renderer can compose them without a safelist.
   */
  gridClass: string
  /** `thirds` only: item 1 spans the full row on mobile. */
  firstSpansMobile?: boolean
}

const FULL_LAYOUT: GalleryLayoutDef = {
  id: 'full',
  label: 'Full width',
  items: 1,
  gridClass: 'grid-cols-1',
}

/**
 * ONE list for the renderer's grid and the CMS layout picker (§5: "adding a
 * layout later means editing one place"). Order = the picker's order.
 */
export const GALLERY_LAYOUTS: readonly GalleryLayoutDef[] = [
  FULL_LAYOUT,
  { id: 'half', label: 'Half', items: 2, gridClass: 'grid-cols-2' },
  { id: 'wide-left', label: 'Wide left', items: 2, gridClass: 'grid-cols-[2fr_1fr]' },
  { id: 'wide-right', label: 'Wide right', items: 2, gridClass: 'grid-cols-[1fr_2fr]' },
  {
    id: 'thirds',
    label: 'Thirds',
    items: 3,
    gridClass: 'grid-cols-2 sm:grid-cols-3',
    firstSpansMobile: true,
  },
]

/** Layout definition for an id; an unknown id degrades to `full` (§2.3). */
export function galleryLayout(id: string): GalleryLayoutDef {
  return GALLERY_LAYOUTS.find((layout) => layout.id === id) ?? FULL_LAYOUT
}

export type GalleryRatioDef = {
  id: GalleryRatio
  label: string
  /** CSS `aspect-ratio` value, or null for `natural`. */
  aspectRatio: string | null
}

/** Ratio options for the CMS dropdown, in order (§1.4). */
export const GALLERY_RATIOS: readonly GalleryRatioDef[] = [
  { id: 'natural', label: 'Natural', aspectRatio: null },
  { id: '16:9', label: '16:9', aspectRatio: '16 / 9' },
  { id: '4:5', label: '4:5', aspectRatio: '4 / 5' },
  { id: '1:1', label: '1:1', aspectRatio: '1 / 1' },
  { id: '3:4', label: '3:4', aspectRatio: '3 / 4' },
]

/**
 * The CSS `aspect-ratio` for one block, or null for `natural`. Multi-item
 * blocks share one height, so `natural` there falls back to `4:5` (§1.4) —
 * the reference's default, and a ratio that keeps the row from jumping.
 */
export function blockAspectRatio(ratio: GalleryRatio, itemCount: number): string | null {
  const effective = ratio === 'natural' && itemCount > 1 ? '4:5' : ratio
  return GALLERY_RATIOS.find((option) => option.id === effective)?.aspectRatio ?? null
}

/** Indexes of blocks whose item count does not match their layout (§4.6). */
export function galleryBlockCountProblems(blocks: readonly GalleryBlock[]): number[] {
  return blocks.flatMap((block, index) =>
    galleryLayout(block.layout).items === block.items.length ? [] : [index],
  )
}

/**
 * The repeating bulk-drop rhythm (§4.6): full, half, wide-left, full, thirds,
 * wide-right, then repeats. Leftover items fall into the largest block that
 * fits them — a single becomes `full`, a pair `half`.
 */
export const BULK_RHYTHM: readonly GalleryLayout[] = [
  'full',
  'half',
  'wide-left',
  'full',
  'thirds',
  'wide-right',
]

/** One layout per produced block, covering exactly `count` items in order. */
export function autoArrangeLayouts(count: number): GalleryLayout[] {
  const layouts: GalleryLayout[] = []
  let remaining = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0
  let step = 0

  while (remaining > 0) {
    const wanted = BULK_RHYTHM[step % BULK_RHYTHM.length]
    const capacity = galleryLayout(wanted).items
    const take = Math.min(capacity, remaining)
    layouts.push(take === capacity ? wanted : take === 1 ? 'full' : 'half')
    remaining -= take
    step += 1
  }
  return layouts
}

// --- Story panels (§1.3, §2.1) ------------------------------------------------

export type StorySection = {
  /** Stable id for add/remove/reorder in the editor (§2.1). */
  id: string
  /** "The Context", "The Solution", or anything the editor writes. */
  heading: string
  /** Sanitised HTML — the same grammar `introHtml` already stores (§1.3). */
  body: string
}

// --- Service assignment (§2.0–§2.1, §4.2) -------------------------------------

export type ProjectServices = {
  /** The one service that decides this project's place on that Services page. */
  primary?: ServiceSlug
  /** The catalog services the project was delivered under (1–4 to publish). */
  selected: ServiceSlug[]
  /** Catalog slug → chosen sub-services; each name must be in the catalog. */
  subServices: Record<string, string[]>
}

/** One `project_category_map` row, as the read paths produce it. */
export type ServiceAssignment = {
  slug: string
  /** Category label — the pill wording for a legacy project (§2.3). */
  label?: string
  /** The row flagged `is_primary = 1` (0 on every pre-backfill row). */
  isPrimary?: boolean
  /** `sub_services_json` contents (passed through unfiltered, see below). */
  subServices?: string[]
}

/**
 * Build `ProjectServices` from a project's join-table rows.
 *
 * Primary: the flagged row; until the backfill or an editor save has set one
 * (every pre-0007 row starts at 0) the first service in category position
 * order wins — how service pages have ordered work until now.
 *
 * Slugs outside the catalog (the seeded `video` category has no service page)
 * drop out of `selected` — they never matched a Services page anyway — while
 * their labels keep rendering as pills, so nothing an owner tagged vanishes.
 * Sub-service names pass through unfiltered: the read side must not lose
 * stored data just because the catalog later changed; writes re-check them.
 */
export function projectServices(assignments: readonly ServiceAssignment[]): ProjectServices {
  const selected = assignments.map((assignment) => assignment.slug).filter(isServiceSlug)

  const flagged = assignments.find(
    (assignment) => assignment.isPrimary && isServiceSlug(assignment.slug),
  )
  const primary = flagged && isServiceSlug(flagged.slug) ? flagged.slug : selected[0]

  const subServices: Record<string, string[]> = {}
  for (const assignment of assignments) {
    if (!isServiceSlug(assignment.slug)) continue
    const names = (assignment.subServices ?? []).map((name) => name.trim()).filter(Boolean)
    if (names.length > 0) subServices[assignment.slug] = names
  }

  return { ...(primary ? { primary } : {}), selected, subServices }
}

/**
 * The pill row under the last story panel (§1.3): the chosen sub-services in
 * catalog order — so pills never shuffle between reads — then the free-text
 * tags. A legacy project has no sub-services, so its old service labels (what
 * its pills showed before this format) arrive as `customTags`.
 */
export function tagPills(
  services: ProjectServices | undefined,
  customTags: readonly string[],
): string[] {
  const pills: string[] = []
  const push = (name: string) => {
    const trimmed = name.trim()
    if (trimmed.length > 0 && !pills.includes(trimmed)) pills.push(trimmed)
  }

  for (const service of SERVICE_CATALOG) {
    for (const name of services?.subServices[service.slug] ?? []) push(name)
  }
  for (const tag of customTags) push(tag)
  return pills
}

// --- Legacy adapter (§2.3) ----------------------------------------------------

/**
 * Deterministic ids for whatever the adapter derives, so one v1 row normalises
 * to exactly the same blocks on every read (and the editor's drag state
 * survives a reload). Ids only need to be unique within a project.
 */
function derivedId(kind: 'section' | 'block', index: number): string {
  return `legacy-${kind}-${index}`
}

/**
 * v1 → story panels: the highlighted intro becomes "The Context"; the feature
 * block becomes the second panel, keeping the owner's own heading when there
 * is one — copy an owner already wrote wins over the template's wording.
 */
export function legacySections(fields: {
  introHtml?: string | null
  featureHeading?: string | null
  featureText?: string | null
}): StorySection[] {
  const sections: StorySection[] = []
  const intro = (fields.introHtml ?? '').trim()
  const heading = (fields.featureHeading ?? '').trim()
  const body = (fields.featureText ?? '').trim()

  if (intro.length > 0) {
    sections.push({
      id: derivedId('section', sections.length),
      heading: 'The Context',
      body: intro,
    })
  }
  if (heading.length > 0 || body.length > 0) {
    sections.push({
      id: derivedId('section', sections.length),
      heading: heading.length > 0 ? heading : 'The Solution',
      body,
    })
  }
  return sections
}

/**
 * v1 → gallery blocks: the feature image becomes one `full` block, then the
 * old ordered gallery pairs up into `half` blocks — the grouping §2.3 asks
 * for (a leftover single gets its own `full`; ratios natural / 4:5).
 */
export function legacyGalleryBlocks(fields: {
  featureImage?: GalleryItem | null
  gallery?: readonly GalleryItem[]
}): GalleryBlock[] {
  const blocks: GalleryBlock[] = []

  if (fields.featureImage?.mediaId) {
    blocks.push({
      id: derivedId('block', blocks.length),
      layout: 'full',
      ratio: 'natural',
      items: [fields.featureImage],
    })
  }

  const rest = (fields.gallery ?? []).filter((item) => item?.mediaId)
  for (let index = 0; index < rest.length; index += 2) {
    const pair = rest.slice(index, index + 2)
    blocks.push({
      id: derivedId('block', blocks.length),
      layout: pair.length === 2 ? 'half' : 'full',
      ratio: pair.length === 2 ? '4:5' : 'natural',
      items: [...pair],
    })
  }
  return blocks
}

/** The `year` column, else the created-at year (§2.3); null when unknown. */
export function projectYear(row: {
  year?: number | null
  created_at?: string | null
}): number | null {
  if (typeof row.year === 'number' && Number.isFinite(row.year)) return row.year
  const match = /^(\d{4})-/.exec(row.created_at ?? '')
  return match ? Number(match[1]) : null
}

// --- normalizeProject (§2.3) --------------------------------------------------

/** The raw column bag both APIs hand the adapter (snake_case, D1-shaped). */
export type ProjectContentRow = {
  layout_version?: number | null
  industry?: string | null
  year?: number | null
  custom_tags_json?: string | null
  sections_json?: string | null
  gallery_blocks_json?: string | null
  intro_html?: string | null
  feature_heading?: string | null
  feature_text?: string | null
  /** JSON `ImageRef` text, as the columns store it. */
  feature_image?: string | null
  gallery?: string | null
  created_at?: string | null
}

export type NormalizedProjectContent = {
  /** 1 = built from the legacy columns, 2 = read from the JSON columns. */
  layoutVersion: 1 | 2
  /** Empty string hides the story-panel label (§1.3: "hide when empty"). */
  industry: string
  year: number | null
  services: ProjectServices
  customTags: string[]
  sections: StorySection[]
  galleryBlocks: GalleryBlock[]
}

/**
 * THE adapter (§2.3): one pure function from a stored row to the v2 content
 * shape, used by every read path — the site's public API (so the browser only
 * ever sees v2), the CMS editor payload, and draft preview (which is the same
 * public endpoint behind a token).
 *
 * Rules: never throw (bad JSON degrades to "empty", §2.3 "missing values
 * never crash the page"), never invent content, and a v1 row's old columns
 * stay read-only inputs — saving it in the new editor is what persists the
 * derived shape and flips `layout_version` to 2.
 */
export function normalizeProjectContent(
  row: ProjectContentRow,
  assignments: readonly ServiceAssignment[] = [],
): NormalizedProjectContent {
  const services = projectServices(assignments)
  const industry = (row.industry ?? '').trim()
  const year = projectYear(row)

  if (row.layout_version === 2) {
    return {
      layoutVersion: 2,
      industry,
      year,
      services,
      customTags: readStringList(row.custom_tags_json),
      sections: readSections(row.sections_json),
      galleryBlocks: readGalleryBlocks(row.gallery_blocks_json),
    }
  }

  return {
    layoutVersion: 1,
    industry,
    year,
    services,
    // v1 pills: the old free-text tags are the service labels the legacy
    // import already mapped onto categories (§2.3).
    customTags: assignments
      .map((assignment) => (assignment.label ?? serviceName(assignment.slug)).trim())
      .filter((label, index, all) => label.length > 0 && all.indexOf(label) === index),
    sections: legacySections({
      introHtml: row.intro_html,
      featureHeading: row.feature_heading,
      featureText: row.feature_text,
    }),
    galleryBlocks: legacyGalleryBlocks({
      featureImage: readRefColumn(row.feature_image),
      gallery: readRefs(row.gallery),
    }),
  }
}

// --- Tolerant readers (private) -----------------------------------------------

function readJson(value: string | null | undefined): unknown {
  if (!value) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readStringList(value: string | null | undefined): string[] {
  const parsed = readJson(value)
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0,
  )
}

function percent(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return Math.min(100, Math.max(0, Math.round(value)))
}

function readRef(value: unknown): GalleryItem | null {
  if (!isRecord(value) || typeof value.mediaId !== 'string' || value.mediaId.length === 0) {
    return null
  }
  const focalX = percent(value.focalX)
  const focalY = percent(value.focalY)
  return {
    mediaId: value.mediaId,
    ...(typeof value.alt === 'string' && value.alt.length > 0 ? { alt: value.alt } : {}),
    ...(focalX !== undefined ? { focalX } : {}),
    ...(focalY !== undefined ? { focalY } : {}),
  }
}

function readRefs(value: string | null | undefined): GalleryItem[] {
  const parsed = readJson(value)
  if (!Array.isArray(parsed)) return []
  return parsed.map(readRef).filter((item): item is GalleryItem => item !== null)
}

/** One `ImageRef` column (`feature_image`): JSON text in, reference out. */
function readRefColumn(value: string | null | undefined): GalleryItem | null {
  return readRef(readJson(value))
}

function readSections(value: string | null | undefined): StorySection[] {
  const parsed = readJson(value)
  if (!Array.isArray(parsed)) return []
  return parsed
    .filter(isRecord)
    .slice(0, LAYOUT_LIMITS.sections)
    .map((section, index) => ({
      id:
        typeof section.id === 'string' && section.id.length > 0
          ? section.id
          : derivedId('section', index),
      heading: typeof section.heading === 'string' ? section.heading : '',
      body: typeof section.body === 'string' ? section.body : '',
    }))
}

function readGalleryBlocks(value: string | null | undefined): GalleryBlock[] {
  const parsed = readJson(value)
  if (!Array.isArray(parsed)) return []

  return parsed
    .filter(isRecord)
    .slice(0, LAYOUT_LIMITS.galleryBlocks)
    .map((block, index): GalleryBlock => {
      const layout = (GALLERY_LAYOUT_IDS as readonly string[]).includes(String(block.layout))
        ? (block.layout as GalleryLayout)
        : 'full'
      const ratio = (GALLERY_RATIO_IDS as readonly string[]).includes(String(block.ratio))
        ? (block.ratio as GalleryRatio)
        : 'natural'
      const items = Array.isArray(block.items)
        ? block.items
            .map(readRef)
            .filter((item): item is GalleryItem => item !== null)
            .slice(0, LAYOUT_LIMITS.itemsPerBlock)
        : []
      return {
        id:
          typeof block.id === 'string' && block.id.length > 0
            ? block.id
            : derivedId('block', index),
        layout,
        ratio,
        items,
      }
    })
    .filter((block) => block.items.length > 0)
}