import type { FieldError } from './types'

/*
 * The one fetch wrapper for the admin API.
 *
 * Every mutation carries `X-Requested-With: XMLHttpRequest` (the middleware's
 * CSRF check). Errors are normalised into `ApiError` so screens can bind field
 * messages and show a human message without guessing the response shape.
 */

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly fields: FieldError[]
  /** Spec §3 field messages: `{ errors: { field: 'plain message' } }`. */
  readonly errors: Record<string, string>

  constructor(
    status: number,
    code: string,
    message: string,
    fields: FieldError[] = [],
    errors: Record<string, string> = {},
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.fields = fields
    this.errors = errors
  }
}

/** 10 MB recommended; 50 MB hard limit (chuech-cms-upload-fix-spec §2). */
export const RECOMMENDED_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024

type RequestOptions = Omit<RequestInit, 'body'> & {
  body?: unknown
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = (options.method ?? 'GET').toUpperCase()
  const headers = new Headers(options.headers)

  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('X-Requested-With', 'XMLHttpRequest')
  }

  let body: BodyInit | undefined
  if (options.body instanceof FormData) {
    body = options.body
  } else if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json')
    body = JSON.stringify(options.body)
  }

  const url = path.startsWith('/api/') ? path : `/api/admin${path}`
  const response = await fetch(url, {
    ...options,
    method,
    headers,
    body,
    credentials: 'same-origin',
  })

  if (!response.ok) {
    let code = 'server_error'
    let message = `Request failed (${response.status})`
    let fields: FieldError[] = []
    let errors: Record<string, string> = {}

    try {
      const parsed = (await response.json()) as {
        error?: { code?: string; message?: string; fields?: FieldError[] }
        errors?: Record<string, string>
      }
      if (parsed.error) {
        code = parsed.error.code ?? code
        message = parsed.error.message ?? message
        fields = parsed.error.fields ?? []
      }
      errors = parsed.errors ?? {}
    } catch {
      // A non-JSON error (Pages 404, a proxy's HTML error page) keeps the generic message.
    }

    throw new ApiError(response.status, code, message, fields, errors)
  }

  if (response.status === 204) return undefined as T

  const contentType = response.headers.get('Content-Type') ?? ''
  if (!contentType.includes('application/json')) {
    const text = await response.text()
    const looksLikeHtml = /^\s*<!doctype html|^\s*<html[\s>]/i.test(text)
    throw new ApiError(
      response.status,
      'invalid_response',
      looksLikeHtml
        ? 'The admin API returned HTML instead of JSON. The Pages Functions may not be deployed, or the request hit a proxy error page.'
        : 'The admin API returned an unexpected non-JSON response.',
    )
  }

  return (await response.json()) as T
}

export const api = {
  get: <T>(path: string) => apiRequest<T>(path),
  post: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'POST', body }),
  put: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => apiRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => apiRequest<T>(path, { method: 'DELETE' }),
}

export function queryString(
  params: Record<string, string | number | boolean | null | undefined>,
): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export function errorMessage(cause: unknown): string {
  if (cause instanceof ApiError) return cause.message
  if (cause instanceof Error) return cause.message
  return 'Something went wrong'
}

/**
 * Upload files with progress. The fetch API cannot report upload progress, so
 * this one place uses XHR. It sends the same CSRF header as `apiRequest`.
 */
export function uploadMedia(
  files: File[],
  onProgress: (percent: number) => void,
): Promise<{ items: import('./types').MediaView[] }> {
  const form = new FormData()
  for (const file of files) form.append('file', file)
  return postForm(form, onProgress)
}

/**
 * Upload one project image with its pre-generated WebP variants. The server
 * stores each rendition under `cms/projects/{mediaId}/{width}.webp`.
 */
export async function uploadProjectImage(
  file: File,
  onProgress: (percent: number) => void,
  alt?: string,
  altIsAuto = false,
): Promise<import('./types').MediaView> {
  const { prepareProjectImage } = await import('../lib/images')
  const prepared = await prepareProjectImage(file)

  if (!prepared) {
    const { items } = await uploadMedia([file], onProgress)
    if (!items[0]) throw new ApiError(0, 'server_error', 'The upload returned no file')
    return items[0]
  }

  const form = new FormData()
  for (const variant of prepared.variants) {
    form.append(
      'variant',
      new File([variant.blob], `${variant.width}.webp`, { type: 'image/webp' }),
    )
  }
  form.append('variantWidths', JSON.stringify(prepared.variants.map((variant) => variant.width)))
  form.append('width', String(prepared.width))
  form.append('height', String(prepared.height))
  form.append('filename', file.name)
  if (alt) form.append('alt', alt)
  if (altIsAuto) form.append('altIsAuto', 'true')

  const { items } = await postForm(form, onProgress)
  if (!items[0]) throw new ApiError(0, 'server_error', 'The upload returned no file')
  return items[0]
}

function postForm(
  form: FormData,
  onProgress: (percent: number) => void,
): Promise<{ items: import('./types').MediaView[] }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/admin/media')
    xhr.withCredentials = true
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest')

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    })

    xhr.addEventListener('load', () => {
      const contentType = xhr.getResponseHeader('Content-Type') ?? ''
      if (!contentType.includes('application/json')) {
        const looksLikeHtml = /^\s*<!doctype html|^\s*<html[\s>]/i.test(xhr.responseText)
        reject(
          new ApiError(
            xhr.status,
            'invalid_response',
            looksLikeHtml
              ? 'The admin API returned HTML instead of JSON. The Pages Functions may not be deployed, or the request hit a proxy error page.'
              : 'The admin API returned an unexpected non-JSON response.',
          ),
        )
        return
      }
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          items?: import('./types').MediaView[]
          error?: { code?: string; message?: string; fields?: import('./types').FieldError[] }
        }
        if (xhr.status >= 200 && xhr.status < 300 && parsed.items) {
          resolve({ items: parsed.items })
          return
        }
        reject(
          new ApiError(
            xhr.status,
            parsed.error?.code ?? 'server_error',
            parsed.error?.message ?? `Upload failed (${xhr.status})`,
            parsed.error?.fields ?? [],
          ),
        )
      } catch {
        reject(new ApiError(xhr.status, 'server_error', `Upload failed (${xhr.status})`))
      }
    })

    xhr.addEventListener('error', () => reject(new ApiError(0, 'network', 'Upload failed')))
    xhr.addEventListener('abort', () => reject(new ApiError(0, 'aborted', 'Upload cancelled')))
    xhr.send(form)
  })
}
