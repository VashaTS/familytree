import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useApi, type SiteInfo } from '../api'
import { useAuth } from '../auth'
import { useI18n } from '../i18n'

export function Layout() {
  const { t, lang, setLang } = useI18n()
  const { me, can, logout } = useAuth()
  const { data: site } = useApi<SiteInfo>('/api/site')
  const location = useLocation()
  const signedIn = !!me?.authenticated
  const member = !!me?.approved
  const isAdmin = can('manageSite') || can('manageUsers') || can('personEdit')

  useEffect(() => {
    document.title = site?.siteName ?? 'Drzewo genealogiczne'
  }, [site?.siteName])

  useEffect(() => {
    document.getElementById('main')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [location.pathname])

  return (
    <div className="app">
      <a href="#main" className="skip-link">{t('nav.skip')}</a>
      <header className="site-header">
        <div className="header-inner">
          <Link to="/" className="site-name">{site?.siteName ?? ' '}</Link>
          <nav aria-label="main">
            <ul>
              {member && (
                <>
                  <li><NavLink to="/search">{t('nav.search')}</NavLink></li>
                  <li><NavLink to="/photos">{t('nav.photos')}</NavLink></li>
                  <li><NavLink to={`/years/${new Date().getFullYear() - 100}`}>{t('nav.years')}</NavLink></li>
                  <li><NavLink to="/stats">{t('nav.stats')}</NavLink></li>
                  {can('personAdd') && <li><NavLink to="/people/new">{t('nav.add')}</NavLink></li>}
                  {isAdmin && <li><NavLink to="/admin">{t('nav.admin')}</NavLink></li>}
                </>
              )}
              <li><NavLink to="/about">{t('nav.about')}</NavLink></li>
            </ul>
          </nav>
          <div className="header-tools">
            <button
              type="button"
              className="link-button lang-toggle"
              onClick={() => setLang(lang === 'pl' ? 'en' : 'pl')}
              aria-label={lang === 'pl' ? 'Switch to English' : 'Przełącz na polski'}
            >
              {lang === 'pl' ? 'EN' : 'PL'}
            </button>
            {signedIn ? (
              <>
                <NavLink to="/profile">{me?.name}</NavLink>
                <button type="button" className="link-button" onClick={() => void logout()}>{t('nav.logout')}</button>
              </>
            ) : (
              me && <NavLink to="/login">{t('nav.login')}</NavLink>
            )}
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="site-footer">
        <span>{site?.siteName}</span>
      </footer>
    </div>
  )
}
