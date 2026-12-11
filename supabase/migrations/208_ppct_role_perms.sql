-- 208: Quyền Soạn / Duyệt phân phối chương trình chỉnh được theo vai trò (chốt 11/12/2026, sau 207).
-- • Ma trận quyền có thêm cột Duyệt (can_approve). Dòng "Phân phối chương trình" (module 'curriculum'):
--   Chỉnh sửa = soạn phân phối, Gửi duyệt; Duyệt = duyệt & ban hành.
-- • Mặc định: Hiệu trưởng, QTV CNTT toàn quyền (như trước); Tổ trưởng chuyên môn soạn, không duyệt; Giáo viên chỉ xem.
--   Trường đổi lại được ở Vai trò và phân quyền (org_role_permissions).
-- • Quyền soạn của Tổ trưởng không còn gắn cứng theo vai trò (207) mà đi theo ma trận.
-- Cần chạy sau 207.

alter table role_permissions add column if not exists can_approve boolean not null default false;
alter table org_role_permissions add column if not exists can_approve boolean not null default false;

-- Tổ trưởng chuyên môn: soạn phân phối (Xem, Chi tiết, Tạo mới, Chỉnh sửa), không duyệt
insert into role_permissions (role_id, module, can_view, can_detail, can_create, can_edit, can_delete, can_approve)
select id, 'curriculum', true, true, true, true, false, false from roles where key = 'subject_lead' and org_id is null
on conflict (role_id, module) do update set can_view = true, can_detail = true, can_create = true, can_edit = true, can_approve = false;

-- Quyền của người đang đăng nhập (019 + can_approve). Đổi kiểu trả về nên phải xoá rồi tạo lại.
drop function if exists public.my_permissions();
create function public.my_permissions()
returns table(module text, can_view boolean, can_detail boolean, can_create boolean, can_edit boolean, can_delete boolean, can_approve boolean)
language sql stable security definer set search_path = public as $$
  with mine as (
    select m.role_id from memberships m where m.user_id = auth.uid() and m.org_id = public.my_org_id()
  ), mods as (
    select d.role_id, d.module from role_permissions d join mine using (role_id)
    union
    select o.role_id, o.module from org_role_permissions o join mine using (role_id) where o.org_id = public.my_org_id()
  )
  select m.module,
    bool_or(coalesce(o.can_view,    d.can_view,    false)),
    bool_or(coalesce(o.can_detail,  d.can_detail,  false)),
    bool_or(coalesce(o.can_create,  d.can_create,  false)),
    bool_or(coalesce(o.can_edit,    d.can_edit,    false)),
    bool_or(coalesce(o.can_delete,  d.can_delete,  false)),
    bool_or(coalesce(o.can_approve, d.can_approve, false))
  from mods m
  left join org_role_permissions o on o.role_id = m.role_id and o.module = m.module and o.org_id = public.my_org_id()
  left join role_permissions d on d.role_id = m.role_id and d.module = m.module
  group by m.module
$$;
revoke all on function public.my_permissions() from public, anon;
grant execute on function public.my_permissions() to authenticated;

-- has_perm (024) + 'approve'
create or replace function public.has_perm(p_module text, p_action text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.org_has_module(public.my_org_id(), p_module) and (public.is_admin() or exists (
    select 1 from public.my_permissions() p
    where p.module = p_module and case p_action
      when 'view' then p.can_view when 'detail' then p.can_detail when 'create' then p.can_create
      when 'edit' then p.can_edit when 'delete' then p.can_delete when 'approve' then p.can_approve else false end))
$$;

-- user_has_perm (019) + 'approve'
create or replace function public.user_has_perm(p_user uuid, p_module text, p_action text, p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with mine as (select r.id as role_id, r.key, r.org_id from memberships m join roles r on r.id = m.role_id
                where m.user_id = p_user and m.org_id = p_org)
  select exists (select 1 from mine where org_id is null and key in ('principal','it_admin'))
      or exists (
        select 1 from mine m
        left join org_role_permissions o on o.role_id = m.role_id and o.module = p_module and o.org_id = p_org
        left join role_permissions d on d.role_id = m.role_id and d.module = p_module
        where case p_action
          when 'view' then coalesce(o.can_view, d.can_view, false)
          when 'edit' then coalesce(o.can_edit, d.can_edit, false)
          when 'create' then coalesce(o.can_create, d.can_create, false)
          when 'delete' then coalesce(o.can_delete, d.can_delete, false)
          when 'approve' then coalesce(o.can_approve, d.can_approve, false)
          else false end)
$$;

-- Ai soạn được phân phối của trường: về lại như 176 (KDI, hoặc quyền Chỉnh sửa "Phân phối chương trình").
-- ppct_org_can_approve (176) đã dùng has_perm('curriculum', 'approve'), nay có hiệu lực theo cột Duyệt.
create or replace function public.ppct_org_can(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or public.curriculum_can_write(p_org, 'edit')
$$;
