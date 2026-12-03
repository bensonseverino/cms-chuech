import {
  audit,
  bumpContentVersion,
  json,
  requireRole,
  type Env,
  type PagesFunction,
} from '@marino/api-kit'
import { isServiceSlug } from '@marino/content-schema'
import { actorOf, currentUser } from '../_lib/db'
import { run } from '../_lib/http'

/*
 * POST /api/admin/projects/backfill-services
 *
 * Every project written before the bagel-bar format has `is_primary = 0` on
 * all its `project_category_map` rows (the column is new in 0007). The read
 * side already papers over that — `projectServices` falls back to the first
 * service in category position order — so nothing is broken, but the stored
 * data never says which service a project actually leads with.
 *
 * This gives that flag to the same row the fallback would pick: the first
 * catalog service in position order. Idempotent (a project that already has a
 * primary row is left alone), and deliberately touches nothing else — no
 * content, no `layout_version`, no publish state. Projects tagged only with
 * off-catalog categories, or not tagged at all, come back in `needsReview`
 * for an editor to decide by hand.
 */

type MapRow = {
  map_id: string
  project_id: string
  is_primary: number
  slug: string
}

export const onRequestPost: PagesFunction<Env> = (context) =>
  run(async () => {
    const user = currentUser(context)
    const roleError = requireRole(user, 'editor')
    if (roleError) return roleError

    const [projects, assignments] = await Promise.all([
      context.env.DB.prepare('SELECT id, slug FROM projects ORDER BY position ASC, slug ASC').all<{
        id: string
        slug: string
      }>(),
      context.env.DB.prepare(
        `SELECT m.id AS map_id, m.project_id, m.is_primary, c.slug
           FROM project_category_map m
           JOIN project_categories c ON c.id = m.category_id
          ORDER BY m.project_id ASC, c.position ASC, c.label ASC`,
      ).all<MapRow>(),
    ])

    const projectSlug = new Map(
      (projects.results ?? []).map((project) => [project.id, project.slug]),
    )

    // Grouped in position order, exactly how `projectServices` reads them.
    const byProject = new Map<string, MapRow[]>()
    for (const row of assignments.results ?? []) {
      const list = byProject.get(row.project_id) ?? []
      list.push(row)
      byProject.set(row.project_id, list)
    }

    const tagged: { slug: string; service: string }[] = []
    const needsReview: { slug: string; tags: string[] }[] = []
    const statements = []

    for (const [id, rows] of byProject) {
      const slug = projectSlug.get(id) ?? id

      if (rows.some((row) => row.is_primary === 1)) continue

      // First catalog service in position order — the read-side fallback.
      const first = rows.find((row) => isServiceSlug(row.slug))
      if (!first) {
        needsReview.push({ slug, tags: rows.map((row) => row.slug) })
        continue
      }

      statements.push(
        context.env.DB.prepare(
          'UPDATE project_category_map SET is_primary = 1 WHERE id = ? AND is_primary = 0',
        ).bind(first.map_id),
      )
      tagged.push({ slug, service: first.slug })
    }

    // A project with no tags at all never reaches the loop above; it still
    // needs a human.
    for (const project of projects.results ?? []) {
      if (!byProject.has(project.id)) needsReview.push({ slug: project.slug, tags: [] })
    }

    if (statements.length > 0) {
      await context.env.DB.batch(statements)
      await bumpContentVersion(context.env)
      await audit(
        context.env,
        actorOf(user),
        'update',
        'project',
        null,
        `Backfilled a primary service on ${tagged.length} project(s)`,
      )
    }

    return json({ tagged, needsReview })
  })
