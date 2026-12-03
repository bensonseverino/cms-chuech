import { useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  ImagePlus,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  GALLERY_LAYOUTS,
  GALLERY_RATIOS,
  LAYOUT_LIMITS,
  autoArrangeLayouts,
  galleryLayout,
  type GalleryBlock,
  type GalleryItem,
  type GalleryLayout,
  type GalleryRatio,
} from '@marino/content-schema'
import { uploadProjectImage } from '../../api/client'
import type { MediaMap, MediaView } from '../../api/types'
import { MediaPicker } from '../MediaPicker'
import { Button, Select, TextInput, cn } from '../ui'
import { errorsFor, type FieldErrorLike } from './errors'

/*
 * The gallery (bagel-bar spec §4.6): a bulk drop zone that auto-arranges what
 * it receives, then one card per block with the layout picker, ratio, reorder
 * and per-image alt text.
 *
 * Layout and ratio come from the shared `GALLERY_LAYOUTS`/`GALLERY_RATIOS`
 * lists — the same constants the public renderer reads — so a layout added
 * later shows up here without a second edit. The layout glyph is that list's
 * own `gridClass` rendered at thumbnail size, which is why the picker and the
 * page can never disagree about what a layout looks like.
 */

type Props = {
  value: GalleryBlock[]
  onChange: (value: GalleryBlock[]) => void
  media: MediaMap
  onUploaded: (items: MediaView[]) => void
  errors?: readonly FieldErrorLike[]
  projectTitle: string
  disabled?: boolean
}

const MAX_FILES = 40
const MAX_BYTES = 10 * 1024 * 1024
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/avif']

let blockCounter = 0
function newBlockId(): string {
  blockCounter += 1
  return `block-${Date.now().toString(36)}-${blockCounter}`
}

function itemFor(media: MediaView): GalleryItem {
  return { mediaId: media.id, alt: '', focalX: 50, focalY: 50 }
}

/** The layout's own grid classes at glyph size — one source of truth. */
function LayoutGlyph({ id }: { id: GalleryLayout }) {
  const def = galleryLayout(id)
  return (
    <span
      className={cn('grid h-4 w-7 gap-px rounded-[2px] bg-obsidian/25 p-px', def.gridClass)}
      aria-hidden="true"
    >
      {Array.from({ length: def.items }, (_, index) => (
        <span key={index} className="block bg-white" />
      ))}
    </span>
  )
}

export function GalleryBlocksField({
  value,
  onChange,
  media,
  onUploaded,
  errors = [],
  projectTitle,
  disabled,
}: Props) {
  const blockErrors = errorsFor(errors, 'galleryBlocks')
  const fileInput = useRef<HTMLInputElement>(null)

  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<{ blockId: string; index: number } | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)

  const replaceBlocks = (next: GalleryBlock[]) => onChange(next)

  const updateBlock = (blockId: string, patch: Partial<GalleryBlock>) => {
    replaceBlocks(value.map((block) => (block.id === blockId ? { ...block, ...patch } : block)))
  }

  const updateItem = (blockId: string, index: number, patch: Partial<GalleryItem>) => {
    replaceBlocks(
      value.map((block) =>
        block.id === blockId
          ? { ...block, items: block.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) }
          : block,
      ),
    )
  }

  const removeItem = (blockId: string, index: number) => {
    replaceBlocks(
      value.map((block) =>
        block.id === blockId
          ? { ...block, items: block.items.filter((_, i) => i !== index) }
          : block,
      ),
    )
  }

  const moveBlock = (index: number, to: number) => {
    if (to < 0 || to >= value.length) return
    const next = [...value]
    const [block] = next.splice(index, 1)
    next.splice(to, 0, block)
    replaceBlocks(next)
  }

  const removeBlock = (blockId: string) => {
    replaceBlocks(value.filter((block) => block.id !== blockId))
  }

  const addBlock = () => {
    if (value.length >= LAYOUT_LIMITS.galleryBlocks) return
    replaceBlocks([...value, { id: newBlockId(), layout: 'full', ratio: 'natural', items: [] }])
  }

  /** Move an image out of its block and into another, at `toIndex`. */
  const moveItem = (fromBlockId: string, fromIndex: number, toBlockId: string, toIndex: number) => {
    const source = value.find((block) => block.id === fromBlockId)
    if (!source) return
    const item = source.items[fromIndex]
    if (!item) return

    const withoutItem = value.map((block) =>
      block.id === fromBlockId
        ? { ...block, items: block.items.filter((_, i) => i !== fromIndex) }
        : block,
    )

    replaceBlocks(
      withoutItem.map((block) => {
        if (block.id !== toBlockId) return block
        const items = [...block.items]
        items.splice(Math.min(toIndex, items.length), 0, item)
        return { ...block, items }
      }),
    )
  }

  const autoFillAlt = () => {
    const base = projectTitle.trim() || 'Project image'
    replaceBlocks(
      value.map((block) => ({
        ...block,
        items: block.items.map((item) => {
          if (item.alt?.trim()) return item
          const filename = media[item.mediaId]?.filename?.replace(/\.[a-z0-9]+$/i, '')
          return { ...item, alt: filename ? `${base} — ${filename}` : base }
        }),
      })),
    )
  }

  const missingAlt = value.reduce(
    (count, block) => count + block.items.filter((item) => !item.alt?.trim()).length,
    0,
  )

  const acceptFiles = async (files: File[]) => {
    if (files.length === 0) return
    setUploadError(null)

    const usable = files.filter((file) => {
      if (!ACCEPTED.includes(file.type)) return false
      if (file.size > MAX_BYTES) return false
      return true
    })
    const rejected = files.length - usable.length
    if (rejected > 0) {
      setUploadError(
        `${rejected} file${rejected === 1 ? '' : 's'} skipped — use JPG, PNG, WebP or AVIF under 10 MB.`,
      )
    }
    if (usable.length === 0) return

    const room = MAX_FILES * LAYOUT_LIMITS.itemsPerBlock - value.reduce(
      (count, block) => count + block.items.length,
      0,
    )
    const accepted = usable.slice(0, Math.max(0, room))
    if (accepted.length < usable.length) {
      setUploadError(`The gallery is full — only the first ${accepted.length} were added.`)
    }
    if (accepted.length === 0) return

    setUploading(true)
    setProgress(0)
    try {
      const uploaded: MediaView[] = []
      for (const [index, file] of accepted.entries()) {
        const mediaView = await uploadProjectImage(file, (percent) => {
          const overall = Math.round(((index + percent / 100) / accepted.length) * 100)
          setProgress(overall)
        })
        uploaded.push(mediaView)
      }
      onUploaded(uploaded)

      // Auto-arrange into the repeating rhythm: full, half, wide-left, full,
      // thirds, wide-right, … Leftovers fall into a block that fits.
      const layouts = autoArrangeLayouts(uploaded.length)
      let cursor = 0
      const produced: GalleryBlock[] = layouts.map((layout) => {
        const size = galleryLayout(layout).items
        const items = uploaded.slice(cursor, cursor + size).map(itemFor)
        cursor += size
        return { id: newBlockId(), layout, ratio: 'natural', items }
      })

      // Merge with what is already there only when the gallery was empty;
      // otherwise the new rhythm starts at the end so nothing reshuffles.
      replaceBlocks([...value, ...produced])
    } catch (cause) {
      setUploadError(
        cause instanceof Error ? cause.message : 'The upload failed — try again.',
      )
    } finally {
      setUploading(false)
      setProgress(0)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const totalItems = value.reduce((count, block) => count + block.items.length, 0)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-[13px] font-semibold text-obsidian">Gallery</p>
          <p className="text-[12px] text-obsidian/50">
            {value.length} block{value.length === 1 ? '' : 's'} · {totalItems} image
            {totalItems === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            icon={Sparkles}
            onClick={autoFillAlt}
            disabled={disabled || missingAlt === 0}
          >
            {missingAlt > 0 ? `Auto-fill alt text (${missingAlt})` : 'Alt text complete'}
          </Button>
          <Button variant="outline" size="sm" icon={Plus} onClick={addBlock} disabled={disabled}>
            Add block
          </Button>
        </div>
      </div>

      {/* Bulk drop zone */}
      <div
        onDragOver={(event) => {
          if (disabled || uploading) return
          event.preventDefault()
        }}
        onDrop={(event) => {
          if (disabled || uploading) return
          event.preventDefault()
          void acceptFiles(Array.from(event.dataTransfer.files))
        }}
        className={cn(
          'flex flex-col items-center justify-center gap-2 rounded-card-lg border border-dashed px-4 py-6 text-center transition-colors',
          uploading ? 'border-obsidian/40 bg-fog' : 'border-obsidian/20 bg-fog/50 hover:border-obsidian/40',
        )}
      >
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={ACCEPTED.join(',')}
          className="sr-only"
          onChange={(event) => void acceptFiles(Array.from(event.target.files ?? []))}
          aria-label="Add gallery images"
        />
        <ImagePlus size={20} strokeWidth={1.6} className="text-obsidian/40" aria-hidden="true" />
        {uploading ? (
          <>
            <p className="text-[13px] font-medium text-obsidian">Uploading… {progress}%</p>
            <div
              className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-obsidian/10"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Upload progress"
            >
              <div
                className="h-full bg-primary transition-[width] duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          </>
        ) : (
          <>
            <p className="text-[13px] font-medium text-obsidian">
              Drop 1–40 images here to build the gallery
            </p>
            <p className="text-[12px] text-obsidian/50">
              They are arranged into blocks automatically. JPG, PNG, WebP, AVIF · 10 MB max.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInput.current?.click()}
              disabled={disabled}
            >
              Choose files
            </Button>
          </>
        )}
        {uploadError && (
          <p className="text-[12px] font-medium text-red-700" role="alert">
            {uploadError}
          </p>
        )}
      </div>

      {value.length === 0 ? (
        <p className="rounded-card-lg bg-fog px-3 py-2 text-[12px] text-obsidian/55">
          No gallery yet. Drop images above to create the first block.
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {value.map((block, blockIndex) => {
            const def = galleryLayout(block.layout)
            const countError = blockErrors.find(
              (error) => error.path === `galleryBlocks[${blockIndex}]`,
            )?.message
            const needs = def.items

            return (
              <li
                key={block.id}
                onDragOver={(event) => {
                  if (!dragging || disabled) return
                  event.preventDefault()
                  setDropTarget(block.id)
                }}
                onDragLeave={() => setDropTarget((current) => (current === block.id ? null : current))}
                onDrop={(event) => {
                  event.preventDefault()
                  setDropTarget(null)
                  if (!dragging) return
                  const target = event.target as HTMLElement
                  const itemIndex = target.closest('[data-item-index]')
                  const to = itemIndex
                    ? Number(itemIndex.getAttribute('data-item-index'))
                    : block.items.length
                  if (Number.isNaN(to)) return
                  moveItem(dragging.blockId, dragging.index, block.id, to)
                  setDragging(null)
                }}
                className={cn(
                  'rounded-card-lg border bg-white p-3 transition-colors',
                  dropTarget === block.id ? 'border-obsidian shadow-soft' : 'border-obsidian/10',
                )}
              >
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-obsidian/45">
                    Block {blockIndex + 1}
                  </span>

                  <div
                    className="flex items-center gap-1 rounded-pill border border-obsidian/15 bg-fog/60 p-1"
                    role="group"
                    aria-label={`Layout for block ${blockIndex + 1}`}
                  >
                    {GALLERY_LAYOUTS.map((layout) => (
                      <button
                        key={layout.id}
                        type="button"
                        onClick={() => updateBlock(block.id, { layout: layout.id })}
                        disabled={disabled}
                        aria-pressed={block.layout === layout.id}
                        title={`${layout.label} — ${layout.items} image${layout.items === 1 ? '' : 's'}`}
                        className={cn(
                          'flex items-center justify-center rounded-pill p-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-obsidian disabled:opacity-40',
                          block.layout === layout.id
                            ? 'bg-primary shadow-soft'
                            : 'hover:bg-white',
                        )}
                      >
                        <LayoutGlyph id={layout.id} />
                        <span className="sr-only">{layout.label}</span>
                      </button>
                    ))}
                  </div>

                  <Select
                    label=""
                    value={block.ratio}
                    onChange={(event) =>
                      updateBlock(block.id, { ratio: event.target.value as GalleryRatio })
                    }
                    options={GALLERY_RATIOS.map((option) => ({
                      value: option.id,
                      label: option.label,
                    }))}
                    disabled={disabled}
                    aria-label={`Aspect ratio for block ${blockIndex + 1}`}
                    className="h-8 w-28 text-[12px]"
                  />

                  <div className="ml-auto flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ArrowUp}
                      onClick={() => moveBlock(blockIndex, blockIndex - 1)}
                      disabled={disabled || blockIndex === 0}
                      aria-label={`Move block ${blockIndex + 1} up`}
                      title="Move block up"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={ArrowDown}
                      onClick={() => moveBlock(blockIndex, blockIndex + 1)}
                      disabled={disabled || blockIndex === value.length - 1}
                      aria-label={`Move block ${blockIndex + 1} down`}
                      title="Move block down"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      onClick={() => removeBlock(block.id)}
                      disabled={disabled}
                      aria-label={`Delete block ${blockIndex + 1}`}
                      title="Delete block"
                    />
                  </div>
                </div>

                <div className={cn('grid gap-2', def.gridClass)}>
                  {block.items.map((item, itemIndex) => {
                    const asset = media[item.mediaId]
                    const altError = blockErrors.find(
                      (error) =>
                        error.path === `galleryBlocks[${blockIndex}].items[${itemIndex}].alt`,
                    )?.message

                    return (
                      <div
                        key={`${item.mediaId}-${itemIndex}`}
                        data-item-index={itemIndex}
                        draggable={!disabled}
                        onDragStart={() => setDragging({ blockId: block.id, index: itemIndex })}
                        onDragEnd={() => {
                          setDragging(null)
                          setDropTarget(null)
                        }}
                        className={cn(
                          'flex flex-col gap-2 rounded-card-lg border border-obsidian/10 bg-fog/50 p-2',
                          dragging?.blockId === block.id && dragging.index === itemIndex && 'opacity-50',
                        )}
                      >
                        <div className="flex items-start gap-2">
                          <span
                            className="mt-1 cursor-grab text-obsidian/30 active:cursor-grabbing"
                            title="Drag to another block"
                            aria-hidden="true"
                          >
                            <GripVertical size={14} strokeWidth={1.7} />
                          </span>
                          {asset ? (
                            <img
                              src={asset.url}
                              alt={item.alt || ''}
                              loading="lazy"
                              decoding="async"
                              className="h-20 w-full rounded-[2px] bg-white object-cover"
                            />
                          ) : (
                            <div className="flex h-20 w-full items-center justify-center rounded-[2px] bg-white text-[11px] text-obsidian/40">
                              Missing file
                            </div>
                          )}
                        </div>

                        <TextInput
                          label="Alt text"
                          value={item.alt ?? ''}
                          onChange={(event) => updateItem(block.id, itemIndex, { alt: event.target.value })}
                          placeholder="Describe the image"
                          maxLength={300}
                          error={altError}
                          disabled={disabled}
                          className="h-9 text-[12px]"
                        />

                        <div className="flex flex-wrap gap-1">
                          <ItemReplaceButton
                            disabled={disabled}
                            onPick={(chosen) =>
                              updateItem(block.id, itemIndex, {
                                mediaId: chosen.id,
                                alt: item.alt || chosen.alt || '',
                              })
                            }
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={X}
                            onClick={() => removeItem(block.id, itemIndex)}
                            disabled={disabled}
                            aria-label={`Remove image ${itemIndex + 1} from block ${blockIndex + 1}`}
                            title="Remove from this block"
                          />
                        </div>
                      </div>
                    )
                  })}

                  {block.items.length < needs && (
                    <p className="col-span-full rounded-card-lg border border-dashed border-obsidian/20 px-3 py-2 text-center text-[12px] text-obsidian/50">
                      This layout holds {needs} image{needs === 1 ? '' : 's'} — it has{' '}
                      {block.items.length}. Drop or add {needs - block.items.length} more before
                      publishing.
                    </p>
                  )}
                </div>

                {countError && (
                  <p className="mt-2 text-[12px] font-medium text-red-700" role="alert">
                    {countError}
                  </p>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

/** Opens the shared library to swap the image in one slot. */
function ItemReplaceButton({
  disabled,
  onPick,
}: {
  disabled?: boolean
  onPick: (media: MediaView) => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => setOpen(true)}
        disabled={disabled}
        title="Replace this image"
      >
        Replace
      </Button>
      <MediaPicker
        open={open}
        onClose={() => setOpen(false)}
        accept="image"
        onSelect={onPick}
      />
    </>
  )
}
