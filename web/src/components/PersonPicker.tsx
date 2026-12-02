import { useEffect, useId, useRef, useState } from 'react'
import { api, type PersonRef, type PersonSummary, type Sex } from '../api'
import { useI18n } from '../i18n'
import { fullName, years } from './common'

interface Props {
  label: string
  value: PersonRef | null
  onChange: (p: PersonRef | null) => void
  sex?: Sex
  excludeId?: number
}

/** Accessible autocomplete for choosing a person (combobox pattern). */
export function PersonPicker({ label, value, onChange, sex, excludeId }: Props) {
  const { t } = useI18n()
  const id = useId()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PersonRef[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const blurTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([])
      return
    }
    const handle = window.setTimeout(async () => {
      try {
        const found = await api<PersonSummary[]>(`/api/people/search?q=${encodeURIComponent(query)}&limit=30`)
        setResults(
          found.map((s) => s.person).filter((p) => (!sex || p.sex === sex) && p.id !== excludeId).slice(0, 12),
        )
        setActive(0)
      } catch {
        setResults([])
      }
    }, 200)
    return () => window.clearTimeout(handle)
  }, [query, sex, excludeId])

  const choose = (p: PersonRef) => {
    onChange(p)
    setQuery('')
    setOpen(false)
  }

  if (value) {
    return (
      <div className="field">
        <span className="field-label">{label}</span>
        <div className="picked">
          <span>
            {fullName(value)} {years(value) && <span className="muted">({years(value)})</span>}
          </span>
          <button type="button" className="link-button" onClick={() => onChange(null)}>
            {t('picker.clear')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="field picker">
      <label htmlFor={id} className="field-label">{label}</label>
      <input
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open && query.length >= 2}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && results[active] ? `${id}-${results[active].id}` : undefined}
        placeholder={t('picker.choose')}
        value={query}
        autoComplete="off"
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => (blurTimer.current = window.setTimeout(() => setOpen(false), 150))}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(a + 1, results.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter' && open && results[active]) {
            e.preventDefault()
            choose(results[active])
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {open && query.trim().length >= 2 && (
        <ul id={`${id}-list`} role="listbox" className="picker-list">
          {results.length === 0 && <li className="muted picker-empty">{t('picker.noResults')}</li>}
          {results.map((p, i) => (
            <li
              key={p.id}
              id={`${id}-${p.id}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseDown={(e) => {
                e.preventDefault()
                window.clearTimeout(blurTimer.current)
                choose(p)
              }}
              onMouseEnter={() => setActive(i)}
            >
              {fullName(p)} {years(p) && <span className="muted">({years(p)})</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
