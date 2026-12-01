import { Link, useParams } from 'react-router'
import { photoUrl, useApi, type PersonDetail } from '../api'
import { useAuth } from '../auth'
import { ErrorBox, Loading, PersonLink, PersonList } from '../components/common'
import { useI18n } from '../i18n'

export function PersonPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const { can } = useAuth()
  const { data, error, loading } = useApi<PersonDetail>(`/api/people/${id}`)

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  const p = data.person
  const name = `${p.firstName ?? '?'} ${p.displaySurname ?? '?'}`
  // Same choice as the old site: the wedding photo plus the latest other one, or the two latest.
  const wedding = data.portraits.find((ph) => ph.isWedding)
  const shown = wedding
    ? [wedding, ...data.portraits.filter((ph) => ph !== wedding).slice(0, 1)]
    : data.portraits.slice(0, 2)

  return (
    <article className="person">
      <nav className="actions" aria-label={name}>
        <Link to={`/people/${p.id}/ancestors`}>{t('person.ancestors')}</Link>
        <Link to={`/people/${p.id}/descendants`}>{t('person.descendants')}</Link>
        <Link to={`/relationship?from=${p.id}`}>{t('person.relationship')}</Link>
        <Link to={`/people/${p.id}/photos`}>{t('person.allPhotos')}</Link>
        {can('personEdit') && <Link to={`/people/${p.id}/edit`}>{t('common.edit')}</Link>}
        {can('personAdd') && (
          <Link to={`/people/new?${p.sex === 'male' ? 'father' : 'mother'}=${p.id}`}>{t('person.addChild')}</Link>
        )}
      </nav>

      <div className="person-head">
        <div className="portraits">
          {shown.length === 0 ? (
            <div className="no-photo" aria-label={t('person.noPhoto')}>
              <span aria-hidden="true">{(p.firstName ?? '?')[0]}</span>
            </div>
          ) : (
            shown.map((ph) => (
              <figure key={ph.id}>
                <img src={photoUrl(ph.id, 'thumb')} alt={name} loading="lazy" />
                {ph.year && (
                  <figcaption>
                    {ph.isWedding ? `${t('person.wedding')}, ` : ''}
                    {ph.year}
                  </figcaption>
                )}
              </figure>
            ))
          )}
        </div>
        <div>
          <h1>{name}</h1>
          <p className="life">
            {p.birthYear && (
              <>
                {t('person.born')} <Link to={`/years/${p.birthYear}`}>{p.birthYear}</Link>{' '}
              </>
            )}
            {p.deathYear && (
              <>
                {t('person.died')} <Link to={`/years/${p.deathYear}`}>{p.deathYear}</Link>{' '}
              </>
            )}
            {p.birthYear && p.deathYear && <span className="muted">· {t('person.lived', { n: p.deathYear - p.birthYear })}</span>}
          </p>
          {p.address && <p>{p.address}</p>}
          {!p.isVisible && <p className="notice">{t('person.hiddenNote')}</p>}
        </div>
      </div>

      <div className="person-grid">
        <section>
          <h2>{t('person.parents')}</h2>
          <ul className="plain-list">
            <li>{data.father ? <PersonLink person={data.father} /> : <span className="muted">{t('common.unknown')}</span>}</li>
            <li>{data.mother ? <PersonLink person={data.mother} /> : <span className="muted">{t('common.unknown')}</span>}</li>
          </ul>
          {(data.godfather || data.godmother) && (
            <>
              <h2>{t('person.godparents')}</h2>
              <ul className="plain-list">
                {data.godfather && <li><PersonLink person={data.godfather} /></li>}
                {data.godmother && <li><PersonLink person={data.godmother} /></li>}
              </ul>
            </>
          )}
        </section>

        {data.spouses.length > 0 && (
          <section>
            <h2>{p.sex === 'female' ? t('person.husbands') : t('person.wives')}</h2>
            <ul className="plain-list">
              {data.spouses.map((s) => (
                <li key={s.person.id}>
                  <PersonLink person={s.person} />
                  {s.note && <span className="muted"> · {s.note}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.children.length > 0 && (
          <section>
            <h2>{t('person.children')} ({data.children.length})</h2>
            <PersonList people={data.children} />
            {(data.grandchildrenCount > 0 || data.greatGrandchildrenCount > 0) && (
              <p className="muted">
                {data.grandchildrenCount > 0 && t('person.grandchildren', { n: data.grandchildrenCount })}
                {data.greatGrandchildrenCount > 0 && ` · ${t('person.greatGrandchildren', { n: data.greatGrandchildrenCount })}`}
              </p>
            )}
          </section>
        )}

        {data.godchildren.length > 0 && (
          <section>
            <h2>{t('person.godchildren')} ({data.godchildren.length})</h2>
            <PersonList people={data.godchildren} />
          </section>
        )}
      </div>

      {p.notes && (
        <section>
          <h2>{t('person.notes')}</h2>
          <p className="notes">{p.notes}</p>
        </section>
      )}

      {data.groupPhotos.length > 0 && (
        <section>
          <h2>{t('person.groupPhotos')}</h2>
          <div className="thumb-row">
            {data.groupPhotos.map((g) => (
              <Link key={g.id} to={`/photos/${g.id}?highlight=${p.id}`} className="thumb">
                <img src={photoUrl(g.id, 'thumb')} alt={g.description ?? ''} loading="lazy" />
                <span>{[g.year, g.description].filter(Boolean).join(' · ')}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {p.lastEditedBy && can('viewHidden') && (
        <p className="muted small">{t('person.lastEdit', { who: p.lastEditedBy })}</p>
      )}
    </article>
  )
}
