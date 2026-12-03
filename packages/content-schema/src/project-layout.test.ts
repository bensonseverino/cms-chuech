import { describe, expect, it } from 'vitest'
import {
  GALLERY_LAYOUTS,
  autoArrangeLayouts,
  blockAspectRatio,
  galleryBlockCountProblems,
  galleryLayout,
  legacyGalleryBlocks,
  legacySections,
  normalizeProjectContent,
  projectServices,
  projectYear,
  tagPills,
  type ProjectContentRow,
  type ServiceAssignment,
} from './project-layout'

/*
 * Adapter tests (bagel-bar spec §2.3: "Add unit tests for the adapter with
 * one legacy fixture and one v2 fixture"). Everything asserted here is a
 * contract the public API and the CMS editor both rely on: v1 rows must keep
 * rendering, v2 rows must round-trip, and nothing may throw on odd data.
 */

const MEDIA = (id: string, alt?: string) => (alt ? { mediaId: id, alt } : { mediaId: id })

// --- Fixtures -----------------------------------------------------------------

/** A pre-0007 row: legacy columns only, every new column at its default. */
const LEGACY_ROW: ProjectContentRow = {
  layout_version: 1,
  industry: null,
  year: null,
  custom_tags_json: '[]',
  sections_json: '[]',
  gallery_blocks_json: '[]',
  intro_html: '<p>We rebuilt the shop for a Kenyan yarn retailer.</p>',
  feature_heading: 'A clearer grid',
  feature_text: '<p>Categories that read at a glance.</p>',
  feature_image: JSON.stringify({ mediaId: 'med_feature', alt: 'Shopfront', focalX: 40 }),
  gallery: JSON.stringify([
    { mediaId: 'med_1', alt: 'One' },
    { mediaId: 'med_2', alt: 'Two' },
    { mediaId: 'med_3', alt: 'Three' },
    { mediaId: 'med_4', alt: 'Four' },
    { mediaId: 'med_5', alt: 'Five' },
  ]),
  created_at: '2025-03-04T10:00:00.000Z',
}

/** Join-table rows as the read side produces them: position order, no flags. */
const LEGACY_ASSIGNMENTS: ServiceAssignment[] = [
  { slug: 'branding', label: 'Branding', isPrimary: false },
  { slug: 'web-design', label: 'Web Design', isPrimary: false },
]

/** A saved v2 row: JSON columns filled, legacy columns untouched. */
const V2_ROW: ProjectContentRow = {
  layout_version: 2,
  industry: 'Food & Beverage',
  year: 2025,
  custom_tags_json: JSON.stringify(['Packaging Design', 'Art Direction']),
  sections_json: JSON.stringify([
    { id: 'sec_a', heading: 'The Context', body: '<p>Context body</p>' },
    { id: 'sec_b', heading: 'The Solution', body: '<p>Solution body</p>' },
  ]),
  gallery_blocks_json: JSON.stringify([
    {
      id: 'blk_a',
      layout: 'wide-left',
      ratio: '4:5',
      items: [
        { mediaId: 'med_a', alt: 'A' },
        { mediaId: 'med_b', alt: 'B' },
      ],
    },
    {
      id: 'blk_b',
      layout: 'thirds',
      ratio: 'natural',
      items: [{ mediaId: 'med_c' }, { mediaId: 'med_d' }, { mediaId: 'med_e' }],
    },
  ]),
  intro_html: '<p>Stale legacy column a v2 save does not read.</p>',
  created_at: '2024-01-02T00:00:00.000Z',
}

const V2_ASSIGNMENTS: ServiceAssignment[] = [
  {
    slug: 'branding',
    label: 'Branding',
    isPrimary: true,
    subServices: ['Strategy', 'Design'],
  },
  { slug: 'web-design', label: 'Web Design', isPrimary: false, subServices: ['Landing Pages'] },
]

// --- Legacy fixture (v1) ------------------------------------------------------

describe('normalizeProjectContent — legacy fixture', () => {
  const normalized = normalizeProjectContent(LEGACY_ROW, LEGACY_ASSIGNMENTS)

  it('stays layout v1 and derives the year from created_at', () => {
    expect(normalized.layoutVersion).toBe(1)
    expect(normalized.year).toBe(2025)
    expect(normalized.industry).toBe('')
  })

  it('maps join-table rows onto services, first-by-position as primary', () => {
    expect(normalized.services).toEqual({
      primary: 'branding',
      selected: ['branding', 'web-design'],
      subServices: {},
    })
  })

  it('keeps the old service labels as the pill fallback', () => {
    expect(normalized.customTags).toEqual(['Branding', 'Web Design'])
    expect(tagPills(normalized.services, normalized.customTags)).toEqual([
      'Branding',
      'Web Design',
    ])
  })

  it('turns the intro and feature block into the two story panels', () => {
    expect(normalized.sections).toEqual([
      { id: 'legacy-section-0', heading: 'The Context', body: LEGACY_ROW.intro_html },
      { id: 'legacy-section-1', heading: 'A clearer grid', body: LEGACY_ROW.feature_text },
    ])
  })

  it('groups the feature image and gallery into full/half blocks', () => {
    expect(normalized.galleryBlocks.map((block) => [block.layout, block.ratio, block.items.length]))
      .toEqual([
        ['full', 'natural', 1],
        ['half', '4:5', 2],
        ['half', '4:5', 2],
        ['full', 'natural', 1],
      ])
    expect(normalized.galleryBlocks[0]?.items[0]).toEqual({
      mediaId: 'med_feature',
      alt: 'Shopfront',
      focalX: 40,
    })
    expect(normalized.galleryBlocks[3]?.items[0]).toEqual(MEDIA('med_5', 'Five'))
  })

  it('produces the same ids on every read (stable editor state)', () => {
    expect(normalizeProjectContent(LEGACY_ROW, LEGACY_ASSIGNMENTS)).toEqual(normalized)
  })
})

// --- v2 fixture ---------------------------------------------------------------

describe('normalizeProjectContent — v2 fixture', () => {
  const normalized = normalizeProjectContent(V2_ROW, V2_ASSIGNMENTS)

  it('reads the JSON columns verbatim', () => {
    expect(normalized.layoutVersion).toBe(2)
    expect(normalized.industry).toBe('Food & Beverage')
    expect(normalized.year).toBe(2025)
    expect(normalized.customTags).toEqual(['Packaging Design', 'Art Direction'])
    expect(normalized.sections.map((section) => section.id)).toEqual(['sec_a', 'sec_b'])
    expect(normalized.galleryBlocks.map((block) => [block.id, block.layout, block.ratio])).toEqual([
      ['blk_a', 'wide-left', '4:5'],
      ['blk_b', 'thirds', 'natural'],
    ])
  })

  it('does not fall back to the stale legacy columns', () => {
    expect(normalized.sections[0]?.body).toBe('<p>Context body</p>')
    expect(normalized.galleryBlocks).toHaveLength(2)
  })

  it('keeps the flagged primary and the chosen sub-services', () => {
    expect(normalized.services).toEqual({
      primary: 'branding',
      selected: ['branding', 'web-design'],
      subServices: { branding: ['Strategy', 'Design'], 'web-design': ['Landing Pages'] },
    })
    expect(tagPills(normalized.services, normalized.customTags)).toEqual([
      'Strategy',
      'Design',
      'Landing Pages',
      'Packaging Design',
      'Art Direction',
    ])
  })
})

// --- Tolerance (§2.3 "missing values never crash the page") -------------------

describe('normalizeProjectContent — tolerance', () => {
  it('degrades broken JSON to empty content instead of throwing', () => {
    const normalized = normalizeProjectContent({
      layout_version: 2,
      sections_json: '{not json',
      gallery_blocks_json: '["nope"]',
      custom_tags_json: '{"not":"a list"}',
    })
    expect(normalized.sections).toEqual([])
    expect(normalized.galleryBlocks).toEqual([])
    expect(normalized.customTags).toEqual([])
    expect(normalized.year).toBeNull()
  })

  it('drops unusable gallery items and unknown layouts, keeping the rest', () => {
    const normalized = normalizeProjectContent({
      layout_version: 2,
      gallery_blocks_json: JSON.stringify([
        { id: 'a', layout: 'hexagon', ratio: 'weird', items: [{ mediaId: 'med_x' }, {}] },
        { id: 'b', layout: 'half', ratio: '1:1', items: [] },
      ]),
    })
    expect(normalized.galleryBlocks).toEqual([
      { id: 'a', layout: 'full', ratio: 'natural', items: [{ mediaId: 'med_x' }] },
    ])
  })

  it('ignores a bad created_at but still honours an explicit year', () => {
    expect(projectYear({ created_at: 'someday' })).toBeNull()
    expect(projectYear({ year: 2024, created_at: '2025-01-01T00:00:00Z' })).toBe(2024)
    expect(projectYear({ created_at: '2023-06-01T00:00:00Z' })).toBe(2023)
  })
})

// --- Service assignment -------------------------------------------------------

describe('projectServices', () => {
  it('prefers the flagged primary over the first row', () => {
    expect(
      projectServices([
        { slug: 'branding' },
        { slug: 'seo', isPrimary: true },
      ]).primary,
    ).toBe('seo')
  })

  it('drops slugs outside the catalog but keeps their labels for pills', () => {
    const assignments = [
      { slug: 'video', label: 'Video' },
      { slug: 'branding', label: 'Branding' },
    ]
    expect(projectServices(assignments).selected).toEqual(['branding'])
    expect(normalizeProjectContent({ created_at: '2025-01-01' }, assignments).customTags).toEqual([
      'Video',
      'Branding',
    ])
  })

  it('returns an empty selection when nothing is tagged', () => {
    expect(projectServices([])).toEqual({ selected: [], subServices: {} })
  })
})

// --- Gallery helpers ----------------------------------------------------------

describe('gallery layouts', () => {
  it('is the one layout list, with an item count per layout', () => {
    expect(GALLERY_LAYOUTS.map((layout) => [layout.id, layout.items])).toEqual([
      ['full', 1],
      ['half', 2],
      ['wide-left', 2],
      ['wide-right', 2],
      ['thirds', 3],
    ])
    expect(galleryLayout('nope').id).toBe('full')
  })

  it('falls back to 4:5 when a multi-item block asks for natural', () => {
    expect(blockAspectRatio('natural', 1)).toBeNull()
    expect(blockAspectRatio('natural', 2)).toBe('4 / 5')
    expect(blockAspectRatio('16:9', 1)).toBe('16 / 9')
  })

  it('lists blocks whose item count does not match their layout', () => {
    expect(
      galleryBlockCountProblems([
        { id: 'a', layout: 'full', ratio: 'natural', items: [MEDIA('med_1')] },
        { id: 'b', layout: 'half', ratio: '4:5', items: [MEDIA('med_2')] },
        { id: 'c', layout: 'thirds', ratio: '4:5', items: [MEDIA('med_3'), MEDIA('med_4'), MEDIA('med_5')] },
      ]),
    ).toEqual([1])
  })
})

describe('autoArrangeLayouts (bulk drop rhythm)', () => {
  it('follows the repeating rhythm for a full run', () => {
    // full(1) + half(2) + wide-left(2) + full(1) = 6 items.
    expect(autoArrangeLayouts(6)).toEqual(['full', 'half', 'wide-left', 'full'])
    // …and the rhythm continues: + thirds(3) + wide-right(2) + full(1), and
    // the last leftover item falls into a `full` that fits it = 13.
    expect(autoArrangeLayouts(13)).toEqual([
      'full',
      'half',
      'wide-left',
      'full',
      'thirds',
      'wide-right',
      'full',
      'full',
    ])
  })

  it('lands leftovers in a block that fits', () => {
    expect(autoArrangeLayouts(1)).toEqual(['full'])
    expect(autoArrangeLayouts(3)).toEqual(['full', 'half'])
    expect(autoArrangeLayouts(7)).toEqual(['full', 'half', 'wide-left', 'full', 'full'])
  })

  it('always covers exactly the dropped number of items', () => {
    for (let count = 0; count <= 40; count += 1) {
      const total = autoArrangeLayouts(count).reduce(
        (sum, id) => sum + galleryLayout(id).items,
        0,
      )
      expect(total, `count=${count}`).toBe(count)
    }
  })
})

// --- Legacy helpers on their own ----------------------------------------------

describe('legacy helpers', () => {
  it('builds only the panels that have content', () => {
    expect(legacySections({})).toEqual([])
    expect(legacySections({ introHtml: '  ' })).toEqual([])
    expect(legacySections({ featureText: 'body only' })).toEqual([
      { id: 'legacy-section-0', heading: 'The Solution', body: 'body only' },
    ])
  })

  it('pairs the plain gallery and leaves a single as its own full block', () => {
    const blocks = legacyGalleryBlocks({
      gallery: [MEDIA('med_1'), MEDIA('med_2'), MEDIA('med_3')],
    })
    expect(blocks.map((block) => [block.layout, block.items.length])).toEqual([
      ['half', 2],
      ['full', 1],
    ])
    expect(legacyGalleryBlocks({})).toEqual([])
  })
})
