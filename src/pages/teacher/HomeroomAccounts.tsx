// Giáo viên chủ nhiệm: tài khoản của học sinh lớp mình (271, chốt 24/12).
// Đặt lại được mật khẩu tài khoản MÃ (account_reset_target cho phép GVCN); tài khoản email thì em tự bấm "Quên mật khẩu".
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { callAccounts, Results, type Result } from '../CodeAccounts'

type Row = { student_id: string; full_name: string; code: string | null; class_name: string; login: string | null; email: string | null }

export function HomeroomAccounts() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [res, setRes] = useState<Result[] | null>(null)
  useEffect(() => { supabase.rpc('homeroom_accounts').then(({ data, error }) => setRows(error ? [] : (data as Row[]) ?? [])) }, [])
  if (!rows?.length) return null
  if (res) return <Results rows={res} kind="student" school="" err="" onClose={() => setRes(null)} />
  async function reset(r: Row) {
    if (busy || !confirm(`Đặt lại mật khẩu cho ${r.full_name}? Mật khẩu cũ sẽ không dùng được nữa.`)) return
    setBusy(r.student_id); setMsg(null)
    try {
      const x = await callAccounts({ action: 'reset', kind: 'student', id: r.student_id }) as { login: string | null; password: string }
      setRes([{ person_id: r.student_id, full_name: r.full_name, class_name: r.class_name, login: x.login ?? r.login, password: x.password, status: 'reset' }])
    } catch (e) { setMsg([(e as Error).message, true]) }
    setBusy('')
  }
  const st = (r: Row) => r.login ? 'Mã' : r.email ? 'Email' : 'Chưa có'
  const cols: Col<Row>[] = [
    { key: 'name', label: 'Học sinh', fixed: true, w: '30%', text: r => r.full_name, cell: r => <b>{r.full_name}</b> },
    { key: 'cls', label: 'Lớp', w: '10%', text: r => r.class_name, cell: r => r.class_name },
    { key: 'code', label: 'Mã học sinh', w: '14%', text: r => r.code ?? '', cell: r => r.code || '—' },
    { key: 'acc', label: 'Tài khoản', w: '26%', text: st, cell: r => r.login ? r.login : r.email ? <span title="Tài khoản email: em tự bấm Quên mật khẩu ở màn đăng nhập">{r.email}</span> : <span className="pill">Chưa có</span> },
    { key: 'act', label: '', w: '20%', cell: r => r.login
      ? <button type="button" disabled={!!busy} onClick={e => { e.stopPropagation(); reset(r) }}>{busy === r.student_id ? 'Đang đặt lại…' : 'Đặt lại mật khẩu'}</button>
      : <small className="sub">{r.email ? 'Em tự đặt lại qua email' : 'Trường cấp tài khoản'}</small> },
  ]
  return <section className="panel pdcard">
    <h3>Tài khoản học sinh lớp chủ nhiệm</h3>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status">{msg[0]}</p>}
    <DataTable id="homeroom-acc" rows={rows} rowKey={r => r.student_id} cols={cols} noun="học sinh" fitCols simple />
  </section>
}
