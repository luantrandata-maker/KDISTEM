// TRANG MẪU cho view mới (xem CLAUDE.md › Quy tắc giao diện). Không gắn vào menu.
// Làm view mới: copy file này, đổi kiểu dữ liệu, cột, form và chỗ đọc / ghi CSDL. Giữ nguyên bố cục:
//   danh sách (DataTable fit, bấm dòng) → chi tiết (DetailHead + ActionBar ✎ 🗑) → thêm / sửa (ElView + HeadSave).
// Không thêm: dòng mô tả dưới tiêu đề, chú thích dưới bảng, cột nút trong bảng, nút Lưu / Huỷ cuối form, style margin riêng.
import { useRef, useState } from 'react'
import { DataTable, type Col } from '../../components/DataTable'
import { HeadAction } from '../../components/PageFrame'
import { ElView, HeadSave } from '../../components/ElView'
import { DetailHead } from '../../components/DetailHead'
import { ActionBar, type Act } from '../../components/ActionBar'
import { MultiSelect } from '../../components/MultiSelect'

type Item = { id: string; code: string; name: string; levels: string[]; active: boolean; note: string }
const LEVELS: [string, string][] = [['th', 'Tiểu học'], ['thcs', 'THCS'], ['thpt', 'THPT']]
const levelName = (k: string) => LEVELS.find(l => l[0] === k)?.[1] ?? k
const BLANK: Item = { id: '', code: '', name: '', levels: [], active: true, note: '' }

export function MauDanhSach() {
  const [rows, setRows] = useState<Item[]>([])
  const [open, setOpen] = useState<string | null>(null)   // id đang xem chi tiết
  const [edit, setEdit] = useState<string | null>(null)   // '' = thêm mới, id = sửa
  const saveRef = useRef<(() => void) | null>(null)
  const canEdit = true

  // 3. Thêm / sửa: trang riêng, Huỷ · Lưu trên đầu trang
  if (edit !== null) {
    const cur = rows.find(r => r.id === edit)
    const done = (x: Item) => { setRows(cur ? rows.map(r => r.id === x.id ? x : r) : [...rows, { ...x, id: crypto.randomUUID() }]); setEdit(null) }
    return <ElView back={open ? 'Chi tiết' : 'Danh sách'} onBack={() => setEdit(null)} title={cur ? 'Sửa mục' : 'Thêm mục'}
      actions={<HeadSave onCancel={() => setEdit(null)} onSave={() => saveRef.current?.()} />}>
      <ItemForm item={cur ?? BLANK} saveRef={saveRef} onSaved={done} />
    </ElView>
  }

  // 2. Chi tiết: ← cạnh tiêu đề (Esc quay lại), ✎ 🗑 biểu tượng cuối bên phải, nội dung dạng thẻ
  const cur = open ? rows.find(r => r.id === open) : undefined
  if (cur) {
    const acts: Act[] = canEdit ? [
      { key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => setEdit(cur.id) },
      { key: 'del', label: 'Xoá', icon: 'trash', kind: 'danger', onClick: () => { if (confirm(`Xoá ${cur.name}?`)) { setRows(rows.filter(r => r.id !== cur.id)); setOpen(null) } } },
    ] : []
    return <>
      <DetailHead back="Danh sách" onBack={() => setOpen(null)} title={cur.name}
        extra={<span className={'pill ' + (cur.active ? 'good' : 'inactive')}>{cur.active ? 'Đang dùng' : 'Ngừng dùng'}</span>}
        actions={acts.length > 0 && <ActionBar items={acts} />} />
      <div className="pdsub pdgrid">
        <div className="pdmain">
          <div className="panel pdcard"><h4>Ghi chú</h4>{cur.note ? <p>{cur.note}</p> : <small className="sub">—</small>}</div>
        </div>
        <div className="pdside">
          <div className="panel pdcard"><h4>Thông tin chung</h4>
            <dl className="pddl sm">
              <dt>Mã</dt><dd>{cur.code || '—'}</dd>
              <dt>Cấp học</dt><dd>{cur.levels.length ? cur.levels.map(levelName).join(', ') : '—'}</dd>
            </dl>
          </div>
        </div>
      </div>
    </>
  }

  // 1. Danh sách: + Thêm trong HeadAction (góc phải hàng tab), DataTable fit, bấm dòng mở chi tiết, không cột nút
  const cols: Col<Item>[] = [
    { key: 'name', label: 'Tên', fixed: true, text: r => r.name + ' ' + r.code, cell: r => <span title={r.code}>{r.name}</span> },
    { key: 'lv', label: 'Cấp học', text: r => r.levels.map(levelName).join(', '), values: r => r.levels.map(levelName), cell: r => r.levels.map(levelName).join(', ') || '—' },
    { key: 'st', label: 'Trạng thái', text: r => r.active ? 'Đang dùng' : 'Ngừng dùng',
      cell: r => <span className={'pill ' + (r.active ? 'good' : 'inactive')}>{r.active ? 'Đang dùng' : 'Ngừng dùng'}</span> },
    { key: 'note', label: 'Ghi chú', off: true, text: r => r.note, cell: r => r.note || '—' },
  ]
  return <>
    {canEdit && <HeadAction><button type="button" className="primary ttadd" onClick={() => setEdit('')}>+ Thêm mục</button></HeadAction>}
    <DataTable fit id="mau-danh-sach" rows={rows} rowKey={r => r.id} cols={cols} noun="mục"
      onRow={r => setOpen(r.id)} empty="Chưa có mục nào." />
  </>
}

function ItemForm({ item, saveRef, onSaved }: { item: Item; saveRef: { current: (() => void) | null }; onSaved: (x: Item) => void }) {
  const [f, setF] = useState<Item>(item)
  const [err, setErr] = useState('')
  saveRef.current = () => { if (!f.name.trim()) return setErr('Nhập tên.'); onSaved(f) }
  return <section className="panel">
    <div className="formgrid">
      <label className="field"><span>Mã</span><input value={f.code} onChange={e => setF({ ...f, code: e.target.value })} /></label>
      <label className="field"><span>Tên *</span><input value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
      <label className="field"><span>Trạng thái</span><select value={f.active ? 'on' : 'off'} onChange={e => setF({ ...f, active: e.target.value === 'on' })}>
        <option value="on">Đang dùng</option><option value="off">Ngừng dùng</option></select></label>
      <div className="field"><span>Cấp học</span>
        <MultiSelect value={f.levels} onChange={v => setF({ ...f, levels: v })} options={LEVELS} placeholder="Chọn cấp học…" ariaLabel="Cấp học" /></div>
      <label className="field wide"><span>Ghi chú</span><textarea rows={3} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></label>
    </div>
    {err && <p className="warnline">{err}</p>}
  </section>
}
