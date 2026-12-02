import { useAuth } from '../auth'
import { RequireAuth } from '../components/common'
import { useI18n, type MessageKey } from '../i18n'

export function ProfilePage() {
  return (
    <RequireAuth>
      <Profile />
    </RequireAuth>
  )
}

function Profile() {
  const { t, lang, setLang } = useI18n()
  const { me } = useAuth()

  return (
    <section className="narrow-text">
      <h1>{t('profile.title')}: {me?.name}</h1>
      <p className="muted">{t('profile.email')}: {me?.email}</p>
      {me && me.permissions.length > 0 && (
        <ul className="plain-list muted">
          {me.permissions.map((p) => <li key={p}>✓ {t(`perm.${p}` as MessageKey)}</li>)}
        </ul>
      )}

      <h2>{t('profile.language')}</h2>
      <div className="inline">
        <label className="check"><input type="radio" name="lang" checked={lang === 'pl'} onChange={() => setLang('pl')} />Polski</label>
        <label className="check"><input type="radio" name="lang" checked={lang === 'en'} onChange={() => setLang('en')} />English</label>
      </div>
    </section>
  )
}
