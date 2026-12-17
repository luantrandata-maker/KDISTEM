// Tài khoản đăng nhập bằng mã cho học sinh / giáo viên / phụ huynh (migration 037 + hàm máy chủ school-accounts), 3 tab của màn Tài khoản.
// Tick nhiều dòng để tạo cùng lúc, bấm dòng mở khung phải (tạo riêng, đặt lại mật khẩu). Mật khẩu chỉ hiện một lần: trang Kết quả để in phiếu, tải Excel.
import { useEffect, useState } from 'react'
import { fetchAll, supabase } from '../lib/supabase'
import { loginDomain } from '../lib/login'
import { downloadXlsx } from '../lib/sheet'
import { useLeaveGuard } from '../lib/leaveGuard'
import { InfoTip } from '../components/InfoTip'
import { DataTable, type Col } from '../components/DataTable'
import { SplitPane, SpInfo } from '../components/SplitPane'
import { ActionBar } from '../components/ActionBar'
import { ElView } from '../components/ElView'
import { groupTable, useGroupSel } from '../components/GroupTree'

type Kind = 'student' | 'teacher' | 'parent'
type Person = { id: string; full_name: string; code: string | null; cls: string; grade: string; profile_id: string | null; email: string | null; child?: string }
type Result = { person_id: string; full_name: string | null; class_name: string | null; login: string | null; password?: string; status: string; message?: string }

const STATUS: Record<string, string> = {
  created: 'Đã tạo', created_no_login: 'Đã tạo (chưa ghi tên đăng nhập)', has_account: 'Đã có tài khoản', missing_code: 'Thiếu mã học sinh',
  login_taken: 'Tên đăng nhập đã có người dùng', no_consent: 'Chưa có đồng ý của cha mẹ (bắt buộc)', not_found: 'Không thuộc trường', error: 'Lỗi', reset: 'Đã đặt lại mật khẩu',
  missing_phone: 'Thiếu số điện thoại', same_phone: 'Cùng SĐT với phụ huynh khác trong danh sách, dùng chung tài khoản đó',
}
const NAME: Record<Kind, string> = { student: 'học sinh', teacher: 'giáo viên', parent: 'phụ huynh' }
const NO_CLASS = 'Chưa xếp lớp'
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
type St = 'code' | 'mail' | 'none' | 'miss'
const ST: Record<St, [string, string]> = { code: ['Tài khoản mã', 'good'], mail: ['Tài khoản email', 'good'], none: ['Chưa có', ''], miss: ['Thiếu mã', 'warn'] }

// Lỗi từ hàm máy chủ: đọc thông báo trong thân phản hồi
async function call(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('school-accounts', { body })
  if (!error) return data
  let msg = error.message
  try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* giữ thông báo gốc */ }
  if (/Failed to send a request|not found/i.test(msg)) msg = 'Chưa kết nối được hàm tạo tài khoản trên máy chủ (cần đưa hàm school-accounts lên Supabase — xem README).'
  throw new Error(msg)
}

export const StudentCodes = (p: { orgId: string | null }) => <CodeAccounts {...p} kind="student" />
export const TeacherCodes = (p: { orgId: string | null }) => <CodeAccounts {...p} kind="teacher" />
export const ParentCodes = (p: { orgId: string | null }) => <CodeAccounts {...p} kind="parent" />

function CodeAccounts({ orgId, kind }: { orgId: string | null; kind: Kind }) {
  const [people, setPeople] = useState<Person[]>([])
  const [logins, setLogins] = useState<Record<string, string | null>>({})
  const [school, setSchool] = useState<{ name: string; code: string | null } | null>(null)
  const [domain, setDomain] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [free, setFree] = useState(false)   // lọc nhanh "Chưa có tài khoản"
  const [sel, setSel] = useGroupSel('accounts-' + kind)
  const [results, setResults] = useState<Result[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  async function load() {
    if (!orgId) return
    const [o, list] = await Promise.all([
      supabase.from('organizations').select('name, code').eq('id', orgId).single(),
      fetchAll<any>(() => (kind === 'student'
        ? supabase.from('students').select('id, full_name, student_code, profile_id, status, classes(name, grade)').eq('org_id', orgId).order('student_code').order('id')
        : kind === 'parent' ? supabase.from('guardians').select('id, full_name, phone_norm, email, profile_id, students(full_name, classes(name, grade))').eq('org_id', orgId).order('full_name').order('id')
        : supabase.from('teachers').select('id, full_name, email, profile_id').eq('org_id', orgId).order('full_name').order('id')) as any),
    ])
    if (list.error) setErr('Chưa tải được danh sách: ' + list.error.message)
    setSchool(o.data as { name: string; code: string | null } | null)
    const ps: Person[] = (list.data ?? []).filter(x => x.status !== 'erased').map(x => {
      const c = kind === 'parent' ? x.students?.classes : x.classes
      return { id: x.id, full_name: x.full_name, code: (kind === 'parent' ? x.phone_norm : x.student_code) ?? null, cls: c?.name ?? '', grade: c ? String(c.grade) : '',
        profile_id: x.profile_id, email: x.email ?? null, child: x.students?.full_name }
    })
    const ids = ps.map(p => p.profile_id).filter(Boolean) as string[], map: Record<string, string | null> = {}
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await supabase.from('profiles').select('id, login, email').in('id', ids.slice(i, i + 300))
      for (const p of (data ?? []) as { id: string; login: string | null; email: string | null }[]) map[p.id] = p.login ?? p.email ?? ''
    }
    setPeople(ps); setLogins(map); setLoaded(true)
  }
  useEffect(() => { load() }, [orgId])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loginDomain().then(setDomain).catch(() => setDomain('')) }, [])

  const codeLabel = kind === 'parent' ? 'Số điện thoại' : 'Mã học sinh', missing = kind === 'parent' ? 'Thiếu số điện thoại' : 'Thiếu mã'
  const loginOf = (p: Person) => p.profile_id ? logins[p.profile_id] ?? '' : ''
  const stOf = (p: Person): St => p.profile_id ? (loginOf(p) && !loginOf(p).includes('@') ? 'code' : 'mail') : kind === 'teacher' || p.code ? 'none' : 'miss'
  const stName = (p: Person) => stOf(p) === 'miss' ? missing : ST[stOf(p)][0]
  const pillOf = (p: Person) => <span className={'pill ' + ST[stOf(p)][1]}>{stName(p)}</span>
  const schoolCode = (school?.code ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '')
  const preview = (p: Person) => kind === 'student' ? `${schoolCode}.${(p.code ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '')}` : kind === 'parent' ? `${schoolCode}.ph${p.code}` : `${schoolCode}.gv…`

  async function create(ps: Person[], done?: () => void) {
    const ids = ps.filter(p => stOf(p) === 'none').map(p => p.id)
    if (!ids.length || busy || !confirm(`Tạo tài khoản cho ${ids.length} ${NAME[kind]}? Mật khẩu chỉ hiện một lần ngay sau khi tạo: hãy in phiếu hoặc tải Excel.`)) return
    setBusy(true); setErr('')
    const out: Result[] = []
    try { for (let i = 0; i < ids.length; i += 100) out.push(...((await call({ action: 'create', kind, ids: ids.slice(i, i + 100) })).results as Result[])) }
    catch (e) { setErr((e as Error).message + (out.length ? ` Đã xử lý ${out.length}/${ids.length} người, những người còn lại chưa tạo.` : '')) }
    // Lỗi giữa chừng: các tài khoản đã tạo vẫn phải hiện mật khẩu
    if (out.length) { setResults(out); setOpen(null); done?.() }
    setBusy(false); load()
  }
  async function reset(p: Person) {
    if (busy || !confirm(`Đặt lại mật khẩu cho ${p.full_name}? Mật khẩu cũ sẽ không dùng được nữa.`)) return
    setBusy(true); setErr('')
    try {
      const r = await call({ action: 'reset', kind, id: p.id }) as { login: string | null; password: string }
      setResults([{ person_id: p.id, full_name: p.full_name, class_name: p.cls || null, login: r.login ?? loginOf(p), password: r.password, status: 'reset' }])
    } catch (e) { setErr((e as Error).message) }
    setBusy(false)
  }

  if (results) return <Results rows={results} kind={kind} school={school?.name ?? ''} err={err} onClose={() => { setResults(null); setErr('') }} />

  const cur = people.find(p => p.id === open), st = cur && stOf(cur)
  const pane = cur && st ? <SplitPane title={cur.full_name} extra={pillOf(cur)} onClose={() => { setOpen(null); setErr('') }} actions={<ActionBar items={[
      st === 'none' && { key: 'new', label: busy ? 'Đang tạo…' : 'Tạo tài khoản', kind: 'primary', disabled: busy || !schoolCode, onClick: () => create([cur]) },
      st === 'code' && { key: 'reset', label: busy ? 'Đang đặt lại…' : 'Đặt lại mật khẩu', disabled: busy, onClick: () => reset(cur) }]} />}>
    {err && <p className="msg" role="alert">{err}</p>}
    <SpInfo items={[
      ['Tên đăng nhập', cur.profile_id ? loginOf(cur) || 'Đã có' : st === 'none' && schoolCode ? `Sẽ là ${preview(cur)}` : ''],
      ...(kind === 'teacher' ? [['Email trong hồ sơ', cur.email]] : [[codeLabel, cur.code], ['Lớp', cur.cls || NO_CLASS], ...(kind === 'parent' ? [['Phụ huynh của', cur.child]] : [])]) as [string, string][],
      ['Quên mật khẩu', st === 'code' ? 'Trường đặt lại' : st === 'mail' ? 'Tự đặt lại qua email' : st === 'miss' ? `${missing}: bổ sung ở hồ sơ rồi mới tạo được` : ''],
    ]} />
  </SplitPane> : null

  const cols: Col<Person>[] = [
    { key: 'name', label: 'Họ tên', fixed: true, w: '28%', text: p => p.full_name, cell: p => <b title={p.full_name}>{p.full_name}</b> },
    ...(kind === 'teacher' ? [{ key: 'mail', label: 'Email trong hồ sơ', w: '26%', text: p => p.email ?? '', cell: p => p.email || '—' }] as Col<Person>[] : [
      ...(kind === 'parent' ? [{ key: 'child', label: 'Phụ huynh của', w: '20%', text: p => p.child ?? '', cell: p => p.child || '—' }] as Col<Person>[] : []),
      ...(sel.startsWith('b:') ? [] : [{ key: 'cls', label: 'Lớp', w: '10%', text: p => p.cls, cell: p => p.cls || '—' }] as Col<Person>[]),
      { key: 'code', label: codeLabel, w: '16%', text: p => p.code ?? '', cell: p => p.code || '—' }] as Col<Person>[]),
    { key: 'login', label: 'Tên đăng nhập', w: '26%', text: loginOf, cell: p => p.profile_id ? <span title={loginOf(p)}>{loginOf(p) || 'Đã có'}</span> : '—' },
    { key: 'st', label: 'Tài khoản', w: '16%', text: stName, vfirst: ['Chưa có', missing], cell: pillOf },
  ]
  const tree = kind === 'teacher' ? undefined : groupTable<Person>(p => [p.grade, p.cls || undefined], { sel, onSel: setSel, label: 'Khối › Lớp', unit: NAME[kind] }, { label1: k => 'Khối ' + k, none: NO_CLASS, sort2: k => k })
  const nFree = people.filter(p => !p.profile_id).length
  const form = kind === 'student' ? `${schoolCode || 'mãtrường'}.mãhọcsinh` : kind === 'teacher' ? `${schoolCode || 'mãtrường'}.gv1, .gv2…` : `${schoolCode || 'mãtrường'}.ph + số điện thoại`
  return <>
    {loaded && !schoolCode && school && <p className="msg">Trường chưa có mã đơn vị nên chưa tạo được tài khoản mã. Liên hệ KDI để đặt mã trường.</p>}
    {err && !pane && <p className="msg" role="alert">{err}</p>}
    <DataTable fit className="ttpick" id={'accounts-' + kind} rows={free ? people.filter(p => !p.profile_id) : people} rowKey={p => p.id} cols={cols} noun={NAME[kind]} tree={tree}
      onRow={p => { setErr(''); setOpen(p.id) }} pane={pane} paneCols={['name', 'cls', 'st']} selKey={open}
      bulk={(ps, clear) => { const n = ps.filter(p => stOf(p) === 'none').length
        return <button type="button" className="primary" disabled={busy || !schoolCode || !n} onClick={() => create(ps, clear)}>{busy ? 'Đang tạo…' : `Tạo tài khoản (${n})`}</button> }}
      left={<>{(nFree > 0 || free) && <button type="button" className={'tdd pcquick' + (free ? ' on' : '')} aria-pressed={free} onClick={() => setFree(!free)}>Chưa có tài khoản · {nFree}</button>}
        <InfoTip bare left>Tick các dòng cần cấp rồi bấm Tạo tài khoản. Đăng nhập bằng tên đăng nhập dạng {form}, không cần email; lần đầu đăng nhập phải đổi mật khẩu.
          {kind === 'parent' && ' Một số điện thoại dùng chung cho các con cùng trường.'} Quên mật khẩu: bấm vào tên người đó rồi Đặt lại mật khẩu.{domain && ` Tài khoản mã dùng email nội bộ …@${domain}, không nhận thư.`}</InfoTip></>}
      empty={!loaded ? 'Đang tải…' : `Chưa có ${NAME[kind]} nào. Nhập danh sách ở màn ${kind === 'student' ? 'Học sinh' : kind === 'teacher' ? 'Giáo viên' : 'Phụ huynh'}.`} />
  </>
}

/** Kết quả tạo / đặt lại: nơi duy nhất thấy mật khẩu, chưa in hoặc tải mà rời trang thì hỏi */
function Results({ rows: results, kind, school: schoolName, err: err0, onClose }: { rows: Result[]; kind: Kind; school: string; err: string; onClose: () => void }) {
  const [kept, setKept] = useState(false)
  const [err, setErr] = useState(err0)
  const withPw = results.filter(r => r.password)
  useLeaveGuard(withPw.length > 0 && !kept)
  function printSlips() {
    const w = window.open('', '_blank')
    if (!w) return setErr('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi bấm lại.')
    const site = window.location.origin
    const slip = (r: Result) => `<div class="s"><div class="h">${esc(schoolName)}<small>Hệ thống Quản trị STEM</small></div>
      <div class="n">${esc(r.full_name ?? '')}${r.class_name ? ` · Lớp ${esc(r.class_name)}` : ''}</div>
      <table><tr><td>Địa chỉ</td><td><b>${esc(site)}</b></td></tr><tr><td>Tên đăng nhập</td><td><b class="m">${esc(r.login ?? '')}</b></td></tr>
      <tr><td>Mật khẩu</td><td><b class="m">${esc(r.password ?? '')}</b></td></tr></table>
      <p>Lần đầu đăng nhập, hệ thống yêu cầu đặt mật khẩu mới. Giữ kín phiếu này.</p></div>`
    w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu tài khoản</title><style>
      body{font-family:system-ui,Segoe UI,Arial,sans-serif;margin:12mm;color:#111}
      .g{display:grid;grid-template-columns:1fr 1fr;gap:0}
      .s{border:1px dashed #888;padding:10px 12px;break-inside:avoid;font-size:12.5px}
      .h{font-weight:700;font-size:13px;display:flex;justify-content:space-between;gap:8px}.h small{font-weight:400;color:#555}
      .n{margin:6px 0;font-size:14px;font-weight:600}table{border-collapse:collapse}td{padding:2px 8px 2px 0;vertical-align:top}
      .m{font-family:ui-monospace,Consolas,monospace;font-size:14px;letter-spacing:.5px}p{margin:6px 0 0;color:#555;font-size:11px}
      @page{size:A4;margin:10mm}</style></head><body><div class="g">${withPw.map(slip).join('')}</div>
      <script>window.onload=()=>{window.print()}<\/script></body></html>`)
    w.document.close(); setKept(true)
  }
  function excel() {
    downloadXlsx(`tai-khoan-${{ student: 'hoc-sinh', parent: 'phu-huynh', teacher: 'giao-vien' }[kind]}`, [
      { key: 'name', label: 'Họ tên', width: 28 }, { key: 'cls', label: 'Lớp', width: 10 }, { key: 'login', label: 'Tên đăng nhập', width: 22 },
      { key: 'pw', label: 'Mật khẩu', width: 14 }, { key: 'st', label: 'Kết quả', width: 26 },
    ], results.map(r => [r.full_name, r.class_name, r.login, r.password ?? '', (STATUS[r.status] ?? r.status) + (r.message ? ': ' + r.message : '')]), 'Tài khoản')
    setKept(true)
  }
  const ok = (r: Result) => ['created', 'created_no_login', 'reset'].includes(r.status), say = (r: Result) => (STATUS[r.status] ?? r.status) + (r.message ? ': ' + r.message : '')
  const cols: Col<Result>[] = [
    { key: 'name', label: 'Họ tên', fixed: true, w: '26%', text: r => r.full_name ?? '', cell: r => <b>{r.full_name ?? '—'}</b> },
    ...(kind === 'teacher' ? [] : [{ key: 'cls', label: 'Lớp', w: '10%', text: r => r.class_name ?? '', cell: r => r.class_name || '—' }] as Col<Result>[]),
    { key: 'login', label: 'Tên đăng nhập', w: '26%', text: r => r.login ?? '', cell: r => r.login || '—' },
    { key: 'pw', label: 'Mật khẩu', w: '16%', cell: r => r.password ? <code className="accpw">{r.password}</code> : '—' },
    { key: 'st', label: 'Kết quả', w: '22%', text: say, cell: r => <span className={'pill ' + (ok(r) ? 'good' : 'warn')} title={say(r)}>{say(r)}</span> },
  ]
  return <ElView back="Danh sách" onBack={onClose} title="Kết quả: mật khẩu chỉ hiện lần này"
    actions={<ActionBar items={[withPw.length > 0 && { key: 'print', label: `In phiếu tài khoản (${withPw.length})`, kind: 'primary', onClick: printSlips }, { key: 'xl', label: 'Tải Excel', onClick: excel }]} />}>
    {err && <p className="msg" role="alert">{err}</p>}
    <DataTable id={'accounts-result-' + kind} rows={results} rowKey={r => r.person_id + r.status} cols={cols} noun={NAME[kind]} simple fitCols className="ttwrap" />
  </ElView>
}
