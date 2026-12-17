// Tài khoản đăng nhập bằng mã (migration 037 + hàm máy chủ school-accounts): gọi máy chủ và trang Kết quả để in phiếu, tải Excel. Danh sách ở Accounts.tsx.
import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { downloadXlsx } from '../lib/sheet'
import { useLeaveGuard } from '../lib/leaveGuard'
import { DataTable, type Col } from '../components/DataTable'
import { ActionBar } from '../components/ActionBar'
import { ElView } from '../components/ElView'

export type Kind = 'student' | 'teacher' | 'parent'
export type Result = { person_id: string; full_name: string | null; class_name: string | null; login: string | null; password?: string; status: string; message?: string }
export const NAME: Record<Kind, string> = { student: 'học sinh', teacher: 'giáo viên', parent: 'phụ huynh' }

const STATUS: Record<string, string> = {
  created: 'Đã tạo', created_no_login: 'Đã tạo (chưa ghi tên đăng nhập)', has_account: 'Đã có tài khoản', missing_code: 'Thiếu mã học sinh',
  login_taken: 'Tên đăng nhập đã có người dùng', no_consent: 'Chưa có đồng ý của cha mẹ (bắt buộc)', not_found: 'Không thuộc trường', error: 'Lỗi', reset: 'Đã đặt lại mật khẩu',
  missing_phone: 'Thiếu số điện thoại', same_phone: 'Cùng SĐT với phụ huynh khác trong danh sách, dùng chung tài khoản đó',
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

// Lỗi từ hàm máy chủ: đọc thông báo trong thân phản hồi
export async function callAccounts(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('school-accounts', { body })
  if (!error) return data
  let msg = error.message
  try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error } catch { /* giữ thông báo gốc */ }
  if (/Failed to send a request|not found/i.test(msg)) msg = 'Chưa kết nối được hàm tạo tài khoản trên máy chủ (cần đưa hàm school-accounts lên Supabase — xem README).'
  throw new Error(msg)
}

/** Kết quả tạo / đặt lại: nơi duy nhất thấy mật khẩu, chưa in hoặc tải mà rời trang thì hỏi */
export function Results({ rows: results, kind, school: schoolName, err: err0, onClose }: { rows: Result[]; kind: Kind; school: string; err: string; onClose: () => void }) {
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
