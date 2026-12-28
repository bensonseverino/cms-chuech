import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PAGE_STYLES,
  embedUrlError,
  projectBlockSchema,
  projectPublishErrors,
  projectSchema,
  videoBlockUrlError,
  withPageStyleDefaults,
  type ProjectInput,
} from './index'

const REF = { mediaId: 'med_01JPROJ0000000000000000003', alt: 'A picture' }

describe('block validation', () => {
  it('accepts every block type', () => {
    expect(
      projectBlockSchema.safeParse({ id: 'b1', type: 'image', data: { image: REF } }).success,
    ).toBe(true)
    expect(
      projectBlockSchema.safeParse({
        id: 'b2',
        type: 'text',
        data: { html: '<p>Hello <strong>world</strong></p>', align: 'center' },
      }).success,
    ).toBe(true)
    expect(
      projectBlockSchema.safeParse({
        id: 'b3',
        type: 'grid',
        data: { images: [REF] },
      }).success,
    ).toBe(true)
    expect(
      projectBlockSchema.safeParse({
        id: 'b4',
        type: 'video',
        data: { url: 'https://ik.imagekit.io/chuech/clip.mp4', poster: REF },
      }).success,
    ).toBe(true)
    expect(
      projectBlockSchema.safeParse({
        id: 'b5',
        type: 'embed',
        data: { url: 'https://www.youtube.com/embed/abc123' },
      }).success,
    ).toBe(true)
    expect(
      projectBlockSchema.safeParse({
        id: 'b6',
        type: 'beforeAfter',
        data: { before: REF, after: REF },
      }).success,
    ).toBe(true)
  })

  it('rejects unknown types and missing ids', () => {
    expect(projectBlockSchema.safeParse({ id: 'b1', type: 'carousel', data: {} }).success).toBe(false)
    expect(projectBlockSchema.safeParse({ type: 'text', data: { html: '' } }).success).toBe(false)
  })

  it('limits grid images', () => {
    const images = Array.from({ length: 9 }, () => REF)
    expect(projectBlockSchema.safeParse({ id: 'b1', type: 'grid', data: { images } }).success).toBe(false)
  })

  it('validates embed hosts', () => {
    expect(embedUrlError('https://www.youtube.com/embed/x')).toBeNull()
    expect(embedUrlError('https://player.vimeo.com/video/1')).toBeNull()
    expect(embedUrlError('https://evil.example/embed')).toMatch(/cannot be embedded/)
    expect(embedUrlError('http://www.youtube.com/embed/x')).toMatch(/https/)
    expect(embedUrlError('not a url')).toMatch(/full https/)
  })

  it('validates video hosts and schemes', () => {
    expect(videoBlockUrlError('https://ik.imagekit.io/a.mp4', [])).toBeNull()
    expect(videoBlockUrlError('https://evil.example/a.mp4', [])).toMatch(/video host/)
    expect(videoBlockUrlError('http://ik.imagekit.io/a.mp4', [])).toMatch(/https/)
  })
})

describe('block ordering and fallback', () => {
  it('preserves block order through the project schema', () => {
    const parsed = projectSchema.parse({
      title: 'T',
      blocks: [
        { id: 'first', type: 'text', data: { html: '<p>One</p>' } },
        { id: 'second', type: 'image', data: { image: REF } },
        { id: 'third', type: 'embed', data: { url: 'https://player.vimeo.com/video/9' } },
      ],
    })
    expect(parsed.blocks?.map((block) => block.id)).toEqual(['first', 'second', 'third'])
  })

  it('a project without blocks parses with no blocks (legacy fallback)', () => {
    const parsed = projectSchema.parse({ title: 'Legacy' })
    expect(parsed.blocks).toBeUndefined()
  })

  it('defaults page styles to white with no spacing', () => {
    expect(withPageStyleDefaults(undefined)).toEqual(DEFAULT_PAGE_STYLES)
    expect(withPageStyleDefaults({})).toEqual({ background: '#ffffff', blockSpacing: 0 })
    expect(withPageStyleDefaults({ background: '#231f20', blockSpacing: 24 })).toEqual({
      background: '#231f20',
      blockSpacing: 24,
    })
  })
})

describe('publish gate for blocks', () => {
  const base: ProjectInput = {
    title: 'T',
    slug: 't',
    heroLead: 'Lead',
    heroImage: REF,
    heroType: 'image',
    categories: ['branding'],
  }

  it('requires alt text on block images', () => {
    const errors = projectPublishErrors({
      ...base,
      blocks: [{ id: 'b1', type: 'image', data: { image: { mediaId: REF.mediaId } } }],
    })
    expect(errors.map((error) => error.path)).toContain('blocks[0].data.image.alt')
  })

  it('requires alt text on grid and before/after images', () => {
    const errors = projectPublishErrors({
      ...base,
      blocks: [
        { id: 'b1', type: 'grid', data: { images: [{ mediaId: REF.mediaId }] } },
        {
          id: 'b2',
          type: 'beforeAfter',
          data: { before: { mediaId: REF.mediaId, alt: 'Before' }, after: { mediaId: REF.mediaId } },
        },
      ],
    })
    expect(errors.map((error) => error.path)).toEqual([
      'blocks[0].data.images[0].alt',
      'blocks[1].data.after.alt',
    ])
  })

  it('passes when every block image has alt text', () => {
    const errors = projectPublishErrors({
      ...base,
      blocks: [{ id: 'b1', type: 'image', data: { image: REF } }],
    })
    expect(errors.filter((error) => error.path.startsWith('blocks'))).toEqual([])
  })

  it('does not demand block alt text when there are no blocks', () => {
    const errors = projectPublishErrors({ ...base, blocks: [] })
    expect(errors.filter((error) => error.path.startsWith('blocks'))).toEqual([])
  })
})
