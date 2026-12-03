import { useState } from 'react'
import { Star, X, Plus } from 'lucide-react'
import {
  SERVICE_CATALOG,
  serviceRoute,
  type ServiceSlug,
} from '@marino/content-schema'
import { Button, TextInput, cn } from '../ui'
import type { ProjectServices } from '../../api/types'
import { firstError, type FieldErrorLike } from './errors'

/*
 * "Project type: services we provided" (bagel-bar spec §4.2).
 *
 * Four cards from the shared catalog — never a free-text field, so a slug can
 * never be misspelled — each opening its sub-service chips when ticked, with
 * exactly one Primary star among them. The star is what decides which Services
 * page leads with the project; the helper line underneath shows the pages the
 * project will land on and links straight to them.
 */

type Props = {
  value: ProjectServices
  onChange: (value: ProjectServices) => void
  customTags: string[]
  onCustomTags: (tags: string[]) => void
  siteOrigin?: string
  errors?: readonly FieldErrorLike[]
  disabled?: boolean
}

/** A pill the owner typed that the catalog does not carry. */
function CustomTagList({
  tags,
  onChange,
  disabled,
}: {
  tags: string[]
  onChange: (tags: string[]) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState('')

  const add = () => {
    const name = draft.trim()
    if (!name || tags.includes(name) || tags.length >= 12) return
    onChange([...tags, name])
    setDraft('')
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <TextInput
          label="Custom tags"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              add()
            }
          }}
          placeholder="Packaging Design"
          hint="Optional free-text pills for anything the catalog does not cover."
          maxLength={60}
          disabled={disabled}
          className="max-w-xs"
        />
        <Button
          variant="outline"
          size="sm"
          icon={Plus}
          onClick={add}
          disabled={disabled || !draft.trim() || tags.length >= 12}
        >
          Add
        </Button>
      </div>
      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li
              key={tag}
              className="inline-flex h-7 items-center gap-1 rounded-pill border border-obsidian/20 bg-white pl-3 pr-1.5 text-[12px] font-medium text-obsidian"
            >
              {tag}
              <button
                type="button"
                onClick={() => onChange(tags.filter((item) => item !== tag))}
                disabled={disabled}
                aria-label={`Remove the ${tag} tag`}
                className="flex h-5 w-5 items-center justify-center rounded-full text-obsidian/50 transition-colors hover:bg-fog hover:text-obsidian focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-obsidian disabled:opacity-40"
              >
                <X size={12} strokeWidth={2} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function ServicesPicker({
  value,
  onChange,
  customTags,
  onCustomTags,
  siteOrigin,
  errors = [],
  disabled,
}: Props) {
  const selected = value.selected ?? []
  const primary = value.primary
  const subServices = value.subServices ?? {}
  const pickerError = firstError(errors, 'services') ?? firstError(errors, 'services.selected')

  const origin = (siteOrigin ?? '').replace(/\/+$/, '')

  const toggleService = (slug: ServiceSlug) => {
    const isSelected = selected.includes(slug)
    const next = isSelected
      ? selected.filter((item) => item !== slug)
      : [...selected, slug]

    // Exactly one primary: default to the first card ticked, and never let a
    // deselected card keep the star.
    let nextPrimary = primary
    if (!isSelected && !nextPrimary) nextPrimary = slug
    if (isSelected && primary === slug) nextPrimary = next[0]

    const nextSubServices = { ...subServices }
    if (isSelected) delete nextSubServices[slug]

    onChange({
      ...value,
      selected: next,
      ...(nextPrimary ? { primary: nextPrimary } : {}),
      subServices: nextSubServices,
    })
  }

  const setPrimary = (slug: ServiceSlug) => {
    onChange({ ...value, primary: slug })
  }

  const toggleSubService = (slug: ServiceSlug, name: string) => {
    const current = subServices[slug] ?? []
    const next = current.includes(name)
      ? current.filter((item) => item !== name)
      : [...current, name]
    onChange({
      ...value,
      subServices: { ...subServices, [slug]: next },
    })
  }

  const link = (slug: string) => {
    const href = `${origin}${serviceRoute(slug)}`
    const name = SERVICE_CATALOG.find((service) => service.slug === slug)?.name ?? slug
    return origin ? (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="font-semibold text-obsidian underline decoration-obsidian/30 underline-offset-2 hover:decoration-obsidian"
      >
        {name} page
      </a>
    ) : (
      <span className="font-semibold text-obsidian">{name} page</span>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <p className="text-[13px] font-semibold text-obsidian">
          Services we provided <span className="text-obsidian/45">(pick at least one to publish)</span>
        </p>
        <p className="text-[12px] leading-5 text-obsidian/50">
          One click per service and one click per sub-service. The star marks the service this
          project was mainly delivered under — it decides which page lists it first.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {SERVICE_CATALOG.map((service) => {
          const isSelected = selected.includes(service.slug)
          const isPrimary = primary === service.slug
          const chosen = subServices[service.slug] ?? []

          return (
            <div
              key={service.slug}
              className={cn(
                'flex flex-col gap-3 rounded-card-lg border p-4 transition-colors',
                isSelected
                  ? 'border-obsidian bg-white shadow-soft'
                  : 'border-obsidian/10 bg-fog/50 hover:border-obsidian/25',
              )}
            >
              <div className="flex items-start gap-3">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={isSelected}
                  onClick={() => toggleService(service.slug)}
                  disabled={disabled}
                  className={cn(
                    'flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian disabled:opacity-40',
                    isSelected ? 'border-obsidian bg-primary' : 'border-obsidian/30 bg-white',
                  )}
                >
                  {isSelected && (
                    <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden="true">
                      <path
                        d="M2.5 6.2 5 8.7 9.5 3.8"
                        fill="none"
                        stroke="#231f20"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                  <span className="sr-only">{`Select ${service.name}`}</span>
                </button>

                <button
                  type="button"
                  onClick={() => isSelected && setPrimary(service.slug)}
                  disabled={disabled || !isSelected}
                  aria-pressed={isPrimary}
                  title={
                    isSelected
                      ? `Make ${service.name} the primary service`
                      : 'Tick the service first'
                  }
                  className={cn(
                    'ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian disabled:opacity-30',
                    isPrimary
                      ? 'border-obsidian bg-primary text-obsidian'
                      : 'border-obsidian/20 bg-white text-obsidian/35 hover:border-obsidian/50 hover:text-obsidian/70',
                  )}
                >
                  <Star
                    size={14}
                    strokeWidth={2}
                    fill={isPrimary ? '#231f20' : 'none'}
                    aria-hidden="true"
                  />
                  <span className="sr-only">
                    {isPrimary
                      ? `${service.name} is the primary service`
                      : `Make ${service.name} primary`}
                  </span>
                </button>
              </div>

              <div className="flex flex-col gap-0.5 pl-8">
                <p className="text-sm font-bold text-obsidian">
                  {service.name}
                  {isPrimary && (
                    <span className="ml-2 rounded-pill bg-primary/50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-obsidian">
                      Primary
                    </span>
                  )}
                </p>
              </div>

              {isSelected && (
                <div className="flex flex-col gap-2 pl-8">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-obsidian/45">
                    Sub-services (optional)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {service.subServices.map((name) => {
                      const on = chosen.includes(name)
                      return (
                        <button
                          key={name}
                          type="button"
                          role="checkbox"
                          aria-checked={on}
                          onClick={() => toggleSubService(service.slug, name)}
                          disabled={disabled}
                          className={cn(
                            'inline-flex h-7 items-center whitespace-nowrap rounded-pill border px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian disabled:opacity-40',
                            on
                              ? 'border-obsidian bg-primary text-obsidian'
                              : 'border-obsidian/20 bg-white text-obsidian/65 hover:border-obsidian/45 hover:text-obsidian',
                          )}
                        >
                          {name}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      <div
        className={cn(
          'rounded-card-lg border px-4 py-3 text-[13px] leading-6',
          selected.length === 0
            ? 'border-obsidian/15 bg-fog text-obsidian/60'
            : 'border-obsidian/10 bg-white text-obsidian/75',
        )}
        aria-live="polite"
      >
        {selected.length === 0 ? (
          <span>Pick at least one service so this project appears on a Services page.</span>
        ) : (
          <>
            Will appear on:{' '}
            {selected.map((slug, index) => (
              <span key={slug}>
                {index > 0 && (index === selected.length - 1 ? ' and ' : ', ')}
                {link(slug)}
              </span>
            ))}
            {primary ? (
              <span className="block text-[12px] text-obsidian/50">
                Led by{' '}
                {SERVICE_CATALOG.find((service) => service.slug === primary)?.name ?? primary}.
              </span>
            ) : (
              <span className="block text-[12px] text-obsidian/50">
                Choose one of them as the primary service.
              </span>
            )}
          </>
        )}
      </div>

      {pickerError && (
        <p className="text-[12px] font-medium text-red-700" role="alert">
          {pickerError}
        </p>
      )}

      <CustomTagList tags={customTags} onChange={onCustomTags} disabled={disabled} />
    </div>
  )
}
