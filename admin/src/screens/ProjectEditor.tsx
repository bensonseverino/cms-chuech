import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useApi } from '../hooks/useApi'
import { useUnsavedChanges } from '../hooks/useUnsavedChanges'
import { useAuth } from '../providers/AuthProvider'
import { useToast } from '../providers/ToastProvider'
import { api, errorMessage, queryString } from '../api/client'
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Lock,
  Save,
  Trash2,
} from 'lucide-react'
import {
  Button,
  ConfirmDialog,
  ErrorState,
  FieldErrors,
  LoadingRows,
  PageHeader,
  Panel,
  PanelHeading,
  Modal,
  SearchInput,
  Select,
  Textarea,
  TextInput,
} from '../components/ui'
import { ImageRefField } from './ImageRefField'
import { CustomPreviewPanel } from '../components/CustomPreviewPanel'
import { ServicesPicker } from '../components/project/ServicesPicker'
import { StorySectionsField } from '../components/project/StorySectionsField'
import { GalleryBlocksField } from '../components/project/GalleryBlocksField'
import { firstError, type FieldErrorLike } from '../components/project/errors'
import type {
  ImageRef,
  MediaMap,
  MediaView,
  ProjectServices,
  ProjectView,
  ReviewListResponse,
  ReviewView,
} from '../api/types'
import type { GalleryBlock, PageStyles, ProjectBlock, StorySection } from '@marino/content-schema'
import { BlocksEditor } from '../components/project/BlocksEditor'
import { refreshAutoAlts } from '../lib/auto-alt'
import { PROJECT_LIMITS, slugify } from '@marino/content-schema'

/*
 * Project editor, rebuilt as ONE page in the bagel-bar order (spec §4):
 * Basics, Services, Hero, Thumbnail, Story panels, Gallery, Related,
 * Testimonial, SEO, Publishing — with a sticky bar holding Save draft /
 * Publish / Preview.
 *
 * Two rules shape the code:
 *   * every hook runs before any early return (the old file called `useMemo`
 *     after three of them, which is a real rules-of-hooks bug), and
 *   * `form` round-trips the COMPLETE payload, including `introHtml` and the
 *     `feature*` fields this form has no inputs for, so a save never quietly
 *     drops content an owner entered (hard rule 1).
 */

type Form = {
  title: string
  slug: string
  clientName: string
  industry: string
  year: number
  categories: string[]
  services: ProjectServices
  customTags: string[]
  isFeatured: boolean
  position: number
  cardImage: ImageRef | null
  heroType: 'image' | 'video'
  heroImage: ImageRef | null
  heroImageMobile: ImageRef | null
  heroVideoUrl: string
  heroLead: string
  heroBody: string
  introHtml: string
  featureHeading: string
  featureText: string
  featureImage: ImageRef | null
  sections: StorySection[]
  gallery: ImageRef[]
  galleryBlocks: GalleryBlock[]
  blocks: ProjectBlock[]
  pageStyles: PageStyles
  testimonialQuote: string
  testimonialAuthor: string
  testimonialCompany: string
  reviewId: string | null
  relatedMode: 'auto' | 'manual'
  relatedIds: string[]
  seoTitle: string
  seoDescription: string
  ogImage: ImageRef | null
}

const emptyForm: Form = {
  title: '',
  slug: '',
  clientName: '',
  industry: '',
  year: new Date().getFullYear(),
  categories: [],
  services: { selected: [], subServices: {} },
  customTags: [],
  isFeatured: false,
  position: 0,
  cardImage: null,
  heroType: 'image',
  heroImage: null,
  heroImageMobile: null,
  heroVideoUrl: '',
  heroLead: '',
  heroBody: '',
  introHtml: '',
  featureHeading: '',
  featureText: '',
  featureImage: null,
  sections: [],
  gallery: [],
  galleryBlocks: [],
  blocks: [],
  pageStyles: {},
  testimonialQuote: '',
  testimonialAuthor: '',
  testimonialCompany: '',
  reviewId: null,
  relatedMode: 'auto',
  relatedIds: [],
  seoTitle: '',
  seoDescription: '',
  ogImage: null,
}

function formFromView(view: ProjectView): Form {
  return {
    title: view.title ?? '',
    slug: view.slug ?? '',
    clientName: view.clientName ?? '',
    industry: view.industry ?? '',
    year: view.year ?? new Date().getFullYear(),
    categories: view.categories.map((category) => category.slug),
    services: {
      selected: view.services?.selected ?? [],
      subServices: view.services?.subServices ?? {},
      ...(view.services?.primary ? { primary: view.services.primary } : {}),
    },
    customTags: view.customTags ?? [],
    isFeatured: view.isFeatured ?? false,
    position: view.position ?? 0,
    cardImage: view.cardImage ?? null,
    heroType: view.heroType ?? 'image',
    heroImage: view.heroImage ?? null,
    heroImageMobile: view.heroImageMobile ?? null,
    heroVideoUrl: view.heroVideoUrl ?? '',
    heroLead: view.heroLead ?? '',
    heroBody: view.heroBody ?? '',
    introHtml: view.introHtml ?? '',
    featureHeading: view.featureHeading ?? '',
    featureText: view.featureText ?? '',
    featureImage: view.featureImage ?? null,
    sections: view.sections ?? [],
    gallery: view.gallery ?? [],
    galleryBlocks: view.galleryBlocks ?? [],
    blocks: view.blocks ?? [],
    pageStyles: view.pageStyles ?? {},
    testimonialQuote: view.testimonialQuote ?? '',
    testimonialAuthor: view.testimonialAuthor ?? '',
    testimonialCompany: view.testimonialCompany ?? '',
    reviewId: view.reviewId ?? null,
    relatedMode: view.relatedMode ?? 'auto',
    relatedIds: view.relatedIds ?? [],
    seoTitle: view.seoTitle ?? '',
    seoDescription: view.seoDescription ?? '',
    ogImage: view.ogImage ?? null,
  }
}

/**
 * The exact body the admin API accepts. Keys absent here are simply not
 * sent, which for `cardImage`/`heroImage`/… means "cleared" — the same
 * omission-as-clear semantics the server documents.
 */
function payloadOf(form: Form): Record<string, unknown> {
  return {
    title: form.title,
    slug: form.slug,
    clientName: form.clientName,
    industry: form.industry,
    year: form.year,
    categories: form.categories,
    services: form.services,
    customTags: form.customTags,
    isFeatured: form.isFeatured,
    position: form.position,
    ...(form.cardImage ? { cardImage: form.cardImage } : {}),
    heroType: form.heroType,
    ...(form.heroImage ? { heroImage: form.heroImage } : {}),
    ...(form.heroImageMobile ? { heroImageMobile: form.heroImageMobile } : {}),
    heroVideoUrl: form.heroVideoUrl,
    heroLead: form.heroLead,
    heroBody: form.heroBody,
    introHtml: form.introHtml,
    featureHeading: form.featureHeading,
    featureText: form.featureText,
    ...(form.featureImage ? { featureImage: form.featureImage } : {}),
    sections: form.sections,
    gallery: form.gallery,
    galleryBlocks: form.galleryBlocks,
    blocks: form.blocks,
    pageStyles: form.pageStyles,
    testimonialQuote: form.testimonialQuote,
    testimonialAuthor: form.testimonialAuthor,
    testimonialCompany: form.testimonialCompany,
    reviewId: form.reviewId ?? null,
    relatedMode: form.relatedMode,
    relatedIds: form.relatedIds,
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    ...(form.ogImage ? { ogImage: form.ogImage } : {}),
  }
}

/** Plain-text stand-in for the SEO description default. */
function descriptionFrom(form: Form): string {
  const first = form.sections[0]?.body ?? form.introHtml ?? ''
  const text = first.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  return text.slice(0, 155)
}

type EditorData = {
  item: ProjectView
  media: MediaMap
  categories: { id: string; slug: string; label: string }[]
}

export default function ProjectEditor() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const isNew = id === 'new'
  const isValidId = Boolean(id && id !== 'new')

  const { me } = useAuth()
  const { push } = useToast()

  const { data, error: fetchError, loading, reload } = useApi<EditorData>(
    isValidId ? `/api/admin/projects/${id}` : null,
  )
  const { data: listData } = useApi<{ items: ProjectView[] }>(
    `/api/admin/projects${queryString({ limit: 100 })}`,
  )
  const { data: reviewsData, reload: reloadReviews } = useApi<ReviewListResponse>('/reviews')

  const [form, setForm] = useState<Form>(emptyForm)
  const [media, setMedia] = useState<MediaMap>({})
  const [saving, setSaving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [actionError, setActionError] = useState<Error | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrorLike[]>([])
  const [errorMap, setErrorMap] = useState<Record<string, string>>({})
  const errorFor = (field: string): string | undefined =>
    errorMap[field] ?? firstError(fieldErrors, field)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [previewActive, setPreviewActive] = useState(false)
  const [previewProject, setPreviewProject] = useState<Record<string, unknown> | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [testimonialOpen, setTestimonialOpen] = useState(false)
  const [reviewQuery, setReviewQuery] = useState('')
  const [createReviewOpen, setCreateReviewOpen] = useState(false)
  const [newReview, setNewReview] = useState({ quote: '', authorName: '', company: '' })
  const [creatingReview, setCreatingReview] = useState(false)

  // Latest-value refs. Written from effects (never during render) so the
  // autosave interval and the blur handler always see the current draft.
  const formRef = useRef(form)
  const dirtyRef = useRef(false)
  const busyRef = useRef(false)

  useEffect(() => {
    formRef.current = form
  }, [form])

  useEffect(() => {
    dirtyRef.current = dirty
  }, [dirty])

  useUnsavedChanges(dirty, 'You have unsaved changes. Leave without saving?')

  /*
   * Seed the draft from the fetched payload with the "adjust state during
   * render" pattern instead of an effect: the effect version fires an extra
   * render pass on every reload, and a reload happens after every save.
   */
  const [seeded, setSeeded] = useState<EditorData | null>(null)
  if (data && data !== seeded) {
    setSeeded(data)
    setForm(formFromView(data.item))
    setMedia(data.media ?? {})
    setActionError(null)
    setFieldErrors([])
    setDirty(false)
  }

  const update = useCallback(
    <K extends keyof Form>(
      key: K,
      value: Form[K] | ((current: Form[K]) => Form[K]),
    ) => {
      setForm((current) => ({
        ...current,
        [key]: typeof value === 'function' ? (value as (c: Form[K]) => Form[K])(current[key]) : value,
      }))
      setDirty(true)
      dirtyRef.current = true
      setActionError(null)
      setFieldErrors([])
    },
    [],
  )

  const mergeMedia = useCallback((incoming: MediaMap | undefined) => {
    if (!incoming) return
    setMedia((current) => ({ ...current, ...incoming }))
  }, [])

  const save = useCallback(
    async (formToSave: Form, options: { quiet?: boolean } = {}) => {
      if (!isValidId || busyRef.current) return false
      busyRef.current = true
      setSaving(true)
      setActionError(null)
      setFieldErrors([])
      setErrorMap({})
      try {
        const response = await api.put<{ item: ProjectView; media: MediaMap }>(
          `/api/admin/projects/${id}`,
          payloadOf(formToSave),
        )
        // Merge, never replace: a full reload here would reset every input
        // under the owner's cursor mid-sentence.
        mergeMedia(response.media)
        setDirty(false)
        dirtyRef.current = false
        setSavedAt(Date.now())
        if (!options.quiet) push('Draft saved')
        return true
      } catch (cause) {
        setActionError(new Error(errorMessage(cause)))
        setFieldErrors(
          (cause as { fields?: FieldErrorLike[] }).fields ?? [],
        )
        setErrorMap((cause as { errors?: Record<string, string> }).errors ?? {})
        if (options.quiet) push({ title: errorMessage(cause), tone: 'error' })
        return false
      } finally {
        setSaving(false)
        busyRef.current = false
      }
    },
    [id, isValidId, mergeMedia, push],
  )

  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  }, [save])

  // Autosave every 5 seconds while there is something to write (spec §3).
  useEffect(() => {
    if (!isValidId) return
    const timer = window.setInterval(() => {
      if (dirtyRef.current && !busyRef.current) {
        void saveRef.current(formRef.current, { quiet: true })
      }
    }, 5_000)
    return () => window.clearInterval(timer)
  }, [isValidId])

  // Refresh auto alt text when the project's own content changes (spec §4.5).
  // Skip the initial mount; hand-edited alt text is never overwritten.
  const altSourceReady = useRef(false)
  useEffect(() => {
    if (!altSourceReady.current) {
      altSourceReady.current = true
      return
    }
    const next = refreshAutoAlts(formRef.current)
    if (next !== formRef.current) {
      setForm(next)
      dirtyRef.current = true
    }
  }, [form.title, form.introHtml, form.heroBody, form.heroLead, form.services.selected, form.categories])

  // …and on blur, so a short session is never lost to a closed tab.
  const handleBlur = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      const next = event.relatedTarget
      if (next instanceof HTMLElement && next.closest('[data-sticky-bar]')) return
      if (dirtyRef.current && !busyRef.current) {
        void saveRef.current(formRef.current, { quiet: true })
      }
    },
    [],
  )

  const publish = useCallback(async () => {
    if (!isValidId || busyRef.current) return
    setPublishing(true)
    setActionError(null)
    setFieldErrors([])
    setErrorMap({})
    try {
      if (dirtyRef.current) {
        const ok = await saveRef.current(formRef.current, { quiet: true })
        if (!ok) return
      }
      await api.post(`/api/admin/projects/${id}/publish`)
      push({ title: 'Published', description: `/${formRef.current.slug}` })
      setPreviewActive(false)
      setPreviewProject(null)
      reload()
    } catch (cause) {
      setActionError(new Error(errorMessage(cause)))
      setFieldErrors((cause as { fields?: FieldErrorLike[] }).fields ?? [])
      const errors = (cause as { errors?: Record<string, string> }).errors ?? {}
      setErrorMap(errors)
      // Scroll to the first problem on Publish (spec §3), without clearing the form.
      const firstKey = Object.keys(errors)[0]
      if (firstKey) {
        window.setTimeout(() => {
          document
            .querySelector(`[data-error-field="${firstKey}"]`)
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }, 50)
      }
    } finally {
      setPublishing(false)
    }
  }, [id, isValidId, push, reload])

  const unpublish = useCallback(async () => {
    if (!isValidId) return
    try {
      await api.post(`/api/admin/projects/${id}/unpublish`)
      push('Unpublished')
      reload()
    } catch (cause) {
      setActionError(new Error(errorMessage(cause)))
    }
  }, [id, isValidId, push, reload])

  const duplicate = useCallback(async () => {
    if (!isValidId) return
    try {
      const response = await api.post<{ id?: string; item?: { id?: string } }>(
        `/api/admin/projects/${id}/duplicate`,
      )
      push('Duplicated')
      const newId = response?.id ?? response?.item?.id
      if (newId) navigate(`/projects/${newId}`, { replace: true })
      else reload()
    } catch (cause) {
      push({ title: errorMessage(cause), tone: 'error' })
    }
  }, [id, isValidId, push, navigate, reload])

  const remove = useCallback(async () => {
    if (!isValidId) return
    setDeleting(true)
    try {
      await api.delete(`/api/admin/projects/${id}`)
      push('Deleted')
      navigate('/projects', { replace: true })
    } catch (cause) {
      push({ title: errorMessage(cause), tone: 'error' })
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }, [id, isValidId, push, navigate])

  const create = useCallback(async () => {
    if (!form.title.trim()) {
      push({ title: 'Enter a project title', tone: 'error' })
      return
    }
    setSaving(true)
    try {
      const response = await api.post<{ item: ProjectView }>('/api/admin/projects', {
        title: form.title,
        slug: form.slug || slugify(form.title),
      })
      push('Project created')
      navigate(`/projects/${response.item.id}`, { replace: true })
    } catch (cause) {
      push({ title: errorMessage(cause), tone: 'error' })
    } finally {
      setSaving(false)
    }
  }, [form.title, form.slug, push, navigate])

  const slugChanged = useCallback(
    (value: string) => {
      const trimmed = value.trim()
      const cleaned = slugify(trimmed)
      const candidate =
        trimmed && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(trimmed) ? trimmed : cleaned
      update('slug', candidate)
    },
    [update],
  )

  const activatePreview = useCallback(async () => {
    if (!isValidId || !formRef.current.slug) return
    setPreviewLoading(true)
    try {
      const token = await api.post<{ token: string; url: string; expiresAt: number }>(
        '/api/admin/preview-token',
        { slug: formRef.current.slug },
      )
      const response = await fetch(token.url)
      if (!response.ok) throw new Error('Preview fetch failed')
      const draft = (await response.json()) as { data?: unknown }
      setPreviewProject((draft.data ?? draft) as Record<string, unknown>)
      setPreviewActive(true)
      push('Preview opened')
    } catch (cause) {
      push({ title: errorMessage(cause), tone: 'error' })
    } finally {
      setPreviewLoading(false)
    }
  }, [isValidId, push])

  const createReview = useCallback(async () => {
    const quote = newReview.quote.trim()
    const authorName = newReview.authorName.trim()
    if (!quote || !authorName) {
      push({ tone: 'error', title: 'A review needs a quote and an author name' })
      return
    }
    setCreatingReview(true)
    try {
      const response = await api.post<{ item: ReviewView | null }>('/reviews', {
        quote,
        authorName,
        company: newReview.company.trim(),
        isVisible: true,
      })
      if (response.item) update('reviewId', response.item.id)
      setCreateReviewOpen(false)
      setNewReview({ quote: '', authorName: '', company: '' })
      reloadReviews()
      push({ title: 'Review added and selected' })
    } catch (cause) {
      push({
        tone: 'error',
        title: 'Could not create the review',
        description: errorMessage(cause),
      })
    } finally {
      setCreatingReview(false)
    }
  }, [newReview, push, reloadReviews, update])

  const canPublish = me?.capabilities.publish ?? false
  const canDelete = me?.capabilities.deleteContent ?? false
  const status = data?.item.status ?? 'draft'
  const hasPublished = status === 'published'
  const siteOrigin = (me?.siteOrigin ?? '').replace(/\/+$/, '')

  // ---- data derived from the fetches (no hooks below this line) -------------
  const view = data?.item
  // Local media includes freshly uploaded files; merge with the API's map so
  // new uploads appear in the canvas immediately without a reload.
  const mediaMap = { ...media, ...(data?.media ?? {}) }
  const allItems = listData?.items ?? []
  const publishedItems = allItems.filter((item) => item.status === 'published')

  const industrySuggestions = [...new Set(
    allItems
      .map((item) => item.industry?.trim())
      .filter((value): value is string => Boolean(value)),
  )].sort()

  const isLegacy = view?.layoutVersion === 1

  const heroAsset: MediaView | null = form.heroImage
    ? (mediaMap[form.heroImage.mediaId] ?? null)
    : null

  const titleError = firstError(fieldErrors, 'title')
  const slugError = firstError(fieldErrors, 'slug')
  const yearError = firstError(fieldErrors, 'year')

  const saveLabel = saving
    ? 'Saving…'
    : dirty
      ? 'Unsaved changes'
      : savedAt
        ? 'Saved'
        : 'All changes saved'

  if (isNew) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader
          backTo="/projects"
          backLabel="Projects"
          eyebrow="Projects"
          title="New project"
        />
        <Panel>
          <PanelHeading
            title="Create a project"
            description="Start from the new format: two blank story panels, this year, no services yet."
          />
          <div className="flex flex-col gap-4">
            <TextInput
              label="Title"
              value={form.title}
              onChange={(event) => update('title', event.target.value)}
              placeholder="My project"
              maxLength={PROJECT_LIMITS.title}
              error={titleError}
            />
            <TextInput
              label="Slug"
              value={form.slug}
              onChange={(event) => slugChanged(event.target.value)}
              placeholder="my-project"
              hint="Lowercase letters, numbers and hyphens. Auto-generated from the title if left blank."
            />
            <div className="flex gap-2">
              <Button onClick={() => void create()} loading={saving}>
                Create and edit
              </Button>
              <Button variant="outline" onClick={() => navigate('/projects', { replace: true })}>
                Cancel
              </Button>
            </div>
          </div>
        </Panel>
      </div>
    )
  }

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-4xl">
        <LoadingRows />
      </div>
    )
  }

  if ((fetchError && !data) || (!data && !loading)) {
    return (
      <div className="mx-auto max-w-4xl">
        <ErrorState
          error={fetchError ?? new Error('This project does not exist or you do not have access.')}
          onRetry={reload}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 pb-6" onBlurCapture={handleBlur}>
      <PageHeader
        backTo="/projects"
        backLabel="Projects"
        eyebrow="Projects"
        title={form.title || view?.title || 'Untitled project'}
        description={
          form.slug ? `Editing /work/${form.slug}.` : 'This project has no slug; set one in Basics.'
        }
        actions={
          <>
            {hasPublished && siteOrigin && (
              <a
                href={`${siteOrigin}/work/${view?.slug ?? form.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center gap-2 rounded-button border border-obsidian/15 bg-white px-5 text-sm font-medium text-obsidian transition-colors hover:bg-fog"
              >
                <ExternalLink size={15} strokeWidth={1.7} aria-hidden="true" />
                View
              </a>
            )}
            {canDelete && (
              <Button variant="ghost" icon={Copy} onClick={() => void duplicate()} disabled={saving || publishing}>
                Duplicate
              </Button>
            )}
            {canPublish && hasPublished && (
              <Button
                variant="outline"
                icon={Lock}
                onClick={() => void unpublish()}
                disabled={saving || publishing}
              >
                Unpublish
              </Button>
            )}
            {canDelete && (
              <Button
                variant="ghost"
                icon={Trash2}
                onClick={() => setConfirmDelete(true)}
                disabled={saving || publishing}
              >
                Delete
              </Button>
            )}
          </>
        }
      />

      {isLegacy && (
        <div className="rounded-card-lg border border-lavender/60 bg-lavender/15 px-4 py-3 text-[13px] leading-6 text-obsidian">
          <span className="font-semibold">This project uses the old layout.</span> Saving will
          update it to the new format — its current content is converted on the way in, and nothing
          already entered is lost.
        </div>
      )}

      {actionError && (
        <div className="flex items-start gap-3 rounded-panel border border-obsidian/10 bg-obsidian/5 p-4 text-obsidian">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-obsidian" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold text-obsidian">Could not save</p>
            <p className="mt-1 text-[13px] leading-5 text-obsidian/70">{actionError.message}</p>
          </div>
        </div>
      )}

      {(fieldErrors.length > 0 || Object.keys(errorMap).length > 0) && (
        <div
          data-error-field="summary"
          className="rounded-panel border border-obsidian/10 bg-obsidian/5 p-4 text-obsidian"
        >
          <p className="text-[13px] font-semibold">Fix these before publishing</p>
          <ul className="mt-2 flex flex-col gap-1">
            {Object.entries(errorMap).map(([field, message]) => (
              <li key={field}>
                <button
                  type="button"
                  onClick={() =>
                    document
                      .querySelector(`[data-error-field="${field}"]`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  }
                  className="text-left text-[13px] leading-5 text-obsidian/80 underline decoration-obsidian/25 underline-offset-4 hover:decoration-obsidian"
                >
                  {message}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {fieldErrors.length > 0 && <FieldErrors errors={fieldErrors} />}

      {previewActive && siteOrigin && (
        <div>
          <CustomPreviewPanel
            siteOrigin={siteOrigin}
            slug={form.slug}
            projectData={previewProject}
            isActive={previewActive}
            onError={(message) => push({ title: message, tone: 'error' })}
          />
        </div>
      )}

      {/* 1 — Basics */}
      <Panel>
        <PanelHeading title="Basics" description="What the project is called and where it sits." />
        <div className="flex flex-col gap-4">
          <TextInput
            label="Title"
            value={form.title}
            onChange={(event) => update('title', event.target.value)}
            placeholder="Everything Yarn"
            maxLength={PROJECT_LIMITS.title}
            error={errorFor('title') ?? titleError}
            required
          />
          <TextInput
            label="Slug"
            value={form.slug}
            onChange={(event) => slugChanged(event.target.value)}
            placeholder="everything-yarn"
            hint="Lowercase letters, numbers and hyphens. Unique across projects."
            error={slugError}
          />
          <TextInput
            label="Client"
            value={form.clientName}
            onChange={(event) => update('clientName', event.target.value)}
            placeholder="Everything Yarn"
            maxLength={PROJECT_LIMITS.clientName}
            hint="Optional."
          />
          <div className="flex flex-col gap-1.5">
            <label htmlFor="project-industry" className="text-[13px] font-semibold text-obsidian">
              Industry
            </label>
            <input
              id="project-industry"
              list="project-industry-suggestions"
              value={form.industry}
              onChange={(event) => update('industry', event.target.value)}
              placeholder="Food & Beverage"
              maxLength={PROJECT_LIMITS.industry}
              className="h-11 w-full rounded-input border border-obsidian/15 bg-white px-4 text-sm text-obsidian placeholder:text-obsidian/35"
            />
            <datalist id="project-industry-suggestions">
              {industrySuggestions.map((value) => (
                <option key={value} value={value} />
              ))}
            </datalist>
            <p className="text-[12px] text-obsidian/55">
              Shown as the small label beside the first story panel. Leave blank to hide it.
            </p>
          </div>
          <TextInput
            label="Year"
            type="number"
            min={PROJECT_LIMITS.yearMin}
            max={PROJECT_LIMITS.yearMax}
            value={form.year}
            onChange={(event) => update('year', Number(event.target.value))}
            hint="Shown as “Project year — 2025” beside the second panel."
            error={yearError}
          />
        </div>
      </Panel>

      {/* 2 — Services */}
      <div data-error-field="services">
      <Panel>
        <PanelHeading
          title="Project type — services we provided"
          description="Drives the Services pages and the tag pills on the project page."
        />
        <ServicesPicker
          value={form.services}
          onChange={(services) => update('services', services)}
          customTags={form.customTags}
          onCustomTags={(customTags) => update('customTags', customTags)}
          siteOrigin={siteOrigin}
          errors={fieldErrors}
        />
        {form.categories.filter((slug) => !(form.services.selected ?? []).includes(slug)).length >
          0 && (
          <div className="rounded-card-lg border border-obsidian/10 bg-fog/60 px-4 py-3">
            <p className="text-[12px] font-semibold text-obsidian">Also tagged</p>
            <p className="mt-1 text-[12px] leading-5 text-obsidian/55">
              These labels predate the catalog and are kept exactly as they are — they render as
              pills but have no Services page of their own:{' '}
              {form.categories
                .filter((slug) => !(form.services.selected ?? []).includes(slug))
                .join(', ')}
              .
            </p>
          </div>
        )}
      </Panel>

      </div>

      {/* 3 — Hero */}
      <Panel>
        <PanelHeading
          title="Hero"
          description="The full-bleed image or looping video at the top of the page."
        />
        <div className="flex flex-col gap-4">
          <Select
            label="Hero type"
            value={form.heroType}
            onChange={(event) => update('heroType', event.target.value as 'image' | 'video')}
            options={[
              { value: 'image', label: 'Image' },
              { value: 'video', label: 'Video' },
            ]}
          />
          {form.heroType === 'image' ? (
            <>
              <ImageRefField
                label="Hero image"
                value={form.heroImage}
                onChange={(value) => update('heroImage', value)}
                media={mediaMap}
                onMedia={(chosen) =>
                  update('heroImage', { mediaId: chosen.id, alt: chosen.alt, focalX: 50, focalY: 50 })
                }
              />
              <ImageRefField
                label="Mobile hero (below 768px)"
                value={form.heroImageMobile}
                onChange={(value) => update('heroImageMobile', value)}
                media={mediaMap}
                onMedia={(chosen) =>
                  update('heroImageMobile', {
                    mediaId: chosen.id,
                    alt: chosen.alt,
                    focalX: 50,
                    focalY: 50,
                  })
                }
              />
            </>
          ) : (
            <TextInput
              label="Video URL"
              value={form.heroVideoUrl}
              onChange={(event) => update('heroVideoUrl', event.target.value)}
              placeholder="https://ik.imagekit.io/..."
              hint="Must be an https:// URL from an allowed host. A poster image is required."
            />
          )}
          <Textarea
            label="Hero lead"
            value={form.heroLead}
            onChange={(event) => update('heroLead', event.target.value)}
            placeholder="A one-line hook that sits above the hero body."
            maxLength={PROJECT_LIMITS.heroLead}
            counter={`${form.heroLead.length}/${PROJECT_LIMITS.heroLead}`}
          />
          <Textarea
            label="Hero body"
            value={form.heroBody}
            onChange={(event) => update('heroBody', event.target.value)}
            placeholder="The hero section body copy."
            maxLength={PROJECT_LIMITS.heroBody}
            counter={`${form.heroBody.length}/${PROJECT_LIMITS.heroBody}`}
            hint="Optional."
          />
          {heroAsset && (
            <div className="rounded-panel border border-obsidian/10 bg-white p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-obsidian/50">
                Hero preview
              </p>
              <img
                src={heroAsset.url}
                alt={form.heroImage?.alt ?? ''}
                className="h-24 w-32 rounded bg-obsidian/5 object-cover"
              />
              <div className="mt-2 flex items-center gap-3 text-[12px] text-obsidian/50">
                <span>
                  {heroAsset.width}×{heroAsset.height}
                </span>
                {heroAsset.variants.length > 1 && (
                  <span>{heroAsset.variants.map((variant) => `${variant.w}w`).join(', ')}</span>
                )}
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* 4 — Card thumbnail */}
      <div data-error-field="coverImage">
      <Panel>
        <PanelHeading
          title="Card thumbnail"
          description="Used on the work listing and More Works. Falls back to the hero when empty."
        />
        {errorFor('coverImage') ? (
          <p className="mb-3 text-[13px] font-medium text-obsidian">{errorFor('coverImage')}</p>
        ) : null}
        <ImageRefField
          label="Thumbnail"
          value={form.cardImage}
          onChange={(value) => update('cardImage', value)}
          media={mediaMap}
          onMedia={(chosen) =>
            update('cardImage', { mediaId: chosen.id, alt: chosen.alt, focalX: 50, focalY: 50 })
          }
        />
      </Panel>

      </div>

      {/* 5 — Story panels */}
      <Panel>
        <PanelHeading
          title="Story panels"
          description="The stacked two-column panels. New projects start with The Context and The Solution."
        />
        <StorySectionsField
          value={form.sections}
          onChange={(sections) => update('sections', sections)}
          errors={fieldErrors}
        />
      </Panel>

      {/* 6 — Gallery */}
      <Panel>
        <PanelHeading
          title="Gallery"
          description="Drop images to build blocks, then set a layout, ratio and alt text per image."
        />
        <GalleryBlocksField
          value={form.galleryBlocks}
          onChange={(galleryBlocks) => update('galleryBlocks', galleryBlocks)}
          media={mediaMap}
          onUploaded={(items) => {
            const incoming: MediaMap = {}
            for (const item of items) incoming[item.id] = item
            mergeMedia(incoming)
          }}
          errors={fieldErrors}
          projectTitle={form.title}
        />
      </Panel>

      {/* 6.5 — Page blocks (chuech-project-editor-spec) */}
      <Panel>
        <PanelHeading
          title="Page blocks"
          description="Build the project page as a stack of blocks. When this project has blocks, they replace the story/gallery layout on the live page. Nothing changes live until you publish."
        />
        <BlocksEditor
          blocks={form.blocks}
          pageStyles={form.pageStyles}
          media={mediaMap}
          altSource={{
            title: form.title,
            introHtml: form.introHtml,
            heroBody: form.heroBody,
            heroLead: form.heroLead,
            services: form.services.selected,
            categories: form.categories,
          }}
          onChange={(updater) => update('blocks', updater)}
          onPageStylesChange={(pageStyles) => update('pageStyles', pageStyles)}
          onUploaded={(items) => {
            const incoming: MediaMap = {}
            for (const item of items) incoming[item.id] = item
            mergeMedia(incoming)
          }}
          onAfterUpload={() => {
            // Spec §3: autosave after each upload, so freshly uploaded files
            // survive a session expiry.
            window.setTimeout(() => {
              if (dirtyRef.current && !busyRef.current) {
                void saveRef.current(formRef.current, { quiet: true })
              }
            }, 300)
          }}
          header={{
            title: form.title || 'Untitled project',
            client: form.clientName || form.industry,
            service:
              form.services.selected
                .map(
                  (slug) =>
                    (data?.categories ?? []).find((category) => category.slug === slug)?.label ?? slug,
                )
                .join(' · ') || '',
          }}
        />
      </Panel>

      {/* 7 — Related */}
      <Panel>
        <PanelHeading
          title="More works"
          description="The cards shown at the bottom of this project's page."
        />
        <div className="flex flex-col gap-4">
          <Select
            label="Selection"
            value={form.relatedMode}
            onChange={(event) => update('relatedMode', event.target.value as 'auto' | 'manual')}
            options={[
              { value: 'auto', label: 'Automatic — projects with the same services' },
              { value: 'manual', label: 'Manual selection' },
            ]}
          />
          <p className="text-[12px] text-obsidian/55">
            Leave empty to show 3 projects with the same services.
          </p>

          {form.relatedMode === 'manual' && (
            <div className="flex flex-col gap-2">
              {form.relatedIds.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {publishedItems
                    .filter((item) => form.relatedIds.includes(item.id))
                    .map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center gap-4 rounded-panel border border-obsidian/10 bg-white p-3"
                      >
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-obsidian">
                          {item.title || 'Untitled'}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            update(
                              'relatedIds',
                              form.relatedIds.filter((relatedId) => relatedId !== item.id),
                            )
                          }
                        >
                          Remove
                        </Button>
                      </li>
                    ))}
                </ul>
              )}
              <p className="text-[13px] text-obsidian/50">
                {form.relatedIds.length}/3 chosen. Add up to 3 published projects:
              </p>
              <ul className="flex max-h-[280px] flex-col gap-2 overflow-y-auto">
                {publishedItems
                  .filter((item) => !form.relatedIds.includes(item.id))
                  .map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          if (form.relatedIds.length >= 3) return
                          update('relatedIds', [...form.relatedIds, item.id])
                        }}
                        disabled={form.relatedIds.length >= 3}
                        className="flex w-full items-center gap-3 rounded-panel border border-obsidian/10 bg-white p-3 text-left transition-colors hover:bg-fog disabled:opacity-40"
                      >
                        <span className="min-w-0 flex-1 truncate text-sm text-obsidian">
                          {item.title || 'Untitled'}
                        </span>
                        <span className="text-[11px] text-obsidian/40">
                          {form.relatedIds.length >= 3 ? 'Max 3' : '+ Add'}
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
              {publishedItems.length === 0 && (
                <p className="text-[13px] text-obsidian/50">No published projects yet.</p>
              )}
            </div>
          )}
        </div>
      </Panel>

      {/* 8 — Testimonial */}
      <Panel>
        <button
          type="button"
          onClick={() => setTestimonialOpen((open) => !open)}
          aria-expanded={testimonialOpen}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <span>
            <span className="block text-sm font-bold text-obsidian">Testimonial</span>
            <span className="mt-0.5 block text-[13px] text-obsidian/55">
              Optional and hidden by default — the page only shows a quote when one is set here.
            </span>
          </span>
          {testimonialOpen ? (
            <ChevronUp size={18} className="shrink-0 text-obsidian/45" aria-hidden="true" />
          ) : (
            <ChevronDown size={18} className="shrink-0 text-obsidian/45" aria-hidden="true" />
          )}
        </button>

        {testimonialOpen && (
          <div className="mt-4 flex flex-col gap-4">
            <Textarea
              label="Quote"
              value={form.testimonialQuote}
              onChange={(event) => update('testimonialQuote', event.target.value)}
              rows={3}
              maxLength={600}
              hint="Optional free-text quote. If empty, the selected review below is used."
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextInput
                label="Quote author"
                value={form.testimonialAuthor}
                onChange={(event) => update('testimonialAuthor', event.target.value)}
                maxLength={120}
              />
              <TextInput
                label="Author role or company"
                value={form.testimonialCompany}
                onChange={(event) => update('testimonialCompany', event.target.value)}
                maxLength={120}
              />
            </div>

            <div className="rounded-panel border border-obsidian/10 bg-fog/50 p-3">
              <p className="text-[12px] leading-5 text-obsidian/55">
                Or pick a review — the same quote stays consistent across the site.
              </p>
              {(() => {
                const reviews = reviewsData?.items ?? []
                const selectedReview =
                  reviews.find((review) => review.id === form.reviewId) ?? null
                const needle = reviewQuery.trim().toLowerCase()
                const matches = reviews.filter((review) =>
                  [review.quote, review.authorName, review.company, review.authorRole]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase()
                    .includes(needle),
                )

                return (
                  <>
                    {selectedReview && (
                      <div className="mt-3 flex flex-wrap items-start justify-between gap-3 rounded-card-lg bg-white p-3">
                        <blockquote className="min-w-0 flex-1 text-[13px] leading-6 text-obsidian/85">
                          “{selectedReview.quote}”
                        </blockquote>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => update('reviewId', null)}
                        >
                          Remove
                        </Button>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <SearchInput
                        value={reviewQuery}
                        onChange={setReviewQuery}
                        placeholder="Search reviews"
                        className="min-w-[200px] flex-1"
                      />
                      <Button variant="outline" size="sm" onClick={() => setCreateReviewOpen(true)}>
                        Create new review
                      </Button>
                    </div>
                    <ul className="mt-2 flex max-h-[220px] flex-col overflow-y-auto">
                      {matches.length === 0 ? (
                        <li className="px-2 py-3 text-[12px] text-obsidian/45">
                          No reviews match that search.
                        </li>
                      ) : (
                        matches.map((review) => (
                          <li key={review.id}>
                            <button
                              type="button"
                              onClick={() => update('reviewId', review.id)}
                              className={[
                                'flex w-full items-start gap-2 rounded-card-lg px-2 py-2 text-left transition-colors hover:bg-fog',
                                review.id === form.reviewId ? 'bg-primary/25' : '',
                              ].join(' ')}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12px] font-medium">
                                  {review.quote}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] text-obsidian/50">
                                  {review.authorName}
                                  {review.company ? ` · ${review.company}` : ''}
                                </span>
                              </span>
                              {!review.isVisible && (
                                <span className="text-[10px] text-obsidian/40">Hidden</span>
                              )}
                            </button>
                          </li>
                        ))
                      )}
                    </ul>
                  </>
                )
              })()}
            </div>
          </div>
        )}
      </Panel>

      {/* 9 — SEO */}
      <Panel>
        <PanelHeading
          title="SEO"
          description="Falls back to the project title and the first story panel when left blank."
        />
        <div className="flex flex-col gap-4">
          <TextInput
            label="SEO title"
            value={form.seoTitle}
            onChange={(event) => update('seoTitle', event.target.value)}
            placeholder={form.title || 'Project title — Chuech studio'}
            maxLength={120}
            counter={`${form.seoTitle.length}/120`}
            hint="Blank uses the project title."
          />
          <Textarea
            label="SEO description"
            value={form.seoDescription}
            onChange={(event) => update('seoDescription', event.target.value)}
            placeholder={descriptionFrom(form) || 'A short meta description for search engines.'}
            maxLength={320}
            counter={`${form.seoDescription.length}/320`}
            hint="Blank uses the opening of the first story panel."
          />
          <ImageRefField
            label="OG image"
            value={form.ogImage}
            onChange={(value) => update('ogImage', value)}
            media={mediaMap}
            onMedia={(chosen) =>
              update('ogImage', { mediaId: chosen.id, alt: chosen.alt, focalX: 50, focalY: 50 })
            }
          />
        </div>
      </Panel>

      {/* 10 — Publishing */}
      <Panel>
        <PanelHeading title="Publishing" description="Visibility, ordering and status." />
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <label className="flex items-center gap-2 text-sm text-obsidian">
              <input
                type="checkbox"
                checked={form.isFeatured}
                onChange={(event) => update('isFeatured', event.target.checked)}
                className="h-4 w-4 rounded border-obsidian/30 bg-white"
              />
              Featured
            </label>
            <p className="text-[13px] text-obsidian/50">
              Featured projects sort first on the work page.
            </p>
          </div>

          <TextInput
            label="Sort order"
            type="number"
            min={0}
            value={form.position}
            onChange={(event) => update('position', Math.max(0, Number(event.target.value)))}
            hint="Lower numbers appear first."
          />

          <div className="rounded-card-lg border border-obsidian/10 bg-fog/60 px-4 py-3 text-[13px] text-obsidian/70">
            <span className="font-semibold text-obsidian">Status:</span> {status}
            {view?.publishedAt && (
              <>
                {' · '}
                <span className="font-semibold text-obsidian">Published:</span>{' '}
                {new Date(view.publishedAt).toLocaleString()}
              </>
            )}
            {view?.updatedAt && (
              <>
                {' · '}
                <span className="font-semibold text-obsidian">Last edited:</span>{' '}
                {new Date(view.updatedAt).toLocaleString()}
              </>
            )}
          </div>
        </div>
      </Panel>

      {/* Sticky action bar */}
      <div
        data-sticky-bar
        className="sticky bottom-0 z-30 mt-2 flex flex-wrap items-center gap-3 rounded-t-card-lg border-t border-obsidian/10 bg-white/95 px-4 py-3 shadow-[0_-8px_24px_rgba(35,31,32,0.08)] backdrop-blur"
      >
        <span
          className={`text-[12px] font-medium ${dirty ? 'text-obsidian/70' : 'text-obsidian/45'}`}
          aria-live="polite"
        >
          {saveLabel}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            onClick={() => (previewActive ? setPreviewActive(false) : void activatePreview())}
            disabled={!siteOrigin || !form.slug || previewLoading || saving}
          >
            {previewActive ? 'Hide preview' : 'Preview'}
          </Button>
          <Button
            variant="outline"
            icon={Save}
            onClick={() => void save(form)}
            loading={saving}
            disabled={publishing}
          >
            Save draft
          </Button>
          {canPublish && (
            <>
              {hasPublished ? (
                <Button
                  variant="outline"
                  icon={Lock}
                  onClick={() => void unpublish()}
                  disabled={saving || publishing}
                >
                  Unpublish
                </Button>
              ) : (
                <Button
                  variant="primary"
                  onClick={() => void publish()}
                  loading={publishing}
                  disabled={saving}
                >
                  Publish
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      <Modal
        open={createReviewOpen}
        onClose={() => setCreateReviewOpen(false)}
        title="Create a review"
        description="It is added to the site list and selected for this project."
        size="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={() => setCreateReviewOpen(false)}
              disabled={creatingReview}
            >
              Cancel
            </Button>
            <Button loading={creatingReview} onClick={() => void createReview()}>
              Create and select
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Textarea
            label="Quote"
            value={newReview.quote}
            onChange={(event) => setNewReview((current) => ({ ...current, quote: event.target.value }))}
            rows={4}
            maxLength={800}
            counter={`${newReview.quote.length}/800`}
            placeholder="What did the client say?"
          />
          <TextInput
            label="Author name"
            value={newReview.authorName}
            onChange={(event) =>
              setNewReview((current) => ({ ...current, authorName: event.target.value }))
            }
            maxLength={100}
            placeholder="Holly"
          />
          <TextInput
            label="Company"
            value={newReview.company}
            onChange={(event) =>
              setNewReview((current) => ({ ...current, company: event.target.value }))
            }
            maxLength={100}
            placeholder="Eventotron"
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this project?"
        description={`This permanently deletes "${form.title || view?.title || 'Untitled'}" and all of its images. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onConfirm={() => void remove()}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  )
}
