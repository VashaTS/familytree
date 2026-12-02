import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { api, ApiError, type PersonDetail, type PersonRef, type Sex } from '../api'
import { useAuth } from '../auth'
import { ErrorBox, Loading, RequireAuth } from '../components/common'
import { PersonPicker } from '../components/PersonPicker'
import { useI18n } from '../i18n'

interface FormState {
  firstName: string
  lastName: string
  surnameOverride: string
  birthYear: string
  deathYear: string
  sex: Sex
  generation: string
  father: PersonRef | null
  mother: PersonRef | null
  godfather: PersonRef | null
  godmother: PersonRef | null
  address: string
  notes: string
  isVisible: boolean
  spouses: { person: PersonRef | null; note: string }[]
}

const empty: FormState = {
  firstName: '', lastName: '', surnameOverride: '', birthYear: '', deathYear: '', sex: 'male', generation: '0',
  father: null, mother: null, godfather: null, godmother: null, address: '', notes: '', isVisible: true, spouses: [],
}

export function PersonEditPage() {
  const { id } = useParams()
  return (
    <RequireAuth permission={id ? 'personEdit' : 'personAdd'}>
      <PersonForm id={id ? Number(id) : null} />
    </RequireAuth>
  )
}

function PersonForm({ id }: { id: number | null }) {
  const { t } = useI18n()
  const { can } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [form, setForm] = useState<FormState | null>(id ? null : empty)
  const [error, setError] = useState<string | ApiError>()
  const [busy, setBusy] = useState(false)

  // Load the person being edited, or prefill a new child from ?father= / ?mother=.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        if (id) {
          const d = await api<PersonDetail>(`/api/people/${id}`)
          if (cancelled) return
          const p = d.person
          setForm({
            firstName: p.firstName ?? '', lastName: p.lastName ?? '', surnameOverride: p.surnameOverride ?? '',
            birthYear: p.birthYear?.toString() ?? '', deathYear: p.deathYear?.toString() ?? '',
            sex: p.sex, generation: p.generation.toString(),
            father: d.father, mother: d.mother, godfather: d.godfather, godmother: d.godmother,
            address: p.address ?? '', notes: p.notes ?? '', isVisible: p.isVisible,
            spouses: d.spouses.map((s) => ({ person: s.person, note: s.note ?? '' })),
          })
          return
        }
        const parentId = params.get('father') ?? params.get('mother')
        if (!parentId) return
        const parent = await api<PersonDetail>(`/api/people/${parentId}`)
        if (cancelled) return
        const ref: PersonRef = { ...parent.person, lastName: parent.person.displaySurname }
        // The other parent defaults to the latest spouse; the surname follows the father.
        const otherParent = parent.spouses.at(-1)?.person ?? null
        const father = parent.person.sex === 'male' ? ref : otherParent
        const mother = parent.person.sex === 'female' ? ref : otherParent
        setForm({
          ...empty,
          father,
          mother,
          lastName: parent.person.sex === 'male' ? parent.person.lastName ?? '' : '',
          generation: String(parent.person.generation + 1),
          isVisible: parent.person.isVisible,
        })
      } catch (e) {
        if (!cancelled) setError(e as ApiError)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [id, params])

  if (!form) return error ? <ErrorBox error={error} /> : <Loading />

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm({ ...form, [key]: value })
  const num = (s: string) => (s.trim() === '' ? null : Number(s))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    const body = {
      firstName: form.firstName, lastName: form.lastName, surnameOverride: form.surnameOverride,
      birthYear: num(form.birthYear), deathYear: num(form.deathYear), sex: form.sex,
      generation: Number(form.generation) || 0,
      fatherId: form.father?.id ?? null, motherId: form.mother?.id ?? null,
      godfatherId: form.godfather?.id ?? null, godmotherId: form.godmother?.id ?? null,
      address: form.address, notes: form.notes, isVisible: form.isVisible,
      spouses: form.spouses.filter((s) => s.person).map((s) => ({ personId: s.person!.id, note: s.note })),
    }
    try {
      if (id) {
        await api(`/api/people/${id}`, { method: 'PUT', body })
        navigate(`/people/${id}`)
      } else {
        const created = await api<{ id: number }>('/api/people', { method: 'POST', body })
        navigate(`/people/${created.id}`)
      }
    } catch (err) {
      setError(err as ApiError)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!id || !confirm(t('edit.confirmDelete', { name: `${form.firstName} ${form.lastName}` }))) return
    try {
      await api(`/api/people/${id}`, { method: 'DELETE' })
      navigate('/search')
    } catch (err) {
      setError(err as ApiError)
    }
  }

  const spouseSex: Sex = form.sex === 'male' ? 'female' : 'male'

  return (
    <section>
      <h1>{id ? t('edit.titleEdit', { name: `${form.firstName} ${form.lastName}` }) : t('edit.titleNew')}</h1>
      <form onSubmit={submit} className="stack edit-form">
        <fieldset className="grid-3">
          <label className="field">
            <span className="field-label">{t('edit.firstName')}</span>
            <input value={form.firstName} maxLength={60} onChange={(e) => set('firstName', e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t('edit.lastName')}</span>
            <input value={form.lastName} maxLength={80} onChange={(e) => set('lastName', e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t('edit.surnameOverride')}</span>
            <input value={form.surnameOverride} maxLength={80} onChange={(e) => set('surnameOverride', e.target.value)}
              aria-describedby="surname-help" />
            <span id="surname-help" className="help">{t('edit.surnameOverrideHelp')}</span>
          </label>
        </fieldset>

        <fieldset className="grid-4">
          <label className="field">
            <span className="field-label">{t('edit.birthYear')}</span>
            <input inputMode="numeric" pattern="[0-9]{4}" value={form.birthYear} onChange={(e) => set('birthYear', e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t('edit.deathYear')}</span>
            <input inputMode="numeric" pattern="[0-9]{4}" value={form.deathYear} onChange={(e) => set('deathYear', e.target.value)} />
          </label>
          <div className="field">
            <span className="field-label" id="sex-label">{t('edit.sex')}</span>
            <div role="radiogroup" aria-labelledby="sex-label" className="inline">
              <label className="check">
                <input type="radio" name="sex" checked={form.sex === 'male'}
                  onChange={() => setForm({ ...form, sex: 'male', father: form.father, spouses: [] })} />
                {t('edit.male')}
              </label>
              <label className="check">
                <input type="radio" name="sex" checked={form.sex === 'female'}
                  onChange={() => setForm({ ...form, sex: 'female', spouses: [] })} />
                {t('edit.female')}
              </label>
            </div>
          </div>
          <label className="field">
            <span className="field-label">{t('edit.generation')}</span>
            <input type="number" min={0} max={50} value={form.generation} onChange={(e) => set('generation', e.target.value)}
              aria-describedby="gen-help" />
            <span id="gen-help" className="help">{t('edit.generationHelp')}</span>
          </label>
        </fieldset>

        <fieldset className="grid-2">
          <PersonPicker label={t('person.father')} sex="male" value={form.father} excludeId={id ?? undefined}
            onChange={(p) => set('father', p)} />
          <PersonPicker label={t('person.mother')} sex="female" value={form.mother} excludeId={id ?? undefined}
            onChange={(p) => set('mother', p)} />
          <PersonPicker label={t('person.godfather')} sex="male" value={form.godfather} excludeId={id ?? undefined}
            onChange={(p) => set('godfather', p)} />
          <PersonPicker label={t('person.godmother')} sex="female" value={form.godmother} excludeId={id ?? undefined}
            onChange={(p) => set('godmother', p)} />
        </fieldset>

        <fieldset>
          <legend>{t('edit.spouses')}</legend>
          {form.spouses.map((s, i) => (
            <div key={i} className="spouse-row">
              <PersonPicker label={form.sex === 'male' ? t('person.wives') : t('person.husband')} sex={spouseSex}
                value={s.person}
                onChange={(p) => set('spouses', form.spouses.map((x, j) => (j === i ? { ...x, person: p } : x)))} />
              <label className="field">
                <span className="field-label">{t('edit.spouseNote')}</span>
                <input value={s.note} maxLength={60}
                  onChange={(e) => set('spouses', form.spouses.map((x, j) => (j === i ? { ...x, note: e.target.value } : x)))} />
              </label>
              <button type="button" className="link-button" onClick={() => set('spouses', form.spouses.filter((_, j) => j !== i))}>
                {t('common.delete')}
              </button>
            </div>
          ))}
          <button type="button" className="secondary" onClick={() => set('spouses', [...form.spouses, { person: null, note: '' }])}>
            {t('edit.addSpouse')}
          </button>
        </fieldset>

        <label className="field">
          <span className="field-label">{t('person.address')}</span>
          <input value={form.address} maxLength={200} onChange={(e) => set('address', e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{t('person.notes')}</span>
          <textarea rows={5} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={form.isVisible} onChange={(e) => set('isVisible', e.target.checked)} />
          {t('edit.visible')}
        </label>

        <ErrorBox error={error} />
        <div className="inline">
          <button type="submit" disabled={busy}>{busy ? t('common.saving') : t('common.save')}</button>
          <button type="button" className="secondary" onClick={() => navigate(-1)}>{t('common.cancel')}</button>
          {id && can('personDelete') && (
            <button type="button" className="danger" onClick={() => void remove()}>{t('edit.delete')}</button>
          )}
        </div>
      </form>
    </section>
  )
}
