export type Role = 'admin' | 'editor' | 'viewer'

export type User = {
  id: string
  email: string
  name: string | null
  role: Role
}

export type Capabilities = {
  publish: boolean
  editContent: boolean
  upload: boolean
  deleteContent: boolean
  manageForms: boolean
  manageSettings: boolean
  manageUsers: boolean
  exportSubmissions: boolean
  viewAudit: boolean
}

export type MeResponse = {
  user: User
  capabilities: Capabilities
  siteOrigin: string
  passwordChanged?: boolean
}

export type FieldError = {
  path: string
  message: string
}

export type MediaView = {
  id: string
  url: string
  key: string
  kind: 'image' | 'svg' | 'video' | 'file' | string
  mime: string
  size: number
  width: number | null
  height: number | null
  duration: number | null
  filename: string
  alt: string
  altIsAuto?: boolean
  focus: { x: number; y: number } | null
  posterId: string | null
  tags: string[]
  source: string
  createdAt: string
  variants: { w: number; url: string }[]
}

export type MediaMap = Record<string, MediaView>

export type MediaUsage =
  | { kind: 'document'; slug: string; type: string; title: string; label: string; collection: string }
  | { kind: 'entry'; id: string; collection: string; label: string }
  | { kind: 'project'; id: string; slug: string; title: string; label: string; collection: string }

export type ProjectCategory = {
  id?: string
  slug: string
  label: string
  position?: number
  projectCount?: number
}
export type ImageRef = {
  mediaId: string
  alt?: string
  altIsAuto?: boolean
  caption?: string
  focalX?: number
  focalY?: number
}

/** One story panel of the bagel-bar format (spec §2.1). */
export type StorySection = {
  id: string
  heading: string
  /** Sanitised HTML — the same allow-list as `introHtml`. */
  body: string
}

/** One gallery block: a layout, a ratio and the images it holds. */
export type GalleryBlock = {
  id: string
  /** The shared layout/ratio ids — the same unions the renderer switches on. */
  layout: import('@marino/content-schema').GalleryLayout
  ratio: import('@marino/content-schema').GalleryRatio
  items: ImageRef[]
}

/** One block of the block-based project page (chuech-project-editor-spec). */
export type ProjectBlock = import('@marino/content-schema').ProjectBlock
export type PageStyles = import('@marino/content-schema').PageStyles

/** The service assignment the picker edits (spec §4.2). */
export type ProjectServices = {
  primary?: string
  selected: string[]
  subServices: Record<string, string[]>
}

export type ProjectInput = {
  title?: string
  slug?: string
  clientName?: string
  /** "Food & Beverage" — the industry label shown on the page. */
  industry?: string
  /** Publication year; the read side falls back to `created_at`. */
  year?: number
  categories?: string[]
  services?: ProjectServices
  customTags?: string[]
  isFeatured?: boolean
  position?: number
  cardImage?: ImageRef
  heroType?: 'image' | 'video'
  heroImage?: ImageRef
  heroImageMobile?: ImageRef
  heroVideoUrl?: string
  heroLead?: string
  heroBody?: string
  introHtml?: string
  featureHeading?: string
  featureText?: string
  featureImage?: ImageRef
  sections?: StorySection[]
  gallery?: ImageRef[]
  galleryBlocks?: GalleryBlock[]
  blocks?: ProjectBlock[]
  pageStyles?: PageStyles
  reviewId?: string | null
  testimonialQuote?: string
  testimonialAuthor?: string
  testimonialCompany?: string
  relatedMode?: 'auto' | 'manual'
  relatedIds?: string[]
  seoTitle?: string
  seoDescription?: string
  ogImage?: ImageRef
}

export type PublishChecklistItem = {
  key: string
  label: string
  ok: boolean
  warning?: boolean
  /** Field-level wording when a key can fail for more than one reason. */
  message?: string
}

export type ProjectView = Omit<ProjectInput, 'categories'> & {
  id: string
  status: string
  publishedAt: string | null
  /** The join-table rows, not the slugs the save payload sends. */
  categories: ProjectCategory[]
  /** 1 = legacy columns, 2 = bagel-bar JSON columns. */
  layoutVersion: 1 | 2
  checklist: PublishChecklistItem[]
  createdAt: string
  updatedAt: string
}

export type ProjectResponse = {
  item: ProjectView
  media: MediaMap
}

export type ProjectListResponse = {
  items: ProjectView[]
  categories: ProjectCategory[]
  media: MediaMap
}

export type ProjectCategoryResponse = {
  item: ProjectCategory
}

export type DocumentView = {
  slug: string
  type: string
  title: string
  status: 'draft' | 'published' | 'archived' | string
  data: Record<string, unknown>
  publishedData: Record<string, unknown> | null
  version: number
  publishedAt: string | null
  updatedAt: string
  createdAt: string
  changed: boolean
  hasPublished: boolean
}

export type EntryView = {
  id: string
  collection: string
  slug: string | null
  status: 'draft' | 'published' | 'archived' | string
  sort: number
  data: Record<string, unknown>
  publishedData: Record<string, unknown> | null
  version: number
  publishedAt: string | null
  updatedAt: string
  createdAt: string
  changed: boolean
  hasPublished: boolean
}

export type DocumentResponse = {
  item: DocumentView
  media: MediaMap
}

export type DocumentListResponse = {
  items: DocumentView[]
}

export type EntryResponse = {
  item: EntryView
  media: MediaMap
}

export type EntryListResponse = {
  items: EntryView[]
  media: MediaMap
}

export type FormFieldDefView = {
  id: string
  type: string
  label: string
  placeholder?: string
  required?: boolean
  options?: string[]
  validation?: { min?: number; max?: number; pattern?: string; message?: string }
}

export type AutoresponderConfig = {
  enabled: boolean
  subject: string
  body: string
}

export type FormView = {
  source: string
  label: string
  enabled: boolean
  notifyEmails: string[]
  successMessage: string
  fields: FormFieldDefView[]
  autoresponder: AutoresponderConfig | null
  autoRegistered: boolean
  createdAt: string
  totalCount: number
  newCount: number
  lastSubmissionAt: string | null
}

export type SubmissionContext = {
  page?: string
  projectSlug?: string
  projectTitle?: string
}

export type SubmissionView = {
  id: string
  source: string
  formLabel: string | null
  status: string
  name: string | null
  email: string | null
  phone: string | null
  message: string | null
  fields: Record<string, unknown>
  /** The case study a `call-back` form was submitted from, when present. */
  project: { slug: string; title: string } | null
  pagePath: string | null
  referrer: string | null
  utm: Record<string, unknown>
  userAgent: string | null
  turnstileOk: boolean
  /** Inbox triage (forms-reviews spec §3): null means unread. */
  readAt: string | null
  isStarred: boolean
  context: SubmissionContext | null
  notifyStatus: string
  notifyError: string | null
  notes: string
  handledBy: string | null
  handledByEmail: string | null
  createdAt: string
  updatedAt: string
}

export type SubmissionListResponse = {
  items: SubmissionView[]
  total: number
  page: number
  limit: number
  counts: Record<string, number>
}

export type SubmissionDetailResponse = {
  item: SubmissionView
  form: FormView | null
  neighbours: { newerId: string | null; olderId: string | null }
}

export type ReviewView = {
  id: string
  quote: string
  authorName: string
  authorRole: string | null
  company: string | null
  avatar: string | null
  rating: number | null
  source: string | null
  sourceUrl: string | null
  reviewedAt: string | null
  isFeatured: boolean
  isVisible: boolean
  position: number
  createdAt: string
  updatedAt: string
  usedCount: number
}

export type ReviewListResponse = {
  items: ReviewView[]
}

export type ReviewDetailResponse = {
  item: ReviewView
  usedBy: { id: string; title: string }[]
}

export type NotificationsSettings = {
  enabled: boolean
  emails: string[]
  provider: { email: boolean; turnstile: boolean }
}

export type FormSourceOption = {
  source: string
  label: string
  count: number
}

export type DashboardResponse = {
  cards: {
    newSubmissions: number
    unpublishedChanges: number
    drafts: number
    mediaBytes: number
  }
  recentSubmissions: {
    id: string
    source: string
    formLabel: string | null
    status: string
    name: string | null
    email: string | null
    message: string | null
    createdAt: string
  }[]
  recentAudit: {
    id: string
    userEmail: string
    action: string
    entityType: string
    entityId: string | null
    summary: string
    createdAt: string
  }[]
}

export type AuditView = {
  id: string
  userEmail: string
  action: string
  entityType: string
  entityId: string | null
  summary: string
  createdAt: string
}

export type UserView = {
  id: string
  email: string
  name: string | null
  role: Role
  active: boolean
  lastLoginAt: string | null
  createdAt: string
}

export type LookupOption = {
  value: string
  label: string
  type?: string
}

export type Lookups = {
  services: LookupOption[]
  projects: LookupOption[]
  articles: LookupOption[]
  testimonials: LookupOption[]
  clients: LookupOption[]
  pages: LookupOption[]
}

export type HealthResponse = {
  ok: boolean
  bindings: Record<string, { ok: boolean; detail: string }>
  mediaPublicBase?: string
}
