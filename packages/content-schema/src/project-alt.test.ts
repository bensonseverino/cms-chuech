import { describe, expect, it } from 'vitest'
import { autoAltForProject, firstSentence, plainTextFromHtml, MAX_AUTO_ALT } from './project-alt'

describe('automatic alt text (chuech-cms-upload-fix-spec §4)', () => {
  it('uses description first, then summary, then title + service', () => {
    expect(
      autoAltForProject({
        title: 'Everything Yarn',
        introHtml: '<p>A bold fashion brand. Rebuilt for the web.</p>',
        heroLead: 'A short summary.',
        services: ['branding'],
      }),
    ).toBe('Everything Yarn: A bold fashion brand.')

    expect(
      autoAltForProject({
        title: 'Everything Yarn',
        heroBody: 'Crochet meets couture. Made in Nairobi.',
        heroLead: 'A short summary.',
      }),
    ).toBe('Everything Yarn: Crochet meets couture.')

    expect(
      autoAltForProject({
        title: 'Everything Yarn',
        heroLead: 'A fashion-forward brand.',
      }),
    ).toBe('Everything Yarn: A fashion-forward brand.')

    expect(autoAltForProject({ title: 'Everything Yarn', services: ['Branding'] })).toBe(
      'Everything Yarn: Branding',
    )
  })

  it('adds image N of M for sets, within 125 characters', () => {
    const alt = autoAltForProject(
      {
        title: 'Everything Yarn',
        introHtml:
          '<p>A bold, fashion-forward brand reinventing crochet for the modern generation with vibrant colour and craftsmanship.</p>',
      },
      { index: 2, total: 6 },
    )
    expect(alt).toContain(' (image 2 of 6)')
    expect(alt.length).toBeLessThanOrEqual(MAX_AUTO_ALT)
  })

  it('cuts at a word boundary when the sentence is long', () => {
    const alt = autoAltForProject({
      title: 'A Very Long Project Title',
      introHtml: `<p>${'supercalifragilistic '.repeat(10)}end.</p>`,
    })
    expect(alt.length).toBeLessThanOrEqual(MAX_AUTO_ALT)
    expect(alt.endsWith(' ')).toBe(false)
  })

  it('prefers a caption when one is supplied', () => {
    expect(
      autoAltForProject({ title: 'Everything Yarn' }, { caption: 'The new yellow logo lockup' }),
    ).toBe('The new yellow logo lockup')
  })

  it('strips HTML and decodes entities safely', () => {
    expect(plainTextFromHtml('<p>Tom &amp; Jerry — <strong>brand</strong></p>')).toBe(
      'Tom & Jerry — brand',
    )
    expect(firstSentence('Hello world! Next sentence.')).toBe('Hello world!')
  })
})
