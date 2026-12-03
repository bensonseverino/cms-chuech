import { dataResponse, contentVersion, withEdgeCache } from '../_lib/types'
import { listCategories } from '../_lib/projects'
import { SERVICE_CATALOG } from '../_lib/service-catalog'
import type { Env, PagesContext } from '../_lib/types'

/*
 * GET /api/public/services — the catalog the work page filters by, the
 * Services page renders, and the editor picker uses. Same source of truth.
 */
export const onRequestGet = async (context: PagesContext<Env>): Promise<Response> => {
  const version = await contentVersion(context.env)
  return withEdgeCache(context.request, context, version, async () => {
    const categories = await listCategories(context.env)

    // Merge catalog with any extra DB categories (e.g. `video` which has no page)
    const bySlug = new Map(categories.map((cat) => [cat.slug, cat]))

    const services = SERVICE_CATALOG.map((service) => {
      const cat = bySlug.get(service.slug)
      return {
        ...service,
        label: cat?.label ?? service.name,
        projectCount: cat?.projectCount ?? 0,
      }
    })

    // Off-catalog categories (like `video`) appended at the end
    const offCatalog = categories
      .filter((cat) => !SERVICE_CATALOG.some((s) => s.slug === cat.slug))
      .map((cat) => ({
        slug: cat.slug,
        name: cat.label,
        route: '/services',
        subServices: [],
        label: cat.label,
        projectCount: cat.projectCount ?? 0,
      }))

    const data = { services: [...services, ...offCatalog] }
    return dataResponse(data, version)
  })
}

/** A single service's public shape (for the slug-specific endpoint). */
export type ServicePublic = (typeof SERVICE_CATALOG)[number] & {
  label: string
  projectCount: number
}