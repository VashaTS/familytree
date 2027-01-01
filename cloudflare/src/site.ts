import type { Hono } from 'hono'
import { isAdminEmail, rateLimit } from './auth.ts'
import { bad, can, need, notFound, parsePermissions, pathId, permissions, queryInt, readJson, text, userName, type AppEnv, type Env } from './context.ts'
import { audit, comparePl, family, now } from './db.ts'

/** Reachable without signing in. */
export function publicSiteRoutes(app: Hono<AppEnv>) {
  app.get('/api/site', async (c) => {
    const f = await family(c), hidden = can(c, 'viewHidden')
    const s = await c.env.DB.prepare('SELECT siteName, headline, aboutHtml FROM settings').first<Record<string, string>>()
    let earliestYear: number | null = null
    for (const p of (hidden ? f.all : f.visible).people) {
      if (p.birthYear !== null && (earliestYear === null || p.birthYear < earliestYear)) earliestYear = p.birthYear
    }
    return c.json({
      ...s, peopleCount: f.all.people.length, hiddenCount: hidden ? f.all.people.length - f.visible.people.length : null,
      photoCount: f.photoCount, earliestYear,
    })
  })

  app.post('/api/contact', async (c) => {
    const body = await readJson(c)
    // "website" is a hidden field: people leave it empty, spam bots fill it in.
    if (body.website) return c.body(null, 204)
    const message = text(body.message, 'The message', 5000)
    if (!message || message.length < 2) throw bad('Please write a message (up to 5000 characters).')
    await rateLimit(c, 'contact', 5, 60 * 60)
    await c.env.DB.prepare('INSERT INTO messages (time, name, email, message) VALUES (?, ?, ?, ?)')
      .bind(now(), text(body.name, 'The name', 100), text(body.email, 'The email', 200), message).run()
    return c.body(null, 204)
  })
}

export function siteRoutes(app: Hono<AppEnv>) {
  app.put('/api/site', need('manageSite'), async (c) => {
    const db = c.env.DB, body = await readJson(c)
    const siteName = text(body.siteName, 'The site name', 80)
    if (!siteName) throw bad('The site name must be 1–80 characters.')
    await db.batch([
      // A missing address keeps the stored one; an empty one clears it.
      db.prepare('UPDATE settings SET siteName = ?, headline = ?, aboutHtml = ?, adminEmail = CASE WHEN ? THEN ? ELSE adminEmail END').bind(
        siteName, text(body.headline, 'The headline', 2000) ?? '', text(body.aboutHtml, 'The page text', 100_000) ?? '',
        Number(body.adminEmail != null), text(body.adminEmail, 'The email', 200)),
      audit(db, userName(c), 'Changed site settings'),
    ])
    return c.body(null, 204)
  })

  // ----- Messages -----
  app.get('/api/messages', need('manageSite'), async (c) => {
    const { results } = await c.env.DB.prepare('SELECT * FROM messages ORDER BY time DESC, id DESC LIMIT 500').all()
    return c.json(results.map((m) => ({ ...m, isRead: !!m.isRead })))
  })
  app.post('/api/messages/:id/read', need('manageSite'), async (c) => {
    const { meta } = await c.env.DB.prepare('UPDATE messages SET isRead = 1 WHERE id = ?').bind(pathId(c)).run()
    if (meta.changes === 0) throw notFound()
    return c.body(null, 204)
  })
  app.delete('/api/messages/:id', need('manageSite'), async (c) => {
    const { meta } = await c.env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(pathId(c)).run()
    if (meta.changes === 0) throw notFound()
    return c.body(null, 204)
  })

  // ----- Change history -----
  app.get('/api/audit', need('manageSite'), async (c) => {
    const db = c.env.DB, pageSize = 100
    const user = c.req.query('user')?.trim() || null, page = queryInt(c, 'page', 1, 1, 1_000_000)
    const [count, items, users] = await db.batch<any>([
      db.prepare('SELECT COUNT(*) AS n FROM auditLog WHERE ?1 IS NULL OR username = ?1').bind(user),
      db.prepare(`SELECT * FROM auditLog WHERE ?1 IS NULL OR username = ?1 ORDER BY time DESC, id DESC LIMIT ${pageSize} OFFSET ?2`)
        .bind(user, (page - 1) * pageSize),
      db.prepare('SELECT DISTINCT username FROM auditLog ORDER BY username'),
    ])
    return c.json({ total: count!.results[0].n, page, pageSize, items: items!.results, users: users!.results.map((u) => u.username) })
  })

  // ----- Users -----
  // Accounts waiting for approval first, then by name.
  app.get('/api/users', need('manageUsers'), async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT id, email, name, description, createdAt, lastLoginAt, permissions FROM users').all<Record<string, string>>()
    return c.json(results.map((u) => {
      const list = parsePermissions(u.permissions!.split(','))
      return { ...u, name: u.name!, permissions: list, approved: list.includes('view') }
    }).sort((a, b) => Number(a.approved) - Number(b.approved) || comparePl(a.name, b.name)))
  })

  const findUser = async (env: Env, id: number) => {
    const user = await env.DB.prepare('SELECT email, permissions FROM users WHERE id = ?').bind(id).first<{ email: string; permissions: string }>()
    if (!user) throw notFound()
    return user
  }

  app.put('/api/users/:id', need('manageUsers'), async (c) => {
    const db = c.env.DB, id = pathId(c), user = await findUser(c.env, id), body = await readJson(c)
    const after = parsePermissions(Array.isArray(body.permissions) ? body.permissions : [])
    if (id === c.var.user!.id && !(after.includes('manageUsers') && after.includes('view')))
      throw bad('You cannot remove your own access or user management.')
    if (isAdminEmail(c.env, user.email) && after.length < permissions.length)
      throw bad('This account is an owner and always has every permission.')
    const before = parsePermissions(user.permissions.split(','))
    const added = after.filter((p) => !before.includes(p)), removed = before.filter((p) => !after.includes(p))
    await db.batch([
      db.prepare('UPDATE users SET permissions = ?, description = ? WHERE id = ?').bind(after.join(','), text(body.description, 'The note', 200), id),
      audit(db, userName(c), `Changed permissions of ${user.email}` +
        (added.length ? `; added ${added.join(', ')}` : '') + (removed.length ? `; removed ${removed.join(', ')}` : '')),
    ])
    return c.body(null, 204)
  })

  // Removes the account. The person can sign in again later, and will be waiting for approval.
  app.delete('/api/users/:id', need('manageUsers'), async (c) => {
    const db = c.env.DB, id = pathId(c)
    if (id === c.var.user!.id) throw bad('You cannot delete yourself.')
    const user = await findUser(c.env, id)
    if (isAdminEmail(c.env, user.email)) throw bad('This account is an owner and cannot be deleted here.')
    await db.batch([
      db.prepare('DELETE FROM users WHERE id = ?').bind(id),
      audit(db, userName(c), `Deleted account ${user.email}`),
    ])
    return c.body(null, 204)
  })
}
