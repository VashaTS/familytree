import DOMPurify from 'dompurify'
import { useState, type FormEvent } from 'react'
import { api, ApiError, useApi, type SiteInfo } from '../api'
import { ErrorBox } from '../components/common'
import { useI18n } from '../i18n'

const allowedTags = ['a', 'b', 'i', 'u', 'em', 'strong', 'p', 'br', 'h2', 'h3', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'th', 'img', 'center']

export function AboutPage() {
  const { t } = useI18n()
  const { data: site } = useApi<SiteInfo>('/api/site')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [website, setWebsite] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<ApiError>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    try {
      await api('/api/contact', { method: 'POST', body: { name, email, message, website } })
      setSent(true)
      setMessage('')
    } catch (err) {
      setError(err as ApiError)
    }
  }

  return (
    <section className="narrow-text">
      <h1>{t('nav.about')}</h1>
      {site?.aboutHtml && (
        <div
          className="about-html"
          // Admin-written HTML; sanitised so it can only contain simple formatting.
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(site.aboutHtml, { ALLOWED_TAGS: allowedTags, ALLOWED_ATTR: ['href', 'src', 'alt', 'title'] }) }}
        />
      )}

      <h2 id="contact">{t('about.contact')}</h2>
      <p>{t('about.contactIntro')}</p>
      {sent ? (
        <p className="notice">{t('about.sent')}</p>
      ) : (
        <form onSubmit={submit} className="stack">
          <div className="grid-2">
            <label className="field">
              <span className="field-label">{t('about.name')}</span>
              <input value={name} maxLength={100} autoComplete="name" onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">{t('about.email')}</span>
              <input type="email" value={email} maxLength={200} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
            </label>
          </div>
          {/* Honeypot: hidden from people, filled in by spam bots. */}
          <label className="visually-hidden" aria-hidden="true">
            Website
            <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t('about.message')}</span>
            <textarea rows={6} required maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} />
          </label>
          <ErrorBox error={error} />
          <div><button type="submit">{t('about.send')}</button></div>
        </form>
      )}
    </section>
  )
}
