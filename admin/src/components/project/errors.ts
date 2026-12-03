/** One `{ path, message }` error as the admin API returns it. */
export type FieldErrorLike = { path: string; message: string }

/**
 * The errors that belong to one field or one nested group, so a section can
 * render just its own problems. `sections` matches `sections` exactly and
 * every `sections[0].heading` under it, but not `sectionsOfSomethingElse`.
 */
export function errorsFor(
  errors: readonly FieldErrorLike[],
  prefix: string,
): FieldErrorLike[] {
  return errors.filter(
    (error) => error.path === prefix || error.path.startsWith(`${prefix}.`) || error.path.startsWith(`${prefix}[`),
  )
}

/** The first message for a single field, or undefined when it is clean. */
export function firstError(
  errors: readonly FieldErrorLike[],
  path: string,
): string | undefined {
  return errors.find((error) => error.path === path)?.message
}
