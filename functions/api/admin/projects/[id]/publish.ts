import {
  audit,
  bumpContentVersion,
  error,
  json,
  requireRole,
  type Env,
  type PagesFunction,
} from '@marino/api-kit'
import { videoUrlError } from '@marino/content-schema'
import { actorOf, currentUser } from '../../_lib/db'
import { run } from '../../_lib/http'
import { mediaMapFor } from '../../_lib/media'
import {
  allowedVideoHosts,
  loadProjectRow,
  loadProjectView,
  projectViews,
  publishBlockers,
  rowToInput,
  serviceAssignmentsByProject,
} from '../../_lib/projects'

/*
 * POST /api/admin/projects/:id/publish
 *
 * The checklist the editor disabled its button with is evaluated here again,
 * from the stored row rather than the request body: a stale tab cannot publish
 * a project that has since lost its hero image or its only service.
 */

export const onRequestPost: PagesFunction<Env> = (context) =>
  run(async () => {
    const user = currentUser(context)
    const roleError = requireRole(user, 'editor')
    if (roleError) return roleError

    const id = String(context.params.id ?? '')
    const row = await loadProjectRow(context.env, id)
    if (!row) return error('not_found', 'No such project')

    const assignments = (await serviceAssignmentsByProject(context.env, [id])).get(id) ?? []
    const input = rowToInput(row, assignments)
    const [view] = await projectViews(context.env, [row])
    if (!view) return error('not_found', 'No such project')

    const blockers = publishBlockers(input, view.categories)
    if (view.heroType === 'video' && view.heroVideoUrl) {
      const message = videoUrlError(view.heroVideoUrl, allowedVideoHosts(context.env))
      if (message) blockers.push({ path: 'heroVideoUrl', message })
    }

    if (blockers.length > 0) {
      const errors: Record<string, string> = {}
      for (const blocker of blockers) {
        if (!errors[blocker.path]) errors[blocker.path] = blocker.message
      }
      return error('unprocessable', 'This project is not ready to publish yet', {
        fields: blockers,
        errors,
      })
    }

    // Publishing snapshots the block stack: later draft edits stay invisible
    // until the next Publish (chuech-project-editor-spec).
    await context.env.DB.prepare(
      `UPDATE projects SET status = 'published', published_at = datetime('now'),
         published_blocks_json = blocks_json,
         published_page_styles_json = page_styles_json,
         updated_at = datetime('now') WHERE id = ?`,
    )
      .bind(id)
      .run()

    await bumpContentVersion(context.env)
    await audit(
      context.env,
      actorOf(user),
      'publish',
      'project',
      id,
      `Published '${view.slug ?? view.id}'`,
    )

    const updated = await loadProjectView(context.env, id)
    return json({ item: updated, media: updated ? await mediaMapFor(context.env, updated) : {} })
  })
