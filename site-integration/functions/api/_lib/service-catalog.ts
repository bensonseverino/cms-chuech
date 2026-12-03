/*
 * The service catalog — the single source of truth for the services the
 * studio sells and their sub-services (bagel-bar spec §2.0).
 *
 * Vendored verbatim in three places that must not drift (the same convention
 * as `ImageAsset` in api-kit vs the site's `_lib`):
 *   * CMS `packages/content-schema/src/service-catalog.ts` — editor picker + validation,
 *   * site `src/content/service-catalog.ts`          — work-page chips, ServiceWork,
 *   * this file                                     — the public API.
 *
 * Adapted from the spec to the real site:
 *   * `slug` is the `project_categories.slug` stored in the join table — the
 *     work filter and `?service=` use it. The SEO service's slug is `seo`
 *     while its page lives at `/seo-manchester`, so…
 *   * `route` is the live service-page path (spec: "slugs must match the
 *     routes of the existing service pages; the site wins").
 *   * `name` and `subServices` are the site's own service entries
 *     (`src/content/home.ts` SERVICES: title + keyword chips) — this catalog
 *     re-states them so the CMS and the API can share them; edit both together.
 *   * `video` exists as a `project_categories` row but has no service page and
 *     no projects, so it is not a catalog service: it never appears in the
 *     picker, and a project tagged with it simply shows its label as a pill.
 */

export const SERVICE_CATALOG = [
  {
    slug: 'branding',
    name: 'Branding',
    route: '/branding',
    subServices: [
      'Strategy',
      'Design',
      'Brand Guidelines',
      'Tone of Voice',
      'Repositioning',
    ],
  },
  {
    slug: 'web-design',
    name: 'Web Design',
    route: '/web-design',
    subServices: [
      'UX & UI Design',
      'Conversion-Focused Design',
      'Landing Pages',
      'Website Development',
    ],
  },
  {
    slug: 'seo',
    name: 'SEO',
    route: '/seo-manchester',
    subServices: [
      'Technical SEO',
      'On-Page SEO',
      'Content Strategy',
      'Local SEO',
      'AI SEO',
      'Digital PR',
      'Link Building',
    ],
  },
  {
    slug: 'ppc',
    name: 'PPC',
    route: '/ppc',
    subServices: [
      'Google Ads',
      'Shopping Campaigns',
      'Remarketing',
      'Conversion Tracking',
      'Display Advertising',
    ],
  },
] as const

export type ServiceSlug = (typeof SERVICE_CATALOG)[number]['slug']

/** Every catalog slug, in catalog order (the picker's card order). */
export const SERVICE_SLUGS: readonly ServiceSlug[] = SERVICE_CATALOG.map(
  (service) => service.slug,
)

export function isServiceSlug(value: unknown): value is ServiceSlug {
  return typeof value === 'string' && (SERVICE_SLUGS as readonly string[]).includes(value)
}

export function serviceBySlug(slug: string): (typeof SERVICE_CATALOG)[number] | undefined {
  return SERVICE_CATALOG.find((service) => service.slug === slug)
}

/** Display name for a slug; falls back to the raw slug when unknown. */
export function serviceName(slug: string): string {
  return serviceBySlug(slug)?.name ?? slug
}

/**
 * Does the catalog offer this sub-service under this service? The single
 * membership rule the picker, the editor and the publish gate all share —
 * a chip can only ever be a name the catalog lists.
 */
export function isSubService(slug: string, name: string): boolean {
  const service = serviceBySlug(slug)
  return service !== undefined && (service.subServices as readonly string[]).includes(name)
}

/** Live page for a service slug (`seo` → `/seo-manchester`). */
export function serviceRoute(slug: string): string {
  return serviceBySlug(slug)?.route ?? '/services'
}

/**
 * The catalog service whose page is `segment` (`seo-manchester` → `seo`).
 * `ServicePage` and the router hand over the route segment, not the slug.
 */
export function serviceSlugForRoute(segment: string): ServiceSlug | undefined {
  const path = segment.startsWith('/') ? segment : `/${segment}`
  return SERVICE_CATALOG.find((service) => service.route === path)?.slug
}