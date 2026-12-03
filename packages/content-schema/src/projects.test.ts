import { describe, expect, it } from 'vitest'
import {
  PROJECT_INPUT_KEYS,
  emptyProject,
  isPublishable,
  projectPublishChecklist,
  projectPublishErrors,
  projectSchema,
  type ProjectInput,
} from './projects'

/*
 * The bagel-bar publish gate (project-page-bagel-bar-format.md §4.2, §4.6,
 * §7): one service is required to publish, a primary must be valid, catalog
 * membership is enforced, and every gallery problem is reported at the exact
 * slot. The two invariants asserted throughout — a draft always saves, and the
 * checklist and the 422 can never disagree — are what the editor and the API
 * each rely on.
 */

const MEDIA_ID = 'med_01ABCDEFGHJKMNPQRSTVWXYZ00'
const MEDIA_ID_2 = 'med_02ABCDEFGHJKMNPQRSTVWXYZ00'

/** Everything except the gallery, already publishable. */
function base(): Partial<ProjectInput> {
  return {
    title: 'Everything Yarn',
    slug: 'everything-yarn',
    heroType: 'image',
    heroImage: { mediaId: MEDIA_ID, alt: 'The rebuilt shopfront' },
    heroLead: 'A Kenyan yarn retailer, rebuilt around its own grid.',
    services: { primary: 'branding', selected: ['branding'], subServices: {} },
    sections: [{ id: 'section-1', heading: 'The Context', body: '<p>Context.</p>' }],
  }
}

/** Blocking failures only, as `path`s — the shape the API returns. */
function blockers(project: Partial<ProjectInput>): string[] {
  return projectPublishErrors(project).map((error) => error.path)
}

/** The checklist keys that are failing (blocking or not). */
function failingKeys(project: Partial<ProjectInput>): string[] {
  return projectPublishChecklist(project)
    .filter((item) => !item.ok)
    .map((item) => item.key)
}

describe('draft schema', () => {
  it('accepts an empty record — a half-written draft always saves', () => {
    expect(projectSchema.safeParse({}).success).toBe(true)
    expect(projectSchema.safeParse(emptyProject()).success).toBe(true)
  })

  it('starts a new project as two blank panels, this year, with no services', () => {
    const draft = emptyProject()
    expect(draft.sections?.map((section) => [section.id, section.heading])).toEqual([
      ['section-1', 'The Context'],
      ['section-2', 'The Solution'],
    ])
    expect(draft.services).toEqual({ selected: [], subServices: {} })
    expect(draft.year).toBe(new Date().getFullYear())
    // The server owns the format flag; the form must not be able to set it.
    expect(PROJECT_INPUT_KEYS).not.toContain('layoutVersion')
    expect('layoutVersion' in draft).toBe(false)
  })

  it('rejects a primary that is not one of the selected services', () => {
    const result = projectSchema.safeParse({
      services: { primary: 'seo', selected: ['branding'] },
    })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues.map((issue) => issue.path.join('.'))).toEqual([
      'services.primary',
    ])
  })

  it('rejects sub-services chosen under a service that was not selected', () => {
    const result = projectSchema.safeParse({
      services: { selected: ['branding'], subServices: { 'web-design': ['Landing Pages'] } },
    })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues.map((issue) => issue.path.join('.'))).toEqual([
      'services.subServices.web-design',
    ])
  })

  it('rejects a gallery layout or ratio the layout list does not define', () => {
    const result = projectSchema.safeParse({
      galleryBlocks: [{ id: 'b1', layout: 'hexagon', ratio: 'weird', items: [] }],
    })
    expect(result.success).toBe(false)
    if (result.success) return
    expect(result.error.issues.map((issue) => issue.path.join('.'))).toEqual([
      'galleryBlocks.0.layout',
      'galleryBlocks.0.ratio',
    ])
  })

  it('rejects a year outside the publication window', () => {
    expect(projectSchema.safeParse({ year: 1899 }).success).toBe(false)
    expect(projectSchema.safeParse({ year: 2025 }).success).toBe(true)
  })

  it('lets a block hold fewer images than its layout needs (mid-drag save)', () => {
    expect(
      projectSchema.safeParse({
        galleryBlocks: [{ id: 'b1', layout: 'thirds', ratio: '4:5', items: [] }],
      }).success,
    ).toBe(true)
  })

  it('saves an untyped slug, but will not publish one', () => {
    const project = { ...base(), slug: '' }
    expect(projectSchema.safeParse(project).success).toBe(true)
    expect(blockers(project)).toEqual(['slug'])
  })
})

describe('publish gate — services', () => {
  it('publishes a project with a service and a valid primary', () => {
    expect(blockers(base())).toEqual([])
    expect(isPublishable(base())).toBe(true)
  })

  it('blocks with a clear error when nothing is tagged', () => {
    const project = { ...base(), services: undefined, categories: [] }
    expect(blockers(project)).toEqual(['services'])
    expect(projectPublishErrors(project)[0]?.message).toBe(
      'Pick at least one service so this project appears on a Services page',
    )
  })

  it('requires a primary once the picker has been used', () => {
    const project = { ...base(), services: { selected: ['branding'], subServices: {} } }
    expect(blockers(project)).toEqual(['services'])
    expect(projectPublishErrors(project)[0]?.message).toBe(
      'Choose one of the selected services as the primary',
    )
  })

  it('still accepts a legacy caller that sends categories only', () => {
    const project = { ...base(), services: undefined, categories: ['web-design'] }
    expect(failingKeys(project)).not.toContain('services')
  })

  it('still accepts a project whose only tag is outside the catalog', () => {
    // The seeded `video` category has no service page; it drops out of the
    // picker but must never stop the project publishing (hard rule 1).
    const project = { ...base(), services: { selected: [], subServices: {} }, categories: ['video'] }
    expect(failingKeys(project)).not.toContain('services')
    expect(failingKeys(project)).not.toContain('serviceCatalog')
  })

  it('blocks a service the catalog does not carry', () => {
    const project = {
      ...base(),
      services: { primary: 'video', selected: ['video'], subServices: {} },
    }
    expect(blockers(project)).toEqual(['services.selected'])
    expect(projectPublishErrors(project)[0]?.message).toContain('Branding, Web Design, SEO, PPC')
  })

  it('blocks a sub-service that is not in the catalog under its service', () => {
    const project = {
      ...base(),
      services: {
        primary: 'branding',
        selected: ['branding'],
        subServices: { branding: ['Rebranding'] },
      },
    }
    expect(blockers(project)).toEqual(['services.subServices'])
  })

  it('accepts every sub-service the catalog actually lists', () => {
    const project = {
      ...base(),
      services: {
        primary: 'web-design',
        selected: ['branding', 'web-design'],
        subServices: { branding: ['Strategy'], 'web-design': ['Landing Pages', 'UX & UI Design'] },
      },
    }
    expect(blockers(project)).toEqual([])
  })
})

describe('publish gate — gallery', () => {
  it('lists every image with no alt text at its exact slot', () => {
    const project = {
      ...base(),
      galleryBlocks: [
        { id: 'b1', layout: 'full' as const, ratio: 'natural' as const, items: [{ mediaId: MEDIA_ID, alt: 'Done' }] },
        {
          id: 'b2',
          layout: 'wide-left' as const,
          ratio: '4:5' as const,
          items: [
            { mediaId: MEDIA_ID, alt: '' },
            { mediaId: MEDIA_ID_2 },
          ],
        },
      ],
    }
    expect(blockers(project)).toEqual([
      'galleryBlocks[1].items[0].alt',
      'galleryBlocks[1].items[1].alt',
    ])
  })

  it('points at a block whose image count does not match its layout', () => {
    const project = {
      ...base(),
      galleryBlocks: [
        { id: 'b1', layout: 'thirds' as const, ratio: '4:5' as const, items: [{ mediaId: MEDIA_ID, alt: 'One' }] },
      ],
    }
    expect(blockers(project)).toEqual(['galleryBlocks[0]'])
    expect(projectPublishErrors(project)[0]?.message).toBe('This layout holds 3 images')
  })

  it('falls back to the legacy flat gallery when there are no blocks', () => {
    const project = {
      ...base(),
      galleryBlocks: [],
      gallery: [
        { mediaId: MEDIA_ID, alt: 'One' },
        { mediaId: MEDIA_ID_2, alt: '' },
      ],
    }
    expect(blockers(project)).toEqual(['gallery[1].alt'])
    // No blocks → no layout item to fail, so it is not part of the list.
    expect(failingKeys(project)).not.toContain('galleryLayout')
  })

  it('never reports the same gallery problem twice', () => {
    const project = {
      ...base(),
      galleryBlocks: [
        { id: 'b1', layout: 'half' as const, ratio: '4:5' as const, items: [{ mediaId: MEDIA_ID }] },
      ],
    }
    const paths = blockers(project)
    expect(new Set(paths).size).toBe(paths.length)
    expect(paths).toEqual(['galleryBlocks[0].items[0].alt', 'galleryBlocks[0]'])
  })
})

describe('checklist and 422 agree', () => {
  const cases: Array<[string, Partial<ProjectInput>]> = [
    ['complete', base()],
    ['no services', { ...base(), services: undefined, categories: [] }],
    ['no primary', { ...base(), services: { selected: ['branding'], subServices: {} } }],
    [
      'off-catalog sub-service',
      {
        ...base(),
        services: { primary: 'branding', selected: ['branding'], subServices: { branding: ['Nope'] } },
      },
    ],
    [
      'missing alt',
      {
        ...base(),
        galleryBlocks: [
          { id: 'b1', layout: 'full' as const, ratio: 'natural' as const, items: [{ mediaId: MEDIA_ID }] },
        ],
      },
    ],
    [
      'wrong block count',
      {
        ...base(),
        galleryBlocks: [
          { id: 'b1', layout: 'thirds' as const, ratio: '4:5' as const, items: [{ mediaId: MEDIA_ID, alt: 'One' }] },
        ],
      },
    ],
  ]

  it.each(cases)('%s: publishable exactly when no blocking item fails', (_name, project) => {
    const hasBlocker = projectPublishChecklist(project).some(
      (item) => !item.ok && !item.warning,
    )
    expect(isPublishable(project)).toBe(!hasBlocker)
  })

  it('reports a failing item exactly once', () => {
    const project = { ...base(), services: undefined, categories: [] }
    const errors = projectPublishErrors(project)
    expect(errors).toHaveLength(1)
    expect(errors[0]?.path).toBe('services')
  })
})
