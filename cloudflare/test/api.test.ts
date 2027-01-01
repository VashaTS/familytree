import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { exportJWK, generateKeyPair, createLocalJWKSet, SignJWT } from 'jose'
import { getPlatformProxy } from 'wrangler'
import app from '../src/app.ts'
import { verifyGoogleToken } from '../src/auth.ts'
import type { Env } from '../src/context.ts'
import { jpegSize } from '../src/jpeg.ts'
import { genitive } from '../src/relationship.ts'

const owner = 'owner@example.com'
let env: Env, dispose: () => Promise<void>

before(async () => {
  const proxy = await getPlatformProxy<Env>({ persist: false })
  // Every setting is given here, so a local .dev.vars does not change the results.
  env = { ...proxy.env, GOOGLE_CLIENT_ID: undefined, DEV_SIGN_IN: 'true', ADMIN_EMAILS: ` Other@example.com, ${owner.toUpperCase()}` }
  dispose = proxy.dispose
  for (const file of ['../schema.sql', './sample.sql']) {
    const statements = readFileSync(join(import.meta.dirname, file), 'utf8').replace(/--.*$/gm, '').split(/;\s*$/m).filter((s) => s.trim())
    await env.DB.batch(statements.map((s) => env.DB.prepare(s)))
  }
})
after(() => dispose())

type Init = { method?: string; body?: unknown; headers?: Record<string, string>; host?: string }
class Client {
  cookie = ''
  async send(path: string, { method = 'GET', body, headers, host = 'localhost' }: Init = {}) {
    const form = body instanceof FormData
    const res = await app.fetch(new Request(`http://${host}${path}`, {
      method, body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      headers: { 'X-Requested-With': 'fetch', Cookie: this.cookie, ...headers },
    } as RequestInit), env)
    const cookie = res.headers.getSetCookie()[0]
    if (cookie) this.cookie = cookie.split(';')[0]!
    return res
  }
  async json(path: string) {
    const res = await this.send(path)
    assert.equal(res.status, 200, path)
    return await res.json() as any
  }
  async status(path: string, init?: Init) {
    return (await this.send(path, init)).status
  }
}
async function signedIn(email: string) {
  const client = new Client()
  assert.equal(await client.status('/api/auth/dev-login', { method: 'POST', body: { email } }), 204)
  return client
}
/** Signs someone in, then has the owner grant them these permissions. */
async function member(email: string, ...permissions: string[]) {
  const client = await signedIn(email), admin = await signedIn(owner)
  const { id } = (await admin.json('/api/users')).find((u: any) => u.email === email)
  assert.equal(await admin.status(`/api/users/${id}`, { method: 'PUT', body: { permissions } }), 204)
  return client
}
const put = (body: unknown): Init => ({ method: 'PUT', body })
const post = (body: unknown): Init => ({ method: 'POST', body })

/** Just enough of a JPEG for the header checks. */
function jpeg(width: number, height: number, withExif = false) {
  const exif = withExif ? [0xff, 0xe1, 0, 4, 0, 0] : []
  const frame = [0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]
  return new Blob([new Uint8Array([0xff, 0xd8, ...exif, ...frame, 0xff, 0xda, ...Array(20).fill(0), 0xff, 0xd9])], { type: 'image/jpeg' })
}

test('visitors see only the public endpoints', async () => {
  const c = new Client(), site = await c.json('/api/site')
  assert.equal(site.siteName, 'Famuła')
  assert.equal(site.hiddenCount, null)
  for (const path of ['/api/people/9', '/api/people/search?q=a', '/api/photos', '/api/photos/5/image', '/api/stats', '/api/users', '/api/audit', '/api/nothing'])
    assert.equal(await c.status(path), 401, path)
})

test('changes need the header that other sites cannot send', async () => {
  assert.equal(await new Client().status('/api/auth/dev-login', { ...post({ email: owner }), headers: { 'X-Requested-With': '' } }), 400)
})

test('test sign-in works on localhost only', async () => {
  const c = new Client()
  assert.equal(await c.status('/api/auth/dev-login', { ...post({ email: owner }), host: 'famula.pages.dev' }), 404)
  assert.equal((await (await c.send('/api/auth/me', { host: 'famula.pages.dev' })).json() as any).devSignIn, false)
})

test('new accounts wait for approval, and approval applies at once', async () => {
  const newcomer = await signedIn('newcomer@example.com')
  const me = await newcomer.json('/api/auth/me')
  assert.deepEqual([me.authenticated, me.approved, me.permissions], [true, false, []])
  assert.equal(await newcomer.status('/api/people/9'), 403)
  const admin = await signedIn(owner), users = await admin.json('/api/users')
  assert.equal(users[0].approved, false) // waiting accounts come first
  const { id } = users.find((u: any) => u.email === 'newcomer@example.com')
  await admin.send(`/api/users/${id}`, put({ permissions: ['view', 'nonsense'] }))
  assert.equal(await newcomer.status('/api/people/9'), 200)
  assert.equal(await newcomer.status('/api/users'), 403)
  // Signing in again keeps what was granted.
  assert.deepEqual((await (await signedIn('newcomer@example.com')).json('/api/auth/me')).permissions, ['view'])
  // Another permission is useless without "view".
  await admin.send(`/api/users/${id}`, put({ permissions: ['personEdit'] }))
  assert.equal(await newcomer.status('/api/marriages/undated'), 403)
  // Deleting the account ends its session.
  assert.equal(await admin.status(`/api/users/${id}`, { method: 'DELETE' }), 204)
  assert.equal(await newcomer.status('/api/people/9'), 401)
})

test('the owner has every permission and cannot be demoted or deleted', async () => {
  const admin = await signedIn(owner), me = await admin.json('/api/auth/me')
  assert.equal(me.permissions.length, 12)
  const { id } = (await admin.json('/api/users')).find((u: any) => u.email === owner)
  assert.equal(await admin.status(`/api/users/${id}`, put({ permissions: ['view', 'manageUsers'] })), 400)
  const helper = await member('helper@example.com', 'view', 'manageUsers')
  assert.equal(await helper.status(`/api/users/${id}`, put({ permissions: [] })), 400)
  assert.equal(await helper.status(`/api/users/${id}`, { method: 'DELETE' }), 400)
})

test('signing out ends the session on the server', async () => {
  const c = await signedIn(owner), cookie = c.cookie
  assert.match(cookie, /^__Host-ft_session=[0-9a-f]{64}$/)
  assert.equal(await c.status('/api/auth/logout', { method: 'POST' }), 204)
  c.cookie = cookie
  assert.equal((await c.json('/api/auth/me')).authenticated, false)
})

test('Google tokens are checked', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256'), other = await generateKeyPair('RS256')
  const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), alg: 'RS256' }] })
  const good = { sub: '123', email: 'a@example.com', email_verified: true, name: 'Ala' }
  const token = (claims: object, { aud = 'us', iss = 'https://accounts.google.com', exp = '5m', key = privateKey } = {}) =>
    new SignJWT({ ...claims }).setProtectedHeader({ alg: 'RS256' }).setAudience(aud).setIssuer(iss).setExpirationTime(exp).sign(key)
  assert.deepEqual(await verifyGoogleToken(await token(good), 'us', keys), { googleId: '123', email: 'a@example.com', name: 'Ala' })
  assert.equal(await verifyGoogleToken(await token({ ...good, email_verified: false }), 'us', keys), null)
  for (const wrong of [{ aud: 'another app' }, { iss: 'https://evil.example' }, { exp: '-1m' }, { key: other.privateKey }])
    await assert.rejects(async () => verifyGoogleToken(await token(good, wrong), 'us', keys), JSON.stringify(Object.keys(wrong)))
  const c = new Client()
  assert.equal(await c.status('/api/auth/google', post({ idToken: 'x' })), 404) // no client id configured
  env.GOOGLE_CLIENT_ID = 'us'
  assert.equal(await c.status('/api/auth/google', post({ idToken: 'x' })), 400)
  assert.equal((await c.json('/api/auth/me')).authenticated, false)
  env.GOOGLE_CLIENT_ID = undefined
})

test('hidden people are hidden without the permission', async () => {
  const viewer = await member('viewer@example.com', 'view')
  assert.equal(await viewer.status('/api/people/16'), 404)
  assert.ok(!(await viewer.json('/api/people/9')).children.some((x: any) => x.id === 16))
  const admin = await signedIn(owner)
  assert.equal((await admin.json('/api/people/16')).person.isVisible, false)
  assert.equal((await admin.json('/api/site')).hiddenCount, 1)
})

test('person page, relationship and search', async () => {
  const c = await signedIn(owner), jan = await c.json('/api/people/5')
  assert.equal(jan.spouses.length, 2)
  assert.deepEqual(jan.children.map((x: any) => x.firstName), ['Michał', 'Krystyna', 'Paweł'])
  assert.deepEqual([jan.portraits.length, jan.groupPhotos.length], [1, 1])
  assert.equal((await c.json('/api/people/6')).person.displaySurname, 'Nowak (Wiśniewska)')
  assert.equal((await c.json('/api/relationship?from=15&to=7')).sentencePl, 'Antoni to brat dziadka Piotra')
  assert.ok((await c.json('/api/people/search?q=michal%20now')).some((s: any) => s.person.id === 9))
})

test('editing people', async () => {
  const viewer = await member('viewer2@example.com', 'view'), editor = await signedIn(owner)
  const zuzanna = { firstName: ' Zuzanna ', lastName: 'Nowak', birthYear: 2015, sex: 'female', generation: 5, fatherId: 20, isVisible: true }
  assert.equal(await viewer.status('/api/people', post(zuzanna)), 403)
  const { id } = await (await editor.send('/api/people', post(zuzanna))).json() as any
  assert.ok((await viewer.json('/api/people/20')).children.some((x: any) => x.id === id && x.firstName === 'Zuzanna'))

  for (const wrong of [{ birthYear: 1950 }, { fatherId: id }, { fatherId: 2 }, { fatherId: 9999 }, { birthYear: 2015.5 }, { sex: 'x' }, { firstName: 'x'.repeat(61) },
    { deathYear: 2000 }, { spouses: [{ personId: 11 }] }, { spouses: [{ personId: 9999 }] }])
    assert.equal(await editor.status(`/api/people/${id}`, put({ ...zuzanna, ...wrong })), 400, JSON.stringify(wrong))
  // A descendant cannot become the father.
  assert.equal(await editor.status('/api/people/20', put({ firstName: 'Tomasz', sex: 'male', fatherId: 20 })), 400)

  // Marriages: added with a new person, renumbered by the husband, and kept in his order by a wife.
  const adam = await (await editor.send('/api/people', post({ firstName: 'Adam', sex: 'male', spouses: [{ personId: 19, note: '2001' }, { personId: 21, note: ' ' }] }))).json() as any
  const spouses = async (person: number) => (await editor.json(`/api/people/${person}`)).spouses.map((s: any) => [s.person.id, s.note, s.order])
  assert.deepEqual(await spouses(adam.id), [[19, '2001', 1], [21, null, 2]])
  await editor.send('/api/people/21', put({ firstName: 'Alicja', lastName: 'Nowak', sex: 'female', generation: 5, fatherId: 20, spouses: [{ personId: adam.id, note: '2030' }] }))
  assert.deepEqual(await spouses(adam.id), [[19, '2001', 1], [21, '2030', 2]])
  // Leaving "spouses" out keeps the marriages.
  await editor.send(`/api/people/${adam.id}`, put({ firstName: 'Adaś', sex: 'male' }))
  assert.equal((await spouses(adam.id)).length, 2)

  const audit = await editor.json('/api/audit')
  assert.ok(audit.items.some((a: any) => a.action === `Added Adam ? (#${adam.id})`))

  assert.equal(await editor.status(`/api/people/${adam.id}`, { method: 'DELETE' }), 204)
  assert.equal(await editor.status(`/api/people/${adam.id}`), 404)
  assert.deepEqual(await spouses(21), [])
  assert.equal(await editor.status(`/api/people/${id}`, { method: 'DELETE' }), 204)
})

test('missing wedding dates are listed and can be filled', async () => {
  const viewer = await member('viewer3@example.com', 'view')
  assert.equal(await viewer.status('/api/marriages/undated'), 403)
  const editor = await member('editor@example.com', 'view', 'personEdit')
  const has = (list: any[], h: number, w: number) => list.find((m) => m.husband.id === h && m.wife.id === w)
  const before = await editor.json('/api/marriages/undated')
  assert.equal(has(before, 3, 4).firstChildYear, 1906)
  assert.ok(!has(before, 5, 6))
  assert.equal(await editor.status('/api/marriages/3/4', put({ note: '  ' })), 400)
  assert.equal(await editor.status('/api/marriages/3/2', put({ note: '1901' })), 404)
  assert.equal(await editor.status('/api/marriages/3/4', put({ note: ' 1901-05-12 ' })), 204)
  assert.ok(!has(await editor.json('/api/marriages/undated'), 3, 4))
  assert.equal((await editor.json('/api/people/3')).spouses[0].note, '1901-05-12')
})

test('photos: upload, sizes, tags, delete', async () => {
  const viewer = await member('viewer4@example.com', 'view'), editor = await signedIn(owner)
  const form = (parts: Record<string, string | Blob>) => {
    const f = new FormData()
    for (const [k, v] of Object.entries(parts)) f.set(k, v)
    return f
  }
  const files = { file: jpeg(2000, 1000), large: jpeg(1600, 800), thumb: jpeg(400, 200) }
  assert.equal(await viewer.status('/api/photos', post(form({ kind: 'group', ...files }))), 403)
  for (const wrong of [{ kind: 'x', ...files }, { kind: 'portrait', ...files }, { kind: 'group', file: files.file, thumb: files.thumb },
    { kind: 'group', ...files, file: jpeg(4000, 100) }, { kind: 'group', ...files, file: jpeg(2000, 1000, true) },
    { kind: 'group', ...files, file: new Blob(['<svg onload=alert(1)>']) }, { kind: 'group', ...files, year: '3000' }])
    assert.equal(await editor.status('/api/photos', post(form(wrong as any))), 400)

  const created = await (await editor.send('/api/photos', post(form({ kind: 'group', category: 'weddings', description: 'Ślub', year: '1956', ...files })))).json() as any
  const photo = await viewer.json(`/api/photos/${created.id}`)
  assert.deepEqual([photo.width, photo.height, photo.category, photo.description, photo.tags], [2000, 1000, 'weddings', 'Ślub', []])
  const image = async (size: string) => jpegSize(new Uint8Array(await (await viewer.send(`/api/photos/${created.id}/image?size=${size}`)).arrayBuffer()))!.width
  assert.deepEqual([await image('thumb'), await image('large'), await image('full')], [400, 1600, 2000])

  const tag = `/api/photos/${created.id}/tags/16`
  assert.equal(await editor.status(tag, put({ polygon: [0, 0, 10, 0] })), 400)
  assert.equal(await editor.status(tag, put({ polygon: [0, 0, 10, 0, 2001, 10] })), 400)
  assert.equal(await editor.status(tag, put({ polygon: [0, 0, 10, 0, 10, 10] })), 204)
  assert.equal(await editor.status(tag, put({ polygon: [0, 0, 20, 0, 20, 20] })), 204)
  assert.deepEqual((await editor.json(`/api/photos/${created.id}`)).tags[0].polygon, [0, 0, 20, 0, 20, 20])
  assert.deepEqual((await viewer.json(`/api/photos/${created.id}`)).tags, []) // person 16 is hidden
  assert.equal(await editor.status(tag, { method: 'DELETE' }), 204)

  assert.equal(await editor.status(`/api/photos/${created.id}`, put({ year: 1957, description: '', category: null, isWedding: true })), 204)
  assert.equal((await editor.json(`/api/photos/${created.id}`)).year, 1957)
  assert.equal(await editor.status(`/api/photos/${created.id}`, { method: 'DELETE' }), 204)

  // A portrait goes with its person, files included; a hidden person's portrait stays hidden.
  const portrait = await (await editor.send('/api/photos', post(form({ kind: 'portrait', personId: '16', file: jpeg(300, 300) })))).json() as any
  assert.equal(await viewer.status(`/api/photos/${portrait.id}`), 404)
  assert.equal(await viewer.status(`/api/photos/${portrait.id}/image?size=thumb`), 404)
  assert.equal(await editor.status(`/api/photos/${portrait.id}/image?size=thumb`), 200)
  await editor.send('/api/people/16', { method: 'DELETE' })
  assert.equal(await editor.status(`/api/photos/${portrait.id}`), 404)
  assert.deepEqual((await env.PHOTOS.list()).objects, [])
})

test('contact form, messages and settings', async () => {
  const visitor = new Client(), admin = await signedIn(owner)
  assert.equal(await visitor.status('/api/contact', post({ message: 'spam', website: 'x' })), 204)
  assert.equal(await visitor.status('/api/contact', post({ message: '' })), 400)
  const sent = []
  for (let i = 0; i < 6; i++) sent.push(await visitor.status('/api/contact', post({ name: 'Ola', message: `hello ${i}` })))
  assert.deepEqual(sent, [204, 204, 204, 204, 204, 429])
  const [first] = await admin.json('/api/messages')
  assert.deepEqual([first.message, first.isRead], ['hello 4', false])
  assert.equal(await admin.status(`/api/messages/${first.id}/read`, { method: 'POST' }), 204)
  assert.equal(await admin.status(`/api/messages/${first.id}`, { method: 'DELETE' }), 204)
  assert.equal(await admin.status(`/api/messages/${first.id}`, { method: 'DELETE' }), 404)
  assert.equal(await admin.status('/api/site', put({ siteName: 'Nowa nazwa', headline: 'x', aboutHtml: '<b>y</b>' })), 204)
  assert.equal((await visitor.json('/api/site')).siteName, 'Nowa nazwa')
})

test('Polish genitives', () => {
  const male = { Jan: 'Jana', Paweł: 'Pawła', Michał: 'Michała', Antoni: 'Antoniego', Ignacy: 'Ignacego', Marek: 'Marka', Kacper: 'Kacpra', Kuba: 'Kuby', Bruno: 'Bruna' }
  const female = { Anna: 'Anny', Maria: 'Marii', Olga: 'Olgi', Alicja: 'Alicji', Miriam: 'Miriam' }
  for (const [name, expected] of Object.entries(male)) assert.equal(genitive(name, 'male'), expected)
  for (const [name, expected] of Object.entries(female)) assert.equal(genitive(name, 'female'), expected)
})
