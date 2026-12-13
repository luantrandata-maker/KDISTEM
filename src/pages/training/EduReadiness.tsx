// Đáp ứng chương trình giáo dục (migration 124): mỗi trường × chương trình giáo dục (được gán cho trường, hoặc đã có GV đáp ứng)
// có bao nhiêu nhà giáo đáp ứng. GV đáp ứng khi đã Đạt một khoá đào tạo có chương trình đào tạo gắn với chương trình giáo dục đó,
// hoặc khi mức năng lực đạt đủ yêu cầu năng lực nhà giáo của chương trình giáo dục (migration 132).
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Chip } from '../dist/Editor'
import { downloadXlsx } from '../../lib/sheet'
import { MultiFilters, useMultiFilters } from '../../components/MultiFilters'
import { useOrgFilters } from '../../components/OrgFilters'
import { DataTable } from '../../components/DataTable'
import { Drawer } from '../../components/Drawer'
import { InfoTip } from '../../components/InfoTip'

type Met = { id: string; name: string; via: string | null; date: string | null }
type Sug = { id: string; code: string | null; title: string }
type Row = { org_id: string; org_name: string; org_level: string | null; edu_family: string; code: string | null; title: string; kind: string; ct_code: string | null
  assigned: boolean; teachers: number; met: number; met_list: Met[]; suggest: Sug[] }
const errText = (m: string) => /schema cache|does not exist|Could not find/i.test(m) ? 'Hãy chạy migration 124 trên Supabase để xem đáp ứng chương trình giáo dục.' : m

export function EduReadinessPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [gap, setGap] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [view, setView] = useState<'program' | 'school'>('program')
  const mf = useMultiFilters()
  const of = useOrgFilters(rows ?? [], mf)
  useEffect(() => {
    supabase.rpc('edu_program_readiness').then(({ data, error }) => { if (error) setErr(errText(error.message)); setRows((data as Row[]) ?? []) })
  }, [])
  if (err) return <p className="msg">{err}</p>
  if (!rows) return <p className="sub">Đang tải…</p>
  const needle = q.trim().toLowerCase()
  // Lọc Tỉnh / Sở, trường bằng ô chọn nhiều; ô tìm chỉ tìm chương trình
  const scope = rows.filter(r => of.fit(r.org_id))
  const shown = scope.filter(r => (!gap || (r.assigned && !r.met)) && (!needle || `${r.title} ${r.code ?? ''}`.toLowerCase().includes(needle)))
  const assigned = scope.filter(r => r.assigned)
  const missing = assigned.filter(r => !r.met)
  const schools = new Set(scope.map(r => r.org_id)).size
  // Tổng hợp theo trường: chương trình được gán, đã có GV đáp ứng, chưa có (mỗi chương trình chưa có cần đào tạo ít nhất 1 GV)
  const bySchool = [...assigned.reduce((m, r) => { const x = m.get(r.org_id) ?? { id: r.org_id, name: r.org_name, teachers: r.teachers, rows: [] as Row[] }; x.rows.push(r); return m.set(r.org_id, x) },
    new Map<string, { id: string; name: string; teachers: number; rows: Row[] }>()).values()]
    .map(x => ({ ...x, met: x.rows.filter(r => r.met).length, metT: new Set(x.rows.flatMap(r => r.met_list.map(t => t.id))).size, miss: x.rows.filter(r => !r.met) }))
    .sort((a, b) => b.miss.length - a.miss.length || a.name.localeCompare(b.name, 'vi'))
  const key = (r: Row) => r.org_id + r.edu_family
  function excel() {
    downloadXlsx('dap-ung-chuong-trinh-giao-duc', [{ key: 's', label: 'Trường', width: 30 }, { key: 'c', label: 'Mã', width: 12 }, { key: 'p', label: 'Chương trình giáo dục', width: 40 },
      { key: 'a', label: 'Được gán cho trường' }, { key: 'm', label: 'GV đáp ứng' }, { key: 't', label: 'Tổng GV' }, { key: 'l', label: 'Nhà giáo đáp ứng', width: 50 }, { key: 'g', label: 'Khoá đào tạo gợi ý', width: 40 }],
      shown.map(r => [r.org_name, r.code ?? '', r.title, r.assigned ? 'Có' : 'Không', r.met, r.teachers, r.met_list.map(t => t.name).join('; '), r.suggest.map(g => g.title).join('; ')]), 'Đáp ứng CTGD')
  }
  return <>
    <div className="cards syscards">
      <div className="card"><strong>{schools}</strong><span>Trường</span></div>
      <div className="card"><strong>{assigned.length}</strong><span>Chương trình được gán cho trường</span></div>
      <div className="card"><strong>{assigned.length - missing.length}/{assigned.length}</strong><span>Đã có GV đáp ứng</span></div>
      <div className="card"><strong style={{ color: missing.length ? 'var(--bad, #dc2626)' : undefined }}>{missing.length}</strong><span>Chưa có GV đáp ứng</span></div>
    </div>
    <div className="tools" style={{ marginBottom: 8 }}>
      <MultiFilters defs={of.defs} f={mf} />
      {view === 'program' && <label className="inl"><input type="checkbox" checked={gap} onChange={e => setGap(e.target.checked)} /> Chỉ chương trình đã gán mà chưa có GV đáp ứng</label>}
      <span style={{ flex: 1 }} />
      {([['program', 'Theo chương trình'], ['school', 'Tổng hợp theo trường']] as const).map(([k, l]) =>
        <button key={k} type="button" className={`distfchip${view === k ? ' on' : ''}`} aria-pressed={view === k} onClick={() => setView(k)}>{l}</button>)}
      <button type="button" onClick={excel} disabled={!shown.length}>Xuất Excel</button>
      <InfoTip left>Nhà giáo đáp ứng một chương trình giáo dục khi đã Đạt một khoá đào tạo có chương trình đào tạo gắn với chương trình đó, hoặc khi mức năng lực đạt đủ "Yêu cầu năng lực nhà giáo" đặt trong Chương trình giáo dục › Thông tin (mức cao hơn giữa lần trường đánh giá gần nhất và mức đạt qua các khoá đào tạo; tự đánh giá không tính). Mỗi chương trình chưa có GV đáp ứng cần đào tạo ít nhất 1 GV qua khoá gợi ý.</InfoTip>
    </div>
    {view === 'school' ? <DataTable id="edu-ready-schools" fit rows={bySchool} rowKey={x => x.id} noun="trường" empty="Không có trường nào được gán chương trình giáo dục trong bộ lọc."
      onRow={x => { mf.set('school', [x.id]); setView('program') }} cols={[
        { key: 'n', label: 'Trường', fixed: true, text: x => x.name, cell: x => <b>{x.name}</b> },
        { key: 'a', label: 'CTGD được gán', text: x => String(x.rows.length), cell: x => x.rows.length },
        { key: 'm', label: 'Đã có GV đáp ứng', text: x => String(x.met), cell: x => <span className={'pill ' + (x.met === x.rows.length ? 'good' : 'warn')}>{x.met}/{x.rows.length}</span> },
        { key: 't', label: 'GV đáp ứng / tổng GV', text: x => String(x.metT), cell: x => `${x.metT}/${x.teachers} GV` },
        { key: 'ms', label: 'Chưa có GV đáp ứng', text: x => String(x.miss.length), values: x => x.miss.map(r => r.code || r.title),
          cell: x => x.miss.length ? <span title={x.miss.map(r => r.code || r.title).join(', ')}><b>{x.miss.length} chương trình</b> · ít nhất {x.miss.length} GV</span> : 'Đủ' },
      ]} />
      : <DataTable<Row> id="edu-ready-programs" fit rows={shown} rowKey={key} noun="dòng" onRow={r => r.met > 0 && setOpen(key(r))}
        empty={rows.length ? 'Không có dòng nào khớp bộ lọc.' : 'Chưa có dữ liệu: chưa có chương trình giáo dục gán cho trường hoặc chưa có nhà giáo đáp ứng.'}
        left={<input placeholder="Tìm chương trình…" value={q} onChange={e => setQ(e.target.value)} aria-label="Tìm chương trình" />}
        cols={[
          { key: 'o', label: 'Trường', text: r => r.org_name, cell: r => r.org_name },
          { key: 'p', label: 'Chương trình giáo dục', fixed: true, text: r => `${r.title} ${r.code ?? ''}`, cell: r => <b title={r.code ?? undefined}>{r.title}</b> },
          { key: 'a', label: 'Gán cho trường', text: r => r.assigned ? 'Có' : 'Không', cell: r => r.assigned ? '✓' : '—' },
          { key: 'm', label: 'GV đáp ứng', text: r => String(r.met), cell: r => r.met ? <Chip tone="good">{r.met}/{r.teachers} GV ›</Chip> : r.assigned ? <Chip tone="bad">Chưa có GV</Chip> : '0' },
          { key: 'g', label: 'Khoá đào tạo gợi ý', text: r => r.suggest.map(g => g.title).join('; '), cell: r => r.suggest.length ? r.suggest.map(g => g.title).join('; ') : '—' },
        ]} />}
    {(() => { const r = shown.find(x => key(x) === open); return r && <Drawer title={`${r.org_name} · ${r.title}`} onClose={() => setOpen(null)}>
      <ul style={{ margin: 0, paddingLeft: 18 }}>{r.met_list.map(t => <li key={t.id}><b>{t.name}</b>{t.via ? ` · ${t.via}` : ''}{t.date ? ` · ${new Date(t.date).toLocaleDateString('vi-VN')}` : ''}</li>)}</ul>
    </Drawer> })()}
  </>
}
