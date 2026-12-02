import { useNavigate } from 'react-router'
import { useApi, type SiteInfo } from '../api'
import { useAuth } from '../auth'
import { PendingNotice } from '../components/common'
import { PersonPicker } from '../components/PersonPicker'
import { Link } from 'react-router'
import { useI18n } from '../i18n'

export function HomePage() {
  const { t } = useI18n()
  const { me } = useAuth()
  const navigate = useNavigate()
  const { data: site } = useApi<SiteInfo>('/api/site')

  return (
    <div className="home">
      <section className="hero">
        <h1>{site?.siteName}</h1>
        {site?.headline && <p className="lead">{site.headline}</p>}
        {site && (
          <p className="muted">
            {t('home.inDb', { people: site.peopleCount, photos: site.photoCount })}
            {site.hiddenCount ? ` ${t('home.hidden', { hidden: site.hiddenCount })}` : ''}
            {site.earliestYear ? `, ${t('home.since', { year: site.earliestYear })}` : ''}.
          </p>
        )}
      </section>

      {me?.authenticated && !me.approved && <PendingNotice />}
      {me?.approved ? (
        <section className="card narrow">
          <h2>{t('home.welcome', { name: me.name })}</h2>
          <PersonPicker
            label={t('home.quickSearch')}
            value={null}
            onChange={(p) => p && navigate(`/people/${p.id}`)}
          />
        </section>
      ) : (
        me && !me.authenticated && (
          <section className="card narrow">
            <p>{t('home.loginPrompt')}</p>
            <Link className="button" to="/login">{t('nav.login')}</Link>
          </section>
        )
      )}
    </div>
  )
}
