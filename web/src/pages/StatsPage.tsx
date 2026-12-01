import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useApi, type PersonRef } from '../api'
import { ErrorBox, Loading, PersonLink } from '../components/common'
import { useI18n } from '../i18n'

interface Stats {
  longestLived: { person: PersonRef; age: number }[]
  mostChildren: { parents: PersonRef[]; count: number }[]
  mostGrandchildren: { person: PersonRef; count: number }[]
  commonMaleNames: { name: string; count: number }[]
  commonFemaleNames: { name: string; count: number }[]
  lifespans: { age: number; count: number }[]
  peopleWithLifespan: number
}

export function StatsPage() {
  const { t } = useI18n()
  const { data, error, loading } = useApi<Stats>('/api/stats')
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  return (
    <section>
      <h1>{t('nav.stats')}</h1>
      <div className="stats-grid">
        <div className="card">
          <h2>{t('stats.longestLived')}</h2>
          <ol className="ranked">
            {data.longestLived.map((x) => (
              <li key={x.person.id}><PersonLink person={x.person} /> <span className="muted">· {t('stats.years', { n: x.age })}</span></li>
            ))}
          </ol>
        </div>
        <div className="card">
          <h2>{t('stats.mostChildren')}</h2>
          <ol className="ranked">
            {data.mostChildren.map((x, i) => (
              <li key={i}>
                {x.parents.map((p, j) => (
                  <span key={p.id}>{j > 0 && ` ${t('person.and')} `}<PersonLink person={p} showYears={false} /></span>
                ))}
                <span className="muted"> · {t('stats.children', { n: x.count })}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="card">
          <h2>{t('stats.mostGrandchildren')}</h2>
          <ol className="ranked">
            {data.mostGrandchildren.map((x) => (
              <li key={x.person.id}><PersonLink person={x.person} /> <span className="muted">· {t('stats.grandchildren', { n: x.count })}</span></li>
            ))}
          </ol>
        </div>
        <div className="card">
          <h2>{t('stats.commonMale')}</h2>
          <NameList names={data.commonMaleNames} />
          <h2>{t('stats.commonFemale')}</h2>
          <NameList names={data.commonFemaleNames} />
        </div>
      </div>

      <div className="card">
        <h2>{t('stats.lifespan')}</h2>
        <p className="muted">{t('stats.lifespanNote', { n: data.peopleWithLifespan })}</p>
        <LifespanChart lifespans={data.lifespans} />
      </div>
    </section>
  )
}

function NameList({ names }: { names: { name: string; count: number }[] }) {
  return (
    <ol className="ranked">
      {names.map((n) => (
        <li key={n.name}>
          <Link to={`/search?first=${encodeURIComponent(n.name)}&exact=1`}>{n.name}</Link> <span className="muted">· {n.count}</span>
        </li>
      ))}
    </ol>
  )
}

const BIN = 5

/** Histogram of age at death in 5-year bands. One series, so no legend; the title names it. */
function LifespanChart({ lifespans }: { lifespans: { age: number; count: number }[] }) {
  const { t } = useI18n()
  const [asTable, setAsTable] = useState(false)
  const [hover, setHover] = useState<number | null>(null)

  const bins = useMemo(() => {
    const maxAge = Math.max(100, ...lifespans.map((l) => l.age))
    const result = Array.from({ length: Math.floor(maxAge / BIN) + 1 }, (_, i) => ({ from: i * BIN, to: i * BIN + BIN - 1, count: 0 }))
    for (const l of lifespans) result[Math.floor(l.age / BIN)].count += l.count
    return result
  }, [lifespans])

  const max = Math.max(1, ...bins.map((b) => b.count))
  const niceMax = Math.ceil(max / 5) * 5
  const ticks = [0, niceMax / 2, niceMax]
  const W = 720, H = 260, padL = 36, padB = 28, padT = 12
  const plotW = W - padL - 8, plotH = H - padB - padT
  const slot = plotW / bins.length
  const barW = Math.max(2, slot - 2) // 2px surface gap between bars
  const y = (v: number) => padT + plotH - (v / niceMax) * plotH

  return (
    <div className="chart">
      <button type="button" className="link-button" onClick={() => setAsTable(!asTable)}>
        {asTable ? t('common.showChart') : t('common.showTable')}
      </button>
      {asTable ? (
        <table className="data-table">
          <thead><tr><th scope="col">{t('stats.age')}</th><th scope="col">{t('stats.people')}</th></tr></thead>
          <tbody>
            {bins.map((b) => <tr key={b.from}><td>{b.from}–{b.to}</td><td>{b.count}</td></tr>)}
          </tbody>
        </table>
      ) : (
        <div className="chart-frame">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('stats.lifespan')} onMouseLeave={() => setHover(null)}>
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={padL} x2={W - 8} y1={y(tick)} y2={y(tick)} className="grid-line" />
                <text x={padL - 6} y={y(tick)} className="axis-label" textAnchor="end" dominantBaseline="middle">{tick}</text>
              </g>
            ))}
            {bins.map((b, i) => {
              const x = padL + i * slot + 1
              const h = y(0) - y(b.count)
              return (
                <g key={b.from}>
                  {b.count > 0 && (
                    <path
                      className={`bar ${hover === i ? 'is-hover' : ''}`}
                      d={roundedTop(x, y(b.count), barW, h, Math.min(4, barW / 2, h))}
                    />
                  )}
                  {/* Hit target is the whole column, larger than the bar. */}
                  <rect x={padL + i * slot} y={padT} width={slot} height={plotH} fill="transparent"
                    onMouseEnter={() => setHover(i)} />
                  {i % 2 === 0 && (
                    <text x={x + barW / 2} y={H - 8} className="axis-label" textAnchor="middle">{b.from}</text>
                  )}
                </g>
              )
            })}
            <line x1={padL} x2={W - 8} y1={y(0)} y2={y(0)} className="axis-line" />
          </svg>
          {hover !== null && (
            <div className="tooltip" style={{ left: `${((padL + hover * slot + slot / 2) / W) * 100}%` }}>
              <strong>{bins[hover].from}–{bins[hover].to}</strong> {t('stats.age').toLowerCase()}
              <br />
              {bins[hover].count} {t('stats.people').toLowerCase()}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** A bar with 4px rounded top corners, square at the baseline. */
function roundedTop(x: number, top: number, w: number, h: number, r: number) {
  return `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${top + h} Z`
}
