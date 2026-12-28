import {
  audit,
  bumpContentVersion,
  error,
  json,
  newId,
  requireRole,
  type Env,
  type PagesFunction,
} from '@marino/api-kit'
import { actorOf, currentUser } from '../../_lib/db'
import { run } from '../../_lib/http'
import { mediaMapFor } from '../../_lib/media'
import {
  loadProjectRow,
  loadProjectView,
  mediaUsageStatements,
  projectImageRefs,
  rowToInput,
  uniqueSlug,
  serviceAssignmentsByProject,
} from '../../_lib/projects'

/*
 * POST /api/admin/projects/:id/duplicate
 *
 * A copy is an independent draft: new id, fresh unique slug, " (copy)" title,
 * its own category map and its own media_usage rows. The original is untouched.
 */

export const onRequestPost: PagesFunction<Env> = (context) =>
  run(async () => {
    const user = currentUser(context)
    const roleError = requireRole(user, 'editor')
    if (roleError) return roleError

    const id = String(context.params.id ?? '')
    const row = await loadProjectRow(context.env, id)
    if (!row) return error('not_found', 'No such project')

    const newProjectId = newId()
    const slug = await uniqueSlug(context.env, `${row.slug}-copy`)
    const maxRow = await context.env.DB.prepare(
      'SELECT COALESCE(MAX(position), -1) AS max_position FROM projects',
    ).first<{ max_position: number }>()

    await context.env.DB.prepare(
      `INSERT INTO projects
         (id, slug, title, client_name, industry, year, status, is_featured, position,
          published_at,
          card_image, hero_type, hero_image, hero_image_mobile, hero_video_url,
          hero_lead, hero_body, intro_html, feature_heading, feature_text, feature_image,
          sections_json, gallery, gallery_blocks_json, blocks_json, page_styles_json, custom_tags_json,
          testimonial_quote, testimonial_author, testimonial_company,
          related_mode, related_ids, seo_title, seo_description, og_image,
          layout_version, created_at, updated_at)
       SELECT ?, ?, ?, client_name, industry, year, 'draft', 0, ?, NULL,
              card_image, hero_type, hero_image, hero_image_mobile, hero_video_url,
              hero_lead, hero_body, intro_html, feature_heading, feature_text, feature_image,
              sections_json, gallery, gallery_blocks_json, blocks_json, page_styles_json, custom_tags_json,
              testimonial_quote, testimonial_author, testimonial_company,
              related_mode, related_ids, seo_title, seo_description, og_image,
              layout_version, datetime('now'), datetime('now')
         FROM projects WHERE id = ?`,
    )
      .bind(newProjectId, slug, `${row.title} (copy)`, (maxRow?.max_position ?? -1) + 1, id)
      .run()

    const assignments = (await serviceAssignmentsByProject(context.env, [id])).get(id) ?? []
    const input = rowToInput(row, assignments)

    const statements = [
      // Copy the tag rows wholesale — including the primary flag and the
      // chosen sub-services, so the copy sits on the same Services pages.
      context.env.DB.prepare(
        `INSERT OR IGNORE INTO project_category_map
           (project_id, category_id, is_primary, sub_services_json)
         SELECT ?, category_id, is_primary, sub_services_json
           FROM project_category_map WHERE project_id = ?`,
      ).bind(newProjectId, id),
      ...mediaUsageStatements(context.env, newProjectId, projectImageRefs(input)),
    ]
    await context.env.DB.batch(statements)

    await bumpContentVersion(context.env)
    await audit(
      context.env,
      actorOf(user),
      'create',
      'project',
      newProjectId,
      `Duplicated '${row.slug}' as '${slug}'`,
    )

    const view = await loadProjectView(context.env, newProjectId)
    if (!view) return error('server_error', 'The copy could not be read back')
    return json({ item: view, media: await mediaMapFor(context.env, view) }, { status: 201 })
  })
