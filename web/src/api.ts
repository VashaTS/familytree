import { useCallback, useEffect, useState } from 'react'

export type Sex = 'male' | 'female'
export type PhotoKind = 'portrait' | 'group'
export type PhotoCategory = 'weddings' | 'anniversaries' | 'communions'

export interface PersonRef {
  id: number
  firstName: string | null
  lastName: string | null
  birthYear: number | null
  deathYear: number | null
  sex: Sex
  isVisible: boolean
}

export interface ParentName {
  id: number
  firstName: string | null
  firstNameGenitive: string
}

export interface PersonSummary {
  person: PersonRef
  father: ParentName | null
  mother: ParentName | null
  address: string | null
}

export interface PersonFull {
  id: number
  firstName: string | null
  lastName: string | null
  displaySurname: string | null
  surnameOverride: string | null
  birthYear: number | null
  deathYear: number | null
  sex: Sex
  generation: number
  address: string | null
  notes: string | null
  isVisible: boolean
  lastEditedBy: string | null
  updatedAt: string | null
}

export interface PersonDetail {
  person: PersonFull
  father: PersonRef | null
  mother: PersonRef | null
  godfather: PersonRef | null
  godmother: PersonRef | null
  spouses: { person: PersonRef; note: string | null; order: number }[]
  children: PersonRef[]
  godchildren: PersonRef[]
  grandchildrenCount: number
  greatGrandchildrenCount: number
  portraits: { id: number; year: number | null; isWedding: boolean; isCommunion: boolean }[]
  groupPhotos: GroupPhotoRef[]
}

export interface GroupPhotoRef {
  id: number
  year: number | null
  description: string | null
}

export interface AncestorNode {
  person: PersonRef
  portraitId: number | null
  father: AncestorNode | null
  mother: AncestorNode | null
}

export interface DescendantNode {
  person: PersonRef
  spouses: PersonRef[]
  children: DescendantNode[]
}

export interface PhotoTag {
  personId: number
  person: PersonRef
  polygon: number[] | null
}

export interface Photo {
  id: number
  kind: PhotoKind
  year: number | null
  description: string | null
  category: PhotoCategory | null
  isWedding: boolean
  isCommunion: boolean
  width: number
  height: number
  tags: PhotoTag[]
}

export interface PhotoListItem {
  id: number
  year: number | null
  description: string | null
  category: PhotoCategory | null
  tagCount: number
}

export interface SiteInfo {
  siteName: string
  headline: string
  aboutHtml: string
  peopleCount: number
  hiddenCount: number | null
  photoCount: number
  earliestYear: number | null
}

export interface Me {
  authenticated: boolean
  /** Signed in and approved by an administrator ("view" permission). */
  approved: boolean
  name: string | null
  email: string | null
  permissions: string[]
  /** Cloudflare server: Google's button signs in on this page. */
  googleClientId?: string | null
  /** .NET server: signing in goes through a redirect to Google. */
  googleEnabled?: boolean
  /** Development-only sign-in without Google is available. */
  devSignIn: boolean
}

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Calls the API. Every state-changing call carries the X-Requested-With header the server requires. */
export async function api<T = void>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const isForm = options.body instanceof FormData
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'fetch',
      ...(options.body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
  })
  if (!res.ok) {
    let message = res.statusText
    try {
      const problem = await res.json()
      message = problem.detail ?? problem.title ?? message
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message)
  }
  if (res.status === 204 || res.headers.get('content-length') === '0') return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

/** Loads a GET endpoint; pass null to skip. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState<ApiError | undefined>(undefined)
  const [loading, setLoading] = useState(path !== null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (path === null) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(undefined)
    api<T>(path)
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e instanceof ApiError ? e : new ApiError(0, String(e))))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [path, version])

  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { data, error, loading, reload }
}

export const photoUrl = (id: number, size: 'thumb' | 'large' | 'full' = 'large') =>
  `/api/photos/${id}/image?size=${size}`
