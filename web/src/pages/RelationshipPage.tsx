import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, useApi, type PersonDetail, type PersonRef } from '../api'
import { ErrorBox, Loading, PersonLink } from '../components/common'
import { PersonPicker } from '../components/PersonPicker'
import { useI18n } from '../i18n'

interface RelationshipResponse {
  from: PersonRef
  to: PersonRef
  found: boolean
  path: { kind: 'parent' | 'child' | 'spouse'; person: PersonRef }[] | null
  terms: { pl: string; en: string }[] | null
  sentencePl: string | null
  sentenceEn: string | null
}

/** Loads a PersonRef for an id from the URL so the picker can show it. */
function usePersonRef(id: string | null) {
  const [ref, setRef] = useState<PersonRef | null>(null)
  useEffect(() => {
    if (!id) {
      setRef(null)
      return
    }
    api<PersonDetail>(`/api/people/${id}`)
      .then((d) => setRef({ ...d.person, lastName: d.person.displaySurname }))
      .catch(() => setRef(null))
  }, [id])
  return ref
}

export function RelationshipPage() {
  const { t, lang } = useI18n()
  const [params, setParams] = useSearchParams()
  const fromId = params.get('from')
  const toId = params.get('to')
  const from = usePersonRef(fromId)
  const to = usePersonRef(toId)

  const setPerson = (key: 'from' | 'to', p: PersonRef | null) => {
    const next = new URLSearchParams(params)
    if (p) next.set(key, String(p.id))
    else next.delete(key)
    setParams(next)
  }

  const { data, error, loading } = useApi<RelationshipResponse>(
    fromId && toId && fromId !== toId ? `/api/relationship?from=${fromId}&to=${toId}` : null,
  )

  return (
    <section>
      <h1>{t('rel.title')}</h1>
      <div className="grid-2">
        <PersonPicker label={t('rel.from')} value={from} onChange={(p) => setPerson('from', p)} />
        <PersonPicker label={t('rel.to')} value={to} onChange={(p) => setPerson('to', p)} />
      </div>

      {fromId && fromId === toId && <p className="notice">{t('rel.same')}</p>}
      {loading && <Loading />}
      <ErrorBox error={error} />
      {data && (
        <div className="card relationship">
          {data.found ? (
            <>
              <p className="answer">{lang === 'pl' ? data.sentencePl : data.sentenceEn}.</p>
              <h2>{t('rel.path')}</h2>
              <ol className="path">
                <li><PersonLink person={data.from} /></li>
                {data.path!.map((step) => (
                  <li key={step.person.id}>
                    <PersonLink person={step.person} />
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p>{t('rel.none')}</p>
          )}
        </div>
      )}
    </section>
  )
}
