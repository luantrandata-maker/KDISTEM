// Tài khoản của trường (chốt 17/12): 3 tab Cán bộ, giáo viên · Học sinh · Phụ huynh, mỗi người nằm ở một tab, có hoặc chưa có tài khoản.
// Một dòng gộp: hồ sơ (giáo viên / học sinh / phụ huynh) + tài khoản + lời mời đang chờ. Người có tài khoản mà chưa gắn hồ sơ vẫn hiện ở tab theo vai trò.
// Bấm dòng mở khung phải: cấp tài khoản mã, đặt lại mật khẩu, ✎ vai trò và hồ sơ liên kết, 🗑 gỡ khỏi trường, gửi lại / huỷ lời mời.
import { useEffect, useState } from 'react'
import { fetchAll, supabase } from '../lib/supabase'
import { loginDomain } from '../lib/login'
import { sendInviteEmail } from '../lib/invite'
import { FramedTabs, HeadAction } from '../components/PageFrame'
import { ColFilter, DataTable, type Col } from '../components/DataTable'
import { SplitPane, SplitForm, SpInfo } from '../components/SplitPane'
import { ActionBar } from '../components/ActionBar'
import { MultiSelect } from '../components/MultiSelect'
import { InfoTip } from '../components/InfoTip'
import { groupTable, useGroupSel } from '../components/GroupTree'
import { callAccounts, NAME, Results, type Kind, type Result } from './CodeAccounts'

type Acc = { id: string; full_name: string; email: string | null; login: string | null; org_id: string | null }
type Role = { id: string; key: string; name: string; portal: string | null; is_system: boolean }
/** Hồ sơ của tab đang mở: giáo viên, học sinh hoặc phụ huynh */
type Person = { id: string; full_name: string; profile_id: string | null; code: string | null; cls: string; grade: string; child: string }
type Link = { user_id: string; role_id: string }
type Invite = {
  id: string; email: string; full_name: string | null; role_id: string; teacher_id: string | null; student_id: string | null
  status: string; note: string | null; created_at: string; sent_at: string | null; accepted_at: string | null
}
type InviteForm = { emails: string; full_name: string; role_id: string; link_id: string; send: boolean }
type EditForm = { acc: string; roles: string[]; link: string }
type State = 'code' | 'mail' | 'wait' | 'none' | 'miss'
type Row = { id: string; name: string; login: string; roles: string[]; rank: number; state: State; person?: Person; acc?: Acc; inv?: Invite }

// Vai trò của KDI, cơ quan quản lý, nhà cung cấp: không gán trong trường (máy chủ cũng chặn, role_fits_org)
const AUTHORITY = ['platform_admin', 'ministry', 'province', 'department', 'district', 'provider']
// Thứ tự trong bảng và ô lọc Vai trò: lãnh đạo, quản trị trước, giáo viên sau
const ORDER = ['principal', 'it_admin', 'office_staff', '*', 'subject_lead', 'teacher', 'judge', 'student', 'parent']
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const NO_CLASS = 'Chưa xếp lớp'
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ''
const STATE: Record<State, [string, string]> = { mail: ['Email', 'good'], code: ['Mã', 'good'], wait: ['Chờ nhận lời mời', 'warn'], none: ['Chưa có', ''], miss: ['Thiếu mã', 'warn'] }

const tabOf = (kind: Kind) => (p: { orgId: string | null }) => <AccountList orgId={p.orgId} kind={kind} />
const TABS: [string, React.ComponentType<any>][] = [['Cán bộ, giáo viên', tabOf('teacher')], ['Học sinh', tabOf('student')], ['Phụ huynh', tabOf('parent')]]
export default function Accounts(p: any) { return <FramedTabs {...p} tabs={TABS} /> }

// Mỗi dòng: "email" hoặc "email, Họ tên". Một dòng → được liên kết hồ sơ.
const parseLines = (text: string) => text.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => {
  const [email, ...rest] = l.split(/[,;\t]/)
  return { email: email.trim().toLowerCase(), full_name: rest.join(' ').trim() || null }
})

const peopleQuery = (kind: Kind, orgId: string) => fetchAll<any>(() => (kind === 'student'
  ? supabase.from('students').select('id, full_name, student_code, profile_id, status, classes(name, grade)').eq('org_id', orgId).order('student_code').order('id')
  : kind === 'parent' ? supabase.from('guardians').select('id, full_name, phone_norm, profile_id, students(full_name, classes(name, grade))').eq('org_id', orgId).order('full_name').order('id')
  : supabase.from('teachers').select('id, full_name, profile_id').eq('org_id', orgId).order('full_name').order('id')) as any)
const toPeople = (kind: Kind, rows: any[]): Person[] => rows.filter(x => x.status !== 'erased').map(x => {   // 039: học sinh đã xoá dữ liệu cá nhân
  const c = kind === 'parent' ? x.students?.classes : x.classes
  return { id: x.id, full_name: x.full_name, profile_id: x.profile_id, code: (kind === 'parent' ? x.phone_norm : x.student_code) ?? null, cls: c?.name ?? '', grade: c ? String(c.grade) : '', child: x.students?.full_name ?? '' }
})

/** kind 'teacher' = tab Cán bộ, giáo viên */
function AccountList({ orgId, kind }: { orgId: string | null; kind: Kind }) {
  const staff = kind === 'teacher'
  const [accs, setAccs] = useState<Acc[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [links, setLinks] = useState<Link[]>([])
  const [teachers, setTeachers] = useState<Person[]>([])
  const [students, setStudents] = useState<Person[]>([])
  const [parents, setParents] = useState<Person[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [school, setSchool] = useState<{ name: string; code: string | null } | null>(null)
  const [domain, setDomain] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [invite, setInvite] = useState<InviteForm | null>(null)
  const [edit, setEdit] = useState<EditForm | null>(null)
  const [free, setFree] = useState(false)          // lọc nhanh "Chưa có tài khoản"
  const [rf, setRf] = useState<string[]>([])       // lọc Vai trò
  const [sel, setSel] = useGroupSel('accounts-' + kind)
  const [results, setResults] = useState<Result[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)

  async function load() {
    if (!orgId) return
    const [o, r, l, t, s, g, i] = await Promise.all([
      supabase.from('organizations').select('name, code').eq('id', orgId).single(),
      supabase.from('roles').select('id, key, name, portal, is_system').order('is_system', { ascending: false }).order('name'),
      fetchAll<Link>(() => supabase.from('memberships').select('user_id, role_id').eq('org_id', orgId).order('user_id').order('role_id') as any),
      peopleQuery('teacher', orgId), peopleQuery('student', orgId), kind === 'parent' ? peopleQuery('parent', orgId) : Promise.resolve({ data: [], error: null }),
      supabase.from('invitations').select('*').eq('org_id', orgId).eq('status', 'pending').order('created_at', { ascending: false }),
    ])
    const T = toPeople('teacher', t.data ?? []), S = toPeople('student', s.data ?? []), G = toPeople('parent', g.data ?? []), ls = l.data ?? []
    // Tài khoản: người có vai trò ở trường, và tài khoản đang gắn với hồ sơ của tab này
    const ids = [...new Set([...ls.map(x => x.user_id), ...(staff ? T : kind === 'student' ? S : G).flatMap(x => x.profile_id ? [x.profile_id] : [])])]
    const ps: Acc[] = []; let pErr: { message: string } | null = null
    for (let k = 0; k < ids.length; k += 300) {
      const { data, error } = await supabase.from('profiles').select('id, full_name, email, login, org_id').in('id', ids.slice(k, k + 300))
      if (error) pErr = error
      ps.push(...((data ?? []) as Acc[]))
    }
    const bad = r.error ?? l.error ?? t.error ?? s.error ?? g.error ?? i.error ?? pErr
    if (bad) setMsg(['Chưa tải được danh sách: ' + bad.message, true])
    setSchool(o.data as { name: string; code: string | null } | null)
    setRoles(((r.data as Role[]) ?? []).filter(x => !AUTHORITY.includes(x.key))); setLinks(ls); setAccs(ps.sort((a, b) => a.full_name.localeCompare(b.full_name, 'vi')))
    setTeachers(T); setStudents(S); setParents(G); setInvites((i.data as Invite[]) ?? []); setLoaded(true)
  }
  useEffect(() => { load() }, [orgId])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loginDomain().then(setDomain).catch(() => setDomain('')) }, [])

  // ----- Vai trò
  const roleOf = (id: string) => roles.find(r => r.id === id)
  const rankOf = (r?: Role) => { const k = ORDER.indexOf(r?.key ?? ''); return k < 0 ? ORDER.indexOf('*') : k }
  const isStudentRole = (id: string) => roleOf(id)?.key === 'student'
  const isTeacherRole = (id: string) => roleOf(id)?.portal === 'teacher'
  const kindOfRoles = (ids: string[]): Kind => { const ks = ids.map(x => roleOf(x)?.key); return !ks.length || ks.some(k => k !== 'student' && k !== 'parent') ? 'teacher' : ks.includes('student') ? 'student' : 'parent' }
  const roleIds = (acc?: string) => acc ? links.filter(l => l.user_id === acc).map(l => l.role_id).sort((a, b) => rankOf(roleOf(a)) - rankOf(roleOf(b))) : []
  const namesOf = (ids: string[]) => ids.map(x => roleOf(x)?.name ?? 'Vai trò khác')
  const teacherName = roles.find(r => r.key === 'teacher')?.name ?? 'Giáo viên'

  // ----- Dựng dòng: hồ sơ trước, rồi tài khoản và lời mời chưa gắn hồ sơ
  const people = staff ? teachers : kind === 'student' ? students : parents
  const accState = (a?: Acc): State => a?.login ? 'code' : 'mail'
  const usedInv = new Set<string>()
  const rowsP = people.map((p): Row => {
    const acc = p.profile_id ? accs.find(a => a.id === p.profile_id) : undefined
    const inv = p.profile_id ? undefined : invites.find(i => staff ? i.teacher_id === p.id : kind === 'student' && i.student_id === p.id)
    if (inv) usedInv.add(inv.id)
    const ids = p.profile_id ? roleIds(p.profile_id) : inv ? [inv.role_id] : []
    return { id: 'p:' + p.id, name: p.full_name, login: p.profile_id ? acc?.login ?? acc?.email ?? 'Đã có' : inv?.email ?? '', person: p, acc, inv, roles: ids.length ? namesOf(ids) : staff && !p.profile_id ? [teacherName] : [],
      rank: Math.min(ORDER.length, ...(ids.length ? ids.map(x => rankOf(roleOf(x))) : [ORDER.indexOf('teacher')])),
      state: p.profile_id ? accState(acc) : inv ? 'wait' : staff || p.code ? 'none' : 'miss' }
  })
  const linked = new Set(people.map(p => p.profile_id).filter(Boolean))
  const rowsA = accs.filter(a => !linked.has(a.id) && roleIds(a.id).length > 0 && kindOfRoles(roleIds(a.id)) === kind).map((a): Row => {
    const ids = roleIds(a.id)
    return { id: 'a:' + a.id, name: a.full_name, login: a.login ?? a.email ?? '', acc: a, roles: namesOf(ids), rank: Math.min(...ids.map(x => rankOf(roleOf(x)))), state: accState(a) }
  })
  const rowsI = invites.filter(i => !usedInv.has(i.id) && kindOfRoles([i.role_id]) === kind).map((i): Row =>
    ({ id: 'i:' + i.id, name: i.full_name || i.email, login: i.email, inv: i, roles: namesOf([i.role_id]), rank: rankOf(roleOf(i.role_id)), state: 'wait' }))
  const all = staff ? [...rowsI, ...rowsA, ...rowsP].sort((x, y) => x.rank - y.rank || x.name.localeCompare(y.name, 'vi')) : [...rowsI, ...rowsA, ...rowsP]
  const noAcc = (r: Row) => r.state === 'none' || r.state === 'miss'
  const rows = all.filter(r => (!free || noAcc(r)) && (!rf.length || r.roles.some(x => rf.includes(x))))
  const roleOpts = [...new Map(all.flatMap(r => r.roles.map(n => [n, 0] as [string, number]))).keys()].map((n): [string, number] => [n, all.filter(r => r.roles.includes(n)).length])
    .sort((a, b) => rankOf(roles.find(r => r.name === a[0])) - rankOf(roles.find(r => r.name === b[0])))
  const cur = all.find(r => r.id === open)
  const close = () => { setOpen(null); setEdit(null); setInvite(null); setMsg(null) }

  const missing = kind === 'parent' ? 'Thiếu số điện thoại' : 'Thiếu mã'
  const stName = (r: Row) => r.state === 'miss' ? missing : STATE[r.state][0]
  const pillOf = (r: Row) => <span className={'pill ' + STATE[r.state][1]}>{stName(r)}</span>
  const schoolCode = (school?.code ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '')
  const preview = (p: Person) => kind === 'student' ? `${schoolCode}.${(p.code ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '')}` : kind === 'parent' ? `${schoolCode}.ph${p.code}` : `${schoolCode}.gv…`

  // ----- Tài khoản mã: tạo, đặt lại mật khẩu
  async function create(rs: Row[], done?: () => void) {
    const ids = rs.filter(r => r.state === 'none' && r.person).map(r => r.person!.id)
    if (!ids.length || busy || !confirm(`Tạo tài khoản cho ${ids.length} ${NAME[kind]}? Mật khẩu chỉ hiện một lần ngay sau khi tạo: hãy in phiếu hoặc tải Excel.`)) return
    setBusy(true); setMsg(null)
    const out: Result[] = []
    try { for (let i = 0; i < ids.length; i += 100) out.push(...((await callAccounts({ action: 'create', kind, ids: ids.slice(i, i + 100) })).results as Result[])) }
    catch (e) { setMsg([(e as Error).message + (out.length ? ` Đã xử lý ${out.length}/${ids.length} người, những người còn lại chưa tạo.` : ''), true]) }
    // Lỗi giữa chừng: các tài khoản đã tạo vẫn phải hiện mật khẩu
    if (out.length) { setResults(out); setOpen(null); done?.() }
    setBusy(false); load()
  }
  async function reset(r: Row) {
    if (busy || !r.person || !confirm(`Đặt lại mật khẩu cho ${r.name}? Mật khẩu cũ sẽ không dùng được nữa.`)) return
    setBusy(true); setMsg(null)
    try {
      const x = await callAccounts({ action: 'reset', kind, id: r.person.id }) as { login: string | null; password: string }
      setResults([{ person_id: r.person.id, full_name: r.name, class_name: r.person.cls || null, login: x.login ?? r.login, password: x.password, status: 'reset' }])
    } catch (e) { setMsg([(e as Error).message, true]) }
    setBusy(false)
  }

  // 271: tài khoản email — gửi thư để người dùng tự đặt mật khẩu mới (trường không thấy mật khẩu)
  async function mailReset(r: Row) {
    if (busy || !r.acc) return
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.rpc('account_mail_reset', { p_profile: r.acc.id })
    if (error) { setBusy(false); return setMsg([/account_mail_reset/.test(error.message) ? 'Máy chủ chưa cập nhật (migration 271).' : error.message, true]) }
    const { error: e2 } = await supabase.auth.resetPasswordForEmail(data as string, { redirectTo: window.location.origin })
    setBusy(false)
    setMsg(e2 ? [`Chưa gửi được thư tới ${data}: ${e2.message}`, true]
      : [`Đã gửi thư tới ${data} lúc ${new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}. Người dùng bấm liên kết trong thư để đặt mật khẩu mới.`, false])
  }

  // ----- Sửa vai trò, hồ sơ liên kết
  const teacherOpts = (me?: string): [string, string][] => teachers.filter(t => !t.profile_id || t.profile_id === me).map(t => [t.id, t.full_name])
  const studentOpts = (me?: string) => students.filter(s => !s.profile_id || s.profile_id === me)
    .map(s => ({ value: s.id, label: s.full_name + (s.code ? ' · ' + s.code : ''), group: s.cls || NO_CLASS }))
  /** Hồ sơ đang gắn với tài khoản: bảng nào, dòng nào */
  const linkOf = (acc: string): ['teachers' | 'students', string] | null => {
    const s = students.find(x => x.profile_id === acc), t = teachers.find(x => x.profile_id === acc)
    return roleIds(acc).some(isStudentRole) ? (s ? ['students', s.id] : null) : t ? ['teachers', t.id] : null
  }
  async function saveEdit() {
    if (!edit || !orgId || busy) return
    if (!edit.roles.length) return setMsg(['Chọn ít nhất một vai trò. Muốn người này rời trường thì bấm thùng rác.', true])
    setBusy(true)
    const err = await (async () => {
      const had = roleIds(edit.acc), add = edit.roles.filter(x => !had.includes(x)), off = had.filter(x => !edit.roles.includes(x)), was = linkOf(edit.acc)
      // Thêm trước, gỡ sau: không lúc nào người này bị mất hết vai trò ở trường
      if (add.length) { const { error } = await supabase.from('memberships').insert(add.map(role_id => ({ user_id: edit.acc, org_id: orgId, role_id }))); if (error) return error }
      if (off.length) { const { error } = await supabase.from('memberships').delete().eq('user_id', edit.acc).eq('org_id', orgId).in('role_id', off); if (error) return error }
      const table = edit.roles.some(isStudentRole) ? 'students' : 'teachers'
      if ((was?.[1] ?? '') === edit.link && (!was || was[0] === table)) return null
      if (was) { const { error } = await supabase.from(was[0]).update({ profile_id: null }).eq('id', was[1]); if (error) return error }
      if (edit.link) {
        const { error } = await supabase.from(table).update({ profile_id: edit.acc }).eq('id', edit.link)
        if (error) { if (was) await supabase.from(was[0]).update({ profile_id: edit.acc }).eq('id', was[1]); return error }
      }
      return null
    })()
    const to = kindOfRoles(edit.roles)
    await load(); setBusy(false)
    if (err) return setMsg(['Không lưu được: ' + err.message, true])
    // Đổi hồ sơ hoặc vai trò có thể chuyển người này sang dòng / tab khác
    setEdit(null); setOpen(to !== kind ? null : edit.link ? 'p:' + edit.link : open?.startsWith('p:') && kind !== 'parent' ? 'a:' + edit.acc : open)
    setMsg(to !== kind ? [`Đã lưu. Người này chuyển sang tab ${TABS[['teacher', 'student', 'parent'].indexOf(to)][0]}.`, false] : null)
  }
  async function leave(a: Acc) {
    if (!orgId || !confirm(`Gỡ ${a.full_name} khỏi trường? Người này mất mọi vai trò ở trường, hồ sơ vẫn giữ.`)) return
    const { error } = await supabase.from('memberships').delete().eq('user_id', a.id).eq('org_id', orgId)
    if (error) return setMsg(['Không gỡ được: ' + error.message, true])
    close(); load()
  }

  // ----- Lời mời
  async function sendInvite() {
    if (!invite || !orgId || busy) return
    const people = parseLines(invite.emails), bad = people.filter(p => !EMAIL.test(p.email))
    if (!people.length) return setMsg(['Nhập ít nhất một email.', true])
    if (bad.length) return setMsg(['Email không hợp lệ: ' + bad.map(b => b.email).join(', '), true])
    const single = people.length === 1
    if (single && !people[0].full_name && invite.full_name.trim()) people[0].full_name = invite.full_name.trim()
    setBusy(true); setMsg(null)
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('invitations').insert(people.map(p => ({
      org_id: orgId, email: p.email, full_name: p.full_name, role_id: invite.role_id, invited_by: user?.id,
      teacher_id: single && invite.link_id && isTeacherRole(invite.role_id) ? invite.link_id : null,
      student_id: single && invite.link_id && isStudentRole(invite.role_id) ? invite.link_id : null,
    }))).select('id')
    if (error) {
      setBusy(false)
      return setMsg([error.message.includes('invitations_pending_email') ? 'Có email đã được mời và đang chờ. Mở lời mời đó trong danh sách rồi bấm Gửi lại.' : 'Không tạo được lời mời: ' + error.message, true])
    }
    // Đọc lại: tài khoản đã có sẵn được hệ thống áp lời mời ngay sau khi chèn (status = accepted)
    const ids = ((data as { id: string }[]) ?? []).map(x => x.id)
    const fresh = ids.length ? (await supabase.from('invitations').select('id, email, full_name, status').in('id', ids)).data : []
    const made = (fresh as { id: string; email: string; full_name: string | null; status: string }[]) ?? [], applied = made.filter(x => x.status === 'accepted').length
    let sent = 0; const failed: string[] = []
    if (invite.send) for (const inv of made.filter(x => x.status === 'pending')) {
      const r = await sendInviteEmail(inv.email, inv.full_name)
      if (r.error) failed.push(`${inv.email} (${r.error.message})`)
      else { sent++; await supabase.from('invitations').update({ sent_at: new Date().toISOString() }).eq('id', inv.id) }
    }
    setBusy(false); setInvite(null); load()
    const note = [`Đã tạo ${made.length} lời mời.`, applied && `${applied} tài khoản đã có sẵn nên được thêm vào trường ngay.`, sent && `Đã gửi ${sent} email đăng nhập.`].filter(Boolean).join(' ') + (kindOfRoles([invite.role_id]) !== kind ? ` Xem ở tab ${TABS[kindOfRoles([invite.role_id]) === 'student' ? 1 : 2][0]}.` : '')
    setMsg(failed.length ? [`${note} Chưa gửi được email cho: ${failed.join('; ')}. Người được mời vẫn tự đăng ký được bằng đúng email này, hoặc mở lời mời rồi bấm Gửi lại.`, true] : [note, false])
  }
  async function resend(inv: Invite) {
    setBusy(true); setMsg(null)
    const r = await sendInviteEmail(inv.email, inv.full_name)
    if (!r.error) await supabase.from('invitations').update({ sent_at: new Date().toISOString() }).eq('id', inv.id)
    setBusy(false); setMsg(r.error ? [`Không gửi được email tới ${inv.email}: ${r.error.message}`, true] : [`Đã gửi lại email đăng nhập tới ${inv.email}.`, false]); load()
  }
  async function cancel(inv: Invite) {
    if (!confirm(`Huỷ lời mời ${inv.email}?`)) return
    const { error } = await supabase.from('invitations').update({ status: 'cancelled' }).eq('id', inv.id)
    if (error) return setMsg(['Không huỷ được: ' + error.message, true])
    close(); load()
  }

  if (results) return <Results rows={results} kind={kind} school={school?.name ?? ''} err={msg?.[1] ? msg[0] : ''} onClose={() => { setResults(null); setMsg(null) }} />

  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>
  const one = !!invite && parseLines(invite.emails).length <= 1
  const linkField = (student: boolean, value: string, set: (v: string) => void, me?: string) => <div className="field"><span>{student ? 'Hồ sơ học sinh' : 'Hồ sơ giáo viên'}</span>
    <MultiSelect single value={value ? [value] : []} onChange={v => set(v[0] ?? '')} options={student ? studentOpts(me) : teacherOpts(me)} placeholder="Không liên kết" ariaLabel={student ? 'Hồ sơ học sinh' : 'Hồ sơ giáo viên'} /></div>
  const info = (r: Row): [string, React.ReactNode][] => [
    [r.state === 'mail' || r.state === 'wait' ? 'Email' : 'Tên đăng nhập', r.login || (r.state === 'none' && schoolCode ? `Sẽ là ${preview(r.person!)}` : '')],
    ...(staff ? [['Vai trò', r.roles.join(', ')], ['Hồ sơ giáo viên', r.person?.full_name]]
      : kind === 'student' ? (r.person ? [['Mã học sinh', r.person.code], ['Lớp', r.person.cls || NO_CLASS]] : [['Hồ sơ học sinh', 'Chưa liên kết']])
      : r.person ? [['Số điện thoại', r.person.code], ['Phụ huynh của', [r.person.child, r.person.cls].filter(Boolean).join(' · ')]] : [['Phụ huynh của', 'Chưa gắn với học sinh nào']]) as [string, string][],
    ...(r.acc && r.acc.org_id && r.acc.org_id !== orgId ? [['Đang làm việc', 'Ở đơn vị khác']] : []) as [string, string][],
    ...(r.inv ? [['Gửi email lúc', r.inv.sent_at ? fmt(r.inv.sent_at) : 'Chưa gửi'], ['Mời lúc', fmt(r.inv.created_at)], ...(r.inv.note ? [['Ghi chú', r.inv.note]] : [])]
      : r.state === 'none' ? [] : [['Quên mật khẩu', r.state === 'code' ? (r.person ? 'Trường đặt lại' : 'Liên kết hồ sơ rồi trường đặt lại được') : r.state === 'mail' ? 'Gửi thư để người dùng tự đặt lại' : `${missing}: bổ sung ở hồ sơ rồi mới tạo được`]]) as [string, string][],
  ]

  const pane = invite
    ? <SplitForm title="Mời người dùng" saveLabel={busy ? 'Đang gửi…' : 'Gửi lời mời'} onCancel={() => { setInvite(null); setMsg(null) }} onSave={sendInvite} err={msg?.[1] ? msg[0] : null}>
      <label className="field wide"><span>Email * (mỗi dòng một người, có thể kèm họ tên)</span>
        <textarea required autoFocus rows={one ? 2 : 5} value={invite.emails} onChange={e => setInvite({ ...invite, emails: e.target.value })} placeholder={'giaovien@truong.edu.vn\nhocsinh1@truong.edu.vn, Nguyễn Minh Anh'} /></label>
      {one && <label className="field"><span>Họ tên</span><input value={invite.full_name} onChange={e => setInvite({ ...invite, full_name: e.target.value })} /></label>}
      <label className="field"><span>Vai trò *</span><select required value={invite.role_id} onChange={e => setInvite({ ...invite, role_id: e.target.value, link_id: '' })}>
        {[...roles].sort((a, b) => rankOf(a) - rankOf(b)).map(r => <option key={r.id} value={r.id}>{r.name}{!r.is_system ? ' (tuỳ chỉnh)' : ''}</option>)}</select></label>
      {one && (isStudentRole(invite.role_id) || isTeacherRole(invite.role_id)) && linkField(isStudentRole(invite.role_id), invite.link_id, v => setInvite({ ...invite, link_id: v }))}
      <label className="field wide"><span>Gửi email</span><span><input type="checkbox" checked={invite.send} onChange={e => setInvite({ ...invite, send: e.target.checked })} /> Gửi liên kết đăng nhập ngay</span></label>
    </SplitForm>
    : edit && cur ? <SplitForm title={`Sửa ${cur.name}`} saveLabel={busy ? 'Đang lưu…' : undefined} onCancel={() => { setEdit(null); setMsg(null) }} onSave={saveEdit} err={msg?.[1] ? msg[0] : null}>
      <div className="field s2"><span>Vai trò *</span><MultiSelect value={edit.roles} onChange={v => setEdit({ ...edit, roles: v, link: v.some(isStudentRole) === edit.roles.some(isStudentRole) ? edit.link : '' })}
        options={[...roles].sort((a, b) => rankOf(a) - rankOf(b)).map(r => [r.id, r.name + (!r.is_system ? ' (tuỳ chỉnh)' : '')])} placeholder="Chọn vai trò" ariaLabel="Vai trò" /></div>
      {kindOfRoles(edit.roles) !== 'parent' && linkField(edit.roles.some(isStudentRole), edit.link, v => setEdit({ ...edit, link: v }), edit.acc)}
    </SplitForm>
    : cur ? <SplitPane title={cur.name} extra={pillOf(cur)} onClose={close} actions={<ActionBar items={[
      cur.state === 'none' && { key: 'new', label: busy ? 'Đang tạo…' : 'Tạo tài khoản', kind: 'primary', disabled: busy || !schoolCode, onClick: () => create([cur]) },
      cur.state === 'code' && cur.person && { key: 'reset', label: busy ? 'Đang đặt lại…' : 'Đặt lại mật khẩu', disabled: busy, onClick: () => reset(cur) },
      cur.state === 'mail' && cur.acc && { key: 'mail', label: busy ? 'Đang gửi…' : 'Gửi thư đặt lại mật khẩu', disabled: busy, onClick: () => mailReset(cur) },
      cur.inv && { key: 're', label: cur.inv.sent_at ? 'Gửi lại' : 'Gửi email', kind: 'primary', disabled: busy, onClick: () => resend(cur.inv!) },
      cur.inv && { key: 'no', label: 'Huỷ lời mời', icon: 'trash', kind: 'danger', onClick: () => cancel(cur.inv!) },
      cur.acc && { key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setEdit({ acc: cur.acc!.id, roles: roleIds(cur.acc!.id), link: linkOf(cur.acc!.id)?.[1] ?? '' }) } },
      cur.acc && roleIds(cur.acc.id).length > 0 && { key: 'del', label: 'Gỡ khỏi trường', icon: 'trash', kind: 'danger', onClick: () => leave(cur.acc!) }]} />}>
      {note}
      <SpInfo items={info(cur)} />
    </SplitPane> : null

  const cols: Col<Row>[] = [
    { key: 'name', label: 'Họ tên', fixed: true, w: '26%', text: r => r.name, cell: r => <b title={r.name}>{r.name}</b> },
    ...(staff ? [{ key: 'role', label: 'Vai trò', w: '28%', text: r => r.roles.join(', '), values: r => r.roles, cell: r => r.roles.join(', ') || '—' }] as Col<Row>[] : [
      ...(kind === 'parent' ? [{ key: 'child', label: 'Phụ huynh của', w: '20%', text: r => r.person?.child ?? '', cell: r => r.person?.child || '—' }] as Col<Row>[] : []),
      ...(sel.startsWith('b:') ? [] : [{ key: 'cls', label: 'Lớp', w: '10%', text: r => r.person?.cls ?? '', cell: r => r.person?.cls || '—' }] as Col<Row>[]),
      { key: 'code', label: kind === 'parent' ? 'Số điện thoại' : 'Mã học sinh', w: '15%', text: r => r.person?.code ?? '', cell: r => r.person?.code || '—' }] as Col<Row>[]),
    { key: 'login', label: 'Email / tên đăng nhập', w: '28%', text: r => r.login, cell: r => <span title={r.login}>{r.login || '—'}</span> },
    { key: 'st', label: 'Tài khoản', w: '16%', text: stName, vfirst: ['Chưa có', missing], cell: pillOf },
  ]
  const tree = staff ? undefined : groupTable<Row>(r => [r.person?.grade ?? '', r.person?.cls || undefined], { sel, onSel: setSel, label: 'Khối › Lớp', unit: NAME[kind] }, { label1: k => 'Khối ' + k, none: NO_CLASS, sort2: k => k })
  const nFree = all.filter(noAcc).length, noun = staff ? 'người' : NAME[kind]
  const form = kind === 'student' ? `${schoolCode || 'mãtrường'}.mãhọcsinh` : staff ? `${schoolCode || 'mãtrường'}.gv1, .gv2…` : `${schoolCode || 'mãtrường'}.ph + số điện thoại`
  return <>
    {staff && <HeadAction><button type="button" className="primary ttadd" disabled={!roles.length}
      onClick={() => { close(); setInvite({ emails: '', full_name: '', role_id: roles.find(r => r.key === 'teacher')?.id ?? roles[0]?.id ?? '', link_id: '', send: true }) }}>+ Mời người dùng</button></HeadAction>}
    {loaded && !schoolCode && school && <p className="msg">Trường chưa có mã đơn vị nên chưa tạo được tài khoản mã. Liên hệ KDI để đặt mã trường.</p>}
    {!pane && note}
    <DataTable fit className="ttpick" id={'accounts2-' + kind} rows={rows} rowKey={r => r.id} cols={cols} noun={noun} tree={tree} onRow={r => { close(); setOpen(r.id) }}
      pane={pane} paneCols={staff ? ['name', 'role', 'st'] : ['name', 'cls', 'st']} selKey={invite ? null : open}
      bulk={(rs, clear) => { const n = rs.filter(r => r.state === 'none').length
        return <button type="button" className="primary" disabled={busy || !schoolCode || !n} onClick={() => create(rs, clear)}>{busy ? 'Đang tạo…' : `Tạo tài khoản (${n})`}</button> }}
      left={<>{staff && <ColFilter pin fewNoSearch label="Vai trò" options={roleOpts} value={rf} onChange={setRf} />}
        {(nFree > 0 || free) && <button type="button" className={'tdd pcquick' + (free ? ' on' : '')} aria-pressed={free} onClick={() => setFree(!free)}>Chưa có tài khoản · {nFree}</button>}
        <InfoTip bare left>Người không có email: tick các dòng cần cấp rồi bấm Tạo tài khoản. Đăng nhập bằng tên đăng nhập dạng {form}; lần đầu đăng nhập phải đổi mật khẩu.
          {kind === 'parent' && ' Một số điện thoại dùng chung cho các con cùng trường.'} Quên mật khẩu: bấm vào tên người đó rồi Đặt lại mật khẩu.
          {staff && ' Người có email: bấm Mời người dùng, họ bấm liên kết trong thư hoặc tự đăng ký đúng email đó là vào trường với vai trò đã chọn. Người đang làm việc ở đơn vị khác cũng mời được.'}
          {domain && ` Tài khoản mã dùng email nội bộ …@${domain}, không nhận thư.`}</InfoTip></>}
      empty={!loaded ? 'Đang tải…' : rf.length || free ? 'Không có ai khớp bộ lọc.' : `Chưa có ${staff ? 'ai' : NAME[kind] + ' nào'}. Nhập danh sách ở màn ${staff ? 'Giáo viên' : kind === 'student' ? 'Học sinh' : 'Phụ huynh'}.`} />
  </>
}
