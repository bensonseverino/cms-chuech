/*
 * Seed ONE published bagel-bar v2 case study (spec §6) so the new format can
 * be QA'd end-to-end: story panels, gallery blocks, sub-service pills and a
 * primary service. Existing v1 projects are left untouched — the legacy
 * adapter still renders them, so both paths can be verified side by side.
 *
 *   node scripts/seed-bagel-bar.mjs            # local D1
 *   node scripts/seed-bagel-bar.mjs --remote   # production D1
 *
 * Media IDs are looked up from the DB by filename (the seed uploads those
 * files), so the script works on both a fresh local DB and production without
 * hardcoding IDs. Re-running is idempotent: the project, its category-map rows
 * and media_usage rows are replaced.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const remote = process.argv.includes('--remote')
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const configPath = join(root, 'admin', 'wrangler.toml')
const persistTo = join(root, '.wrangler', 'state')
const temp = mkdtempSync(join(tmpdir(), 'bagel-seed-'))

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

function execute(sql, extra = []) {
  const path = join(temp, `q${Math.random().toString(36).slice(2)}.sql`)
  writeFileSync(path, sql)
  const args = [
    'd1', 'execute', 'DB',
    remote ? '--remote' : '--local',
    '--config', configPath,
    '--file', path,
    '--json',
    '--yes',
    ...extra,
  ]
  if (!remote) args.push('--persist-to', persistTo)
  const out = wrangler(args)
  rmSync(path, { force: true })
  try {
    // wrangler --json returns [{ results: [...], success, meta }].
    const parsed = JSON.parse(out.slice(out.indexOf('[')))
    return parsed[0]?.results ?? []
  } catch {
    return []
  }
}

// Look up media by filename (seed uploads use these slot names).
const rows = execute(
  `SELECT id, filename, alt FROM media WHERE deleted_at IS NULL AND filename IN
     ('eventotron-hero','eventotron-feature','eventotron-gallery','wr-partners-card');`,
)
const byFilename = {}
for (const row of rows) (byFilename[row.filename] ??= []).push(row)
const hero = byFilename['eventotron-hero']?.[0]
const gallery = byFilename['eventotron-gallery'] ?? []
if (!hero || gallery.length < 3) {
  throw new Error('Seed media missing — run `node scripts/seed-projects.mjs` first')
}

// ImageRef columns (card_image, hero_image) store JSON text; gallery block
// items live INSIDE the gallery_blocks_json object, so they must be objects.
const refObject = (row, alt) => ({ mediaId: row.id, alt: alt ?? row.alt, focalX: 50, focalY: 50 })
const ref = (row, alt) => JSON.stringify(refObject(row, alt))

// A repeating rhythm with real media: one full, one half, one wide-left.
const blocks = [
  { id: 'seed-block-0', layout: 'full', ratio: 'natural', items: [refObject(hero, 'A bold new brand and website for the platform')] },
  { id: 'seed-block-1', layout: 'half', ratio: '4:5', items: [refObject(gallery[0]), refObject(gallery[1])] },
  { id: 'seed-block-2', layout: 'wide-left', ratio: '16:9', items: [refObject(gallery[2]), refObject(gallery[3] ?? gallery[0])] },
]
const sections = [
  { id: 'seed-section-0', heading: 'The Context', body: '<p>A platform built for the people who make live events happen, brought to life with a <mark data-highlight>bold new identity</mark> and a website that works as hard as they do.</p>' },
  { id: 'seed-section-1', heading: 'The Solution', body: '<p>We carried the idea through a confident typographic style and a clear, energetic visual language — then built a fast, accessible site around it.</p>' },
]

const q = (value) => (value === null ? 'NULL' : `'${String(value).replaceAll("'", "''")}'`)
const slug = 'everything-yarn'
const projectId = 'prj_bagel_bar_sample'

const statements = [
  'PRAGMA foreign_keys = ON;',
  `DELETE FROM media_usage WHERE entity = 'project' AND entity_id IN (SELECT id FROM projects WHERE slug = ${q(slug)});`,
  `DELETE FROM project_category_map WHERE project_id IN (SELECT id FROM projects WHERE slug = ${q(slug)});`,
  `DELETE FROM projects WHERE slug = ${q(slug)};`,
  `INSERT INTO projects (
     id, slug, title, client_name, status, is_featured, position,
     industry, year, custom_tags_json, sections_json, gallery_blocks_json, layout_version,
     card_image, hero_type, hero_image, hero_image_mobile, hero_video_url,
     hero_lead, hero_body, intro_html, feature_heading, feature_text, feature_image,
     gallery, testimonial_quote, testimonial_author, testimonial_company,
     related_mode, related_ids, seo_title, seo_description, og_image,
     published_at, created_at, updated_at
   ) VALUES (
     ${q(projectId)}, ${q(slug)}, ${q('Everything Yarn')}, ${q('Everything Yarn')},
     'published', 0, 15,
     ${q('Food & Beverage')}, 2026, ${q(JSON.stringify(['Handmade','Yarn','E-commerce']))},
     ${q(JSON.stringify(sections))}, ${q(JSON.stringify(blocks))}, 2,
     ${q(ref(hero))}, 'image', ${q(ref(hero))}, NULL, NULL,
     ${q('A vibrant new home for a much-loved yarn shop.')},
     ${q('From colour palettes to checkout, every detail was made to feel as warm and welcoming as the shop itself.')},
     NULL, NULL, NULL, NULL,
     '[]', ${q('A joy to work with — they understood our brand from the first conversation.')},
     ${q('Shop owner')}, ${q('Everything Yarn')},
     'auto', '[]', ${q('Everything Yarn | Chuech Studio')},
     ${q('A vibrant new home for a much-loved yarn shop.')}, NULL,
     datetime('now'), datetime('now'), datetime('now')
   );`,
  // Primary service = web-design (with sub-services); branding is also selected.
  `INSERT INTO project_category_map (project_id, category_id, is_primary, sub_services_json)
     SELECT id, (SELECT id FROM project_categories WHERE slug = 'web-design'), 1,
            ${q(JSON.stringify(['UX & UI Design','Website Development']))}
       FROM projects WHERE slug = ${q(slug)};`,
  `INSERT INTO project_category_map (project_id, category_id, is_primary, sub_services_json)
     SELECT id, (SELECT id FROM project_categories WHERE slug = 'branding'), 0, '[]'
       FROM projects WHERE slug = ${q(slug)};`,
  `INSERT INTO media_usage (media_id, entity, entity_id)
     SELECT ${q(hero.id)}, 'project', id FROM projects WHERE slug = ${q(slug)};`,
  `UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'content_version';`,
]

const sqlPath = join(temp, 'seed.sql')
writeFileSync(sqlPath, `${statements.join('\n\n')}\n`)
const execArgs = [
  'd1', 'execute', 'DB', remote ? '--remote' : '--local',
  '--config', configPath, '--file', sqlPath, '--yes',
]
if (!remote) execArgs.push('--persist-to', persistTo)
console.log(wrangler(execArgs).trim())
rmSync(temp, { recursive: true, force: true })
console.log(`Seeded v2 project /work/${slug} (primary: web-design, ${blocks.length} gallery blocks, ${sections.length} story panels).`)
