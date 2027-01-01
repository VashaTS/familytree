import type { Hono } from 'hono'
import { bad, int, need, notFound, pathId, readJson, text, userName, type AppEnv, type Ctx } from './context.ts'
import { audit, family, graphFor, photoCategories, ref, touch, now, type PhotoRow } from './db.ts'
import type { FamilyGraph } from './graph.ts'
import { jpegSize } from './jpeg.ts'

const maxSide = 3000
const maxBytes = 15 * 1024 * 1024
/** Smaller copies are made in the browser; a photo no wider than this has no copy. */
const widths = { large: 1600, thumb: 400 } as const
const sizes = ['full', 'large', 'thumb'] as const

interface TagRow { personId: number; polygon: string | null }

/** Portraits of hidden people stay hidden; group photos are visible to every approved user. */
const canSee = (photo: PhotoRow, tags: readonly TagRow[], g: FamilyGraph) =>
  photo.kind === 'group' || tags.some((t) => g.get(t.personId))

async function load(c: Ctx) {
  const id = pathId(c)
  const [photos, tags] = await c.env.DB.batch<any>([
    c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id),
    c.env.DB.prepare('SELECT personId, polygon FROM photoTags WHERE photoId = ? ORDER BY personId').bind(id),
  ])
  const photo = photos!.results[0] as PhotoRow | undefined
  if (!photo) throw notFound()
  return { photo, tags: tags!.results as TagRow[] }
}

export async function deletePhotoFiles(c: Ctx, fileNames: readonly string[]) {
  const keys = fileNames.flatMap((n) => sizes.map((s) => `${s}/${n}`))
  // At most 1000 keys per call.
  for (let i = 0; i < keys.length; i += 1000) await c.env.PHOTOS.delete(keys.slice(i, i + 1000))
}

const category = (v: unknown) => {
  const s = text(v, 'The category', 20)
  const known = photoCategories.find((x) => x === s)
  if (s && !known) throw bad('The category is not valid.')
  return known ?? null
}

function photoYear(v: unknown) {
  const year = int(v, 'The year')
  if (year !== null && (year < 1800 || year > new Date().getUTCFullYear())) throw bad('That year looks wrong.')
  return year
}

function parsePolygon(s: string | null) {
  const values = (s ?? '').split(',').filter((x) => x.trim()).map((x) => Math.round(Number(x)))
  return values.length >= 6 && values.length % 2 === 0 && values.every(Number.isFinite) ? values : null
}

export function photoRoutes(app: Hono<AppEnv>) {
  app.get('/api/photos', async (c) => {
    const kind = c.req.query('kind')?.toLowerCase() === 'portrait' ? 'portrait' : 'group'
    const wanted = photoCategories.find((x) => x === c.req.query('category')?.toLowerCase())
    const year = int(c.req.query('year'), 'The year')
    const { results } = await c.env.DB.prepare(`SELECT p.id, p.year, p.description, p.category,
        (SELECT COUNT(*) FROM photoTags t WHERE t.photoId = p.id) AS tagCount FROM photos p
      WHERE p.kind = ?1 AND (?2 IS NULL OR p.category = ?2) AND (?3 IS NULL OR p.year = ?3) ORDER BY p.year DESC, p.id DESC`)
      .bind(kind, wanted ?? null, year).all()
    return c.json(results)
  })

  app.get('/api/photos/:id', async (c) => {
    const { photo, tags } = await load(c), g = await graphFor(c)
    if (!canSee(photo, tags, g)) throw notFound()
    return c.json({
      id: photo.id, kind: photo.kind, year: photo.year, description: photo.description, category: photo.category,
      isWedding: !!photo.isWedding, isCommunion: !!photo.isCommunion, width: photo.width, height: photo.height,
      tags: tags.flatMap((t) => {
        const p = g.get(t.personId)
        return p ? [{ personId: p.id, person: ref(g, p), polygon: parsePolygon(t.polygon) }] : []
      }),
    })
  })

  app.get('/api/photos/:id/image', async (c) => {
    const { photo, tags } = await load(c)
    if (!canSee(photo, tags, await graphFor(c))) throw notFound()
    const wanted = sizes.find((s) => s === c.req.query('size')) ?? 'large'
    const size = wanted !== 'full' && photo.width > widths[wanted] ? wanted : 'full'
    const file = (await c.env.PHOTOS.get(`${size}/${photo.fileName}`))
      ?? (size === 'full' ? null : await c.env.PHOTOS.get(`full/${photo.fileName}`))
    if (!file) throw notFound()
    return new Response(file.body, {
      headers: { 'Content-Type': 'image/jpeg', 'Content-Length': String(file.size), 'Cache-Control': 'private, max-age=86400' },
    })
  })

  // The browser sends "file" plus the smaller copies, already upright and without camera metadata.
  app.post('/api/photos', need('photoAdd'), async (c) => {
    const db = c.env.DB
    if (Number(c.req.header('Content-Length') ?? 0) > 2 * maxBytes) throw bad('The photo is too large.')
    const form = await c.req.formData().catch(() => { throw bad('The request is not valid.') })
    const kind = form.get('kind')
    if (kind !== 'portrait' && kind !== 'group') throw bad('Unknown photo kind.')
    const personId = int(form.get('personId'), 'The person')
    if (kind === 'portrait' && !(await family(c)).all.get(personId)) throw bad('A portrait needs the person it shows.')
    const year = photoYear(form.get('year')), description = text(form.get('description'), 'The description', 2000)
    const group = kind === 'group' ? category(form.get('category')) : null

    const full = await readJpeg(form.get('file'))
    if (!full || full.width > maxSide || full.height > maxSide) throw bad('The photo is not a supported image.')
    const files: [string, ArrayBuffer][] = [['full', full.bytes]]
    for (const size of ['large', 'thumb'] as const) {
      if (full.width <= widths[size]) continue
      const copy = await readJpeg(form.get(size))
      if (!copy || copy.width !== widths[size]) throw bad('The photo is not a supported image.')
      files.push([size, copy.bytes])
    }

    const fileName = `${crypto.randomUUID().replaceAll('-', '')}.jpg`
    try {
      await Promise.all(files.map(([size, bytes]) =>
        c.env.PHOTOS.put(`${size}/${fileName}`, bytes, { httpMetadata: { contentType: 'image/jpeg' } })))
      const added = '(SELECT MAX(id) FROM photos)'
      const [row] = await db.batch<{ id: number }>([
        db.prepare(`INSERT INTO photos (fileName, kind, category, year, description, width, height, uploadedBy, createdAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
          .bind(fileName, kind, group, year, description, full.width, full.height, userName(c), now()),
        ...(kind === 'portrait' ? [db.prepare(`INSERT INTO photoTags (photoId, personId) VALUES (${added}, ?)`).bind(personId)] : []),
        audit(db, userName(c), kind === 'portrait' ? `Added a photo of person #${personId}` : `Added group photo "${description ?? ''}"`),
        touch(db),
      ])
      return c.json({ id: row!.results[0]!.id }, 201)
    } catch (e) {
      await deletePhotoFiles(c, [fileName])
      throw e
    }
  })

  app.put('/api/photos/:id', need('photoEdit'), async (c) => {
    const db = c.env.DB, { photo } = await load(c), body = await readJson(c)
    await db.batch([
      db.prepare('UPDATE photos SET year = ?, description = ?, category = ?, isWedding = ?, isCommunion = ? WHERE id = ?').bind(
        photoYear(body.year), text(body.description, 'The description', 2000), photo.kind === 'group' ? category(body.category) : null,
        Number(body.isWedding === true), Number(body.isCommunion === true), photo.id),
      audit(db, userName(c), `Edited photo #${photo.id}`),
      touch(db),
    ])
    return c.body(null, 204)
  })

  app.delete('/api/photos/:id', need('photoDelete'), async (c) => {
    const db = c.env.DB, { photo } = await load(c)
    await db.batch([
      db.prepare('DELETE FROM photos WHERE id = ?').bind(photo.id),
      audit(db, userName(c), `Deleted photo #${photo.id} (${photo.description ?? ''})`),
      touch(db),
    ])
    await deletePhotoFiles(c, [photo.fileName])
    return c.body(null, 204)
  })

  app.put('/api/photos/:id/tags/:personId', need('tagAdd'), async (c) => {
    const db = c.env.DB, { photo } = await load(c), personId = pathId(c, 'personId')
    if (!(await family(c)).all.get(personId)) throw bad('That person does not exist.')
    const polygon = (await readJson(c)).polygon ?? []
    if (!Array.isArray(polygon) || !polygon.every((v) => Number.isSafeInteger(v))) throw bad('The outline is not valid.')
    if (polygon.length % 2 !== 0 || (polygon.length > 0 && polygon.length < 6) || polygon.length > 200)
      throw bad('An outline needs at least 3 points.')
    if (polygon.some((v, i) => v < 0 || v > (i % 2 === 0 ? photo.width : photo.height))) throw bad('The outline goes outside the photo.')
    await db.batch([
      db.prepare(`INSERT INTO photoTags (photoId, personId, polygon) VALUES (?, ?, ?)
        ON CONFLICT (photoId, personId) DO UPDATE SET polygon = excluded.polygon`).bind(photo.id, personId, polygon.join(',') || null),
      audit(db, userName(c), `Tagged person #${personId} on photo #${photo.id}`),
      touch(db),
    ])
    return c.body(null, 204)
  })

  app.delete('/api/photos/:id/tags/:personId', need('tagDelete'), async (c) => {
    const db = c.env.DB, { photo, tags } = await load(c), personId = pathId(c, 'personId')
    if (!tags.some((t) => t.personId === personId)) throw notFound()
    await db.batch([
      db.prepare('DELETE FROM photoTags WHERE photoId = ? AND personId = ?').bind(photo.id, personId),
      audit(db, userName(c), `Removed person #${personId} from photo #${photo.id}`),
      touch(db),
    ])
    return c.body(null, 204)
  })
}

async function readJpeg(part: unknown) {
  if (!(part instanceof Blob) || part.size === 0 || part.size > maxBytes) return null
  const bytes = await part.arrayBuffer(), size = jpegSize(new Uint8Array(bytes))
  return size && { bytes, ...size }
}
