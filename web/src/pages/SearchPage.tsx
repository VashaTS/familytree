import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useApi, type PersonSummary } from '../api'
import { ErrorBox, Loading, PersonSummaryLine } from '../components/common'
import { useI18n } from '../i18n'

export function SearchPage() {
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const [first, setFirst] = useState(params.get('first') ?? '')
  const [last, setLast] = useState(params.get('last') ?? '')
  const [exact, setExact] = useState(params.get('exact') === '1')

  const query = params.get('first') || params.get('last') ? `/api/people/search?${params.toString()}` : null
  const { data, error, loading } = useApi<PersonSummary[]>(query)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const next = new URLSearchParams()
    if (first.trim()) next.set('first', first.trim())
    if (last.trim()) next.set('last', last.trim())
    if (exact) next.set('exact', '1')
    setParams(next)
  }

  return (
    <section>
      <h1>{t('search.title')}</h1>
      <form onSubmit={submit} className="search-form">
        <label className="field">
          <span className="field-label">{t('search.first')}</span>
          <input value={first} onChange={(e) => setFirst(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{t('search.last')}</span>
          <input value={last} onChange={(e) => setLast(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={exact} onChange={(e) => setExact(e.target.checked)} />
          {t('search.exact')}
        </label>
        <button type="submit">{t('search.submit')}</button>
      </form>

      {loading && <Loading />}
      <ErrorBox error={error} />
      {data && (
        <>
          <h2 className="result-count">{t('search.found', { n: data.length })}</h2>
          {data.length === 0 ? (
            <p>
              {t('search.none')} <Link to="/about#contact">{t('search.tellUs')}</Link>
            </p>
          ) : (
            <ul className="plain-list results">
              {data.map((s) => (
                <li key={s.person.id}>
                  <PersonSummaryLine s={s} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
