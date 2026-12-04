// Thời hạn gói của trường (184): ô thời hạn khi gán, sửa thời hạn / trạng thái (kích hoạt, chưa kích hoạt, ngừng),
// gia hạn nhiều trường một lần (ghi số hợp đồng / phụ lục), nhật ký thay đổi gói.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable } from '../../components/DataTable'
import { FormActions } from '../../components/Drawer'
import type { ProgramPackage } from '../../lib/programFrame'
import { currentYear, fmtDay, kRange, shiftYear, spErr, termText, todayIso, yearLabel, type SchoolPkgRow } from '../../lib/schoolPackages'

const YEARS_MAX = 5
const nYears = Array.from({ length: YEARS_MAX }, (_, i) => i + 1)
/** Các năm học chọn được làm năm bắt đầu: 2 năm trước … 3 năm sau */
const startYears = (cur = currentYear()) => [-2, -1, 0, 1, 2, 3].map(k => shiftYear(cur, k))

export type Term = { from: string; years: number; active: boolean; activated_on: string }
export const termDefault = (from = currentYear()): Term => ({ from, years: 1, active: true, activated_on: todayIso() })
/** Giá trị ghi vào school_packages khi gán */
export const termRow = (t: Term) => ({ school_year: t.from, to_year: shiftYear(t.from, t.years - 1), activated_on: t.active ? todayIso() : t.activated_on })
export const termErr = (t: Term) => !t.active && (!t.activated_on || t.activated_on <= todayIso()) ? 'Chưa kích hoạt: chọn ngày kích hoạt sau hôm nay.' : ''

/** Hàng Thời hạn · Trạng thái · Ngày kích hoạt trong form gán gói (dùng lại form cũ, thêm một hàng) */
export function TermFields({ value: t, onChange }: { value: Term; onChange: (t: Term) => void }) {
  const set = (v: Partial<Term>) => onChange({ ...t, ...v })
  const to = shiftYear(t.from, t.years - 1)
  return <div className="formgrid g3">
    <label className="field"><span>Năm học bắt đầu</span>
      <select value={t.from} onChange={e => set({ from: e.target.value })}>{startYears().map(y => <option key={y} value={y}>{yearLabel(y)}</option>)}</select></label>
    <label className="field"><span>Thời hạn</span>
      <select value={t.years} onChange={e => set({ years: Number(e.target.value) })}>{nYears.map(n => <option key={n} value={n}>{n} năm học</option>)}</select></label>
    <div className="field"><span>Hiệu lực tới</span><b className="termto">hết năm học {yearLabel(to)}</b></div>
    <label className="field"><span>Trạng thái</span>
      <select value={t.active ? 'on' : 'off'} onChange={e => set({ active: e.target.value === 'on' })}>
        <option value="on">Kích hoạt ngay</option><option value="off">Chưa kích hoạt</option></select></label>
    <label className="field"><span>Ngày kích hoạt</span>
      <input type="date" value={t.active ? todayIso() : t.activated_on} disabled={t.active} min={t.active ? undefined : todayIso()} onChange={e => set({ activated_on: e.target.value })} /></label>
    <div className="field"><span>Ngày gán</span><span className="sub termto">Tự ghi khi lưu</span></div>
  </div>
}

/** Sửa thời hạn và trạng thái của một bản gán (Kích hoạt / Chưa kích hoạt / Ngừng) */
export function TermEdit({ row, onCancel, onSaved }: { row: SchoolPkgRow; onCancel: () => void; onSaved: () => void }) {
  const from0 = row.from_year ?? currentYear(), to0 = row.to_year ?? from0
  const [from, setFrom] = useState(from0)
  const [to, setTo] = useState(to0)
  const [st, setSt] = useState<'on' | 'off' | 'stop'>(row.stop_reason ? 'stop' : row.activated_on && row.activated_on > todayIso() ? 'off' : 'on')
  const [act, setAct] = useState(row.activated_on ?? todayIso())
  const [stopOn, setStopOn] = useState(row.stop_reason ? row.ends_on ?? todayIso() : todayIso())
  const [reason, setReason] = useState(row.stop_reason ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const toYears = Array.from({ length: 8 }, (_, k) => shiftYear(from, k))
  async function save() {
    if (to < from) return setErr('Năm học cuối phải từ năm học bắt đầu trở đi.')
    if (st === 'off' && act <= todayIso()) return setErr('Chưa kích hoạt: chọn ngày kích hoạt sau hôm nay.')
    if (st === 'stop' && !reason.trim()) return setErr('Nhập lý do ngừng.')
    setBusy(true); setErr('')
    const patch = st === 'stop' ? { school_year: from, to_year: to, ends_on: stopOn, stop_reason: reason.trim() }
      : { school_year: from, to_year: to, activated_on: st === 'off' ? act : row.activated_on && row.activated_on <= todayIso() ? row.activated_on : todayIso(),
        ...(row.stop_reason ? { ends_on: null, stop_reason: null } : {}) }
    const { error } = await supabase.from('school_packages').update(patch).eq('id', row.sp_id!)
    setBusy(false)
    if (error) return setErr(spErr(error.message + ' ' + (error.code ?? '')))
    onSaved()
  }
  return <div style={{ display: 'grid', gap: 12 }}>
    <div className="formgrid g3">
      <label className="field"><span>Năm học bắt đầu</span>
        <select value={from} onChange={e => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value) }}>{[...new Set([from0, ...startYears()])].sort().map(y => <option key={y} value={y}>{yearLabel(y)}</option>)}</select></label>
      <label className="field"><span>Hiệu lực tới hết năm học</span>
        <select value={to} onChange={e => setTo(e.target.value)}>{toYears.map(y => <option key={y} value={y}>{yearLabel(y)}</option>)}</select></label>
      <div className="field"><span>Thời hạn</span><b className="termto">{Number(to.slice(0, 4)) - Number(from.slice(0, 4)) + 1} năm học</b></div>
      <label className="field"><span>Trạng thái</span>
        <select value={st} onChange={e => setSt(e.target.value as typeof st)}>
          <option value="on">Kích hoạt</option><option value="off">Chưa kích hoạt</option><option value="stop">Ngừng</option></select></label>
      {st === 'off' && <label className="field"><span>Ngày kích hoạt</span><input type="date" value={act} min={todayIso()} onChange={e => setAct(e.target.value)} /></label>}
      {st === 'stop' && <>
        <label className="field"><span>Ngừng từ ngày</span><input type="date" value={stopOn} onChange={e => setStopOn(e.target.value)} /></label>
        <label className="field wide"><span>Lý do ngừng *</span><input value={reason} onChange={e => setReason(e.target.value)} placeholder="VD: thanh lý hợp đồng sớm" /></label></>}
    </div>
    {st === 'stop' && <small className="sub">Từ ngày ngừng: trường không tạo phân phối mới, giáo viên không tải học liệu của gói. Năm cũ vẫn xem lại được; bật lại bằng cách chọn Kích hoạt.</small>}
    {err && <p className="warnline">{err}</p>}
    <FormActions><button className="primary" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</button><button onClick={onCancel} disabled={busy}>Huỷ</button></FormActions>
  </div>
}

/** Gia hạn một hoặc nhiều bản gán: thêm N năm học, giữ hoặc đổi gói, ghi số hợp đồng / phụ lục và ghi chú vào nhật ký */
export function RenewForm({ rows, packages, pkgName, onCancel, onSaved }: {
  rows: (SchoolPkgRow & { school?: string })[]; packages: ProgramPackage[]; pkgName: (id: string | null) => string; onCancel: () => void; onSaved: () => void
}) {
  const [years, setYears] = useState(1)
  const [pkg, setPkg] = useState('')
  const [contract, setContract] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('school_package_renew', { p_sps: rows.map(r => r.sp_id), p_years: years, p_package: pkg || null, p_contract: contract.trim() || null, p_note: note.trim() })
    setBusy(false)
    if (error) return setErr(/school_package_renew/.test(error.message) ? 'Hãy chạy migration 184 trên Supabase.' : spErr(error.message + ' ' + (error.code ?? '')))
    onSaved()
  }
  return <div style={{ display: 'grid', gap: 12 }}>
    <div className="formgrid g3">
      <label className="field"><span>Gia hạn thêm</span><select value={years} onChange={e => setYears(Number(e.target.value))}>{nYears.map(n => <option key={n} value={n}>{n} năm học</option>)}</select></label>
      <label className="field s2"><span>Gói</span><select value={pkg} onChange={e => setPkg(e.target.value)}>
        <option value="">Giữ gói hiện tại</option>{packages.filter(p => p.active).map(p => <option key={p.id} value={p.id}>Đổi sang {p.name}</option>)}</select></label>
      <label className="field"><span>Số hợp đồng / phụ lục</span><input value={contract} onChange={e => setContract(e.target.value)} placeholder="Không bắt buộc" /></label>
      <label className="field s2"><span>Ghi chú</span><input value={note} onChange={e => setNote(e.target.value)} /></label>
    </div>
    <DataTable id="pkg-renew" className="ttwrap" fitCols simple noFoot noTools rows={rows} rowKey={r => r.sp_id!} noun="bản gán"
      cols={[
        { key: 's', label: 'Trường', fixed: true, cell: r => <b>{r.school ?? r.name}</b> },
        { key: 'p', label: 'Gói', cell: r => <>{pkgName(r.package_id)} <span className="sub">{kRange(r.grades ?? [])}</span></> },
        { key: 'a', label: 'Thời hạn hiện tại', cell: r => termText(r) },
        { key: 'b', label: 'Sau gia hạn', cell: r => <b>{pkg && pkg !== r.package_id ? `${pkgName(pkg)} · ${yearLabel(shiftYear(r.to_year ?? r.from_year ?? currentYear(), 1))} → ${yearLabel(shiftYear(r.to_year ?? r.from_year ?? currentYear(), years))}`
          : `tới ${yearLabel(shiftYear(r.to_year ?? r.from_year ?? currentYear(), years))}`}</b> },
      ]} />
    <small className="sub">Giữ gói: kéo dài thời hạn trên chính bản gán (giữ khối, phạm vi). Đổi gói: gói mới (đủ gói, cùng khối) từ năm học sau hạn cũ. Số hợp đồng ghi vào nhật ký, sau này tự nối với phần hợp đồng.</small>
    {err && <p className="warnline">{err}</p>}
    <FormActions><button className="primary" onClick={save} disabled={busy || !rows.length}>{busy ? 'Đang gia hạn…' : `Gia hạn${rows.length > 1 ? ` (${rows.length})` : ''}`}</button><button onClick={onCancel} disabled={busy}>Huỷ</button></FormActions>
  </div>
}

type LogRow = { id: string; action: string; detail: string; contract_ref: string | null; note: string; by_name: string; at: string }
const ACT: Record<string, string> = { assign: 'Gán gói', edit: 'Sửa', scope: 'Phạm vi', renew: 'Gia hạn', stop: 'Ngừng', resume: 'Bật lại', upgrade: 'Nâng cấp', unassign: 'Bỏ gán' }
/** Nhật ký thay đổi gói của trường */
export function PkgLog({ org, reloadKey }: { org: string; reloadKey?: unknown }) {
  const [rows, setRows] = useState<LogRow[] | null>(null)
  useEffect(() => {
    supabase.from('school_package_log').select('id, action, detail, contract_ref, note, by_name, at').eq('org_id', org).order('at', { ascending: false }).limit(200)
      .then(({ data, error }) => setRows(error ? [] : (data ?? []) as LogRow[]))
  }, [org, reloadKey])
  return <DataTable id="pkg-log" className="ttwrap" fitCols simple noFoot noTools rows={rows ?? []} rowKey={r => r.id} noun="thay đổi"
    empty={rows ? 'Chưa có thay đổi nào.' : 'Đang tải…'}
    cols={[
      { key: 'at', label: 'Lúc', w: '16%', text: r => fmtDay(r.at.slice(0, 10)), cell: r => fmtDay(r.at.slice(0, 10)) },
      { key: 'by', label: 'Người', w: '18%', text: r => r.by_name, cell: r => r.by_name || '—' },
      { key: 'act', label: 'Việc', w: '14%', text: r => ACT[r.action] ?? r.action, cell: r => ACT[r.action] ?? r.action },
      { key: 'd', label: 'Nội dung', text: r => r.detail, cell: r => <>{r.detail}{r.contract_ref && <span className="sub"> · Số HĐ: {r.contract_ref}</span>}{r.note && <span className="sub"> · {r.note}</span>}</> },
    ]} />
}
