import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import type { StorySection } from '@marino/content-schema'
import { Button, TextInput } from '../ui'
import { IntroEditorField } from '../../screens/IntroEditor-field'
import { errorsFor, type FieldErrorLike } from './errors'

/*
 * Story panels (bagel-bar spec §4.5 item 5): 1–4 panels, each a heading plus
 * the same sanitised rich text `introHtml` already stores, so the editor gets
 * the grammar it knows. New projects arrive pre-filled with "The Context" and
 * "The Solution" by `emptyProject()`.
 *
 * Reordering uses buttons with real labels rather than drag-only handles, so
 * the list is usable from the keyboard (spec §4: "keyboard accessible
 * reordering as well as drag").
 */

type Props = {
  value: StorySection[]
  onChange: (value: StorySection[]) => void
  errors?: readonly FieldErrorLike[]
  disabled?: boolean
}

const MAX_SECTIONS = 4

let counter = 0
function newSectionId(): string {
  counter += 1
  return `section-${Date.now().toString(36)}-${counter}`
}

export function StorySectionsField({ value, onChange, errors = [], disabled }: Props) {
  const sectionErrors = errorsFor(errors, 'sections')

  const replace = (index: number, patch: Partial<StorySection>) => {
    onChange(value.map((section, i) => (i === index ? { ...section, ...patch } : section)))
  }

  const move = (index: number, to: number) => {
    if (to < 0 || to >= value.length) return
    const next = [...value]
    const [section] = next.splice(index, 1)
    next.splice(to, 0, section)
    onChange(next)
  }

  const addSection = () => {
    if (value.length >= MAX_SECTIONS) return
    onChange([
      ...value,
      { id: newSectionId(), heading: '', body: '' },
    ])
  }

  const removeSection = (index: number) => {
    if (value.length <= 1) return
    onChange(value.filter((_, i) => i !== index))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-[13px] font-semibold text-obsidian">Story panels</p>
          <p className="text-[12px] text-obsidian/50">
            {value.length} of {MAX_SECTIONS} · the panels stack over each other on desktop.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          icon={Plus}
          onClick={addSection}
          disabled={disabled || value.length >= MAX_SECTIONS}
        >
          Add panel
        </Button>
      </div>

      <ol className="flex flex-col gap-4">
        {value.map((section, index) => {
          const headingError = sectionErrors.find(
            (error) => error.path === `sections[${index}].heading`,
          )?.message
          const bodyError = sectionErrors.find(
            (error) => error.path === `sections[${index}].body`,
          )?.message

          return (
            <li
              key={section.id}
              className="flex flex-col gap-3 rounded-card-lg border border-obsidian/10 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-obsidian/45">
                  Panel {index + 1}
                  {index === 0 && ' · left label: industry'}
                  {index === 1 && ' · left label: project year'}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={ArrowUp}
                    onClick={() => move(index, index - 1)}
                    disabled={disabled || index === 0}
                    title="Move this panel up"
                    aria-label={`Move panel ${index + 1} up`}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={ArrowDown}
                    onClick={() => move(index, index + 1)}
                    disabled={disabled || index === value.length - 1}
                    title="Move this panel down"
                    aria-label={`Move panel ${index + 1} down`}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Trash2}
                    onClick={() => removeSection(index)}
                    disabled={disabled || value.length <= 1}
                    title="Remove this panel"
                    aria-label={`Remove panel ${index + 1}`}
                  />
                </div>
              </div>

              <TextInput
                label="Heading"
                value={section.heading}
                onChange={(event) => replace(index, { heading: event.target.value })}
                placeholder={index === 0 ? 'The Context' : 'The Solution'}
                maxLength={80}
                error={headingError}
                disabled={disabled}
              />

              <IntroEditorField
                label="Body"
                content={section.body}
                onChange={(html) => replace(index, { body: html })}
                disabled={disabled}
              />
              {bodyError && (
                <p className="text-[12px] font-medium text-red-700" role="alert">
                  {bodyError}
                </p>
              )}
            </li>
          )
        })}
      </ol>

      {value.length === 0 && (
        <p className="rounded-card-lg bg-fog px-3 py-2 text-[12px] text-obsidian/55">
          Every project needs at least one panel.
        </p>
      )}
    </div>
  )
}
