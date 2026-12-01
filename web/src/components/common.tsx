import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { ApiError, PersonRef, PersonSummary } from '../api'
import { useAuth } from '../auth'
import { useI18n } from '../i18n'

export function fullName(p: { firstName: string | null; lastName: string | null }) {
  return `${p.firstName ?? '?'} ${p.lastName ?? '?'}`
}

export function years(p: { birthYear: number | null; deathYear: number | null }) {
  if (p.birthYear && p.deathYear) return `${p.birthYear}–${p.deathYear}`
  if (p.deathYear) return `?–${p.deathYear}`
  if (p.birthYear) return `${p.birthYear}`
  return ''
}

/** "Jan Kowalski (1901–1980)" as a link to the person's page. */
export function PersonLink({ person, showYears = true }: { person: PersonRef; showYears?: boolean }) {
  const { t } = useI18n()
  const y = years(person)
  return (
    <span className="person-link">
      <Link to={`/people/${person.id}`} className={person.isVisible ? undefined : 'is-hidden'}>
        {fullName(person)}
      </Link>
      {showYears && y && <span className="muted"> ({y})</span>}
      {!person.isVisible && <span className="badge">{t('common.hidden')}</span>}
    </span>
  )
}

/** Search-result line: name, years, "son of Antoni and Maria", address. */
export function PersonSummaryLine({ s }: { s: PersonSummary }) {
  const { t, lang } = useI18n()
  const parentName = (p: PersonSummary['father']) => (p ? (lang === 'pl' ? p.firstNameGenitive : p.firstName ?? '?') : null)
  const parents = [parentName(s.father), parentName(s.mother)].filter(Boolean)
  return (
    <>
      <PersonLink person={s.person} />
      {parents.length > 0 && (
        <span className="muted">
          , {s.person.sex === 'female' ? t('person.daughterOf') : t('person.sonOf')} {parents.join(` ${t('person.and')} `)}
        </span>
      )}
      {s.address && <span className="muted">, {s.address}</span>}
    </>
  )
}

export function Loading() {
  const { t } = useI18n()
  return <p className="muted" role="status">{t('common.loading')}</p>
}

export function ErrorBox({ error }: { error: ApiError | Error | string | undefined }) {
  const { t } = useI18n()
  if (!error) return null
  const status = typeof error === 'object' && 'status' in error ? error.status : 0
  const message =
    status === 401 ? t('common.needLogin')
      : status === 403 ? t('common.noAccess')
        : status === 404 ? t('common.notFound')
          : typeof error === 'string' ? error
            : error.message
  return (
    <p className="alert" role="alert">
      {message}
      {status === 401 && <> <Link to="/login">{t('nav.login')}</Link></>}
    </p>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return <p className="notice" role="status">{children}</p>
}

/** Renders children only for signed-in users (with an optional permission). */
export function RequireAuth({ permission, children }: { permission?: string; children: ReactNode }) {
  const { me, can } = useAuth()
  if (!me) return <Loading />
  if (!me.authenticated) return <ErrorBox error={{ status: 401, message: '', name: 'ApiError' } as ApiError} />
  if (!me.approved) return <PendingNotice />
  if (permission && !can(permission)) return <ErrorBox error={{ status: 403, message: '', name: 'ApiError' } as ApiError} />
  return <>{children}</>
}

/** Shown to someone who has signed in with Google but has not been approved yet. */
export function PendingNotice() {
  const { t } = useI18n()
  const { me } = useAuth()
  return (
    <section className="card narrow" role="status">
      <h2>{t('pending.title')}</h2>
      <p>{t('pending.text', { email: me?.email ?? '' })}</p>
    </section>
  )
}

export function PersonList({ people, empty }: { people: PersonRef[]; empty?: ReactNode }) {
  if (people.length === 0) return <>{empty ?? null}</>
  return (
    <ul className="plain-list">
      {people.map((p) => (
        <li key={p.id}>
          <PersonLink person={p} />
        </li>
      ))}
    </ul>
  )
}
