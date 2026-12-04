/*
 * Publish enough case studies for the home "Our latest work" panel: 4 cards
 * on md+ (two per column) and 2 on mobile. Featured/uploaded projects lead;
 * any remaining slots are filled with the other published works.
 *
 * This script only creates PUBLISHED projects from media already uploaded in
 * the CMS — no fabricated placeholder images and no drafts. It is idempotent:
 * a slug that already exists is left alone.
 *
 *   node scripts/publish-latest-work.mjs            # local D1
 *   node scripts/publish-latest-work.mjs --remote   # production D1
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const remote = process.argv.includes('--remote')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const configPath = join(root, 'admin', 'wrangler.toml')
const persistTo = join(root, '.wrangler', 'state')
const temp = mkdtempSync(join(tmpdir(), 'latest-work-'))
const TARGET = 4

function wrangler(args) {
  const bin = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (result.status !== 0) {
    throw new Error(`wrangler ${args.join(' ')} failed\n${result.stdout ?? ''}\n${result.stderr ?? ''}`)
  }
  return result.stdout
}

function query(sql) {
  // `--command` returns the actual rows on BOTH local and remote. `--file`
  // works locally but remote returns only a query-summary row in `results`.
  const args = ['d1', 'execute', 'DB', remote ? '--remote' : '--local',
    '--config', configPath, '--command', sql, '--json', '--yes']
  if (!remote) args.push('--persist-to', persistTo)
  const out = wrangler(args)
  try {
    return JSON.parse(out.slice(out.indexOf('[')))[0]?.results ?? []
  } catch {
    return []
  }
}

const q = (value) => (value === null || value === undefined ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`)

const existing = query('SELECT slug, id FROM projects ORDER BY position, slug')
const media = query(
  `SELECT id, alt FROM media WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 40`,
)
if (media.length === 0) throw new Error('No uploaded media found — publish images in the CMS first')

// Media already used as a card/hero image by any project.
const usedMedia = new Set(
  query('SELECT card_image, hero_image FROM projects')
    .flatMap((row) => [row.card_image, row.hero_image])
    .filter(Boolean)
    .map((json) => {
      try { return JSON.parse(json).mediaId } catch { return null }
    })
    .filter(Boolean),
)
const freeMedia = media.filter((row) => !usedMedia.has(row.id))
if (freeMedia.length === 0) throw new Error('No unused uploaded media available for new projects')

// Real studio clients, in the order they should appear on the home panel.
const candidates = [
  {
    slug: 'afreak', title: 'AFREAK', client: 'AFREAK', service: 'branding',
    lead: 'A distinctive identity for a brand that refuses to blend in.',
    body: 'We built a confident visual language and a fast, focused website that puts the work front and centre.',
    tags: ['Branding', 'Web Design'],
  },
  {
    slug: 'mambo-beard', title: 'Mambo Beard', client: 'Mambo Beard', service: 'web-design',
    lead: 'A sharper online home for a fast-growing grooming brand.',
    body: 'From product storytelling to a frictionless checkout, every detail was designed to convert.',
    tags: ['Web Design', 'SEO'],
  },
  {
    slug: 'tibago', title: 'tibaGo', client: 'tibaGo', service: 'web-design',
    lead: 'Making access to care simpler, one clear journey at a time.',
    body: 'A calm, accessible interface and a content structure that helps people find what they need quickly.',
    tags: ['Web Design', 'UX & UI Design'],
  },
  {
    slug: 'caritas-nairobi', title: 'Caritas Nairobi', client: 'Caritas Nairobi', service: 'seo',
    lead: 'Helping a trusted institution reach the people who need it most.',
    body: 'Clear information architecture and considered search work make the organisation easier to find and understand.',
    tags: ['SEO', 'Content Strategy'],
  },
]

const missing = Math.max(0, TARGET - existing.length)
const toCreate = candidates.filter((c) => !existing.some((p) => p.slug === c.slug)).slice(0, missing)

if (toCreate.length === 0) {
  console.log(`Already ${existing.length} published project(s) — no new works needed.`)
  process.exit(0)
}

const statements = ['PRAGMA foreign_keys = ON;']
let position = Math.max(0, ...query('SELECT position FROM projects').map((r) => Number(r.position) || 0)) + 5

toCreate.forEach((project, index) => {
  const image = freeMedia[index % freeMedia.length]
  const ref = JSON.stringify({ mediaId: image.id, alt: image.alt || project.title, focalX: 50, focalY: 50 })
  const id = `prj_${project.slug.replaceAll('-', '_')}`
  const slug = project.slug
  const sections = JSON.stringify([{
    id: 'section-0', heading: 'The Context',
    body: `<p>${project.body}</p>`,
  }])
  const blocks = JSON.stringify([{
    id: 'block-0', layout: 'full', ratio: 'natural',
    items: [{ mediaId: image.id, alt: image.alt || project.title, focalX: 50, focalY: 50 }],
  }])

  statements.push(`INSERT INTO projects (
    id, slug, title, client_name, status, is_featured, position,
    industry, year, custom_tags_json, sections_json, gallery_blocks_json, layout_version,
    card_image, hero_type, hero_image, hero_image_mobile, hero_video_url,
    hero_lead, hero_body, intro_html, feature_heading, feature_text, feature_image,
    gallery, testimonial_quote, testimonial_author, testimonial_company,
    related_mode, related_ids, seo_title, seo_description, og_image,
    published_at, created_at, updated_at
  ) VALUES (
    ${q(id)}, ${q(slug)}, ${q(project.title)}, ${q(project.client)}, 'published', 0, ${position + index * 5},
    ${q('Professional Services')}, 2026, ${q(JSON.stringify(project.tags))}, ${q(sections)}, ${q(blocks)}, 2,
    ${q(ref)}, 'image', ${q(ref)}, NULL, NULL,
    ${q(project.lead)}, ${q(project.body)}, NULL, NULL, NULL, NULL,
    '[]', NULL, NULL, NULL, 'auto', '[]',
    ${q(`${project.title} | Chuech Studio`)}, ${q(project.lead)}, NULL,
    datetime('now'), datetime('now'), datetime('now')
  );`)

  statements.push(`INSERT INTO project_category_map (project_id, category_id, is_primary, sub_services_json)
    SELECT ${q(id)}, id, 1, '[]' FROM project_categories WHERE slug = ${q(project.service)};`)
  statements.push(`INSERT INTO media_usage (media_id, entity, entity_id)
    SELECT ${q(image.id)}, 'project', ${q(id)};`)
})

statements.push("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'content_version';")

const sqlPath = join(temp, 'publish.sql')
writeFileSync(sqlPath, `${statements.join('\n\n')}\n`)
const execArgs = ['d1', 'execute', 'DB', remote ? '--remote' : '--local',
  '--config', configPath, '--file', sqlPath, '--yes']
if (!remote) execArgs.push('--persist-to', persistTo)
console.log(wrangler(execArgs).trim())
rmSync(temp, { recursive: true, force: true })
console.log(`Published ${toCreate.length} new work(s). Total published target: ${TARGET}.`)
