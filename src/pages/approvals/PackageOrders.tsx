import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { StepTrail, StatusPill, useLatestRequests, fmt, approvalError } from './common'
import { Icon } from '../../components/Icon'
import { HeadAction } from '../../components/PageFrame'
import { InfoTip } from '../../components/InfoTip'

type Order = { id: string; name: string; tier: string; programs: string | null; grades: string | null; quantity: number; budget: number | null; note: string | null; status: string; created_at: string
  catalog_package_id?: string | null; kind?: 'stem' | 'training'; training_program_id?: string | null; fulfillment?: string | null; kdi_note?: string | null; quoted_value?: number | null; delivered_at?: string | null }
type CatalogPkg = { id: string; code: string; name: string; tier: string; programs: string | null; grades: string | null; topics: number | null; sessions: number | null; list_price: number | null }
// Tiến độ KDI xử lý đơn đã duyệt (migration 025)
const FULFILL: Record<string, [string, string]> = { confirmed: ['KDI đã xác nhận', 'info'], delivering: ['KDI đang giao', 'warn'], delivered: ['KDI đã giao gói', 'ok'], cancelled: ['KDI đã huỷ', 'bad'] }
const TIER: Record<string, string> = { basic: 'Cơ bản', advanced: 'Nâng cao', premium: 'Premium' }
type TrainPkg = { id: string; code: string; title: string; ct_codes: string[] | null; levels: string[] | null; mode: string; description: string | null; version_no: number; modules: number; hours: number }
const EMPTY = { kind: 'stem' as 'stem' | 'training', name: '', tier: 'basic', programs: '', grades: '', quantity: '1', budget: '', note: '', catalog: '', train: '' }

/** Mở sẵn form đề xuất gói đào tạo khi bấm "Đề xuất mua gói ›" trên thẻ gói đào tạo (Chương trình đào tạo của trường) */
let pendingTrain: string | null = null
export const askTrainOrder = (programId: string) => { pendingTrain = programId }
// Đề xuất mua gói STEM hoặc gói đào tạo (241, 19/12): trường lập đề xuất → gửi duyệt theo quy trình (vd: Hiệu trưởng → Sở)
export function PackageOrders({ orgId }: { orgId: string | null }) {
  const [rows, setRows] = useState<Order[]>([])
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [msg, setMsg] = useState(''); const [info, setInfo] = useState('')
  const load = () => supabase.from('package_orders').select('*').eq('org_id', orgId ?? '').order('created_at', { ascending: false })
    .then(({ data, error }) => error ? setMsg(/schema cache|does not exist/i.test(error.message) ? 'Hãy chạy migration 022_approval_engine.sql trên Supabase.' : error.message) : setRows((data as Order[]) ?? []))
  useEffect(() => { load() }, [orgId])
  const { map, reload } = useLatestRequests('package_orders', rows.map(r => r.id))
  const [catalog, setCatalog] = useState<CatalogPkg[]>([])
  useEffect(() => { supabase.rpc('package_catalog').then(({ data, error }) => { if (!error) setCatalog((data as CatalogPkg[]) ?? []) }) }, [])
  const [trains, setTrains] = useState<TrainPkg[]>([])
  useEffect(() => { supabase.rpc('training_package_catalog').then(({ data, error }) => {
    if (error) return
    const t = (data as TrainPkg[]) ?? []; setTrains(t)
    if (pendingTrain) { const x = t.find(y => y.id === pendingTrain); setForm({ ...EMPTY, kind: 'training', train: x?.id ?? '', name: x?.title ?? '' }); pendingTrain = null }
  }) }, [])
  function pickTrain(id: string) {
    if (!form) return
    const t = trains.find(x => x.id === id)
    setForm({ ...form, train: id, name: t ? t.title : form.name })
  }
  // Chọn gói trong danh mục KDI → điền sẵn tên, loại, chương trình, khối
  function pick(id: string) {
    if (!form) return
    const c = catalog.find(x => x.id === id)
    setForm(c ? { ...form, catalog: id, name: c.name, tier: c.tier, programs: c.programs ?? '', grades: c.grades ?? '', budget: c.list_price ? String(c.list_price) : form.budget } : { ...form, catalog: '' })
  }

  async function save(e: React.FormEvent, submit: boolean) {
    e.preventDefault(); if (!form || !orgId) return
    const tr = form.kind === 'training'
    if (tr && !form.train) return setMsg('Chọn gói đào tạo của KDI.')
    const { error } = await supabase.from('package_orders').insert({
      org_id: orgId, name: form.name.trim(), kind: form.kind, training_program_id: tr ? form.train : null,
      tier: tr ? 'basic' : form.tier, programs: tr ? null : form.programs.trim() || null, grades: tr ? null : form.grades.trim() || null,
      quantity: Number(form.quantity) || 1, budget: form.budget ? Number(form.budget.replace(/\D/g, '')) : null, note: form.note.trim() || null,
      status: submit ? 'pending' : 'draft',
      ...(!tr && form.catalog ? { catalog_package_id: form.catalog } : {}),
    })
    if (error) return setMsg(error.message)
    setMsg(''); setInfo(submit ? 'Đã gửi đề xuất. Theo dõi tiến trình duyệt ngay dưới đây hoặc ở Hộp phê duyệt.' : 'Đã lưu nháp.'); setForm(null); await load(); reload()
  }
  async function submit(o: Order) {
    const { error } = await supabase.from('package_orders').update({ status: 'pending' }).eq('id', o.id)
    if (error) setMsg(approvalError(error.message)); else { setInfo(`Đã gửi duyệt “${o.name}”.`); await load(); reload() }
  }
  async function remove(o: Order) {
    if (!confirm(`Xoá đề xuất “${o.name}”?`)) return
    const { error } = await supabase.from('package_orders').delete().eq('id', o.id)
    if (error) setMsg(error.message); else load()
  }

  return (
    <>
      <HeadAction><button className="primary ttadd" onClick={() => setForm({ ...EMPTY })}>+ Lập đề xuất</button></HeadAction>
      <div className="infotiprow"><InfoTip left label="Đề xuất mua gói">Lập đề xuất mua gói, gửi duyệt và theo dõi từng bước. Quy trình đặt ở mục <b>Quy trình phê duyệt</b>.</InfoTip></div>
      {msg && <p className="msg">{msg}</p>}
      {info && <p className="sub"><b>{info}</b></p>}
      {form && (
        <form className="panel formgrid g3" onSubmit={e => save(e, true)}>
          {/* 241: chọn loại gói; gói đào tạo lấy từ danh mục gói đào tạo KDI đang ban hành, Số lượng = số giáo viên */}
          <div className="field"><span>Loại gói</span><div className="segmented" role="group" aria-label="Loại gói">
            {([['stem', 'Gói STEM'], ['training', 'Gói đào tạo']] as const).map(([k, l]) => <button key={k} type="button" className={form.kind === k ? 'on' : ''} aria-pressed={form.kind === k}
              onClick={() => setForm({ ...EMPTY, kind: k })}>{l}</button>)}</div></div>
          {form.kind === 'stem' && catalog.length > 0 && <label className="field s2"><span>Chọn từ danh mục gói của KDI</span>
            <select value={form.catalog} onChange={e => pick(e.target.value)}>
              <option value="">Không chọn (mô tả gói tự đề xuất)</option>
              {catalog.map(c => <option key={c.id} value={c.id}>{c.name} · {TIER[c.tier] ?? c.tier}{c.programs ? ' · ' + c.programs : ''}{c.list_price ? ' · ' + c.list_price.toLocaleString('vi-VN') + ' đ' : ''}</option>)}
            </select></label>}
          {form.kind === 'training' && <label className="field s2"><span>Gói đào tạo của KDI *</span>
            <select required value={form.train} onChange={e => pickTrain(e.target.value)}>
              <option value="">{trains.length ? 'Chọn gói đào tạo…' : 'KDI chưa ban hành gói đào tạo nào'}</option>
              {trains.map(t => <option key={t.id} value={t.id}>{t.title} · v{t.version_no}{t.modules ? ` · ${t.modules} mô-đun` : ''}{t.hours ? ` · ${t.hours} giờ` : ''}</option>)}
            </select></label>}
          <label className="field"><span>Tên gói đề xuất *</span><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder={form.kind === 'training' ? 'Gói đào tạo STEM cơ bản' : 'Gói STEM Robotics khối 8–9'} /></label>
          {form.kind === 'stem' && <>
            <label className="field"><span>Loại gói</span><select value={form.tier} onChange={e => setForm({ ...form, tier: e.target.value })}>{Object.entries(TIER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="field"><span>Chương trình</span><input value={form.programs} onChange={e => setForm({ ...form, programs: e.target.value })} placeholder="CT3,CT4" /></label>
            <label className="field"><span>Khối</span><input value={form.grades} onChange={e => setForm({ ...form, grades: e.target.value })} placeholder="8–9" /></label></>}
          <label className="field"><span>{form.kind === 'training' ? 'Số giáo viên dự kiến' : 'Số lượng'}</span><input type="number" min={1} value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} /></label>
          <label className="field"><span>Dự toán (đồng)</span><input inputMode="numeric" value={form.budget} onChange={e => setForm({ ...form, budget: e.target.value })} placeholder="250000000" /></label>
          <label className="field wide"><span>Lý do / ghi chú</span><textarea rows={2} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label>
          <div className="formactions wide">
            <button className="primary">Gửi duyệt</button> <button type="button" onClick={e => save(e as unknown as React.FormEvent, false)} disabled={!form.name.trim()}>Lưu nháp</button> <button type="button" onClick={() => setForm(null)}>Huỷ</button>
          </div>
        </form>
      )}
      <div className="reqlist">
        {rows.map(o => {
          const req = map.get(o.id)
          return (
            <article className="panel req" key={o.id}>
              <header className="bar">
                <div>
                  <h3>{o.name} <span className="pill">{o.kind === 'training' ? 'Gói đào tạo' : 'Gói STEM'}</span></h3>
                  <p className="sub">{o.kind === 'training' ? `${o.quantity} giáo viên` : `${TIER[o.tier]} · SL ${o.quantity}`}{o.programs ? ` · ${o.programs}` : ''}{o.grades ? ` · Khối ${o.grades}` : ''}
                    {o.budget ? ` · ${o.budget.toLocaleString('vi-VN')} đ` : ''} · lập {fmt(o.created_at)}</p>
                  {o.note && <p className="sub">{o.note}</p>}
                </div>
                <StatusPill status={o.status} />
              </header>
              {req && o.status !== 'draft' && <StepTrail req={req} />}
              {o.status === 'approved' && (
                <p className="sub">{o.fulfillment ? <span className={'plbadge ' + FULFILL[o.fulfillment][1]}>{FULFILL[o.fulfillment][0]}</span> : <span className="plbadge mute">Chờ KDI xử lý</span>}
                  {o.quoted_value ? ` · Giá KDI báo: ${o.quoted_value.toLocaleString('vi-VN')} đ` : ''}{o.delivered_at ? ` · giao ${fmt(o.delivered_at)} — xem ở mục ${o.kind === 'training' ? 'Chương trình đào tạo' : 'Gói STEM'}` : ''}
                  {o.kdi_note && <><br />KDI: {o.kdi_note}</>}</p>
              )}
              <div className="actions">
                {(o.status === 'draft' || o.status === 'rejected') && <button className="primary" onClick={() => submit(o)}>{o.status === 'rejected' ? 'Gửi duyệt lại' : 'Gửi duyệt'}</button>}
                {(o.status === 'draft' || o.status === 'rejected') && <button aria-label="Xoá" title="Xoá" className="abtn abdanger iconbtn" onClick={() => remove(o)}><Icon n="trash" size={17} /></button>}
              </div>
            </article>
          )
        })}
        {rows.length === 0 && !form && <div className="panel"><p className="sub" style={{ margin: 0 }}>Chưa có đề xuất nào.</p></div>}
      </div>
    </>
  )
}
