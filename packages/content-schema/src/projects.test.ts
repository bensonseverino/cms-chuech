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

  it('saves an untyped slug — the server derives a unique one', () => {
    const project = { ...base(), slug: '' }
    expect(projectSchema.safeParse(project).success).toBe(true)
    expect(blockers(project)).toEqual([])
  })
})

describe('publish gate (chuech-cms-upload-fix-spec §3)', () => {
  it('publishes with only title, cover image and one service', () => {
    const minimal = {
      title: 'Everything Yarn',
      heroImage: { mediaId: MEDIA_ID },
      categories: ['branding'],
    }
    expect(blockers(minimal)).toEqual([])
    expect(isPublishable(minimal)).toBe(true)
  })

  it('requires a title with a plain instruction', () => {
    const project = { ...base(), title: '' }
    expect(blockers(project)).toEqual(['title'])
    expect(projectPublishErrors(project)[0]?.message).toBe('Add a project title')
  })

  it('requires at least one service type', () => {
    const project = { ...base(), services: undefined, categories: [] }
    expect(blockers(project)).toEqual(['services'])
    expect(projectPublishErrors(project)[0]?.message).toContain('Pick at least one service type')
  })

  it('accepts a legacy caller that sends categories only', () => {
    const project = { ...base(), services: undefined, categories: ['web-design'] }
    expect(failingKeys(project)).not.toContain('services')
  })

  it('requires a cover image (card or hero) with a plain instruction', () => {
    const project = { ...base(), heroImage: undefined, cardImage: undefined }
    expect(blockers(project)).toEqual(['coverImage'])
    expect(projectPublishErrors(project)[0]?.message).toBe(
      'Add a cover image (upload or pick one from the media library)',
    )
  })

  it('accepts a card image as the cover', () => {
    const project = { ...base(), heroImage: undefined, cardImage: { mediaId: MEDIA_ID_2 } }
    expect(blockers(project)).toEqual([])
  })

  it('never blocks on alt text, hero lead, gallery layout or service catalog extras', () => {
    const project = {
      ...base(),
      heroLead: '',
      services: { primary: 'video', selected: ['video'], subServices: { branding: ['Rebranding'] } },
      galleryBlocks: [
        { id: 'b1', layout: 'thirds' as const, ratio: '4:5' as const, items: [{ mediaId: MEDIA_ID }] },
      ],
      blocks: [
        { id: 'b2', type: 'image' as const, data: { image: { mediaId: MEDIA_ID_2 } } },
      ],
    }
    expect(blockers(project)).toEqual([])
  })
})

describe('checklist and 422 agree', () => {
  const cases: Array<[string, Partial<ProjectInput>]> = [
    ['complete', base()],
    ['no services', { ...base(), services: undefined, categories: [] }],
    ['no cover', { ...base(), heroImage: undefined, cardImage: undefined }],
    ['no title', { ...base(), title: '' }],
    [
      'missing alt and odd gallery',
      {
        ...base(),
        galleryBlocks: [
          { id: 'b1', layout: 'thirds' as const, ratio: '4:5' as const, items: [{ mediaId: MEDIA_ID }] },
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
