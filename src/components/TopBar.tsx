// Đầu trang gọn: ô tìm chức năng (Ctrl K) và menu tài khoản (chế độ xem, đơn vị đang làm việc, xem với tư cách, đổi mật khẩu, đăng xuất)
import { useEffect, useMemo, useRef, useState } from 'react'
import { backToHome, enterOrg, enterSchool, switchOrg, type MyOrg } from '../lib/auth'
import { getPersona, patchPersona, type KdiPersona } from '../lib/persona'
import type { RoleKey } from '../lib/nav'
import { supabase, fetchAll } from '../lib/supabase'
import { norm } from '../lib/sheet'

type School = { org_id: string; name: string; parent_name: string | null; k?: string }
let allCache: School[] | null = null
// Xem như (10/12): thẻ KDI — vai trò quản trị, chức vụ soạn / duyệt học liệu
const KDI_CARDS: [KdiPersona, string, string][] = [['admin', 'Quản trị viên KDI', 'Toàn quyền, thiết lập'], ['soan', 'KDI · Chuyên viên học liệu', 'Soạn chủ đề, gửi duyệt'], ['duyet', 'KDI · Người duyệt học liệu', 'Duyệt học liệu, gói, gán gói']]
export type Cast = { teachers: { id: string; label: string }[]; students: { id: string; label: string }[]; teacher: string | null; student: string | null; onTeacher: (id: string) => void; onStudent: (id: string) => void }

// ================= Tìm chức năng trong menu =================
export function MenuSearch({ entries, onGo, beforeFocus }: { entries: { item: string; label: string; group: string }[]; onGo: (item: string) => void; beforeFocus?: () => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [sel, setSel] = useState(0)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); bf.current?.(); setTimeout(() => ref.current?.focus(), 60); setOpen(true) } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const bf = useRef(beforeFocus); bf.current = beforeFocus
  const hits = useMemo(() => {
    const n = norm(q)
    const seen = new Set<string>()
    return entries.filter(e => (!n || norm(e.label + ' ' + e.item + ' ' + e.group).includes(n)) && !seen.has(e.item) && seen.add(e.item)).slice(0, 12)
  }, [q, entries])
  const go = (i: string) => { onGo(i); setQ(''); setOpen(false); ref.current?.blur() }
  return (
    <div className="topsearch" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input ref={ref} value={q} placeholder="Tìm chức năng…" aria-label="Tìm chức năng" role="combobox" aria-expanded={open} aria-controls="topsearch-list"
        onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setSel(0); setOpen(true) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(hits.length - 1, s + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(0, s - 1)) }
          else if (e.key === 'Enter' && hits[sel]) go(hits[sel].item)
          else if (e.key === 'Escape') { setOpen(false); ref.current?.blur() }
        }} />
      <kbd>Ctrl K</kbd>
      {open && (
        <div className="toppanel topsearchlist" id="topsearch-list" role="listbox">
          {hits.map((h, i) => (
            <button type="button" role="option" aria-selected={i === sel} key={h.item} className={i === sel ? 'on' : ''}
              onMouseEnter={() => setSel(i)} onMouseDown={e => e.preventDefault()} onClick={() => go(h.item)}>
              <span>{h.label}</span><small>{h.group}</small>
            </button>
          ))}
          {hits.length === 0 && <p className="sub" style={{ margin: 8 }}>Không có chức năng phù hợp.</p>}
        </div>
      )}
    </div>
  )
}

// ================= Menu tài khoản =================
type View = { key: string; label: string }
export function UserMenu({ name, email, roleLabel, orgs, views, view, onView, acting, home, cast, extra, onPassword, onSignOut }: {
  extra?: React.ReactNode   // mục thêm ở đầu menu (màn hẹp: cỡ chữ)
  name: string; email: string; roleLabel: string; orgs: MyOrg[]
  home?: string | null   // đơn vị KDI: có thì hiện "Xem với vai trò" (Quản trị KDI · Sở · Trường) thay chế độ xem cũ
  views: View[]; view: string; onView: (k: string) => void
  acting?: { label: string; value: string; options: { id: string; label: string }[]; onChange: (id: string) => void } | null
  cast?: Cast | null   // giáo viên / học sinh của trường đang xem, cho thẻ Xem như
  onPassword: () => void; onSignOut: () => void
}) {
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', out); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  const active = orgs.find(o => o.active)
  const schools = orgs.filter(o => o.type === 'school'), others = orgs.filter(o => o.type !== 'school')
  const pick = async (o: MyOrg) => { if (!o.active) setErr((await switchOrg(o.org_id)) ?? '') }
  // Quản trị KDI: chọn được tất cả trường trong hệ thống (người khác nhận danh sách rỗng)
  // Lúc tải trang chỉ hỏi số trường; danh sách đầy đủ chỉ tải khi mở menu (một lần mỗi phiên)
  const [total, setTotal] = useState(allCache?.length ?? 0)
  const [all, setAll] = useState<School[]>(allCache ?? [])
  useEffect(() => {
    if (allCache) return
    supabase.rpc('platform_school_list', {}, { head: true, count: 'exact' }).then(({ count, error }) => error ? loadAll() : setTotal(count ?? 0))
  }, [])
  useEffect(() => { if (open && total && !allCache) loadAll() }, [open, total])
  function loadAll() {
    fetchAll<School>(() => supabase.rpc('platform_school_list')).then(({ data }) => {
      if (!data) return
      allCache = data.map(x => ({ ...x, k: norm(`${x.name} ${x.parent_name ?? ''}`) })); setAll(allCache); setTotal(allCache.length)
    })
  }
  // Tìm theo tên / Sở (không dấu), chọn một trường rồi bấm Xác nhận mới vào
  const [sq, setSq] = useState('')
  const [chosen, setChosen] = useState('')
  const [going, setGoing] = useState(false)
  const [picking, setPicking] = useState(false)   // ô chọn trường thu gọn, bấm "Đổi" mới mở
  useEffect(() => { if (!open) { setPicking(false); setSq(''); setChosen('') } }, [open])
  // Quản trị KDI: Xem như (193, làm lại 10/12). Chế độ theo đơn vị đang làm việc: KDI / Sở, Phòng / Trường
  const atType = active?.type ?? ''
  const curMode: 'kdi' | 'so' | 'truong' = !home || active?.org_id === home ? 'kdi' : atType === 'school' ? 'truong' : ['department', 'district', 'province'].includes(atType) ? 'so' : 'kdi'
  const persona = getPersona()
  // Trường đang test: trường đang làm việc, nếu không thì trường chọn lần trước
  const testOrg = curMode === 'truong' ? active?.org_id ?? '' : persona.org ?? ''
  const testName = curMode === 'truong' ? active?.name ?? '' : persona.orgName ?? ''
  // Cấp trên của trường (Phòng, Sở) và tên ban giám hiệu, để hiện trên thẻ
  const [ups, setUps] = useState<{ id: string; name: string }[]>([])
  const [bgh, setBgh] = useState('')
  useEffect(() => {
    if (!home || !open || !testOrg) return
    let off = false
    ;(async () => {
      const out: { id: string; name: string }[] = []
      let pid = (await supabase.from('organizations').select('parent_id').eq('id', testOrg).maybeSingle()).data?.parent_id as string | null
      for (let i = 0; pid && i < 3; i++) {
        const { data } = await supabase.from('organizations').select('id, name, type, parent_id').eq('id', pid).maybeSingle()
        if (!data) break
        if (['district', 'department'].includes(data.type)) out.push({ id: data.id, name: data.name })
        pid = data.parent_id
      }
      const { data: m } = await supabase.from('memberships').select('profiles!memberships_user_id_fkey(full_name), roles!inner(key)').eq('org_id', testOrg).eq('roles.key', 'principal')
      const names = ((m ?? []) as unknown as { profiles: { full_name: string } | null }[]).map(x => x.profiles?.full_name).filter((x): x is string => !!x && x !== name)
      if (!off) { setUps(out); setBgh(names.join(', ')) }
    })()
    return () => { off = true }
  }, [home, open, testOrg])   // eslint-disable-line react-hooks/exhaustive-deps
  const goKdiAs = async (k: KdiPersona) => {
    patchPersona({ kdi: k })
    if (home && active?.org_id !== home) { setGoing(true); const e = await backToHome(home); if (e) { setErr(e); setGoing(false) } }
    else window.location.reload()
  }
  const goSchool = async (id: string, nm: string, portal: RoleKey, ttcm = false) => {
    const school = ttcm ? 'ttcm' as const : undefined
    if (id !== persona.org) patchPersona({ org: id, orgName: nm, teacher: undefined, student: undefined, school })
    else patchPersona({ orgName: nm, school })
    // Đang ở cổng Giáo viên mà đổi giữa Giáo viên ⇄ Tổ trưởng: tải lại để màn đọc lại vai trò xem như
    if (id === active?.org_id && portal === view && (persona.school === 'ttcm') !== ttcm) { setPicking(false); window.location.reload(); return }
    setPicking(false)
    await goOrg(id, portal)
  }
  const goOrg = async (id: string, portal: RoleKey) => {
    if (id === active?.org_id) { onView(portal); setOpen(false); return }
    setGoing(true); setErr('')
    const e = await enterOrg(id, portal)
    if (e) { setErr(e); setGoing(false) }
  }
  const roleAt = useMemo(() => new Map(schools.map(o => [o.org_id, o.roles.join(', ')])), [schools])
  const list: School[] = all.length ? all : schools.map(o => ({ org_id: o.org_id, name: o.name, parent_name: null, k: norm(o.name) }))
  const hits = useMemo(() => {
    const q = norm(sq.trim())
    return q ? list.filter(x => x.k!.includes(q)) : list
  }, [list, sq]) // eslint-disable-line react-hooks/exhaustive-deps
  const SHOWN = 50
  const pickSchool = async (id: string) => {
    if (!id || id === active?.org_id) return
    setGoing(true); setErr('')
    const e = roleAt.has(id) ? await switchOrg(id) : await enterSchool(id)
    if (e) { setErr(e); setGoing(false) }
  }
  // Vai trò đang xem: theo cổng đang mở; tài khoản KDI mở cổng khác (Sở, trường, giáo viên…) là đang Xem như
  // 22/12: Xem như Tổ trưởng chuyên môn ghi đúng vai trò (cổng Giáo viên)
  const viewLabel = view === 'platform' ? 'Quản trị KDI' : view === 'teacher' && persona.school === 'ttcm' ? 'Tổ trưởng chuyên môn' : views.find(v => v.key === view)?.label ?? roleLabel
  const asView = !!home && view !== 'platform'
  const initial = (name || email).trim().split(/\s+/).pop()?.charAt(0).toUpperCase() ?? '?'
  const Icon = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  const USER = 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10'
  const ORG = 'M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6'

  return (
    <div className="usermenu" ref={box}>
      <button type="button" className={'userbtn' + (asView ? ' asview' : '')} aria-label={`Tài khoản: ${name || email}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu">
        {/* Vai trò đang xem (chốt 11/12): dòng trên vai trò, dòng dưới tên · đơn vị; KDI đang Xem như thì khung vàng */}
        <span className="who"><b>{asView && <span className="asx">Xem như · </span>}{viewLabel}</b><small>{asView ? active?.name ?? '' : [name || email, active?.name].filter(Boolean).join(' · ')}</small></span>
        <span className="avatar">{initial}</span>
      </button>
      {/* Gọn như tài khoản Google: chỉ vòng chữ cái đầu, rê chuột mới hiện tên, vai trò, email */}
      {!open && <span className="usertip" role="tooltip"><b>{name || email}</b><span>{roleLabel}</span>{email && email !== name && <span>{email}</span>}</span>}
      {open && (
        <div className="toppanel userpanel" role="menu">
          <div className="userhead">
            <b>{name || email}</b>
            <small>{roleLabel}{active ? ` · ${active.name}` : ''}</small>
            <small>{email}</small>
          </div>
          {extra}
          {home && <div className="usersec">
            {/* Xem như (chốt 10/12/2026): KDI ở trên; chọn trường đang test rồi bấm một thẻ là chuyển ngay */}
            <small className="ushead">KDI</small>
            <div className="persona">
              {KDI_CARDS.map(([k, l, d], i) => {
                const on = curMode === 'kdi' && (persona.kdi ?? 'admin') === k
                return <button type="button" key={k} className={'pcard kdi' + (on ? ' on' : '')} disabled={going} aria-pressed={on} onClick={() => goKdiAs(k)}>
                  <span className="pnum">{i + 1}</span><span className="ptxt"><b>{l}</b><small>{d}</small></span>{on && <em>đang xem</em>}</button>
              })}
            </div>
            <small className="ushead">Trường đang test</small>
            <div className="ptest">
              <span>{testName || 'Chưa chọn trường'}</span>
              <button type="button" className="linkbtn" onClick={() => setPicking(!picking)}>{picking ? 'Đóng' : testOrg ? 'Đổi' : 'Chọn'}</button>
            </div>
            {(picking || !testOrg) && <div className="schoolpick">
              <input type="search" placeholder="Gõ tên trường…" aria-label="Tìm trường" value={sq} autoFocus
                onChange={e => setSq(e.target.value)} />
              <div className="schoolpicklist" role="listbox" aria-label="Chọn trường">
                {total > 0 && !all.length ? <small className="sub">Đang tải danh sách trường…</small>
                  : !hits.length ? <small className="sub">Không có trường nào khớp “{sq}”.</small>
                  : hits.slice(0, SHOWN).map(o => {
                    const cur = o.org_id === testOrg
                    return <div key={o.org_id} className={'spick' + (cur ? ' on cur' : '')}>
                      <button type="button" role="option" aria-selected={cur} disabled={going} onClick={() => goSchool(o.org_id, o.name, 'school_admin')}>
                        <span>{o.name}{cur && <em> · đang test</em>}<br /><small>{o.parent_name}</small></span></button>
                    </div>
                  })}
              </div>
            </div>}
            {testOrg && !picking && <div className="persona">
              {(() => {
                const at = curMode === 'truong' && active?.org_id === testOrg
                const card = (n: number, cls: string, title: string, sub: string, on: boolean, go: () => void, pickList?: { id: string; label: string }[], pickVal?: string | null, onPick?: (id: string) => void) =>
                  <div key={title} className={'pcard ' + cls + (on ? ' on' : '')}>
                    <button type="button" className="pmain" disabled={going} aria-pressed={on} onClick={go}>
                      <span className="pnum">{n}</span><span className="ptxt"><b>{title}</b><small>{sub}</small></span>{on && !(pickList && pickList.length > 1) && <em>đang xem</em>}</button>
                    {pickList && pickList.length > 1 && <select aria-label={`Đổi ${title.toLowerCase()}`} value="" disabled={going}
                      onChange={e => { onPick?.(e.target.value); if (!on) go() }}>
                      <option value="" disabled>Đổi người</option>
                      {pickList.map(p => <option key={p.id} value={p.id}>{p.id === pickVal ? '✓ ' : ''}{p.label}</option>)}</select>}
                  </div>
                const tName = cast?.teachers.find(t => t.id === cast.teacher)?.label ?? cast?.teachers[0]?.label
                const sName = cast?.students.find(t => t.id === cast.student)?.label ?? cast?.students[0]?.label
                return <>
                  {card(4, 'bgh', 'Ban giám hiệu', bgh || 'Quyền hiệu trưởng của trường', at && view === 'school_admin', () => goSchool(testOrg, testName, 'school_admin'))}
                  {card(5, 'tt', 'Tổ trưởng chuyên môn', 'Soạn phân phối, gửi duyệt', at && view === 'teacher' && persona.school === 'ttcm', () => goSchool(testOrg, testName, 'teacher', true))}
                  {card(6, 'gv', 'Giáo viên', at && tName ? tName : 'Chọn người sau khi vào trường', at && view === 'teacher' && persona.school !== 'ttcm', () => goSchool(testOrg, testName, 'teacher'),
                    at ? cast?.teachers : undefined, cast?.teacher, cast?.onTeacher)}
                  {card(7, 'hs', 'Học sinh', at && sName ? sName : 'Chọn người sau khi vào trường', at && view === 'student', () => goSchool(testOrg, testName, 'student'),
                    at ? cast?.students : undefined, cast?.student, cast?.onStudent)}
                  {ups.map((u, i) => card(8 + i, 'so', u.name, 'Cấp trên của trường', curMode === 'so' && active?.org_id === u.id, () => goOrg(u.id, 'department')))}
                </>
              })()}
            </div>}
            {err && <p className="msg" style={{ padding: '0 10px' }}>{err}</p>}
          </div>}
          {!home && views.length > 1 && <div className="usersec">
            <small className="ushead">Chế độ xem</small>
            {/* Gọn: các chế độ xem nằm trên một hàng */}
            <div className="userviews" role="radiogroup" aria-label="Chế độ xem">
              {views.map(v => (
                <button type="button" role="menuitemradio" aria-checked={v.key === view} key={v.key} className={v.key === view ? 'on' : ''}
                  onClick={() => { onView(v.key); setOpen(false) }}>{v.label}</button>
              ))}
            </div>
          </div>}
          {!home && (orgs.length > 1 || total > 0) && <div className="usersec">
            <small className="ushead">Đang làm việc tại</small>
            {/* Gọn: chỉ hiện nơi đang làm việc; bấm "Đổi" mới mở danh sách đơn vị và ô tìm trường */}
            <div className="usercur"><Icon d={ORG} /><span><b>{active?.name ?? '—'}</b><br /><small>{active?.roles.join(', ')}</small></span>
              <button type="button" className={'userswap' + (picking ? ' on' : '')} aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Đóng' : 'Đổi'}</button></div>
            {picking && others.filter(o => !o.active).map(o => (
              <button type="button" role="menuitemradio" aria-checked={o.active} key={o.org_id} className={o.active ? 'on' : ''}
                onClick={() => pick(o)}>
                <Icon d={ORG} /><span>{o.name}<br /><small>{o.roles.join(', ')}</small></span></button>
            ))}
            {/* Ô chọn trường giống ô chọn trong form: gõ để tìm, bấm chọn một trường, Xác nhận để vào */}
            {picking && (schools.length > 0 || total > 0) && <>
              {others.length > 0 && <small className="ushead">Trường{total ? ` (${total.toLocaleString('vi-VN')})` : ''}</small>}
              <div className="schoolpick">
                {list.length > 8 && <input type="search" placeholder="Gõ tên trường hoặc Sở…" aria-label="Tìm trường" value={sq} autoFocus
                  onChange={e => { setSq(e.target.value); setChosen('') }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (chosen) pickSchool(chosen); else if (hits[0]) setChosen(hits[0].org_id) } }} />}
                <div className="schoolpicklist" role="listbox" aria-label="Chọn trường">
                  {total > 0 && !all.length ? <small className="sub">Đang tải danh sách trường…</small>
                    : !hits.length ? <small className="sub">Không có trường nào khớp “{sq}”.</small>
                    : hits.slice(0, SHOWN).map(o => {
                      const cur = o.org_id === active?.org_id, on = o.org_id === chosen
                      // Bấm chọn một trường: nút "Vào" hiện ngay trên dòng đó (thay nút Xác nhận to ở cuối)
                      return <div key={o.org_id} className={'spick' + (on ? ' on' : '') + (cur ? ' cur' : '')}>
                        <button type="button" role="option" aria-selected={on} onClick={() => setChosen(o.org_id)} onDoubleClick={() => pickSchool(o.org_id)}>
                          <span>{o.name}{cur && <em> · đang ở đây</em>}<br /><small>{[o.parent_name, roleAt.get(o.org_id)].filter(Boolean).join(' · ')}</small></span></button>
                        {on && !cur && <button type="button" className="primary spgo" disabled={going} onClick={() => pickSchool(o.org_id)}
                          title={roleAt.has(o.org_id) ? undefined : 'Trường chưa có vai trò: hệ thống gán Hiệu trưởng cho tài khoản này và ghi nhật ký'}>{going ? '…' : 'Vào'}</button>}
                      </div>
                    })}
                  {hits.length > SHOWN && <small className="sub">Còn {hits.length - SHOWN} trường, gõ thêm để thu hẹp.</small>}
                </div>
              </div>
            </>}
            {err && <p className="msg" style={{ padding: '0 10px' }}>{err}</p>}
          </div>}
          {acting && acting.options.length > 0 && <div className="usersec">
            <small className="ushead">{acting.label}</small>
            <select value={acting.value} onChange={e => acting.onChange(e.target.value)} aria-label={acting.label}>
              {acting.options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>}
          <div className="usersec userfoot">
            <button type="button" role="menuitem" onClick={() => { setOpen(false); onPassword() }}><Icon d="M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4" />Đổi mật khẩu</button>
            <button type="button" role="menuitem" onClick={onSignOut}><Icon d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3" />Đăng xuất</button>
          </div>
        </div>
      )}
    </div>
  )
}
