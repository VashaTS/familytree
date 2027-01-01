import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { photoUrl, useApi, type AncestorNode, type DescendantNode } from '../api'
import { printPage } from '../androidApp'
import { ErrorBox, Loading, PersonLink, fullName, years } from '../components/common'
import { useI18n } from '../i18n'

function GenerationSelect({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  const { t } = useI18n()
  return (
    <label className="field inline-field">
      <span className="field-label">{t('tree.generations')}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>{n}</option>
        ))}
      </select>
    </label>
  )
}

/**
 * Pedigree chart: the person on the left, parents to the right, and so on.
 * Laid out with CSS grid rows so it prints on a landscape page.
 */
export function AncestorsPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const generations = Number(params.get('g') ?? 4)
  const { data, error, loading } = useApi<AncestorNode>(`/api/people/${id}/ancestors?generations=${generations}`)

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  // Column c holds 2^c slots; slot i in column c is the parent of slot floor(i/2) in column c-1.
  const columns: (AncestorNode | null)[][] = [[data]]
  for (let c = 1; c < generations; c++) {
    columns.push(columns[c - 1].flatMap((n) => [n?.father ?? null, n?.mother ?? null]))
  }
  const rows = 2 ** (generations - 1)

  return (
    <section className="tree-page">
      <div className="tree-toolbar no-print">
        <h1>{t('tree.ancestorsOf', { name: fullName(data.person) })}</h1>
        <GenerationSelect value={generations} max={7} onChange={(n) => setParams({ g: String(n) })} />
        <button type="button" className="secondary" onClick={() => printPage()}>{t('tree.print')}</button>
      </div>
      <h1 className="print-only">{fullName(data.person)}</h1>
      <div
        className="pedigree"
        style={{ gridTemplateColumns: `repeat(${generations}, minmax(9rem, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(2.6rem, auto))` }}
      >
        {columns.map((col, c) =>
          col.map((node, i) => {
            const span = rows / col.length
            return (
              <div
                key={`${c}-${i}`}
                className={`pedigree-cell ${node ? '' : 'empty'} ${c > 0 ? (i % 2 === 0 ? 'is-father' : 'is-mother') : ''}`}
                style={{ gridColumn: c + 1, gridRow: `${i * span + 1} / span ${span}` }}
              >
                {node && (
                  <div className={`pedigree-box ${node.person.sex}`}>
                    {node.portraitId != null && c < 3 && (
                      <img src={photoUrl(node.portraitId, 'thumb')} alt="" loading="lazy" />
                    )}
                    <div>
                      <Link to={`/people/${node.person.id}/ancestors?g=${generations}`}>{fullName(node.person)}</Link>
                      {years(node.person) && <div className="muted small">{years(node.person)}</div>}
                    </div>
                  </div>
                )}
              </div>
            )
          }),
        )}
      </div>
      <p className="no-print"><Link to={`/people/${data.person.id}`}>← {fullName(data.person)}</Link></p>
    </section>
  )
}

export function DescendantsPage() {
  const { id } = useParams()
  const { t } = useI18n()
  const [params, setParams] = useSearchParams()
  const generations = Number(params.get('g') ?? 3)
  const { data, error, loading } = useApi<DescendantNode>(`/api/people/${id}/descendants?generations=${generations}`)
  // Bumping the key remounts every branch with the new default open state.
  const [openAll, setOpenAll] = useState<{ open: boolean; key: number }>({ open: true, key: 0 })

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox error={error} />

  return (
    <section className="tree-page">
      <div className="tree-toolbar no-print">
        <h1>{t('tree.descendantsOf', { name: fullName(data.person) })}</h1>
        <GenerationSelect value={generations} max={10} onChange={(n) => setParams({ g: String(n) })} />
        <button type="button" className="secondary" onClick={() => setOpenAll({ open: true, key: openAll.key + 1 })}>{t('tree.expandAll')}</button>
        <button type="button" className="secondary" onClick={() => setOpenAll({ open: false, key: openAll.key + 1 })}>{t('tree.collapseAll')}</button>
        <button type="button" className="secondary" onClick={() => printPage()}>{t('tree.print')}</button>
      </div>
      <ul className="descendants" role="tree" key={openAll.key}>
        <Branch node={data} defaultOpen={true} openAll={openAll.open} />
      </ul>
    </section>
  )
}

function Branch({ node, defaultOpen, openAll }: { node: DescendantNode; defaultOpen: boolean; openAll: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const hasChildren = node.children.length > 0
  return (
    <li role="treeitem" aria-expanded={hasChildren ? open : undefined}>
      <div className="branch-line">
        {hasChildren ? (
          <button type="button" className="toggle" aria-label={open ? '−' : '+'} onClick={() => setOpen(!open)}>
            {open ? '−' : '+'}
          </button>
        ) : (
          <span className="toggle-spacer" />
        )}
        <PersonLink person={node.person} />
        {node.spouses.map((s) => (
          <span key={s.id} className="spouse">
            {' + '}
            <PersonLink person={s} />
          </span>
        ))}
      </div>
      {hasChildren && open && (
        <ul role="group">
          {node.children.map((c) => (
            <Branch key={c.person.id} node={c} defaultOpen={openAll} openAll={openAll} />
          ))}
        </ul>
      )}
    </li>
  )
}
