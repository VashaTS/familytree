import { useEffect, useRef, useState } from 'react'
import { inAndroidApp, signInOnPhone } from '../androidApp'
import { useI18n } from '../i18n'

interface GoogleId {
  initialize(options: { client_id: string; callback: (r: { credential: string }) => void }): void
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void
}
declare global {
  interface Window { google?: { accounts: { id: GoogleId } } }
}

let script: Promise<GoogleId> | undefined
function loadGoogle() {
  script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = 'https://accounts.google.com/gsi/client'
    s.async = true
    s.onload = () => resolve(window.google!.accounts.id)
    s.onerror = () => {
      script = undefined
      reject(new Error('Could not load Google sign-in'))
    }
    document.head.append(s)
  })
  return script
}

interface Props {
  clientId: string
  /** Receives Google's signed proof of who this is. */
  onToken: (idToken: string) => void
  onError: () => void
}

export function GoogleButton(props: Props) {
  return inAndroidApp ? <PhoneButton {...props} /> : <WebButton {...props} />
}

function WebButton({ clientId, onToken, onError }: Props) {
  const { lang } = useI18n()
  const holder = useRef<HTMLDivElement>(null)
  const handlers = useRef({ onToken, onError })
  useEffect(() => {
    handlers.current = { onToken, onError }
  })

  useEffect(() => {
    let cancelled = false
    loadGoogle().then((google) => {
      if (cancelled || !holder.current) return
      google.initialize({ client_id: clientId, callback: (r) => handlers.current.onToken(r.credential) })
      holder.current.replaceChildren()
      google.renderButton(holder.current, { theme: 'outline', size: 'large', text: 'signin_with', locale: lang })
    }, () => !cancelled && handlers.current.onError())
    return () => {
      cancelled = true
    }
  }, [clientId, lang])

  return <div ref={holder} className="google-holder" />
}

function PhoneButton({ clientId, onToken, onError }: Props) {
  const { t } = useI18n()
  const [busy, setBusy] = useState(false)
  const signIn = async () => {
    setBusy(true)
    const result = await signInOnPhone(clientId)
    setBusy(false)
    if (result.idToken) onToken(result.idToken)
    else if (!result.cancelled) onError()
  }
  return <div><button type="button" disabled={busy} onClick={signIn}>{t('login.google')}</button></div>
}
