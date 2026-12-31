import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Bold,
  GripVertical,
  ImagePlus,
  Italic,
  Link2,
  List,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react'
import type { PageStyles, ProjectBlock } from '@marino/content-schema'
import { sanitizeBlockHtml } from '@marino/content-schema'
import { uploadProjectImage } from '../../api/client'
import type { ImageRef, MediaMap, MediaView } from '../../api/types'
import { useToast } from '../../providers/ToastProvider'
import { autoAltForProject, type AltSource } from '@marino/content-schema'
import { MAX_UPLOAD_BYTES } from '../../api/client'
import { Button, Select, TextInput, Textarea, Toggle } from '../ui'
import { ImageRefField } from '../../screens/ImageRefField'

/*
 * Block-based project page editor (chuech-project-editor-spec).
 *
 * Left: a canvas that looks like the live page (obsidian header, the block
 * stack in the page's background). Text blocks edit in place. Right: Add
 * content, page styles and the selected block's settings. Every block can be
 * moved with buttons (drag is an extra, never the only way) and deleted with
 * an undo. Multi-file drops upload one file at a time with per-file progress
 * and retry. Drafts autosave through the editor's existing save path; publish
 * stays explicit, so nothing here touches the live page until Publish.
 */

let blockCounter = 0
function newBlockId(): string {
  blockCounter += 1
  return `blk-${Date.now().toString(36)}-${blockCounter}`
}

type UploadItem = {
  id: string
  name: string
  file: File
  thumbnail: string | null
  progress: number
  error: string | null
  done: boolean
}

const UPLOAD_CONCURRENCY = 3

type UndoState = { block: ProjectBlock; index: number }

const BLOCK_KINDS: { type: ProjectBlock['type']; label: string }[] = [
  { type: 'text', label: 'Text' },
  { type: 'image', label: 'Image' },
  { type: 'grid', label: 'Image grid' },
  { type: 'video', label: 'Video' },
  { type: 'embed', label: 'Embed' },
  { type: 'beforeAfter', label: 'Before / after' },
]

function emptyBlock(type: ProjectBlock['type']): ProjectBlock {
  const id = newBlockId()
  switch (type) {
    case 'text':
      return { id, type, data: { html: '<p></p>' } }
    case 'image':
      return { id, type, data: { image: { mediaId: '', alt: '' } } }
    case 'grid':
      return { id, type, data: { images: [] } }
    case 'video':
      return { id, type, data: {} }
    case 'embed':
      return { id, type, data: { url: '' } }
    case 'beforeAfter':
      return { id, type, data: { before: { mediaId: '', alt: '' }, after: { mediaId: '', alt: '' } } }
  }
}

export function BlocksEditor({
  blocks,
  pageStyles,
  media,
  onChange,
  onPageStylesChange,
  onUploaded,
  onAfterUpload,
  altSource,
  header,
  disabled = false,
}: {
  blocks: ProjectBlock[]
  pageStyles: PageStyles
  media: MediaMap
  /** Functional updater so concurrent uploads never overwrite each other. */
  onChange: (update: (current: ProjectBlock[]) => ProjectBlock[]) => void
  onPageStylesChange: (styles: PageStyles) => void
  onUploaded?: (items: MediaView[]) => void
  onAfterUpload?: () => void
  altSource: AltSource
  header: { title: string; client?: string; service?: string }
  disabled?: boolean
}) {
  const { push } = useToast()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [undo, setUndo] = useState<UndoState | null>(null)
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [dragId, setDragId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const undoTimer = useRef<number | null>(null)

  const selectedIndex = blocks.findIndex((block) => block.id === selectedId)
  const selected = selectedIndex >= 0 ? blocks[selectedIndex] : null

  const updateBlock = useCallback(
    (index: number, next: ProjectBlock) => {
      onChange((current) => current.map((item, i) => (i === index ? next : item)))
    },
    [onChange],
  )

  const move = useCallback(
    (index: number, direction: -1 | 1) => {
      onChange((current) => {
        const target = index + direction
        if (target < 0 || target >= current.length) return current
        const copy = [...current]
        const [item] = copy.splice(index, 1)
        copy.splice(target, 0, item)
        return copy
      })
    },
    [onChange],
  )

  const remove = useCallback(
    (index: number) => {
      const block = blocks[index]
      if (!block) return
      if (undoTimer.current) window.clearTimeout(undoTimer.current)
      onChange((current) => current.filter((_, i) => i !== index))
      if (selectedId === block.id) setSelectedId(null)
      setUndo({ block, index })
      undoTimer.current = window.setTimeout(() => setUndo(null), 10_000)
    },
    [blocks, onChange, selectedId],
  )

  const restore = useCallback(() => {
    if (!undo) return
    onChange((current) => {
      const copy = [...current]
      copy.splice(Math.min(undo.index, copy.length), 0, undo.block)
      return copy
    })
    setSelectedId(undo.block.id)
    setUndo(null)
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
  }, [onChange, undo])

  useEffect(() => () => {
    if (undoTimer.current) window.clearTimeout(undoTimer.current)
  }, [])

  const addBlock = useCallback(
    (type: ProjectBlock['type']) => {
      const block = emptyBlock(type)
      onChange((current) => [...current, block])
      setSelectedId(block.id)
    },
    [onChange],
  )

  const runUpload = useCallback(
    async (item: UploadItem, appendAsGrid = false, totalInBatch = 1, positionInBatch = 1) => {
      setUploads((current) =>
        current.map((entry) => (entry.id === item.id ? { ...entry, error: null, progress: 0 } : entry)),
      )
      try {
        const alt = autoAltForProject(altSource, {
          index: positionInBatch,
          total: totalInBatch,
        })
        const uploaded = await uploadProjectImage(
          item.file,
          (percent) => {
            setUploads((current) =>
              current.map((entry) => (entry.id === item.id ? { ...entry, progress: percent } : entry)),
            )
          },
          alt,
          true,
        )
        onUploaded?.([uploaded])
        setUploads((current) =>
          current.map((entry) => (entry.id === item.id ? { ...entry, done: true, progress: 100 } : entry)),
        )
        const ref: ImageRef = {
          mediaId: uploaded.id,
          alt: uploaded.alt ?? alt,
          altIsAuto: true,
        }
        if (appendAsGrid) {
          onChange((current) => [
            ...current,
            { id: newBlockId(), type: 'grid', data: { images: [ref] } } as ProjectBlock,
          ])
        } else {
          onChange((current) => [
            ...current,
            { id: newBlockId(), type: 'image', data: { image: ref } } as ProjectBlock,
          ])
        }
        onAfterUpload?.()
      } catch (cause) {
        setUploads((current) =>
          current.map((entry) =>
            entry.id === item.id
              ? { ...entry, error: cause instanceof Error ? cause.message : 'Upload failed' }
              : entry,
          ),
        )
      }
    },
    [altSource, onChange, onAfterUpload, onUploaded],
  )

  const queueFiles = useCallback(
    (files: FileList | File[]) => {
      const list = [...files].filter((file) => file.type.startsWith('image/') || /\.hei[cf]$/i.test(file.name))
      if (list.length === 0) {
        push({ title: 'Only image files can be dropped here', tone: 'error' })
        return
      }
      const oversize = list.filter((file) => file.size > MAX_UPLOAD_BYTES)
      if (oversize.length > 0) {
        push({
          title: `${oversize[0].name} is over the 50 MB limit`,
          description: 'Resize or compress the file and try again.',
          tone: 'error',
        })
      }
      const accepted = list.filter((file) => file.size <= MAX_UPLOAD_BYTES)
      if (accepted.length === 0) return

      const items: UploadItem[] = accepted.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        file,
        thumbnail: URL.createObjectURL(file),
        progress: 0,
        error: null,
        done: false,
      }))
      setUploads((current) => [...current, ...items])
      // Three at a time, immediately on selection; a failure never stops the rest.
      void (async () => {
        const queue = [...items]
        const workers = Array.from({ length: Math.min(UPLOAD_CONCURRENCY, queue.length) }, async () => {
          while (queue.length > 0) {
            const next = queue.shift()
            if (!next) return
            await runUpload(next, accepted.length > 1, accepted.length, items.indexOf(next) + 1)
          }
        })
        await Promise.all(workers)
      })()
    },
    [push, runUpload],
  )

  const background = pageStyles.background ?? '#ffffff'
  const spacing = pageStyles.blockSpacing ?? 0

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      {/* Canvas ---------------------------------------------------------- */}
      <div
        className="overflow-hidden rounded-panel border border-obsidian/10"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) event.preventDefault()
        }}
        onDrop={(event) => {
          event.preventDefault()
          if (event.dataTransfer.files.length > 0) queueFiles(event.dataTransfer.files)
        }}
      >
        {/* Live-page header preview */}
        <div className="bg-obsidian px-6 py-8 text-white">
          <p className="text-[clamp(22px,3vw,34px)] font-medium leading-[1.1] tracking-[-0.02em]">
            {header.title}
          </p>
          {(header.client || header.service) && (
            <p className="mt-2 text-[12px] text-white/70">
              {[header.client, header.service].filter(Boolean).join(' · ')}
            </p>
          )}
          <span className="mt-4 inline-flex h-9 items-center rounded-pill bg-primary px-4 text-[12px] font-medium text-obsidian">
            Start a project
          </span>
        </div>

        <div style={{ background }} className="px-4 py-6 sm:px-8">
          <div className="mx-auto flex w-full max-w-[1100px] flex-col" style={{ gap: spacing }}>
            {blocks.length === 0 && (
              <p className="rounded-card-lg border border-dashed border-obsidian/20 px-4 py-10 text-center text-[13px] text-obsidian/45">
                No blocks yet. Add content on the right, or drop images here.
              </p>
            )}
            {blocks.map((block, index) => (
              <div
                key={block.id}
                draggable={!disabled}
                onDragStart={() => setDragId(block.id)}
                onDragEnd={() => setDragId(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault()
                  if (!dragId || dragId === block.id) return
                  const from = blocks.findIndex((entry) => entry.id === dragId)
                  if (from < 0) return
                  const copy = [...blocks]
                  const [item] = copy.splice(from, 1)
                  copy.splice(index, 0, item)
                  onChange(() => copy)
                  setDragId(null)
                }}
                className={[
                  'group relative rounded-card-lg p-2 transition-shadow',
                  selected?.id === block.id ? 'ring-2 ring-primary' : 'hover:ring-1 hover:ring-obsidian/15',
                  dragId === block.id ? 'opacity-50' : '',
                ].join(' ')}
                onClick={() => setSelectedId(block.id)}
              >
                <div className="absolute -top-3 right-2 z-10 flex items-center gap-1 rounded-pill bg-obsidian px-1 py-0.5 text-white shadow-soft">
                  <span className="px-1 text-[10px] font-semibold uppercase tracking-wide text-white/70">
                    {block.type}
                  </span>
                  <GripVertical size={12} className="cursor-grab text-white/50" aria-hidden="true" />
                  <button
                    type="button"
                    disabled={disabled || index === 0}
                    onClick={(event) => {
                      event.stopPropagation()
                      move(index, -1)
                    }}
                    aria-label="Move block up"
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-30"
                  >
                    <ArrowUp size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || index === blocks.length - 1}
                    onClick={(event) => {
                      event.stopPropagation()
                      move(index, 1)
                    }}
                    aria-label="Move block down"
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-30"
                  >
                    <ArrowDown size={12} />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={(event) => {
                      event.stopPropagation()
                      remove(index)
                    }}
                    aria-label="Delete block"
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/15"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <BlockCanvas
                  block={block}
                  media={media}
                  selected={selected?.id === block.id}
                  disabled={disabled}
                  onChange={(next) => updateBlock(index, next)}
                />
              </div>
            ))}
          </div>
        </div>

        {undo && (
          <div className="flex items-center justify-between gap-3 border-t border-obsidian/10 bg-fog px-4 py-2">
            <p className="text-[12px] text-obsidian/60">Block deleted.</p>
            <Button size="sm" variant="outline" icon={Undo2} onClick={restore}>
              Undo
            </Button>
          </div>
        )}
      </div>

      {/* Right panel ----------------------------------------------------- */}
      <div className="flex flex-col gap-5">
        <section className="rounded-panel border border-obsidian/10 p-4">
          <h3 className="text-[13px] font-semibold">Add content</h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {BLOCK_KINDS.map((kind) => (
              <Button
                key={kind.type}
                variant="outline"
                size="sm"
                icon={Plus}
                disabled={disabled}
                onClick={() => addBlock(kind.type)}
              >
                {kind.label}
              </Button>
            ))}
          </div>
          <div
            className="mt-3 rounded-card-lg border border-dashed border-obsidian/20 px-3 py-4 text-center"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault()
              queueFiles(event.dataTransfer.files)
            }}
          >
            <p className="text-[12px] text-obsidian/55">
              Drop images here to add them — up to 3 at a time, 10 MB recommended, 50 MB max.
              Large photos are resized automatically.
            </p>
            <Button
              variant="ghost"
              size="sm"
              icon={ImagePlus}
              className="mt-1"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
            >
              Choose files
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(event) => {
                if (event.target.files) queueFiles(event.target.files)
                event.target.value = ''
              }}
            />
          </div>
          {uploads.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {uploads.map((item) => (
                <li key={item.id} className="rounded-card-lg bg-fog/70 px-3 py-2">
                  <div className="flex items-center gap-2">
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt=""
                        className="h-9 w-9 shrink-0 rounded-card-sm object-cover"
                      />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium">
                      {item.name}
                    </span>
                    {item.done ? (
                      <span className="text-[11px] font-semibold text-obsidian/50">Done</span>
                    ) : item.error ? (
                      <button
                        type="button"
                        onClick={() => void runUpload(item)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-obsidian underline underline-offset-2"
                      >
                        <RotateCcw size={11} /> Retry
                      </button>
                    ) : (
                      <span className="text-[11px] tabular-nums text-obsidian/50">{item.progress}%</span>
                    )}
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-obsidian/10">
                    <div
                      className={['h-full rounded-full transition-all', item.error ? 'bg-red-400' : 'bg-primary'].join(' ')}
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  {item.error && <p className="mt-1 text-[11px] text-red-500">{item.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-panel border border-obsidian/10 p-4">
          <h3 className="text-[13px] font-semibold">Page styles</h3>
          <div className="mt-3 flex flex-col gap-3">
            <TextInput
              label="Background colour"
              type="color"
              value={background}
              disabled={disabled}
              onChange={(event) => onPageStylesChange({ ...pageStyles, background: event.target.value })}
            />
            <TextInput
              label="Block spacing (px)"
              type="number"
              min={0}
              max={200}
              value={String(spacing)}
              disabled={disabled}
              onChange={(event) =>
                onPageStylesChange({ ...pageStyles, blockSpacing: Math.max(0, Math.min(200, Number(event.target.value) || 0)) })
              }
              hint="0 = blocks touch, like the live case studies."
            />
          </div>
        </section>

        {selected && (
          <section className="rounded-panel border border-obsidian/10 p-4">
            <h3 className="text-[13px] font-semibold">Block settings</h3>
            <p className="mt-1 text-[11px] uppercase tracking-wide text-obsidian/40">{selected.type}</p>
            <div className="mt-3">
              <BlockSettings
                block={selected}
                media={media}
                disabled={disabled}
                onChange={(next) => updateBlock(selectedIndex, next)}
                onUploaded={onUploaded}
              />
            </div>
            <div className="mt-4 flex gap-2">
              <Button
                variant="outline"
                size="sm"
                icon={ArrowUp}
                disabled={disabled || selectedIndex === 0}
                onClick={() => move(selectedIndex, -1)}
              >
                Move up
              </Button>
              <Button
                variant="outline"
                size="sm"
                icon={ArrowDown}
                disabled={disabled || selectedIndex === blocks.length - 1}
                onClick={() => move(selectedIndex, 1)}
              >
                Move down
              </Button>
              <Button variant="danger" size="sm" icon={Trash2} disabled={disabled} onClick={() => remove(selectedIndex)}>
                Delete
              </Button>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function mediaUrl(media: MediaMap, ref: ImageRef | undefined): string | undefined {
  if (!ref?.mediaId) return undefined
  return media[ref.mediaId]?.url
}

function BlockCanvas({
  block,
  media,
  selected,
  disabled,
  onChange,
}: {
  block: ProjectBlock
  media: MediaMap
  selected: boolean
  disabled: boolean
  onChange: (block: ProjectBlock) => void
}) {
  const editableRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = editableRef.current
    if (el && document.activeElement !== el) el.innerHTML = block.type === 'text' ? block.data.html : ''
    // Only sync when the editor is not focused; typing commits on blur.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.id])

  if (block.type === 'text') {
    return (
      <div>
        {selected && !disabled && (
          <div className="mb-2 flex flex-wrap gap-1" onClick={(event) => event.stopPropagation()}>
            {[
              { label: 'Bold', icon: Bold, command: 'bold' },
              { label: 'Italic', icon: Italic, command: 'italic' },
              { label: 'Heading', icon: null, command: 'formatBlock', value: 'h2' },
              { label: 'List', icon: List, command: 'insertUnorderedList' },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                title={item.label}
                aria-label={item.label}
                onMouseDown={(event) => {
                  event.preventDefault()
                  document.execCommand(item.command, false, item.value)
                }}
                className="flex h-7 items-center gap-1 rounded-pill border border-obsidian/15 bg-white px-2 text-[11px] font-medium hover:bg-fog"
              >
                {item.icon ? <item.icon size={12} /> : item.label}
              </button>
            ))}
            <button
              type="button"
              title="Link"
              aria-label="Insert link"
              onMouseDown={(event) => {
                event.preventDefault()
                const url = window.prompt('Link URL')
                if (url) document.execCommand('createLink', false, url)
              }}
              className="flex h-7 items-center gap-1 rounded-pill border border-obsidian/15 bg-white px-2 text-[11px] font-medium hover:bg-fog"
            >
              <Link2 size={12} /> Link
            </button>
          </div>
        )}
        <div
          ref={editableRef}
          contentEditable={!disabled}
          suppressContentEditableWarning
          aria-label="Edit text block"
          className="min-h-[80px] rounded-card-lg px-2 py-1 text-[15px] leading-7 text-obsidian/85 outline-none focus:bg-fog/40 [&_h2]:text-[24px] [&_h2]:font-medium [&_h3]:text-[20px] [&_h3]:font-medium [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
          onBlur={(event) => {
            const html = sanitizeBlockHtml(event.currentTarget.innerHTML)
            if (block.type === 'text' && html !== block.data.html) {
              onChange({ ...block, data: { ...block.data, html } })
            }
          }}
          onClick={(event) => event.stopPropagation()}
        />
      </div>
    )
  }

  if (block.type === 'image') {
    const url = mediaUrl(media, block.data.image)
    return url ? (
      <img
        src={url}
        alt={block.data.image.alt ?? ''}
        className={['w-full rounded-card-lg object-cover', block.data.fullWidth ? '' : 'mx-auto'].join(' ')}
        style={block.data.width ? { maxWidth: `${block.data.width}%` } : undefined}
      />
    ) : (
      <p className="rounded-card-lg bg-fog px-4 py-8 text-center text-[12px] text-obsidian/45">
        Pick an image in Block settings.
      </p>
    )
  }

  if (block.type === 'grid') {
    return block.data.images.length > 0 ? (
      <ul className="grid grid-cols-2 gap-2">
        {block.data.images.map((image, index) => {
          const url = mediaUrl(media, image)
          return (
            <li key={index}>
              {url ? (
                <img src={url} alt={image.alt ?? ''} className="aspect-[4/3] w-full rounded-card-lg object-cover" />
              ) : (
                <span className="flex aspect-[4/3] items-center justify-center rounded-card-lg bg-fog text-[11px] text-obsidian/40">
                  No image
                </span>
              )}
            </li>
          )
        })}
      </ul>
    ) : (
      <p className="rounded-card-lg bg-fog px-4 py-8 text-center text-[12px] text-obsidian/45">
        Add images in Block settings.
      </p>
    )
  }

  if (block.type === 'video') {
    return block.data.url ? (
      <div>
        <video src={block.data.url} poster={mediaUrl(media, block.data.poster)} controls playsInline preload="metadata" className="aspect-video w-full rounded-card-lg bg-obsidian object-cover" />
        {block.data.caption ? <p className="mt-2 text-[12px] text-obsidian/50">{block.data.caption}</p> : null}
      </div>
    ) : (
      <p className="rounded-card-lg bg-fog px-4 py-8 text-center text-[12px] text-obsidian/45">
        Add a video URL or upload in Block settings.
      </p>
    )
  }

  if (block.type === 'embed') {
    return block.data.url ? (
      <div>
        <div className="aspect-video w-full overflow-hidden rounded-card-lg bg-obsidian">
          <iframe src={block.data.url} title={block.data.caption || 'Embedded content'} loading="lazy" className="h-full w-full" />
        </div>
        {block.data.caption ? <p className="mt-2 text-[12px] text-obsidian/50">{block.data.caption}</p> : null}
      </div>
    ) : (
      <p className="rounded-card-lg bg-fog px-4 py-8 text-center text-[12px] text-obsidian/45">
        Paste an allow-listed embed URL in Block settings.
      </p>
    )
  }

  // beforeAfter
  const beforeUrl = mediaUrl(media, block.data.before)
  const afterUrl = mediaUrl(media, block.data.after)
  return (
    <div className="grid grid-cols-2 gap-2">
      {[
        { url: beforeUrl, label: 'Before' },
        { url: afterUrl, label: 'After' },
      ].map((side) => (
        <figure key={side.label}>
          {side.url ? (
            <img src={side.url} alt={side.label} className="aspect-[4/3] w-full rounded-card-lg object-cover" />
          ) : (
            <span className="flex aspect-[4/3] items-center justify-center rounded-card-lg bg-fog text-[11px] text-obsidian/40">
              {side.label}: no image
            </span>
          )}
          <figcaption className="mt-1 text-[11px] text-obsidian/45">{side.label}</figcaption>
        </figure>
      ))}
    </div>
  )
}

function BlockSettings({
  block,
  media,
  disabled,
  onChange,
  onUploaded,
}: {
  block: ProjectBlock
  media: MediaMap
  disabled: boolean
  onChange: (block: ProjectBlock) => void
  onUploaded?: (items: MediaView[]) => void
}) {
  if (block.type === 'image') {
    return (
      <div className="flex flex-col gap-3">
        <ImageRefField
          label="Image"
          value={block.data.image}
          media={media}
          disabled={disabled}
          onChange={(value) => onChange({ ...block, data: { ...block.data, image: value ?? { mediaId: '', alt: '' } } })}
          onMedia={(chosen) => onUploaded?.([chosen])}
        />
        <TextInput
          label="Width (% of column)"
          type="number"
          min={10}
          max={100}
          value={String(block.data.width ?? 100)}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              ...block,
              data: { ...block.data, width: Math.max(10, Math.min(100, Number(event.target.value) || 100)) },
            })
          }
        />
        <Toggle
          label="Full width"
          checked={block.data.fullWidth ?? false}
          disabled={disabled}
          onChange={(checked) => onChange({ ...block, data: { ...block.data, fullWidth: checked } })}
        />
      </div>
    )
  }

  if (block.type === 'text') {
    return (
      <div className="flex flex-col gap-3">
        <Select
          label="Alignment"
          value={block.data.align ?? 'left'}
          disabled={disabled}
          options={[
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Centre' },
            { value: 'right', label: 'Right' },
          ]}
          onChange={(event) =>
            onChange({ ...block, data: { ...block.data, align: event.target.value as 'left' | 'center' | 'right' } })
          }
        />
        <Textarea
          label="Content (HTML)"
          value={block.data.html}
          disabled={disabled}
          rows={5}
          hint="Edit directly on the canvas, or paste restricted HTML here. It is sanitised on save."
          onChange={(event) => onChange({ ...block, data: { ...block.data, html: event.target.value } })}
          onBlur={(event) =>
            onChange({ ...block, data: { ...block.data, html: sanitizeBlockHtml(event.target.value) } })
          }
        />
      </div>
    )
  }

  if (block.type === 'grid') {
    return (
      <div className="flex flex-col gap-3">
        {block.data.images.map((image, index) => (
          <div key={index} className="rounded-card-lg border border-obsidian/10 p-3">
            <ImageRefField
              label={`Image ${index + 1}`}
              value={image}
              media={media}
              disabled={disabled}
              onChange={(value) => {
                const images = [...block.data.images]
                images[index] = value ?? { mediaId: '', alt: '' }
                onChange({ ...block, data: { images } })
              }}
              onMedia={(chosen) => onUploaded?.([chosen])}
            />
            <Button
              variant="ghost"
              size="sm"
              icon={Trash2}
              disabled={disabled}
              className="mt-2"
              onClick={() => onChange({ ...block, data: { images: block.data.images.filter((_, i) => i !== index) } })}
            >
              Remove image
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          icon={Plus}
          disabled={disabled || block.data.images.length >= 8}
          onClick={() =>
            onChange({ ...block, data: { images: [...block.data.images, { mediaId: '', alt: '' }] } })
          }
        >
          Add image (max 8)
        </Button>
      </div>
    )
  }

  if (block.type === 'video') {
    return (
      <div className="flex flex-col gap-3">
        <TextInput
          label="Video URL"
          value={block.data.url ?? ''}
          disabled={disabled}
          placeholder="https://…"
          hint="An uploaded file URL or an allow-listed video host."
          onChange={(event) => onChange({ ...block, data: { ...block.data, url: event.target.value } })}
        />
        <ImageRefField
          label="Poster image"
          value={block.data.poster ?? null}
          media={media}
          disabled={disabled}
          onChange={(value) => onChange({ ...block, data: { ...block.data, poster: value ?? undefined } })}
          onMedia={(chosen) => onUploaded?.([chosen])}
        />
        <TextInput
          label="Caption"
          value={block.data.caption ?? ''}
          disabled={disabled}
          maxLength={300}
          onChange={(event) => onChange({ ...block, data: { ...block.data, caption: event.target.value } })}
        />
      </div>
    )
  }

  if (block.type === 'embed') {
    return (
      <div className="flex flex-col gap-3">
        <TextInput
          label="Embed URL"
          value={block.data.url}
          disabled={disabled}
          placeholder="https://www.youtube.com/embed/…"
          hint="Only allow-listed hosts (YouTube, Vimeo, Google Maps) are accepted."
          onChange={(event) => onChange({ ...block, data: { url: event.target.value } })}
        />
        <TextInput
          label="Caption"
          value={block.data.caption ?? ''}
          disabled={disabled}
          maxLength={300}
          onChange={(event) => onChange({ ...block, data: { ...block.data, caption: event.target.value } })}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <ImageRefField
        label="Before image"
        value={block.data.before}
        media={media}
        disabled={disabled}
        onChange={(value) => onChange({ ...block, data: { ...block.data, before: value ?? { mediaId: '', alt: '' } } })}
        onMedia={(chosen) => onUploaded?.([chosen])}
      />
      <ImageRefField
        label="After image"
        value={block.data.after}
        media={media}
        disabled={disabled}
        onChange={(value) => onChange({ ...block, data: { ...block.data, after: value ?? { mediaId: '', alt: '' } } })}
        onMedia={(chosen) => onUploaded?.([chosen])}
      />
      <TextInput
        label="Alt text"
        value={block.data.alt ?? ''}
        disabled={disabled}
        maxLength={300}
        onChange={(event) => onChange({ ...block, data: { ...block.data, alt: event.target.value } })}
      />
      <TextInput
        label="Caption"
        value={block.data.caption ?? ''}
        disabled={disabled}
        maxLength={300}
        onChange={(event) => onChange({ ...block, data: { ...block.data, caption: event.target.value } })}
      />
    </div>
  )
}
