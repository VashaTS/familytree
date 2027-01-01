import type { Context, MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'

export interface Env {
  DB: D1Database
  PHOTOS: R2Bucket
  /** OAuth "Web application" client id. Public, not a secret. */
  GOOGLE_CLIENT_ID?: string
  /** Comma-separated owner emails; they always have every permission. Keep it out of the repo. */
  ADMIN_EMAILS?: string
  /** "true" allows signing in without Google, on localhost only. */
  DEV_SIGN_IN?: string
}

export const permissions = [
  'view', 'viewHidden', 'personAdd', 'personEdit', 'personDelete', 'photoAdd', 'photoEdit', 'photoDelete',
  'tagAdd', 'tagDelete', 'manageUsers', 'manageSite',
] as const
export type Permission = (typeof permissions)[number]

/** Known permissions only, without repeats, in a fixed order. */
export const parsePermissions = (list: readonly unknown[]): Permission[] => permissions.filter((p) => list.includes(p))

export interface User {
  id: number
  email: string
  name: string
  permissions: Permission[]
}

export interface AppEnv {
  Bindings: Env
  Variables: { user: User | null; version: string }
}
export type Ctx = Context<AppEnv>

export const can = (c: Ctx, p: Permission) => !!c.var.user?.permissions.includes('view') && c.var.user.permissions.includes(p)
export const userName = (c: Ctx) => c.var.user?.name ?? '?'

/** Signed in AND approved ("view"), plus the given permission. */
export const need = (permission: Permission = 'view'): MiddlewareHandler<AppEnv> => async (c, next) => {
  if (!c.var.user) throw new HTTPException(401, { message: 'Sign in first.' })
  if (!can(c, permission)) throw new HTTPException(403, { message: 'You do not have access to this.' })
  await next()
}

export const bad = (message: string) => new HTTPException(400, { message })
export const notFound = () => new HTTPException(404, { message: 'Not found.' })

// ----- Reading input -----

export type Json = Record<string, unknown>

export async function readJson(c: Ctx): Promise<Json> {
  const body: unknown = await c.req.json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw bad('The request is not valid.')
  return body as Json
}

/** Trimmed text, or null when empty. */
export function text(v: unknown, label: string, max: number): string | null {
  if (v == null) return null
  if (typeof v !== 'string') throw bad(`${label} is not valid.`)
  const s = v.trim()
  if (s.length > max) throw bad(`${label} is too long.`)
  return s || null
}

export function int(v: unknown, label: string): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'string' ? Number(v) : v
  if (typeof n !== 'number' || !Number.isSafeInteger(n)) throw bad(`${label} must be a whole number.`)
  return n
}

export function pathId(c: Ctx, name = 'id'): number {
  const v = c.req.param(name) ?? ''
  if (!/^\d{1,9}$/.test(v)) throw notFound()
  return Number(v)
}

export function queryInt(c: Ctx, name: string, fallback: number, min: number, max: number) {
  const n = Number.parseInt(c.req.query(name) ?? '', 10)
  return Math.min(Math.max(Number.isNaN(n) ? fallback : n, min), max)
}
