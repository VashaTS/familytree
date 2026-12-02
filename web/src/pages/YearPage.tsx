import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { photoUrl, useApi, type GroupPhotoRef, type PersonSummary } from '../api'
import { ErrorBox, Loading, PersonSummaryLine } from '../components/common'
import { useI18n } from '../i18n'

interface YearResponse {
  year: number
  born: PersonSummary[]
  died: PersonSummary[]
  photos: GroupPhotoRef[]
}

export function YearPage() {
  const { year: yearParam } = useParams()
  const year = Number(yearParam)
  const { t } = useI18n()
  const navigate = useNavigate()
  const [jump, setJump] = useState('')
  const { data, error, loading } = useApi<YearResponse>(Number.isFinite(year) ? `/api/years/${year}` : null)
  const thisYear = new Date().getFullYear()

  const go = (e: FormEvent) => {
    e.preventDefault()
    const y = Number(jump)
    if (Number.isInteger(y) && y > 1000 && y <= thisYear) navigate(`/years/${y}`)
  }

  return (
    <section>
      <div className="year-nav">
        <Link to={`/years/${year - 1}`} aria-label={String(year - 1)}>◄ {year - 1}</Link>
        <h1>{year}</h1>
        {year < thisYear ? <Link to={`/years/${year + 1}`} aria-label={String(year + 1)}>{year + 1} ►</Link> : <span />}
      </div>
      <form onSubmit={go} className="inline year-jump">
        <label className="field inline-field">
          <span className="field-label">{t('common.year')}</span>
          <input inputMode="numeric" size={5} value={jump} onChange={(e) => setJump(e.target.value)} />
        </label>
        <button type="submit" className="secondary">{t('year.go')}</button>
      </form>

      {loading && <Loading />}
      <ErrorBox error={error} />
      {data && (
        <>
          {data.born.length + data.died.length + data.photos.length === 0 && <p className="muted">{t('year.nothing')}</p>}
          {data.born.length > 0 && (
            <>
              <h2>{t('year.born', { year })}</h2>
              <ul className="plain-list">{data.born.map((s) => <li key={s.person.id}><PersonSummaryLine s={s} /></li>)}</ul>
            </>
          )}
          {data.died.length > 0 && (
            <>
              <h2>{t('year.died', { year })}</h2>
              <ul className="plain-list">{data.died.map((s) => <li key={s.person.id}><PersonSummaryLine s={s} /></li>)}</ul>
            </>
          )}
          {data.photos.length > 0 && (
            <>
              <h2>{t('year.photos', { year })}</h2>
              <div className="thumb-row">
                {data.photos.map((p) => (
                  <Link key={p.id} to={`/photos/${p.id}`} className="thumb">
                    <img src={photoUrl(p.id, 'thumb')} alt={p.description ?? ''} loading="lazy" />
                    <span>{p.description}</span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
