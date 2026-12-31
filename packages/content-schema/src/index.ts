/*
 * @marino/content-schema — the single source of truth for what a record is.
 *
 * Three consumers, one definition (spec §1 "page structure"):
 *   * the admin editor renders each record's `fields` catalog,
 *   * both APIs validate with `schema` + `validateRecord`,
 *   * the site reads the same record shapes from the public API.
 */

export * from './primitives'
export * from './fields'
export * from './shape'
export * from './rich-inline'
export * from './rich-text'
/* Project layout models + the service catalog (bagel-bar spec §2.0–§2.3):
   shared by the editor, both APIs and the site renderer. */
export * from './service-catalog'
export * from './project-layout'
/* Block-based project page (chuech-project-editor-spec): the block schema and
   page styles shared by the editor, the APIs and the site renderer. */
export * from './project-blocks'
export * from './project-alt'
export {
  DEFAULT_VIDEO_HOSTS,
  PROJECT_INPUT_KEYS,
  PROJECT_LIMITS,
  emptyProject,
  focalPosition,
  imageRefSchema,
  isPublishable,
  projectCategorySlug,
  projectPublishChecklist,
  projectPublishErrorMap,
  projectPublishErrors,
  projectSchema,
  slugify,
  videoUrlError,
} from './projects'
export type { ImageRef, ProjectInput, PublishChecklistItem } from './projects'
export * from './validate'
export * from './documents'
export * from './entries'
export * from './registry'
