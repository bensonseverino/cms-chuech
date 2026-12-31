#!/usr/bin/env node
/*
 * One-off command to fill empty alt text on existing projects from the
 * project's own content (chuech-cms-upload-fix-spec.md §4.9).
 *
 *   node --experimental-strip-types scripts/fill-alt-text.mjs            # dry run (local)
 *   node --experimental-strip-types scripts/fill-alt-text.mjs --remote   # dry run (production)
 *   node --experimental-strip-types scripts/fill-alt-text.mjs --remote --apply
 *
 * Only empty alt values are filled; hand-written alt text is never changed.
 * Always run the dry run first. Back up the database before --apply.
 */
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { autoAltForProject } from '../packages/content-schema/src/project-alt.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')
const config = join(root, 'admin', 'wrangler.toml')
const remote = process.argv.includes('--remote')
const apply = process.argv.includes('--apply')

function d1(sql) {
  const args = [wrangler, 'd1', 'execute', 'DB', remote ? '--remote' : '--local', '--config', config]
  if (!remote) args.push('--persist-to', join(root, '.wrangler', 'state'))
  args.push('--json', '--command', sql)
  const out = execFileSync(process.execPath, args, { encoding: 'utf8', cwd: root })
  const parsed = JSON.parse(out)
  const first = Array.isArray(parsed) ? parsed[0] : parsed
  return first?.results ?? []
}

const projects = d1('SELECT id, slug, title, hero_lead, hero_body, intro_html, card_image, hero_image, hero_image_mobile, feature_image, gallery, gallery_blocks_json, og_image, blocks_json FROM projects')
let updates = 0
let slots = 0

function parseJson(value) {
  if (!value) return null
  try { return JSON.parse(value) } catch { return null }
}

for (const row of projects) {
  const source = {
    title: row.title,
    introHtml: row.intro_html,
    heroBody: row.hero_body,
    heroLead: row.hero_lead,
  }
  const set = new Set()
  for (const column of ['card_image', 'hero_image', 'hero_image_mobile', 'feature_image', 'og_image']) {
    const ref = parseJson(row[column])
    if (ref?.mediaId && !String(ref.alt ?? '').trim()) set.add(column)
  }
  for (const ref of parseJson(row.gallery) ?? []) {
    if (ref?.mediaId && !String(ref.alt ?? '').trim()) set.add('gallery')
  }
  for (const block of parseJson(row.gallery_blocks_json) ?? []) {
    for (const item of block?.items ?? []) {
      if (item?.mediaId && !String(item.alt ?? '').trim()) set.add('gallery_blocks_json')
    }
  }
  for (const block of parseJson(row.blocks_json) ?? []) {
    const refs = []
    if (block?.type === 'image') refs.push(block.data?.image)
    if (block?.type === 'grid') refs.push(...(block.data?.images ?? []))
    if (block?.type === 'beforeAfter') refs.push(block.data?.before, block.data?.after)
    if (block?.type === 'video') refs.push(block.data?.poster)
    for (const ref of refs) {
      if (ref?.mediaId && !String(ref.alt ?? '').trim()) set.add('blocks_json')
    }
  }
  if (set.size === 0) continue
  slots += set.size
  updates += 1
  const alt = autoAltForProject(source)
  console.log(`${row.slug}: ${set.size} empty slot(s) -> "${alt.slice(0, 90)}"`)
  if (apply) {
    // Fill only the empty alt values inside each JSON column, preserving
    // every other field and leaving hand-written alt text untouched.
    const changes = []
    for (const column of set) {
      const fill = (ref) => (ref?.mediaId && !String(ref.alt ?? '').trim()
        ? { ...ref, alt, altIsAuto: true }
        : ref)
      const value = row[column]
      if (!value) continue
      if (column === 'gallery') {
        const parsed = parseJson(value) ?? []
        changes.push(`${column} = '${JSON.stringify(parsed.map(fill)).replace(/'/g, "''")}'`)
      } else if (column === 'gallery_blocks_json' || column === 'blocks_json') {
        const parsed = parseJson(value) ?? []
        const mapped = parsed.map((block) => {
          if (!block?.data) return block
          const data = { ...block.data }
          if (data.image) data.image = fill(data.image)
          if (Array.isArray(data.images)) data.images = data.images.map(fill)
          if (data.before) data.before = fill(data.before)
          if (data.after) data.after = fill(data.after)
          if (data.poster) data.poster = fill(data.poster)
          if (Array.isArray(data.items)) data.items = data.items.map(fill)
          return { ...block, data }
        })
        changes.push(`${column} = '${JSON.stringify(mapped).replace(/'/g, "''")}'`)
      } else {
        changes.push(`${column} = '${JSON.stringify(fill(parseJson(value))).replace(/'/g, "''")}'`)
      }
    }
    if (changes.length > 0) {
      d1(`UPDATE projects SET ${changes.join(', ')} WHERE id = '${row.id.replace(/'/g, "''")}'`)
    }
  }
}

console.log(`\n${apply ? 'Applied' : 'Dry run'}: ${slots} empty alt slot(s) across ${updates} project(s) (${remote ? 'remote' : 'local'})`)
