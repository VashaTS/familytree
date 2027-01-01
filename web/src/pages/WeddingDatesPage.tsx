import { useMemo, useState, type FormEvent } from 'react'
import { api, useApi, type ApiError, type PersonRef } from '../api'
import { ErrorBox, fullName, Loading, PersonLink, RequireAuth } from '../components/common'
import { useI18n } from '../i18n'

interface UndatedMarriage {
  husband: PersonRef
  wife: PersonRef
  weddingPhotoYear: number | null
  firstChildYear: number | null
}

const key = (m: UndatedMarriage) => `${m.husband.id}-${m.wife.id}`

/** "Łukasz" → "lukasz", so the filter works without Polish letters. */
const plain = (s: string) => s.toLowerCase().replaceAll('ł', 'l').normalize('NFD').replace(/\p{M}/gu, '')

export function WeddingDatesPage() {
  return (
    <RequireAuth permission="personEdit">
      <WeddingDates />
    </RequireAuth>
  )
}

function WeddingDates() {
  const { t, lang } = useI18n()
  const { data, error, loading } = useApi<UndatedMarriage[]>('/api/marriages/undated')
  const [filter, setFilter] = useState('')
  // Filled rows stay in place until the page is opened again, so a typo can be corrected.
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set())

  const rows = useMemo(() => {
    const compare = new Intl.Collator(lang).compare
    return (data ?? [])
      .map((m) => ({ m, text: plain(`${fullName(m.husband)} ${fullName(m.wife)}`) }))
      .sort((a, b) =>
        compare(a.m.husband.lastName ?? '', b.m.husband.lastName ?? '') ||
        compare(a.m.husband.firstName ?? '', b.m.husband.firstName ?? ''))
  }, [data, lang])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  const words = plain(filter).split(/\s+/).filter(Boolean)
  const shown = rows.filter((r) => words.every((w) => r.text.includes(w)))

  return (
    <div className="stack">
      <p className="muted">{t('weddings.hint')}</p>
      <p role="status"><strong>{t('weddings.left', { n: data.length - saved.size })}</strong></p>
      {data.length > 0 && (
        <>
          <label className="field">
            <span className="field-label">{t('weddings.filter')}</span>
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
          {shown.length === 0 && <p className="muted">{t('common.notFound')}</p>}
          <ul className="plain-list wedding-list">
            {shown.map(({ m }) => (
              <WeddingRow key={key(m)} marriage={m} onSaved={() => setSaved((s) => new Set(s).add(key(m)))} />
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function WeddingRow({ marriage: m, onSaved }: { marriage: UndatedMarriage; onSaved: () => void }) {
  const { t } = useI18n()
  const [value, setValue] = useState('')
  const [savedValue, setSavedValue] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError>()
  const note = value.trim()

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!note || busy) return
    setBusy(true)
    setError(undefined)
    try {
      await api(`/api/marriages/${m.husband.id}/${m.wife.id}`, { method: 'PUT', body: { note } })
      setSavedValue(note)
      onSaved()
    } catch (err) {
      setError(err as ApiError)
    } finally {
      setBusy(false)
    }
  }

  const clues = [
    m.weddingPhotoYear && t('weddings.photoYear', { year: m.weddingPhotoYear }),
    m.firstChildYear && t('weddings.childYear', { year: m.firstChildYear }),
  ].filter(Boolean)

  return (
    <li className="wedding-row">
      <div>
        <PersonLink person={m.husband} /> + <PersonLink person={m.wife} />
        {clues.length > 0 && <div className="muted">{clues.join(' · ')}</div>}
      </div>
      <form onSubmit={save}>
        <input value={value} maxLength={60} placeholder={t('weddings.placeholder')}
          aria-label={t('weddings.dateFor', { names: `${fullName(m.husband)}, ${fullName(m.wife)}` })}
          onChange={(e) => setValue(e.target.value)} />
        <button type="submit" disabled={busy || !note || note === savedValue}>
          {busy ? t('common.saving') : t('common.save')}
        </button>
        <span className="wedding-saved" role="status">{savedValue !== undefined && note === savedValue && t('common.saved')}</span>
      </form>
      <ErrorBox error={error} />
    </li>
  )
}
