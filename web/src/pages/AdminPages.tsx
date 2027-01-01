import { useEffect, useState, type FormEvent } from 'react'
import { NavLink, Outlet, useSearchParams } from 'react-router'
import { api, ApiError, useApi, type PersonRef, type SiteInfo } from '../api'
import { useAuth } from '../auth'
import { ErrorBox, Loading, PersonLink, RequireAuth } from '../components/common'
import { useI18n, type MessageKey } from '../i18n'

const allPermissions = [
  'view', 'viewHidden', 'personAdd', 'personEdit', 'personDelete', 'photoAdd', 'photoEdit', 'photoDelete',
  'tagAdd', 'tagDelete', 'manageUsers', 'manageSite',
] as const

export function AdminLayout() {
  const { t } = useI18n()
  const { can } = useAuth()
  return (
    <RequireAuth>
      <section>
        <h1>{t('admin.title')}</h1>
        <nav className="tabs" aria-label={t('admin.title')}>
          {can('manageSite') && <NavLink to="/admin/quality">{t('admin.quality')}</NavLink>}
          {can('personEdit') && <NavLink to="/admin/weddings">{t('admin.weddings')}</NavLink>}
          {can('manageUsers') && <NavLink to="/admin/users">{t('admin.users')}</NavLink>}
          {can('manageSite') && <NavLink to="/admin/messages">{t('admin.messages')}</NavLink>}
          {can('manageSite') && <NavLink to="/admin/audit">{t('admin.audit')}</NavLink>}
          {can('manageSite') && <NavLink to="/admin/settings">{t('admin.settings')}</NavLink>}
        </nav>
        <Outlet />
      </section>
    </RequireAuth>
  )
}

const dateTime = (iso: string) => new Date(iso).toLocaleString()

// ----- Data quality -----

interface Quality {
  unknownNames: PersonRef[]
  probablyDeceased: { person: PersonRef; age: number }[]
  unusualParentAge: { parent: PersonRef; child: PersonRef; age: number }[]
  parentDiedBeforeBirth: { parent: PersonRef; child: PersonRef }[]
  generationMismatch: { husband: PersonRef; wife: PersonRef; husbandGeneration: number; wifeGeneration: number }[]
  hidden: PersonRef[]
}

function Section({ title, count, children }: { title: MessageKey; count: number; children: React.ReactNode }) {
  const { t } = useI18n()
  return (
    <details className="card" open={count > 0 && count < 30}>
      <summary><strong>{t(title)}</strong> <span className="badge">{count}</span></summary>
      {count === 0 ? <p className="muted">{t('admin.q.allGood')}</p> : <ul className="plain-list">{children}</ul>}
    </details>
  )
}

export function QualityPage() {
  const { t } = useI18n()
  const { data, error, loading } = useApi<Quality>('/api/quality')
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  return (
    <div className="stack">
      <Section title="admin.q.unknownNames" count={data.unknownNames.length}>
        {data.unknownNames.map((p) => <li key={p.id}><PersonLink person={p} /></li>)}
      </Section>
      <Section title="admin.q.probablyDeceased" count={data.probablyDeceased.length}>
        {data.probablyDeceased.map((x) => <li key={x.person.id}><PersonLink person={x.person} /> · {t('admin.q.age', { n: x.age })}</li>)}
      </Section>
      <Section title="admin.q.parentAge" count={data.unusualParentAge.length}>
        {data.unusualParentAge.map((x, i) => (
          <li key={i}><PersonLink person={x.parent} /> → <PersonLink person={x.child} /> · {t('admin.q.age', { n: x.age })}</li>
        ))}
      </Section>
      <Section title="admin.q.parentDied" count={data.parentDiedBeforeBirth.length}>
        {data.parentDiedBeforeBirth.map((x, i) => <li key={i}><PersonLink person={x.parent} /> → <PersonLink person={x.child} /></li>)}
      </Section>
      <Section title="admin.q.generation" count={data.generationMismatch.length}>
        {data.generationMismatch.map((x, i) => (
          <li key={i}>
            <PersonLink person={x.husband} /> ({x.husbandGeneration}) + <PersonLink person={x.wife} /> ({x.wifeGeneration})
          </li>
        ))}
      </Section>
      <Section title="admin.q.hidden" count={data.hidden.length}>
        {data.hidden.map((p) => <li key={p.id}><PersonLink person={p} /></li>)}
      </Section>
    </div>
  )
}

// ----- Users -----

interface UserRow {
  id: number
  email: string
  name: string
  description: string | null
  createdAt: string
  lastLoginAt: string | null
  permissions: string[]
  approved: boolean
}

export function UsersPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useApi<UserRow[]>('/api/users')
  const [editing, setEditing] = useState<UserRow | null>(null)
  const [actionError, setActionError] = useState<ApiError>()

  const approve = async (u: UserRow) => {
    setActionError(undefined)
    try {
      await api(`/api/users/${u.id}`, { method: 'PUT', body: { permissions: [...u.permissions, 'view'], description: u.description } })
      reload()
    } catch (err) {
      setActionError(err as ApiError)
    }
  }

  return (
    <RequireAuth permission="manageUsers">
      <p className="muted">{t('admin.usersHint')}</p>
      {loading && !data && <Loading />}
      <ErrorBox error={error ?? actionError} />
      {editing && <UserForm key={editing.id} user={editing} onDone={() => { setEditing(null); reload() }} />}
      {data && (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{t('admin.account')}</th>
              <th scope="col">{t('admin.permissions')}</th>
              <th scope="col">{t('admin.lastLogin')}</th>
              <th scope="col"><span className="visually-hidden">{t('common.edit')}</span></th>
            </tr>
          </thead>
          <tbody>
            {data.map((u) => (
              <tr key={u.id} className={u.approved ? undefined : 'row-waiting'}>
                <td>
                  <strong>{u.name}</strong>
                  <div className="muted small">{u.email}</div>
                  {u.description && <div className="muted small">{u.description}</div>}
                </td>
                <td className="small">
                  {u.approved
                    ? u.permissions.filter((p) => p !== 'view').map((p) => t(`perm.${p}` as MessageKey)).join(', ') || t('perm.view')
                    : <span className="badge-waiting">{t('admin.waiting')}</span>}
                </td>
                <td className="small">{u.lastLoginAt ? dateTime(u.lastLoginAt) : '—'}</td>
                <td className="inline">
                  {!u.approved && <button type="button" onClick={() => void approve(u)}>{t('admin.approve')}</button>}
                  <button type="button" className="link-button" onClick={() => setEditing(u)}>{t('common.edit')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </RequireAuth>
  )
}

function UserForm({ user, onDone }: { user: UserRow; onDone: () => void }) {
  const { t } = useI18n()
  const [description, setDescription] = useState(user.description ?? '')
  const [permissions, setPermissions] = useState<string[]>(user.permissions)
  const [error, setError] = useState<ApiError>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    try {
      await api(`/api/users/${user.id}`, { method: 'PUT', body: { description, permissions } })
      onDone()
    } catch (err) {
      setError(err as ApiError)
    }
  }

  const remove = async () => {
    if (!confirm(t('admin.confirmDeleteUser', { name: `${user.name} (${user.email})` }))) return
    try {
      await api(`/api/users/${user.id}`, { method: 'DELETE' })
      onDone()
    } catch (err) {
      setError(err as ApiError)
    }
  }

  return (
    <form onSubmit={submit} className="card stack">
      <h2>{user.name} <span className="muted small">{user.email}</span></h2>
      <p className="muted small">{t('admin.joined')}: {dateTime(user.createdAt)}</p>
      <label className="field">
        <span className="field-label">{t('admin.noteLabel')}</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} />
      </label>
      <fieldset>
        <legend>{t('admin.permissions')}</legend>
        <div className="perm-grid">
          {allPermissions.map((p) => (
            <label key={p} className="check">
              <input type="checkbox" checked={permissions.includes(p)}
                onChange={(e) => setPermissions(e.target.checked ? [...permissions, p] : permissions.filter((x) => x !== p))} />
              {t(`perm.${p}` as MessageKey)}
            </label>
          ))}
        </div>
      </fieldset>
      <ErrorBox error={error} />
      <div className="inline">
        <button type="submit">{t('common.save')}</button>
        <button type="button" className="secondary" onClick={onDone}>{t('common.cancel')}</button>
        <button type="button" className="danger" onClick={() => void remove()}>{t('common.delete')}</button>
      </div>
    </form>
  )
}

// ----- Messages -----

interface Message { id: number; time: string; name: string | null; email: string | null; message: string; isRead: boolean }

export function MessagesPage() {
  const { t } = useI18n()
  const { data, error, loading, reload } = useApi<Message[]>('/api/messages')
  const act = async (path: string, method: string) => {
    await api(path, { method })
    reload()
  }
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />
  if (data.length === 0) return <p className="muted">{t('admin.noMessages')}</p>
  return (
    <ul className="plain-list messages">
      {data.map((m) => (
        <li key={m.id} className={`card ${m.isRead ? '' : 'unread'}`}>
          <div className="muted small">
            {dateTime(m.time)} · {m.name ?? '—'} {m.email && <a href={`mailto:${m.email}`}>{m.email}</a>}
          </div>
          <p className="notes">{m.message}</p>
          <div className="inline">
            {!m.isRead && <button type="button" className="link-button" onClick={() => void act(`/api/messages/${m.id}/read`, 'POST')}>{t('admin.markRead')}</button>}
            <button type="button" className="link-button" onClick={() => void act(`/api/messages/${m.id}`, 'DELETE')}>{t('common.delete')}</button>
          </div>
        </li>
      ))}
    </ul>
  )
}

// ----- Audit log -----

interface AuditPage {
  total: number
  page: number
  pageSize: number
  items: { id: number; time: string; username: string; action: string }[]
  users: string[]
}

export function AuditPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const user = params.get('user') ?? ''
  const page = Number(params.get('page') ?? 1)
  const { data, error, loading } = useApi<AuditPage>(`/api/audit?page=${page}${user ? `&user=${encodeURIComponent(user)}` : ''}`)
  const setQuery = (u: string, p: number) => setParams({ ...(u ? { user: u } : {}), ...(p > 1 ? { page: String(p) } : {}) })

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize))

  return (
    <div className="stack">
      <label className="field inline-field">
        <span className="field-label">{t('admin.user')}</span>
        <select value={user} onChange={(e) => setQuery(e.target.value, 1)}>
          <option value="">{t('admin.allUsers')}</option>
          {data.users.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </label>
      <table className="data-table">
        <thead><tr><th scope="col">{t('admin.time')}</th><th scope="col">{t('admin.user')}</th><th scope="col">{t('admin.action')}</th></tr></thead>
        <tbody>
          {data.items.map((a) => (
            <tr key={a.id}><td className="small nowrap">{dateTime(a.time)}</td><td>{a.username}</td><td>{a.action}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="inline pager">
        <button type="button" className="secondary" disabled={page <= 1} onClick={() => setQuery(user, page - 1)}>{t('common.previous')}</button>
        <span>{t('common.page')} {page} / {pages}</span>
        <button type="button" className="secondary" disabled={page >= pages} onClick={() => setQuery(user, page + 1)}>{t('common.next')}</button>
      </div>
    </div>
  )
}

// ----- Settings -----

export function SettingsPage() {
  const { t } = useI18n()
  const { data } = useApi<SiteInfo>('/api/site')
  const [form, setForm] = useState({ siteName: '', headline: '', aboutHtml: '' })
  const [error, setError] = useState<ApiError>()
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (data) setForm({ siteName: data.siteName, headline: data.headline, aboutHtml: data.aboutHtml })
  }, [data])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaved(false)
    setError(undefined)
    try {
      await api('/api/site', { method: 'PUT', body: form })
      setSaved(true)
    } catch (err) {
      setError(err as ApiError)
    }
  }

  return (
    <form onSubmit={submit} className="stack narrow-text">
      <label className="field">
        <span className="field-label">{t('admin.siteName')}</span>
        <input required maxLength={80} value={form.siteName} onChange={(e) => setForm({ ...form, siteName: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">{t('admin.headline')}</span>
        <input value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">{t('admin.about')}</span>
        <textarea rows={10} className="mono" value={form.aboutHtml} onChange={(e) => setForm({ ...form, aboutHtml: e.target.value })} />
      </label>
      <ErrorBox error={error} />
      {saved && <p className="notice">{t('common.saved')}</p>}
      <div><button type="submit">{t('common.save')}</button></div>
    </form>
  )
}
