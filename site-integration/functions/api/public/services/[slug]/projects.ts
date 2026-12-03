import { dataResponse, error, contentVersion, withEdgeCache } from '../../../_lib/types'
import { findByService, type ListResult } from '../../../_lib/projects'
import { isServiceSlug, type ServiceSlug } from '../../../_lib/service-catalog'
import type { Env, PagesContext } from '../../../_lib/types'

/*
 * GET /api/public/services/:slug/projects — published projects tagged with
 * this catalog service. Powers the `?service=` alias and the Service page's
 * project grid. Only catalog slugs are accepted; off-catalog returns empty.
 */
export const onRequestGet = async (context: PagesContext<Env>): Promise<Response> => {
  const { slug } = context.params
  const serviceSlug = slug as ServiceSlug

  if (!isServiceSlug(serviceSlug)) {
    return error('not_found', 'Unknown service')
  }

  const version = await contentVersion(context.env)
  return withEdgeCache(context.request, context, version, async () => {
    const url = new URL(context.request.url)
    const limit = Math.min(Number(url.searchParams.get('limit') ?? '24'), 48)
    const offset = Number(url.searchParams.get('offset') ?? '0')

    const result = await findByService(context.env, serviceSlug, { limit, offset })

    const data: ListResult = {
      cards: result.cards,
      nextCursor: result.nextCursor,
      total: result.total,
    }
    return dataResponse(data, version)
  })
}