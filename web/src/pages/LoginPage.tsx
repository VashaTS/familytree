import { useState, type FormEvent } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { ApiError } from '../api'
import { googleSignInUrl, useAuth } from '../auth'
import { ErrorBox, Loading } from '../components/common'
import { GoogleButton } from '../components/GoogleButton'
import { useI18n } from '../i18n'

export function LoginPage() {
  const { t } = useI18n()
  const { me, googleLogin, devLogin } = useAuth()
  const [params] = useSearchParams()
  const returnUrl = params.get('returnUrl') ?? '/'
  const [problem, setProblem] = useState(params.get('error'))

  const onToken = async (idToken: string) => {
    setProblem(null)
    try {
      await googleLogin(idToken)
    } catch (err) {
      const { status, message } = err as ApiError
      setProblem(status === 429 ? 'tooMany' : message === 'unverified' ? message : 'google')
    }
  }

  if (!me) return <Loading />
  if (me.authenticated) return <Navigate to={returnUrl.startsWith('/') ? returnUrl : '/'} replace />

  return (
    <section className="card narrow stack">
      <h1>{t('login.title')}</h1>
      <p>{t('login.intro')}</p>
      {problem && (
        <p className="alert" role="alert">
          {t(problem === 'unverified' ? 'login.errorUnverified' : problem === 'tooMany' ? 'login.tooMany' : 'login.errorGoogle')}
        </p>
      )}
      {me.googleClientId ? (
        <GoogleButton clientId={me.googleClientId} onToken={onToken} onError={() => setProblem('google')} />
      ) : me.googleEnabled ? (
        <div>
          <a className="button google-button" href={googleSignInUrl(returnUrl)}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
              <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
              <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.2 5.6c4.2-3.9 7.1-9.6 7.1-17.1z" />
              <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z" />
              <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.2-5.6c-2 1.4-4.7 2.3-8.7 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
            </svg>
            {t('login.google')}
          </a>
        </div>
      ) : (
        <p className="muted">{t('login.googleOff')}</p>
      )}
      {me.devSignIn && <DevSignIn onSignIn={devLogin} />}
    </section>
  )
}

function DevSignIn({ onSignIn }: { onSignIn: (email: string, name: string) => Promise<void> }) {
  const { t } = useI18n()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<ApiError>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    try {
      await onSignIn(email, name)
    } catch (err) {
      setError(err as ApiError)
    }
  }

  return (
    <form onSubmit={submit} className="stack dev-signin">
      <h2>{t('login.dev')}</h2>
      <label className="field">
        <span className="field-label">{t('login.email')}</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label className="field">
        <span className="field-label">{t('login.name')}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <ErrorBox error={error} />
      <div><button type="submit" className="secondary">{t('login.devSubmit')}</button></div>
    </form>
  )
}
