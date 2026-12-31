/*
 * Automatic alt text from the project's own content
 * (chuech-cms-upload-fix-spec.md §4). No external service.
 *
 * Source, in order: project description (introHtml / heroBody), then summary
 * (heroLead), then title + service type. Format:
 *   "{Project title}: {first sentence of source, plain text}"
 * cut at a word boundary to 125 characters or fewer, plus " (image N of M)"
 * for multi-image sets (also within the 125-character limit).
 *
 * This text describes the project, not each individual picture, so it stays
 * editable: text the user typed is never overwritten.
 */

export const MAX_AUTO_ALT = 125

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

export function plainTextFromHtml(html: string | null | undefined): string {
  if (!html) return ''
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (_match, entity: string) => {
      if (entity.startsWith('#')) {
        const code = entity[1]?.toLowerCase() === 'x'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10)
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : ' '
      }
      return ENTITIES[entity.toLowerCase()] ?? ' '
    })
    .replace(/\s+/g, ' ')
    .trim()
}

export function firstSentence(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  // A sentence ends at . ! ? followed by whitespace or the end of the string.
  const match = clean.match(/^[\s\S]*?[.!?](?=\s|$)/)
  return (match?.[0] ?? clean).trim()
}

export type AltSource = {
  title?: string
  introHtml?: string
  heroBody?: string
  heroLead?: string
  services?: string[]
  categories?: string[]
}

/** The sentence selected from the project content, by spec priority. */
export function altSourceSentence(project: AltSource): string {
  const description = plainTextFromHtml(project.introHtml) || plainTextFromHtml(project.heroBody)
  const summary = plainTextFromHtml(project.heroLead)
  const source = description || summary
  if (source) {
    const sentence = firstSentence(source)
    if (sentence) return sentence
  }
  const service = project.services?.[0] || project.categories?.[0] || ''
  return service || project.title?.trim() || ''
}

function cutAtWordBoundary(text: string, max: number): string {
  if (text.length <= max) return text
  const slice = text.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  return (lastSpace > Math.floor(max * 0.5) ? slice.slice(0, lastSpace) : slice).trimEnd()
}

/**
 * Build one automatic alt value. `caption` wins over generated text (spec §4.4).
 * `index` is 1-based; `total` is the number of images in the set.
 */
export function autoAltForProject(
  project: AltSource,
  options: { index?: number; total?: number; caption?: string } = {},
): string {
  if (options.caption?.trim()) return options.caption.trim().slice(0, MAX_AUTO_ALT)

  const title = project.title?.trim()
  let sentence = altSourceSentence(project)
  // Descriptions often begin with the project title itself; avoid saying it twice.
  if (title && sentence.toLowerCase().startsWith(title.toLowerCase())) {
    sentence = sentence.slice(title.length).replace(/^[\s:–—\-®™©.,;]+/, '').trim()
  }
  let base = title && sentence ? `${title}: ${sentence}` : title || sentence
  if (!base) base = 'Project image'

  const suffix =
    options.total && options.total > 1 && options.index
      ? ` (image ${options.index} of ${options.total})`
      : ''
  if (base.length + suffix.length <= MAX_AUTO_ALT) return base + suffix
  return cutAtWordBoundary(base, MAX_AUTO_ALT - suffix.length) + suffix
}
