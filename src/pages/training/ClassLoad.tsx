// Phân hệ 2 · Số lớp tối đa một giáo viên dạy (246, chốt 21/12): theo loại chương trình × cấp học.
// KDI đặt mặc định, trường sửa cho trường mình (để trống = theo KDI); không có thì 6. Dùng ở Đáp ứng chương trình để tính Cần / Thiếu.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Drawer } from '../../components/Drawer'
import { DataTable } from '../../components/DataTable'
import { TrackName } from '../../components/TrackName'
import { InfoTip } from '../../components/InfoTip'
import { trackName, useStemTracks } from '../../lib/stemTracks'
import { levelOf, useEduLevels } from '../../lib/eduLevels'

export const DEFAULT_MAX = 6
type Load = { org_id: string; ct_code: string; level: string; max_classes: number; organizations: { is_platform: boolean | null } | null }

export function useClassLoads() {
  const [rows, setRows] = useState<Load[]>([])
  const [rk, setRk] = useState(0)
  useEffect(() => {
    supabase.from('training_class_load').select('org_id, ct_code, level, max_classes, organizations(is_platform)')
      .then(({ data }) => setRows((data as unknown as Load[]) ?? []))
  }, [rk])
  const kdi = (ct: string, lv: string) => rows.find(x => x.organizations?.is_platform && x.ct_code === ct && x.level === lv)?.max_classes
  const own = (org: string, ct: string, lv: string) => rows.find(x => x.org_id === org && x.ct_code === ct && x.level === lv)?.max_classes
  /** trường sửa › KDI đúng cấp › KDI mọi cấp › 6 */
  const max = (org: string, ct: string, level: string | null) => {
    const lv = level ?? ''
    return own(org, ct, lv) ?? kdi(ct, lv) ?? kdi(ct, '') ?? DEFAULT_MAX
  }
  return { rows, kdi, own, max, reload: () => setRk(k => k + 1) }
}
export type ClassLoads = ReturnType<typeof useClassLoads>

type RRow = { org_id: string; ct_code: string; org_level: string | null }
type Line = { ct: string; lv: string }

export function ClassLoadDrawer({ orgId, rows, loads, onClose }: { orgId: string; rows: RRow[]; loads: ClassLoads; onClose: () => void }) {
  const [org, setOrg] = useState<{ type: string; is_platform: boolean } | null>(null)
  const [can, setCan] = useState(false)
  const [err, setErr] = useState('')
  const { codes } = useStemTracks()
  const { levels } = useEduLevels()
  useEffect(() => {
    supabase.from('organizations').select('type, is_platform').eq('id', orgId).maybeSingle().then(({ data }) => setOrg(data as { type: string; is_platform: boolean } | null))
    supabase.rpc('training_class_load_can', { p_org: orgId }).then(({ data }) => setCan(!!data))
  }, [orgId])
  const isKdi = !!org?.is_platform, isSchool = org?.type === 'school'
  // KDI: mọi loại chương trình × cấp học; trường: các dòng trường đang dạy; Sở: các dòng đang có trong màn
  const lines: Line[] = isKdi
    ? codes.flatMap(ct => levels.map(l => ({ ct, lv: l.code })))
    : [...new Map(rows.filter(r => !isSchool || r.org_id === orgId).map(r => [r.ct_code + '|' + (r.org_level ?? ''), { ct: r.ct_code, lv: r.org_level ?? '' }])).values()]
  lines.sort((a, b) => trackName(a.ct).localeCompare(trackName(b.ct), 'vi') || a.lv.localeCompare(b.lv))

  async function save(l: Line, v: string) {
    setErr('')
    const n = v.trim() === '' ? null : Math.round(Number(v))
    if (n != null && (!Number.isFinite(n) || n < 1 || n > 40)) return setErr('Số lớp tối đa từ 1 đến 40.')
    const q = n == null
      ? supabase.from('training_class_load').delete().eq('org_id', orgId).eq('ct_code', l.ct).eq('level', l.lv)
      : supabase.from('training_class_load').upsert({ org_id: orgId, ct_code: l.ct, level: l.lv, max_classes: n }, { onConflict: 'org_id,ct_code,level' })
    const { error } = await q
    if (error) setErr(error.message)
    loads.reload()
  }
  const kdiVal = (l: Line) => loads.kdi(l.ct, l.lv) ?? loads.kdi(l.ct, '') ?? DEFAULT_MAX
  const input = (l: Line, val: number | undefined, ph: number) => <input type="number" min={1} max={40} className="ptnum" key={l.ct + l.lv + (val ?? '')} defaultValue={val ?? ''} placeholder={String(ph)}
    aria-label={`Số lớp tối đa ${trackName(l.ct)} ${levelOf(l.lv)?.name ?? ''}`} onBlur={e => { if (e.target.value !== String(val ?? '')) save(l, e.target.value) }} />

  return <Drawer title="Số lớp tối đa một giáo viên dạy" onClose={onClose}>
    <p className="sub">Cần bao nhiêu giáo viên = số lớp chia cho số này. <InfoTip bare>{isKdi ? 'Để trống là 6 lớp. Trường sửa được cho trường mình.' : isSchool ? 'Để trống ô Của trường là theo số KDI đặt.' : 'Số KDI đặt; trường có thể sửa cho trường mình.'}</InfoTip></p>
    {err && <p className="msg" role="alert">{err}</p>}
    <DataTable id="class-load" simple fitCols noTools className="ttwrap" rows={lines} rowKey={l => l.ct + '|' + l.lv} noun="dòng"
      empty={org ? 'Chưa có chương trình nào.' : 'Đang tải…'} cols={[
        { key: 'ct', label: 'Loại chương trình', fixed: true, text: l => trackName(l.ct), cell: l => <TrackName code={l.ct} /> },
        { key: 'lv', label: 'Cấp học', text: l => levelOf(l.lv)?.name ?? l.lv, cell: l => levelOf(l.lv)?.name ?? (l.lv || '—') },
        { key: 'kdi', label: isKdi ? 'Mặc định' : 'KDI đặt', num: true, text: l => String(kdiVal(l)),
          cell: l => isKdi && can ? input(l, loads.kdi(l.ct, l.lv), DEFAULT_MAX) : kdiVal(l) },
        ...(isSchool ? [{ key: 'own', label: 'Của trường', num: true, text: (l: Line) => String(loads.own(orgId, l.ct, l.lv) ?? ''),
          cell: (l: Line) => can ? input(l, loads.own(orgId, l.ct, l.lv), kdiVal(l)) : (loads.own(orgId, l.ct, l.lv) ?? '—') }] : []),
      ]} />
  </Drawer>
}
