import type { Hono, MiddlewareHandler } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { HTTPException } from 'hono/http-exception'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { bad, parsePermissions, permissions, readJson, text, type AppEnv, type Ctx, type Env } from './context.ts'
import { audit, now } from './db.ts'

const cookieName = 'ft_session'
const sessionDays = 30
const day = 24 * 60 * 60 * 1000

const isLocal = (c: Ctx) => ['localhost', '127.0.0.1'].includes(new URL(c.req.url).hostname)
const devSignIn = (c: Ctx) => c.env.DEV_SIGN_IN === 'true' && isLocal(c)

export const isAdminEmail = (env: Env, email: string) =>
  (env.ADMIN_EMAILS ?? '').split(',').some((a) => a.trim() !== '' && a.trim().toLowerCase() === email.trim().toLowerCase())

async function sha256(s: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Loads the signed-in user and the data version. The user is re-read every time, so changed permissions apply at once. */
export const loadSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, cookieName, 'host')
  const hash = token ? await sha256(token) : ''
  const [meta, session] = await c.env.DB.batch<any>([
    c.env.DB.prepare('SELECT version FROM meta'),
    c.env.DB.prepare(`SELECT u.id, u.email, u.name, u.permissions, s.expiresAt FROM sessions s
      JOIN users u ON u.id = s.userId WHERE s.tokenHash = ? AND s.expiresAt > ?`).bind(hash, now()),
  ])
  c.set('version', meta!.results[0].version)
  const row = session!.results[0]
  c.set('user', row ? { id: row.id, email: row.email, name: row.name, permissions: parsePermissions(row.permissions.split(',')) } : null)
  if (row && Date.parse(row.expiresAt) < Date.now() + (sessionDays / 2) * day) {
    await c.env.DB.prepare('UPDATE sessions SET expiresAt = ? WHERE tokenHash = ?').bind(expiry(), hash).run()
    sendCookie(c, token!)
  }
  await next()
}

const expiry = () => new Date(Date.now() + sessionDays * day).toISOString()

const sendCookie = (c: Ctx, token: string) =>
  setCookie(c, cookieName, token, { prefix: 'host', httpOnly: true, sameSite: 'Strict', maxAge: sessionDays * 24 * 60 * 60 })

/** Refuses the request once `limit` is passed within the window. */
export async function rateLimit(c: Ctx, name: string, limit: number, seconds: number) {
  const time = Math.floor(Date.now() / 1000)
  const key = `${name}:${await sha256(c.req.header('CF-Connecting-IP') ?? 'local')}`
  const [, result] = await c.env.DB.batch<any>([
    c.env.DB.prepare('DELETE FROM rateLimits WHERE resetAt <= ?').bind(time),
    c.env.DB.prepare(`INSERT INTO rateLimits (key, count, resetAt) VALUES (?, 1, ?)
      ON CONFLICT (key) DO UPDATE SET count = count + 1 RETURNING count`).bind(key, time + seconds),
  ])
  if (result!.results[0].count > limit) throw new HTTPException(429, { message: 'Too many attempts. Try again later.' })
}

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))

export interface Identity { googleId: string; email: string; name: string | null }

/** Checks the signature, expiry, issuer and audience of a Google ID token. Null when the email is not verified. */
export async function verifyGoogleToken(idToken: string, clientId: string, keys: JWTVerifyGetKey = googleKeys): Promise<Identity | null> {
  const { payload } = await jwtVerify(idToken, keys, {
    audience: clientId, issuer: ['https://accounts.google.com', 'accounts.google.com'], algorithms: ['RS256'],
    requiredClaims: ['exp', 'sub'],
  })
  if (payload.email_verified !== true || typeof payload.email !== 'string') return null
  return { googleId: payload.sub!, email: payload.email, name: typeof payload.name === 'string' ? payload.name : null }
}

/**
 * Finds or creates the account and starts a session. New accounts get no permissions: they see only a
 * "waiting for approval" page until someone grants "view" on the Users page. Owners always get everything.
 */
async function signIn(c: Ctx, identity: Identity) {
  const db = c.env.DB
  const email = identity.email.trim()
  const name = (identity.name?.trim() || email.split('@')[0]!).slice(0, 120)
  const owner = isAdminEmail(c.env, email)
  const known = await db.prepare('SELECT id FROM users WHERE googleId = ?').bind(identity.googleId).first()
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')

  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expiresAt <= ?').bind(now()),
    db.prepare(`INSERT INTO users (googleId, email, name, permissions, createdAt, lastLoginAt) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
      ON CONFLICT (googleId) DO UPDATE SET email = ?2, name = ?3, lastLoginAt = ?5,
        permissions = CASE WHEN ?4 = '' THEN permissions ELSE ?4 END`)
      .bind(identity.googleId, email, name, owner ? permissions.join(',') : '', now()),
    db.prepare('INSERT INTO sessions (tokenHash, userId, expiresAt) SELECT ?, id, ? FROM users WHERE googleId = ?')
      .bind(await sha256(token), expiry(), identity.googleId),
    audit(db, name, known ? 'Signed in' : `First sign-in (${email}), ${owner ? 'admin' : 'waiting for approval'}`),
  ])
  sendCookie(c, token)
}

export function authRoutes(app: Hono<AppEnv>) {
  app.get('/api/auth/me', (c) => {
    const u = c.var.user
    return c.json({
      authenticated: !!u, approved: !!u?.permissions.includes('view'), name: u?.name ?? null, email: u?.email ?? null,
      permissions: u?.permissions ?? [], googleClientId: c.env.GOOGLE_CLIENT_ID || null, devSignIn: devSignIn(c),
    })
  })

  // The browser or the Android app gets the ID token from Google; here it becomes a session cookie.
  app.post('/api/auth/google', async (c) => {
    if (!c.env.GOOGLE_CLIENT_ID) throw new HTTPException(404, { message: 'Google sign-in is not configured.' })
    await rateLimit(c, 'login', 20, 5 * 60)
    const idToken = text((await readJson(c)).idToken, 'The sign-in', 8192)
    if (!idToken) throw bad('The sign-in is not valid.')
    let identity: Identity | null
    try {
      identity = await verifyGoogleToken(idToken, c.env.GOOGLE_CLIENT_ID)
    } catch (e) {
      console.warn('Google sign-in refused:', (e as Error).message)
      throw new HTTPException(400, { message: 'google' })
    }
    if (!identity) throw new HTTPException(400, { message: 'unverified' })
    await signIn(c, identity)
    return c.body(null, 204)
  })

  app.post('/api/auth/dev-login', async (c) => {
    if (!devSignIn(c)) throw new HTTPException(404, { message: 'Not found.' })
    const body = await readJson(c)
    const email = text(body.email, 'The email', 320)
    if (!email?.includes('@')) throw bad('Enter an email address.')
    await signIn(c, { googleId: 'dev:' + email.toLowerCase(), email, name: text(body.name, 'The name', 120) })
    return c.body(null, 204)
  })

  app.post('/api/auth/logout', async (c) => {
    const token = getCookie(c, cookieName, 'host')
    if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE tokenHash = ?').bind(await sha256(token)).run()
    deleteCookie(c, cookieName, { prefix: 'host' })
    return c.body(null, 204)
  })
}
