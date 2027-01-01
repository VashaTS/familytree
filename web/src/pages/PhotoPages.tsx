import { useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiError, photoUrl, useApi, type PersonDetail, type PersonRef, type Photo, type PhotoCategory, type PhotoListItem } from '../api'
import { useAuth } from '../auth'
import { ErrorBox, Loading, PersonLink, fullName } from '../components/common'
import { PersonPicker } from '../components/PersonPicker'
import { useI18n, type MessageKey } from '../i18n'
import { resizePhoto, UnreadablePhoto } from '../resizePhoto'

const categories: { key: PhotoCategory | null; label: MessageKey }[] = [
  { key: null, label: 'photos.all' },
  { key: 'weddings', label: 'photos.weddings' },
  { key: 'anniversaries', label: 'photos.anniversaries' },
  { key: 'communions', label: 'photos.communions' },
]

export function PhotosPage() {
  const { t } = useI18n()
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const category = params.get('category') as PhotoCategory | null
  const { data, error, loading } = useApi<PhotoListItem[]>(`/api/photos?kind=group${category ? `&category=${category}` : ''}`)
  const [adding, setAdding] = useState(false)

  return (
    <section>
      <div className="tree-toolbar">
        <h1>{t('photos.title')}</h1>
        {can('photoAdd') && !adding && <button type="button" onClick={() => setAdding(true)}>{t('photos.add')}</button>}
      </div>
      {adding && <UploadForm kind="group" onCancel={() => setAdding(false)} />}
      <nav className="tabs" aria-label={t('photos.category')}>
        {categories.map((c) => (
          <button key={c.label} type="button" aria-pressed={category === c.key}
            onClick={() => setParams(c.key ? { category: c.key } : {})}>
            {t(c.label)}
          </button>
        ))}
      </nav>
      {loading && !data && <Loading />}
      <ErrorBox error={error} />
      {data && data.length === 0 && <p className="muted">{t('photos.none')}</p>}
      <div className="gallery">
        {data?.map((p) => (
          <Link key={p.id} to={`/photos/${p.id}`} className="gallery-item">
            <img src={photoUrl(p.id, 'thumb')} alt={p.description ?? ''} loading="lazy" />
            <span className="gallery-caption">
              {p.year && <strong>{p.year}</strong>} {p.description}
              <span className="muted small"> · {t('photos.peopleCount', { n: p.tagCount })}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function UploadForm({ kind, personId, onCancel, onDone }: {
  kind: 'group' | 'portrait'; personId?: number; onCancel: () => void; onDone?: () => void
}) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [file, setFile] = useState<File | null>(null)
  const [year, setYear] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<PhotoCategory | ''>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError>()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!file) return
    const form = new FormData()
    form.set('kind', kind)
    if (personId) form.set('personId', String(personId))
    if (year) form.set('year', year)
    if (description) form.set('description', description)
    if (category) form.set('category', category)
    setBusy(true)
    setError(undefined)
    try {
      for (const [name, blob] of Object.entries(await resizePhoto(file))) if (blob) form.set(name, blob, 'photo.jpg')
      const created = await api<{ id: number }>('/api/photos', { method: 'POST', body: form })
      if (onDone) onDone()
      else navigate(`/photos/${created.id}`)
    } catch (err) {
      setError(err instanceof UnreadablePhoto ? new ApiError(0, t('photos.unreadable')) : (err as ApiError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="card stack">
      <label className="field">
        <span className="field-label">{t('photos.file')}</span>
        <input type="file" accept="image/*" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      <div className="grid-3">
        <label className="field">
          <span className="field-label">{t('common.year')}</span>
          <input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} />
        </label>
        {kind === 'group' && (
          <>
            <label className="field">
              <span className="field-label">{t('common.description')}</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">{t('photos.category')}</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as PhotoCategory | '')}>
                <option value="">—</option>
                {categories.filter((c) => c.key).map((c) => <option key={c.key} value={c.key!}>{t(c.label)}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      <ErrorBox error={error} />
      <div className="inline">
        <button type="submit" disabled={busy || !file}>{busy ? t('photos.uploading') : t('photos.upload')}</button>
        <button type="button" className="secondary" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
    </form>
  )
}

export function PhotoPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const highlightParam = Number(params.get('highlight')) || null
  const { data, error, loading, reload } = useApi<Photo>(`/api/photos/${id}`)
  const [hovered, setHovered] = useState<number | null>(null)
  const [tagging, setTagging] = useState<{ person: PersonRef | null; points: number[] } | null>(null)
  const [actionError, setActionError] = useState<ApiError>()
  const imgRef = useRef<HTMLDivElement>(null)

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  const highlighted = hovered ?? highlightParam

  // Clicks land in displayed pixels; outlines are stored in the photo's own pixels.
  const addPoint = (e: MouseEvent<HTMLDivElement>) => {
    if (!tagging || !imgRef.current) return
    const rect = imgRef.current.getBoundingClientRect()
    const x = Math.round(((e.clientX - rect.left) / rect.width) * data.width)
    const y = Math.round(((e.clientY - rect.top) / rect.height) * data.height)
    setTagging({ ...tagging, points: [...tagging.points, x, y] })
  }

  const saveTag = async () => {
    if (!tagging?.person) return
    try {
      await api(`/api/photos/${data.id}/tags/${tagging.person.id}`, { method: 'PUT', body: { polygon: tagging.points } })
      setTagging(null)
      reload()
    } catch (err) {
      setActionError(err as ApiError)
    }
  }

  const removeTag = async (personId: number) => {
    try {
      await api(`/api/photos/${data.id}/tags/${personId}`, { method: 'DELETE' })
      reload()
    } catch (err) {
      setActionError(err as ApiError)
    }
  }

  const deletePhoto = async () => {
    if (!confirm(t('photos.confirmDelete'))) return
    try {
      await api(`/api/photos/${data.id}`, { method: 'DELETE' })
      navigate('/photos')
    } catch (err) {
      setActionError(err as ApiError)
    }
  }

  return (
    <section className="photo-page">
      <p><Link to={data.kind === 'group' ? '/photos' : `/people/${data.tags[0]?.personId ?? ''}/photos`}>← {t('photos.back')}</Link></p>
      <h1>{[data.year, data.description].filter(Boolean).join(': ') || t('photos.details')}</h1>

      <div
        className={`photo-stage ${tagging ? 'is-tagging' : ''}`}
        ref={imgRef}
        onClick={tagging?.person ? addPoint : undefined}
      >
        <img src={photoUrl(data.id, 'large')} alt={data.description ?? ''} />
        <svg viewBox={`0 0 ${data.width} ${data.height}`} preserveAspectRatio="none" aria-hidden="true">
          {data.tags.filter((tag) => tag.polygon).map((tag) => (
            <Link key={tag.personId} to={`/people/${tag.personId}`} tabIndex={-1}>
              <polygon
                points={pairs(tag.polygon!)}
                className={highlighted === tag.personId ? 'tag-shape is-active' : 'tag-shape'}
                onMouseEnter={() => setHovered(tag.personId)}
                onMouseLeave={() => setHovered(null)}
              >
                <title>{fullName(tag.person)}</title>
              </polygon>
            </Link>
          ))}
          {tagging && tagging.points.length >= 2 && (
            <polygon points={pairs(tagging.points)} className="tag-shape is-drawing" />
          )}
        </svg>
      </div>

      <h2>{t('photos.people')}</h2>
      <ul className="tag-list">
        {data.tags.map((tag) => (
          <li key={tag.personId}
            className={highlighted === tag.personId ? 'is-active' : undefined}
            onMouseEnter={() => setHovered(tag.personId)} onMouseLeave={() => setHovered(null)}>
            <PersonLink person={tag.person} />
            {can('tagDelete') && (
              <button type="button" className="link-button small" onClick={() => void removeTag(tag.personId)}>
                {t('photos.tagRemove')}
              </button>
            )}
          </li>
        ))}
      </ul>

      <ErrorBox error={actionError} />

      {can('tagAdd') && data.kind === 'group' && (
        tagging ? (
          <div className="card stack">
            <p className="help">{t('photos.tagHelp')}</p>
            <PersonPicker label={t('photos.tagMode')} value={tagging.person}
              onChange={(p) => setTagging({ ...tagging, person: p })} />
            <div className="inline">
              <button type="button" disabled={!tagging.person || tagging.points.length < 6} onClick={() => void saveTag()}>
                {t('photos.tagSave')}
              </button>
              <button type="button" className="secondary" disabled={tagging.points.length === 0}
                onClick={() => setTagging({ ...tagging, points: tagging.points.slice(0, -2) })}>
                {t('photos.tagUndo')}
              </button>
              <button type="button" className="secondary" onClick={() => setTagging(null)}>{t('common.cancel')}</button>
            </div>
          </div>
        ) : (
          <button type="button" className="secondary" onClick={() => setTagging({ person: null, points: [] })}>
            {t('photos.tagMode')}
          </button>
        )
      )}

      {can('photoEdit') && <PhotoDetailsForm photo={data} onSaved={reload} />}
      {can('photoDelete') && (
        <p><button type="button" className="danger" onClick={() => void deletePhoto()}>{t('common.delete')}</button></p>
      )}
    </section>
  )
}

function PhotoDetailsForm({ photo, onSaved }: { photo: Photo; onSaved: () => void }) {
  const { t } = useI18n()
  const [year, setYear] = useState(photo.year?.toString() ?? '')
  const [description, setDescription] = useState(photo.description ?? '')
  const [category, setCategory] = useState<PhotoCategory | ''>(photo.category ?? '')
  const [isWedding, setIsWedding] = useState(photo.isWedding)
  const [isCommunion, setIsCommunion] = useState(photo.isCommunion)
  const [error, setError] = useState<ApiError>()
  const [saved, setSaved] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    try {
      await api(`/api/photos/${photo.id}`, {
        method: 'PUT',
        body: { year: year ? Number(year) : null, description, category: category || null, isWedding, isCommunion },
      })
      setSaved(true)
      onSaved()
    } catch (err) {
      setError(err as ApiError)
    }
  }

  return (
    <details className="card">
      <summary>{t('photos.details')}</summary>
      <form onSubmit={submit} className="stack">
        <div className="grid-3">
          <label className="field">
            <span className="field-label">{t('common.year')}</span>
            <input inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t('common.description')}</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          {photo.kind === 'group' && (
            <label className="field">
              <span className="field-label">{t('photos.category')}</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as PhotoCategory | '')}>
                <option value="">—</option>
                {categories.filter((c) => c.key).map((c) => <option key={c.key} value={c.key!}>{t(c.label)}</option>)}
              </select>
            </label>
          )}
        </div>
        {photo.kind === 'portrait' && (
          <div className="inline">
            <label className="check"><input type="checkbox" checked={isWedding} onChange={(e) => setIsWedding(e.target.checked)} />{t('photos.isWedding')}</label>
            <label className="check"><input type="checkbox" checked={isCommunion} onChange={(e) => setIsCommunion(e.target.checked)} />{t('photos.isCommunion')}</label>
          </div>
        )}
        <ErrorBox error={error} />
        {saved && <p className="notice">{t('common.saved')}</p>}
        <div><button type="submit">{t('common.save')}</button></div>
      </form>
    </details>
  )
}

export function PersonPhotosPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const { can } = useAuth()
  const { data, error, loading, reload } = useApi<PersonDetail>(`/api/people/${id}`)
  const [adding, setAdding] = useState(false)

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />
  const name = `${data.person.firstName ?? '?'} ${data.person.displaySurname ?? '?'}`

  return (
    <section>
      <p><Link to={`/people/${data.person.id}`}>← {name}</Link></p>
      <div className="tree-toolbar">
        <h1>{t('photos.ofPerson', { name })}</h1>
        {can('photoAdd') && !adding && <button type="button" onClick={() => setAdding(true)}>{t('photos.addPortrait')}</button>}
      </div>
      {adding && (
        <UploadForm kind="portrait" personId={data.person.id} onCancel={() => setAdding(false)}
          onDone={() => { setAdding(false); reload() }} />
      )}
      {data.portraits.length === 0 && data.groupPhotos.length === 0 && <p className="muted">{t('photos.none')}</p>}
      <div className="gallery">
        {data.portraits.map((p) => (
          <Link key={p.id} to={`/photos/${p.id}`} className="gallery-item">
            <img src={photoUrl(p.id, 'thumb')} alt={name} loading="lazy" />
            <span className="gallery-caption">
              {p.year ?? '?'}{p.isWedding && `, ${t('person.wedding')}`}
            </span>
          </Link>
        ))}
      </div>
      {data.groupPhotos.length > 0 && (
        <>
          <h2>{t('person.groupPhotos')}</h2>
          <div className="gallery">
            {data.groupPhotos.map((g) => (
              <Link key={g.id} to={`/photos/${g.id}?highlight=${data.person.id}`} className="gallery-item">
                <img src={photoUrl(g.id, 'thumb')} alt={g.description ?? ''} loading="lazy" />
                <span className="gallery-caption">{g.year && <strong>{g.year}</strong>} {g.description}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function pairs(values: number[]) {
  const out: string[] = []
  for (let i = 0; i + 1 < values.length; i += 2) out.push(`${values[i]},${values[i + 1]}`)
  return out.join(' ')
}
