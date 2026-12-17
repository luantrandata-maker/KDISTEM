// Tài khoản của trường (soát lại 17/12 theo CLAUDE.md): 4 tab Người dùng · Học sinh · Giáo viên · Phụ huynh.
//  • Người dùng: mọi người có vai trò ở trường + lời mời đang chờ trong một bảng; bấm dòng mở khung phải (xem → ✎ sửa vai trò, hồ sơ liên kết), + Mời người dùng.
//  • Học sinh, Giáo viên, Phụ huynh: cấp tài khoản đăng nhập bằng mã, không cần email (CodeAccounts.tsx).
import { useEffect, useState } from 'react'
import { fetchAll, supabase } from '../lib/supabase'
import { sendInviteEmail } from '../lib/invite'
import { FramedTabs, HeadAction } from '../components/PageFrame'
import { DataTable, type Col } from '../components/DataTable'
import { SplitPane, SplitForm, SpInfo } from '../components/SplitPane'
import { ActionBar } from '../components/ActionBar'
import { MultiSelect } from '../components/MultiSelect'
import { InfoTip } from '../components/InfoTip'
import { StudentCodes, TeacherCodes, ParentCodes } from './CodeAccounts'

type Acc = { id: string; full_name: string; email: string | null; login: string | null; org_id: string | null }
type Role = { id: string; key: string; name: string; portal: string | null; is_system: boolean }
type Teacher = { id: string; full_name: string; profile_id: string | null }
type Student = { id: string; full_name: string; student_code: string | null; profile_id: string | null; classes: { name: string } | null }
type Link = { user_id: string; role_id: string; roles: { name: string } | null }
type Invite = {
  id: string; email: string; full_name: string | null; role_id: string; teacher_id: string | null; student_id: string | null
  status: string; note: string | null; created_at: string; sent_at: string | null; accepted_at: string | null
}
type InviteForm = { emails: string; full_name: string; role_id: string; link_id: string; send: boolean }
type EditForm = { id: string; roles: string[]; link: string }
/** Một dòng của bảng: người đang có vai trò ở trường, hoặc lời mời đang chờ */
type Row = { id: string; name: string; login: string; roles: string[]; link: string; state: 'on' | 'away' | 'wait'; acc?: Acc; inv?: Invite }

// Vai trò của cơ quan quản lý / nhà cung cấp: không gán trong trường
const AUTHORITY = ['ministry', 'province', 'department', 'district', 'provider']
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const fmt = (d: string | null) => d ? new Date(d).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ''
const STATE = { on: ['Đang dùng', 'good'], away: ['Ở đơn vị khác', ''], wait: ['Chờ nhận lời mời', 'warn'] } as const
const pillOf = (s: Row['state']) => <span className={'pill ' + STATE[s][1]}>{STATE[s][0]}</span>

const TABS: [string, React.ComponentType<any>][] = [['Người dùng', Users], ['Học sinh', StudentCodes], ['Giáo viên', TeacherCodes], ['Phụ huynh', ParentCodes]]
export default function Accounts(p: any) { return <FramedTabs {...p} tabs={TABS} /> }

// Mỗi dòng: "email" hoặc "email, Họ tên". Một dòng → được liên kết hồ sơ.
const parseLines = (text: string) => text.split(/\n+/).map(l => l.trim()).filter(Boolean).map(l => {
  const [email, ...rest] = l.split(/[,;\t]/)
  return { email: email.trim().toLowerCase(), full_name: rest.join(' ').trim() || null }
})

function Users({ orgId }: { orgId: string | null }) {
  const [accs, setAccs] = useState<Acc[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [links, setLinks] = useState<Link[]>([])
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [students, setStudents] = useState<Student[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [invite, setInvite] = useState<InviteForm | null>(null)
  const [edit, setEdit] = useState<EditForm | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)

  async function load() {
    if (!orgId) return
    const [p, r, l, t, s, i] = await Promise.all([
      fetchAll<Acc>(() => supabase.from('profiles').select('id, full_name, email, login, org_id').order('full_name').order('id') as any),
      supabase.from('roles').select('id, key, name, portal, is_system').order('is_system', { ascending: false }).order('name'),
      fetchAll<Link>(() => supabase.from('memberships').select('user_id, role_id, roles(name)').eq('org_id', orgId).order('user_id').order('role_id') as any),
      fetchAll<Teacher>(() => supabase.from('teachers').select('id, full_name, profile_id').eq('org_id', orgId).order('full_name').order('id') as any),
      fetchAll<Student>(() => supabase.from('students').select('id, full_name, student_code, profile_id, classes(name)').eq('org_id', orgId).order('student_code').order('id') as any),
      supabase.from('invitations').select('*').eq('org_id', orgId).eq('status', 'pending').order('created_at', { ascending: false }),
    ])
    const bad = p.error ?? r.error ?? l.error ?? t.error ?? s.error ?? i.error
    if (bad) setMsg(['Chưa tải được danh sách: ' + bad.message, true])
    // Thành viên của trường = có ít nhất một vai trò tại trường (có thể đang làm việc ở đơn vị khác)
    const ls = l.data ?? [], member = new Set(ls.map(x => x.user_id))
    setAccs((p.data ?? []).filter(x => member.has(x.id))); setRoles(((r.data as Role[]) ?? []).filter(x => !AUTHORITY.includes(x.key)))
    setLinks(ls); setTeachers(t.data ?? []); setStudents(s.data ?? []); setInvites((i.data as Invite[]) ?? []); setLoaded(true)
  }
  useEffect(() => { load() }, [orgId])   // eslint-disable-line react-hooks/exhaustive-deps

  const roleOf = (id: string) => roles.find(r => r.id === id)
  const isStudentRole = (id: string) => roleOf(id)?.key === 'student'
  const isTeacherRole = (id: string) => roleOf(id)?.portal === 'teacher'
  const stName = (s?: Student) => s ? [s.full_name, s.classes?.name].filter(Boolean).join(' · ') : ''
  const rolesOf = (id: string) => links.filter(l => l.user_id === id)
  const isStudentAcc = (id: string) => rolesOf(id).some(l => isStudentRole(l.role_id))

  const rows: Row[] = [
    ...invites.map((i): Row => ({ id: 'i:' + i.id, name: i.full_name || i.email, login: i.email, roles: [roleOf(i.role_id)?.name ?? '—'], state: 'wait', inv: i,
      link: teachers.find(t => t.id === i.teacher_id)?.full_name ?? stName(students.find(s => s.id === i.student_id)) })),
    // Nhân sự trước, học sinh / phụ huynh sau: trường đông học sinh vẫn thấy ngay người quản trị, giáo viên
    ...accs.map((a): Row => ({ id: a.id, name: a.full_name, login: a.login ?? a.email ?? '', roles: rolesOf(a.id).map(l => l.roles?.name ?? '—'), state: a.org_id && a.org_id !== orgId ? 'away' : 'on', acc: a,
      link: teachers.find(t => t.profile_id === a.id)?.full_name ?? stName(students.find(s => s.profile_id === a.id)) }))
      .sort((x, y) => low(x) - low(y)),
  ]
  function low(r: Row) { return rolesOf(r.id).every(l => ['student', 'parent'].includes(roleOf(l.role_id)?.key ?? '')) ? 1 : 0 }
  const cur = rows.find(r => r.id === open)
  const close = () => { setOpen(null); setEdit(null); setInvite(null); setMsg(null) }

  // ----- Sửa vai trò, hồ sơ liên kết
  const teacherOpts = (me?: string): [string, string][] => teachers.filter(t => !t.profile_id || t.profile_id === me).map(t => [t.id, t.full_name])
  const studentOpts = (me?: string) => students.filter(s => !s.profile_id || s.profile_id === me)
    .map(s => ({ value: s.id, label: s.full_name + (s.student_code ? ' · ' + s.student_code : ''), group: s.classes?.name ?? 'Chưa xếp lớp' }))
  const linkIdOf = (id: string) => (isStudentAcc(id) ? students.find(s => s.profile_id === id) : teachers.find(t => t.profile_id === id))?.id ?? ''
  async function saveEdit() {
    if (!edit || !orgId || busy) return
    if (!edit.roles.length) return setMsg(['Chọn ít nhất một vai trò. Muốn người này rời trường thì bấm thùng rác.', true])
    setBusy(true)
    const err = await (async () => {
      const had = rolesOf(edit.id).map(l => l.role_id), add = edit.roles.filter(x => !had.includes(x)), off = had.filter(x => !edit.roles.includes(x))
      // Thêm trước, gỡ sau: không lúc nào người này bị mất hết vai trò ở trường
      if (add.length) { const { error } = await supabase.from('memberships').insert(add.map(role_id => ({ user_id: edit.id, org_id: orgId, role_id }))); if (error) return error }
      if (off.length) { const { error } = await supabase.from('memberships').delete().eq('user_id', edit.id).eq('org_id', orgId).in('role_id', off); if (error) return error }
      const student = edit.roles.some(isStudentRole), was = linkIdOf(edit.id), wasTable = isStudentAcc(edit.id) ? 'students' : 'teachers', table = student ? 'students' : 'teachers'
      if (was === edit.link && wasTable === table) return null
      if (was) { const { error } = await supabase.from(wasTable).update({ profile_id: null }).eq('id', was); if (error) return error }
      if (edit.link) {
        const { error } = await supabase.from(table).update({ profile_id: edit.id }).eq('id', edit.link)
        if (error) { if (was) await supabase.from(wasTable).update({ profile_id: edit.id }).eq('id', was); return error }
      }
      return null
    })()
    setBusy(false); await load()
    if (err) return setMsg(['Không lưu được: ' + err.message, true])
    setEdit(null); setMsg(null)
  }
  async function leave(a: Acc) {
    if (!orgId || !confirm(`Gỡ ${a.full_name} khỏi trường? Người này mất mọi vai trò ở trường, hồ sơ giáo viên / học sinh vẫn giữ.`)) return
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
    const note = [`Đã tạo ${made.length} lời mời.`, applied && `${applied} tài khoản đã có sẵn nên được thêm vào trường ngay.`, sent && `Đã gửi ${sent} email đăng nhập.`].filter(Boolean).join(' ')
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

  const note = msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>
  const one = !!invite && parseLines(invite.emails).length <= 1
  const linkField = (student: boolean, value: string, set: (v: string) => void, me?: string) => <div className="field"><span>{student ? 'Hồ sơ học sinh' : 'Hồ sơ giáo viên'}</span>
    <MultiSelect single value={value ? [value] : []} onChange={v => set(v[0] ?? '')} options={student ? studentOpts(me) : teacherOpts(me)} placeholder="Không liên kết" ariaLabel={student ? 'Hồ sơ học sinh' : 'Hồ sơ giáo viên'} /></div>

  const pane = invite
    ? <SplitForm title="Mời người dùng" saveLabel={busy ? 'Đang gửi…' : 'Gửi lời mời'} onCancel={() => { setInvite(null); setMsg(null) }} onSave={sendInvite} err={msg?.[1] ? msg[0] : null}>
      <label className="field wide"><span>Email * (mỗi dòng một người, có thể kèm họ tên)</span>
        <textarea required autoFocus rows={one ? 2 : 5} value={invite.emails} onChange={e => setInvite({ ...invite, emails: e.target.value })} placeholder={'giaovien@truong.edu.vn\nhocsinh1@truong.edu.vn, Nguyễn Minh Anh'} /></label>
      {one && <label className="field"><span>Họ tên</span><input value={invite.full_name} onChange={e => setInvite({ ...invite, full_name: e.target.value })} /></label>}
      <label className="field"><span>Vai trò *</span><select required value={invite.role_id} onChange={e => setInvite({ ...invite, role_id: e.target.value, link_id: '' })}>
        {roles.map(r => <option key={r.id} value={r.id}>{r.name}{!r.is_system ? ' (tuỳ chỉnh)' : ''}</option>)}</select></label>
      {one && (isStudentRole(invite.role_id) || isTeacherRole(invite.role_id)) && linkField(isStudentRole(invite.role_id), invite.link_id, v => setInvite({ ...invite, link_id: v }))}
      <label className="field wide"><span>Gửi email</span><span><input type="checkbox" checked={invite.send} onChange={e => setInvite({ ...invite, send: e.target.checked })} /> Gửi liên kết đăng nhập ngay</span></label>
    </SplitForm>
    : edit && cur?.acc ? <SplitForm title={`Sửa ${cur.name}`} saveLabel={busy ? 'Đang lưu…' : undefined} onCancel={() => { setEdit(null); setMsg(null) }} onSave={saveEdit} err={msg?.[1] ? msg[0] : null}>
      <div className="field s2"><span>Vai trò *</span><MultiSelect value={edit.roles} onChange={v => setEdit({ ...edit, roles: v, link: v.some(isStudentRole) === edit.roles.some(isStudentRole) ? edit.link : '' })}
        options={roles.map(r => [r.id, r.name + (!r.is_system ? ' (tuỳ chỉnh)' : '')])} placeholder="Chọn vai trò" ariaLabel="Vai trò" /></div>
      {linkField(edit.roles.some(isStudentRole), edit.link, v => setEdit({ ...edit, link: v }), edit.id)}
    </SplitForm>
    : cur ? <SplitPane title={cur.name} extra={pillOf(cur.state)} onClose={close} actions={<ActionBar items={cur.inv
      ? [{ key: 're', label: cur.inv.sent_at ? 'Gửi lại' : 'Gửi email', kind: 'primary', disabled: busy, onClick: () => resend(cur.inv!) }, { key: 'no', label: 'Huỷ lời mời', icon: 'trash', kind: 'danger', onClick: () => cancel(cur.inv!) }]
      : [{ key: 'edit', label: 'Sửa', icon: 'pencil', onClick: () => { setMsg(null); setEdit({ id: cur.id, roles: rolesOf(cur.id).map(l => l.role_id), link: linkIdOf(cur.id) }) } },
        { key: 'del', label: 'Gỡ khỏi trường', icon: 'trash', kind: 'danger', onClick: () => leave(cur.acc!) }]} />}>
      {note}
      <SpInfo items={[[cur.acc?.login ? 'Tên đăng nhập' : 'Email', cur.login], ['Vai trò', cur.roles.join(', ')], ['Hồ sơ liên kết', cur.link],
        ...(cur.inv ? [['Gửi email lúc', cur.inv.sent_at ? fmt(cur.inv.sent_at) : 'Chưa gửi'], ['Mời lúc', fmt(cur.inv.created_at)], ...(cur.inv.note ? [['Ghi chú', cur.inv.note]] : [])] as [string, string][]
          : [['Quên mật khẩu', cur.acc?.login ? 'Trường đặt lại ở tab của người đó' : 'Tự đặt lại qua email'] as [string, string]])]} />
    </SplitPane> : null

  const cols: Col<Row>[] = [
    { key: 'name', label: 'Người dùng', fixed: true, w: '26%', text: r => r.name, cell: r => <b title={r.name}>{r.name}</b> },
    { key: 'login', label: 'Email / tên đăng nhập', w: '28%', text: r => r.login, cell: r => <span title={r.login}>{r.login || '—'}</span> },
    { key: 'role', label: 'Vai trò', w: '18%', text: r => r.roles.join(', '), values: r => r.roles, cell: r => r.roles.join(', ') || '—' },
    { key: 'link', label: 'Hồ sơ liên kết', w: '16%', text: r => r.link, cell: r => r.link || '—' },
    { key: 'st', label: 'Trạng thái', w: '12%', text: r => STATE[r.state][0], cell: r => pillOf(r.state) },
  ]
  return <>
    <HeadAction><button type="button" className="primary ttadd" disabled={!roles.length}
      onClick={() => { close(); setInvite({ emails: '', full_name: '', role_id: roles.find(r => r.key === 'teacher')?.id ?? roles[0]?.id ?? '', link_id: '', send: true }) }}>+ Mời người dùng</button></HeadAction>
    {!pane && note}
    <DataTable fit id="accounts-users" rows={rows} rowKey={r => r.id} cols={cols} noun="người dùng" onRow={r => { close(); setOpen(r.id) }}
      pane={pane} paneCols={['name', 'role', 'st']} selKey={invite ? null : open}
      left={<InfoTip bare left>Người được mời bấm liên kết trong thư, hoặc tự đăng ký đúng email đó, thì tự vào trường với vai trò và hồ sơ đã chọn. Người đang làm việc ở đơn vị khác cũng mời được. Không có email thì cấp tài khoản ở tab Học sinh, Giáo viên, Phụ huynh.</InfoTip>}
      empty={!loaded ? 'Đang tải…' : 'Chưa có người dùng nào.'} />
  </>
}
