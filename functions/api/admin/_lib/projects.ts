import {
  PROJECT_LIMITS,
  embedUrlError,
  normalizeProjectContent,
  projectPublishChecklist,
  projectPublishErrors,
  projectSchema,
  sanitizeBlockHtml,
  sanitizeIntroHtml,
  videoBlockUrlError,
  videoUrlError,
  type ImageRef,
  type PageStyles,
  type ProjectBlock,
  type ProjectInput,
  type PublishChecklistItem,
  type ServiceAssignment,
} from '@marino/content-schema'
import { collectImageRefs, type Env } from '@marino/api-kit'

/*
 * Admin data access for case studies.
 *
 * Projects are their own table (not entries): the page has eight sections, an
 * ordered gallery, services and related-project selection. This module is the
 * single place that knows the row shape, the JSON columns and the two side
 * tables that must stay in step with a save (`project_category_map` and
 * `media_usage`).
 *
 * Reading a row always goes through `normalizeProjectContent` — the one legacy
 * adapter — so the editor, the publish gate and the public site all see the
 * same v2 shape whether the row predates the bagel-bar format or not.
 */

// --- Rows --------------------------------------------------------------------

export const PROJECT_COLUMNS = [
  'id',
  'slug',
  'title',
  'client_name',
  'industry',
  'year',
  'status',
  'is_featured',
  'position',
  'published_at',
  'card_image',
  'hero_type',
  'hero_image',
  'hero_image_mobile',
  'hero_video_url',
  'hero_lead',
  'hero_body',
  'intro_html',
  'feature_heading',
  'feature_text',
  'feature_image',
  'sections_json',
  'gallery',
  'gallery_blocks_json',
  'blocks_json',
  'page_styles_json',
  'custom_tags_json',
  'review_id',
  'testimonial_quote',
  'testimonial_author',
  'testimonial_company',
  'related_mode',
  'related_ids',
  'seo_title',
  'seo_description',
  'og_image',
  'layout_version',
  'created_at',
  'updated_at',
].join(', ')

export type ProjectRow = {
  id: string
  slug: string
  title: string
  client_name: string | null
  industry: string | null
  year: number | null
  status: string
  is_featured: number
  position: number
  published_at: string | null
  card_image: string | null
  hero_type: string
  hero_image: string | null
  hero_image_mobile: string | null
  hero_video_url: string | null
  hero_lead: string | null
  hero_body: string | null
  intro_html: string | null
  feature_heading: string | null
  feature_text: string | null
  feature_image: string | null
  sections_json: string
  gallery: string
  gallery_blocks_json: string
  blocks_json: string
  page_styles_json: string
  custom_tags_json: string
  review_id: string | null
  testimonial_quote: string | null
  testimonial_author: string | null
  testimonial_company: string | null
  related_mode: string
  related_ids: string
  seo_title: string | null
  seo_description: string | null
  og_image: string | null
  layout_version: number
  created_at: string
  updated_at: string
}

export type CategoryRow = {
  id: string
  slug: string
  label: string
  position: number
  created_at: string
  updated_at: string
}

export type CategoryView = {
  id: string
  slug: string
  label: string
  position: number
  /** How many projects (any status) use it — blocks deletion. */
  projectCount?: number
}

export type ProjectView = Omit<ProjectInput, 'categories'> & {
  id: string
  status: string
  publishedAt: string | null
  categories: CategoryView[]
  /**
   * The stored format: 1 = built from the legacy columns, 2 = read from the
   * bagel-bar JSON columns. The editor uses it for the one-time "this project
   * uses the old layout" banner; nothing else needs it.
   */
  layoutVersion: 1 | 2
  checklist: PublishChecklistItem[]
  createdAt: string
  updatedAt: string
}

// --- JSON helpers ------------------------------------------------------------

export function parseObject(value: string | null | undefined): Record<string, unknown> | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value) as unknown
    return isPlainObject(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function parseArray(value: string | null | undefined): unknown[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Normalise a stored ImageRef: media id must survive, focal defaults to centre. */
export function parseImageRef(value: string | null | undefined): ImageRef | null {
  if (!value) return null
  let raw: unknown
  try {
    raw = JSON.parse(value) as unknown
  } catch {
    return null
  }
  if (!isPlainObject(raw) || typeof raw.mediaId !== 'string') return null

  return {
    mediaId: raw.mediaId,
    ...(typeof raw.alt === 'string' && raw.alt.length > 0 ? { alt: raw.alt } : {}),
    ...(typeof raw.focalX === 'number' ? { focalX: clampPercent(raw.focalX) } : {}),
    ...(typeof raw.focalY === 'number' ? { focalY: clampPercent(raw.focalY) } : {}),
  }
}

export function parseImageRefs(value: string | null | undefined): ImageRef[] {
  return parseArray(value)
    .map((item) => parseImageRef(JSON.stringify(item)))
    .filter((item): item is ImageRef => item !== null)
}

export function parseStringArray(value: string | null | undefined): string[] {
  return parseArray(value).filter((item): item is string => typeof item === 'string')
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** Stored JSON for an ImageRef column (null when the slot is empty). */
export function imageColumn(ref: ImageRef | undefined | null): string | null {
  if (!ref?.mediaId) return null
  return JSON.stringify({
    mediaId: ref.mediaId,
    ...(ref.alt ? { alt: ref.alt } : {}),
    focalX: ref.focalX ?? 50,
    focalY: ref.focalY ?? 50,
  })
}

function parseBlocks(value: string | null | undefined): ProjectBlock[] {
  if (!value) return []
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? (parsed as ProjectBlock[]) : []
  } catch {
    return []
  }
}

function parsePageStyles(value: string | null | undefined): PageStyles {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as PageStyles) : {}
  } catch {
    return {}
  }
}

// --- Row ↔ input -------------------------------------------------------------

/**
 * A stored row → the editor payload, via THE legacy adapter (§2.3).
 *
 * `assignments` are the project's `project_category_map` rows; they feed both
 * `categories` (every tag, kept verbatim so nothing an owner tagged is lost)
 * and `services` (the catalog view of the same rows). A v1 row arrives already
 * converted, so the editor opens it exactly as the public page will render it.
 */
export function rowToInput(
  row: ProjectRow,
  assignments: readonly ServiceAssignment[] = [],
): ProjectInput {
  const content = normalizeProjectContent(row, assignments)

  const input: ProjectInput = {
    title: row.title,
    slug: row.slug,
    categories: assignments.map((assignment) => assignment.slug),
    industry: content.industry,
    ...(content.year !== null ? { year: content.year } : {}),
    services: content.services,
    customTags: content.customTags,
    sections: content.sections,
    galleryBlocks: content.galleryBlocks,
    blocks: parseBlocks(row.blocks_json),
    pageStyles: parsePageStyles(row.page_styles_json),
    isFeatured: row.is_featured === 1,
    position: row.position,
    heroType: row.hero_type === 'video' ? 'video' : 'image',
    gallery: parseImageRefs(row.gallery),
    relatedMode: row.related_mode === 'manual' ? 'manual' : 'auto',
    relatedIds: parseStringArray(row.related_ids),
  }

  if (row.client_name) input.clientName = row.client_name
  const card = parseImageRef(row.card_image)
  if (card) input.cardImage = card
  const hero = parseImageRef(row.hero_image)
  if (hero) input.heroImage = hero
  const heroMobile = parseImageRef(row.hero_image_mobile)
  if (heroMobile) input.heroImageMobile = heroMobile
  if (row.hero_video_url) input.heroVideoUrl = row.hero_video_url
  if (row.hero_lead) input.heroLead = row.hero_lead
  if (row.hero_body) input.heroBody = row.hero_body
  if (row.intro_html) input.introHtml = row.intro_html
  if (row.feature_heading) input.featureHeading = row.feature_heading
  if (row.feature_text) input.featureText = row.feature_text
  const featureImage = parseImageRef(row.feature_image)
  if (featureImage) input.featureImage = featureImage
  if (row.testimonial_quote) input.testimonialQuote = row.testimonial_quote
  if (row.testimonial_author) input.testimonialAuthor = row.testimonial_author
  if (row.testimonial_company) input.testimonialCompany = row.testimonial_company
  input.reviewId = row.review_id
  if (row.seo_title) input.seoTitle = row.seo_title
  if (row.seo_description) input.seoDescription = row.seo_description
  const og = parseImageRef(row.og_image)
  if (og) input.ogImage = og

  return input
}

/**
 * Columns the new editor has no inputs for. `sections`/`galleryBlocks`
 * replaced them on read, but they are what a v1 row is still derived from, so
 * a save that does not mention them must leave them exactly as they were —
 * hard rule 1: nothing an owner already entered disappears.
 */
export function preserveLegacyColumns(input: ProjectInput, row: ProjectRow): ProjectInput {
  const merged: ProjectInput = { ...input }
  if (input.introHtml === undefined && row.intro_html) merged.introHtml = row.intro_html
  if (input.featureHeading === undefined && row.feature_heading) {
    merged.featureHeading = row.feature_heading
  }
  if (input.featureText === undefined && row.feature_text) merged.featureText = row.feature_text
  if (input.featureImage === undefined) {
    const featureImage = parseImageRef(row.feature_image)
    if (featureImage) merged.featureImage = featureImage
  }
  return merged
}

// --- Reads -------------------------------------------------------------------

export async function loadProjectRow(env: Env, id: string): Promise<ProjectRow | null> {
  return env.DB.prepare(`SELECT ${PROJECT_COLUMNS} FROM projects WHERE id = ?`)
    .bind(id)
    .first<ProjectRow>()
}

export async function listCategoryRows(env: Env): Promise<CategoryRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, slug, label, position, created_at, updated_at
       FROM project_categories ORDER BY position ASC, label ASC`,
  ).all<CategoryRow>()
  return results ?? []
}

/**
 * The `project_category_map` rows for many projects, in one query and in
 * category position order — the order the read-side primary fallback uses.
 */
export async function serviceAssignmentsByProject(
  env: Env,
  projectIds: readonly string[],
): Promise<Map<string, ServiceAssignment[]>> {
  const map = new Map<string, ServiceAssignment[]>()
  if (projectIds.length === 0) return map

  const placeholders = projectIds.map(() => '?').join(',')
  const { results } = await env.DB.prepare(
    `SELECT m.project_id, c.slug, c.label, m.is_primary, m.sub_services_json
       FROM project_category_map m
       JOIN project_categories c ON c.id = m.category_id
      WHERE m.project_id IN (${placeholders})
      ORDER BY c.position ASC, c.label ASC`,
  )
    .bind(...projectIds)
    .all<{
      project_id: string
      slug: string
      label: string
      is_primary: number
      sub_services_json: string
    }>()

  for (const row of results ?? []) {
    const list = map.get(row.project_id) ?? []
    list.push({
      slug: row.slug,
      label: row.label,
      isPrimary: row.is_primary === 1,
      subServices: parseStringArray(row.sub_services_json),
    })
    map.set(row.project_id, list)
  }
  return map
}

export async function listProjects(
  env: Env,
  filters: { q?: string; status?: string; category?: string } = {},
): Promise<ProjectView[]> {
  const conditions: string[] = []
  const bindings: unknown[] = []

  if (filters.status) {
    conditions.push('p.status = ?')
    bindings.push(filters.status)
  }
  if (filters.q) {
    conditions.push('(p.title LIKE ? OR p.slug LIKE ? OR p.client_name LIKE ?)')
    const like = `%${filters.q}%`
    bindings.push(like, like, like)
  }
  if (filters.category) {
    conditions.push(
      `EXISTS (SELECT 1 FROM project_category_map m
                 JOIN project_categories c ON c.id = m.category_id
                WHERE m.project_id = p.id AND c.slug = ?)`,
    )
    bindings.push(filters.category)
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  const columns = PROJECT_COLUMNS.split(', ')
    .map((column) => `p.${column}`)
    .join(', ')

  const { results } = await env.DB.prepare(
    `SELECT ${columns} FROM projects p
       ${where}
      ORDER BY p.position ASC, p.published_at DESC, p.title ASC`,
  )
    .bind(...bindings)
    .all<ProjectRow>()

  return projectViews(env, results ?? [])
}

export async function projectViews(
  env: Env,
  rows: readonly ProjectRow[],
): Promise<ProjectView[]> {
  if (rows.length === 0) return []

  const [categories, assignmentsByProject] = await Promise.all([
    listCategoryRows(env),
    serviceAssignmentsByProject(
      env,
      rows.map((row) => row.id),
    ),
  ])

  const bySlug = new Map(categories.map((category) => [category.slug, category]))

  return rows.map((row) => {
    const assignments = assignmentsByProject.get(row.id) ?? []
    const selected: CategoryView[] = []
    for (const assignment of assignments) {
      const category = bySlug.get(assignment.slug)
      if (category) {
        selected.push({
          id: category.id,
          slug: category.slug,
          label: category.label,
          position: category.position,
        })
      }
    }

    const input = rowToInput(row, assignments)
    return {
      ...input,
      id: row.id,
      status: row.status,
      publishedAt: row.published_at,
      categories: selected,
      layoutVersion: row.layout_version === 2 ? 2 : 1,
      checklist: projectPublishChecklist(input),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  })
}

export async function loadProjectView(env: Env, id: string): Promise<ProjectView | null> {
  const row = await loadProjectRow(env, id)
  if (!row) return null
  const views = await projectViews(env, [row])
  return views[0] ?? null
}

// --- Validation --------------------------------------------------------------

export type ValidationOutcome =
  | { ok: true; input: ProjectInput }
  | { ok: false; fields: { path: string; message: string }[] }

/**
 * Validate a draft-level payload, sanitise the HTML it stores and enforce the
 * video-host rule. Drafts stay permissive; publish requirements are separate.
 */
export function validateProjectPayload(raw: unknown, env: Env): ValidationOutcome {
  const parsed = projectSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      fields: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.') || 'form',
        message: issue.message,
      })),
    }
  }

  const input: ProjectInput = {
    ...parsed.data,
    ...(typeof parsed.data.introHtml === 'string'
      ? { introHtml: sanitizeIntroHtml(parsed.data.introHtml) }
      : {}),
    // Story bodies are HTML too, so they get the same allow-list (§1.3).
    ...(parsed.data.sections
      ? {
          sections: parsed.data.sections.map((section) => ({
            ...section,
            body: sanitizeIntroHtml(section.body),
          })),
        }
      : {}),
    // Text blocks carry restricted rich text — the same allow-list (§1.3).
    ...(parsed.data.blocks
      ? {
          blocks: parsed.data.blocks.map((block) =>
            block.type === 'text'
              ? { ...block, data: { ...block.data, html: sanitizeBlockHtml(block.data.html) } }
              : block,
          ) as ProjectBlock[],
        }
      : {}),
  }

  // Block URL rules are checked here (draft time) because the editor's media /
  // URL pickers can only produce valid values — a failure is a bug, not a draft.
  for (const [index, block] of (input.blocks ?? []).entries()) {
    if (block.type === 'embed') {
      const message = embedUrlError(block.data.url)
      if (message) return { ok: false, fields: [{ path: `blocks[${index}].data.url`, message }] }
    }
    if (block.type === 'video' && block.data.url) {
      const message = videoBlockUrlError(block.data.url, allowedVideoHosts(env))
      if (message) {
        return { ok: false, fields: [{ path: `blocks[${index}].data.url`, message }] }
      }
    }
  }

  // The picker refines the tag list, it never replaces it: anything selected
  // is tagged. So a client that sends only `services` still tags the project
  // instead of silently untagging it, and an off-catalog tag already in
  // `categories` (the seeded `video` row) survives alongside it.
  const selected = input.services?.selected ?? []
  if (selected.length > 0) {
    const seen = new Set(input.categories ?? [])
    const categories = [...(input.categories ?? [])]
    for (const slug of selected) {
      if (!seen.has(slug)) {
        categories.push(slug)
        seen.add(slug)
      }
    }
    input.categories = categories
  }

  if (input.heroType === 'video' && input.heroVideoUrl) {
    const message = videoUrlError(input.heroVideoUrl, allowedVideoHosts(env))
    if (message) return { ok: false, fields: [{ path: 'heroVideoUrl', message }] }
  }

  return { ok: true, input }
}

export function allowedVideoHosts(env: Env): string[] {
  return (env.ALLOWED_VIDEO_HOSTS ?? '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
}

/** The publish gate, including "the category/service must still exist". */
export function publishBlockers(
  input: ProjectInput,
  categories: readonly CategoryView[],
): { path: string; message: string }[] {
  const errors: { path: string; message: string }[] = projectPublishErrors(input).map((error) => ({
    path: error.path,
    message: error.message,
  }))

  const known = new Set(categories.map((category) => category.slug))

  const unknown = (input.categories ?? []).filter((slug) => !known.has(slug))
  if (unknown.length > 0) {
    errors.push({ path: 'categories', message: `Unknown category: ${unknown.join(', ')}` })
  }

  const unknownService = (input.services?.selected ?? []).filter((slug) => !known.has(slug))
  if (unknownService.length > 0) {
    errors.push({
      path: 'services.selected',
      message: `Unknown service: ${unknownService.join(', ')}`,
    })
  }

  return errors
}

/**
 * Checklist keys for the paths `publishBlockers` adds on top of the shared
 * gate, so a server-only rule still greys out the row it belongs to instead
 * of leaving a green tick next to a blocked publish.
 */
const BLOCKER_ITEM_KEYS: Record<string, string> = {
  categories: 'services',
  'services.selected': 'serviceCatalog',
  'services.subServices': 'subServices',
}

export function publishBlockerItems(input: ProjectInput, categories: readonly CategoryView[]) {
  const blockedKeys = new Set(
    publishBlockers(input, categories).flatMap((error) => {
      const key = BLOCKER_ITEM_KEYS[error.path] ?? error.path
      // `heroImage.alt` → `heroImageAlt`, `featureImage.alt` → `featureImageAlt`.
      return [key, key.replace(/\.alt$/, 'Alt')]
    }),
  )

  return projectPublishChecklist(input).map((item) => ({
    ...item,
    ok: item.ok && !blockedKeys.has(item.key),
  }))
}

// --- Writes ------------------------------------------------------------------

/** Resolve category slugs to rows; returns null when one is unknown. */
export async function categoryRowsForSlugs(
  env: Env,
  slugs: readonly string[],
): Promise<CategoryRow[] | null> {
  const unique = [...new Set(slugs)]
  if (unique.length === 0) return []

  const placeholders = unique.map(() => '?').join(',')
  const { results } = await env.DB.prepare(
    `SELECT id, slug, label, position, created_at, updated_at
       FROM project_categories WHERE slug IN (${placeholders})`,
  )
    .bind(...unique)
    .all<CategoryRow>()

  const rows = results ?? []
  if (rows.length !== unique.length) return null
  return rows
}

/** Every ImageRef inside the block stack, for `media_usage`. */
export function blockImageRefs(blocks: readonly ProjectBlock[] = []): ImageRef[] {
  const refs: ImageRef[] = []
  for (const block of blocks) {
    if (block.type === 'image') refs.push(block.data.image)
    else if (block.type === 'grid') refs.push(...block.data.images)
    else if (block.type === 'beforeAfter') refs.push(block.data.before, block.data.after)
    else if (block.type === 'video' && block.data.poster) refs.push(block.data.poster)
  }
  return refs.filter((ref): ref is ImageRef => Boolean(ref?.mediaId))
}

/** Every ImageRef in a project, for `media_usage`. */
export function projectImageRefs(input: ProjectInput): ImageRef[] {
  return collectImageRefs({
    cardImage: input.cardImage,
    heroImage: input.heroImage,
    heroImageMobile: input.heroImageMobile,
    featureImage: input.featureImage,
    gallery: input.gallery ?? [],
    galleryBlocks: input.galleryBlocks ?? [],
    ogImage: input.ogImage,
  }).concat(blockImageRefs(input.blocks ?? []))
}

/**
 * The `gallery` column for a save: the flat mirror of the blocks, so any
 * reader that predates the format (and the media-usage diff) still sees every
 * image. A payload with no blocks keeps the list it was given.
 */
export function mirroredGallery(input: ProjectInput): ImageRef[] | undefined {
  if (input.galleryBlocks === undefined) return input.gallery
  return input.galleryBlocks.flatMap((block) => block.items)
}

/**
 * The `project_category_map` rows a save writes: delete then insert, one row
 * per tag, carrying the primary flag and the chosen sub-services. Always a
 * full rebuild so untagging a service really removes it.
 */
export function categoryMapStatements(
  env: Env,
  projectId: string,
  categories: readonly CategoryRow[],
  // Typed off the schema rather than `ServiceSlug`: a stored slug can predate
  // the catalog (or the catalog can shrink), and the write must still record
  // what the editor was shown instead of refusing it.
  services: ProjectInput['services'],
) {
  const selected = new Set(services?.selected ?? [])
  const statements = [
    env.DB.prepare(`DELETE FROM project_category_map WHERE project_id = ?`).bind(projectId),
  ]

  for (const category of categories) {
    const isPrimary =
      services?.primary === category.slug && selected.has(category.slug) ? 1 : 0
    const subServices = services?.subServices?.[category.slug] ?? []
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO project_category_map
           (project_id, category_id, is_primary, sub_services_json)
         VALUES (?, ?, ?, ?)`,
      ).bind(projectId, category.id, isPrimary, JSON.stringify(subServices)),
    )
  }

  return statements
}

export function imageRefsColumn(refs: readonly ImageRef[] | undefined): string {
  return JSON.stringify(
    (refs ?? []).map((ref) => ({
      mediaId: ref.mediaId,
      ...(ref.alt ? { alt: ref.alt } : {}),
      focalX: ref.focalX ?? 50,
      focalY: ref.focalY ?? 50,
    })),
  )
}

export function mediaUsageStatements(env: Env, entityId: string, refs: readonly ImageRef[]) {
  const unique = [...new Set(refs.map((ref) => ref.mediaId).filter(Boolean))]
  const statements = [
    env.DB.prepare(`DELETE FROM media_usage WHERE entity = 'project' AND entity_id = ?`).bind(
      entityId,
    ),
  ]
  for (const mediaId of unique) {
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO media_usage (media_id, entity, entity_id)
         VALUES (?, 'project', ?)`,
      ).bind(mediaId, entityId),
    )
  }
  return statements
}

/**
 * The statements a save runs as one transaction: slug history, category map,
 * media usage and the project row itself.
 *
 * A save always writes `layout_version = 2`: the payload was normalised on
 * the way out of the row (via `rowToInput`), so what is stored is exactly
 * what was shown — that is the moment a legacy project becomes bagel-bar
 * format (§2.3).
 */
export function projectSaveStatements(
  env: Env,
  options: {
    id: string
    currentSlug: string
    input: ProjectInput
    categories: readonly CategoryRow[]
  },
) {
  const { id, input, categories } = options
  // An empty slug means "leave it alone", not "blank the URL".
  const slug = input.slug || options.currentSlug
  const statements = []

  if (options.currentSlug !== slug) {
    statements.push(
      env.DB.prepare(
        `INSERT OR IGNORE INTO project_slug_history (slug, project_id, created_at)
         VALUES (?, ?, datetime('now'))`,
      ).bind(options.currentSlug, id),
    )
    // A re-used slug must stop redirecting to this project.
    statements.push(env.DB.prepare('DELETE FROM project_slug_history WHERE slug = ?').bind(slug))
  }

  statements.push(...categoryMapStatements(env, id, categories, input.services))
  statements.push(...mediaUsageStatements(env, id, projectImageRefs(input)))

  statements.push(
    env.DB.prepare(
      `UPDATE projects SET
         slug = ?, title = ?, client_name = ?, industry = ?, year = ?,
         is_featured = ?,
         position = COALESCE(?, position),
         card_image = ?, hero_type = ?, hero_image = ?, hero_image_mobile = ?,
         hero_video_url = ?, hero_lead = ?, hero_body = ?, intro_html = ?,
         feature_heading = ?, feature_text = ?, feature_image = ?,
         sections_json = ?, gallery = ?, gallery_blocks_json = ?,
         blocks_json = ?, page_styles_json = ?,
         custom_tags_json = ?, layout_version = 2,
         review_id = ?, testimonial_quote = ?, testimonial_author = ?, testimonial_company = ?,
         related_mode = ?, related_ids = ?, seo_title = ?, seo_description = ?,
         og_image = ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).bind(
      slug,
      input.title ?? '',
      input.clientName ?? null,
      input.industry || null,
      typeof input.year === 'number' ? input.year : null,
      input.isFeatured ? 1 : 0,
      typeof input.position === 'number' ? input.position : null,
      imageColumn(input.cardImage),
      input.heroType === 'video' ? 'video' : 'image',
      imageColumn(input.heroImage),
      imageColumn(input.heroImageMobile),
      input.heroVideoUrl ?? null,
      input.heroLead ?? null,
      input.heroBody ?? null,
      input.introHtml ?? null,
      input.featureHeading ?? null,
      input.featureText ?? null,
      imageColumn(input.featureImage),
      JSON.stringify(input.sections ?? []),
      imageRefsColumn(mirroredGallery(input)),
      JSON.stringify(input.galleryBlocks ?? []),
      JSON.stringify(input.blocks ?? []),
      JSON.stringify(input.pageStyles ?? {}),
      JSON.stringify(input.customTags ?? []),
      input.reviewId ?? null,
      input.testimonialQuote ?? null,
      input.testimonialAuthor ?? null,
      input.testimonialCompany ?? null,
      input.relatedMode === 'manual' ? 'manual' : 'auto',
      JSON.stringify((input.relatedIds ?? []).slice(0, PROJECT_LIMITS.related)),
      input.seoTitle ?? null,
      input.seoDescription ?? null,
      imageColumn(input.ogImage),
      id,
    ),
  )

  return statements
}

/** A unique slug for a copy or a slug-less draft. */
export async function uniqueSlug(
  env: Env,
  desired: string,
  excludeId?: string,
): Promise<string> {
  const base = desired || 'project'
  let candidate = base
  let counter = 1

  // Bounded: at most 50 attempts, then a timestamp suffix.
  while (counter <= 50) {
    const row = await env.DB.prepare(
      `SELECT id FROM projects WHERE slug = ? ${excludeId ? 'AND id != ?' : ''}`,
    )
      .bind(...(excludeId ? [candidate, excludeId] : [candidate]))
      .first<{ id: string }>()

    if (!row) {
      const history = await env.DB.prepare(
        'SELECT slug FROM project_slug_history WHERE slug = ?',
      )
        .bind(candidate)
        .first<{ slug: string }>()
      if (!history) return candidate
    }

    counter += 1
    candidate = `${base}-${counter}`
  }

  return `${base}-${Date.now().toString(36)}`
}
