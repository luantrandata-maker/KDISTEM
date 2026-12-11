-- 207: Vai trò Tổ trưởng chuyên môn (chốt 11/12/2026).
-- • Vai trò hệ thống mới của trường 'subject_lead' (tên theo Điều lệ trường, TT 32/2020 và 28/2020): xây dựng phân phối
--   chương trình cho cả trường rồi Gửi duyệt; Ban giám hiệu duyệt & ban hành (CV 5512/2020).
-- • Không duyệt được (ppct_org_can_approve giữ nguyên: chỉ Hiệu trưởng / QTV CNTT / quyền duyệt chương trình, và KDI).
--   Trường đặt "Không cần duyệt" (200) thì Tổ trưởng bấm Ban hành như người soạn khác.
-- • Quyền soạn gắn theo vai trò, không mở rộng quyền chức năng 'curriculum' (không sửa được chương trình, màn khác).
-- • Cổng Giáo viên; ma trận quyền mặc định chép từ vai trò Giáo viên. Một người giữ được cả hai vai trò.
-- Cần chạy sau 206.

insert into roles (key, name, is_system, portal, description)
select 'subject_lead', 'Tổ trưởng chuyên môn', true, 'teacher', 'Xây dựng phân phối chương trình, gửi Ban giám hiệu duyệt'
 where not exists (select 1 from roles where key = 'subject_lead' and org_id is null);

insert into role_permissions (role_id, module, can_view, can_detail, can_create, can_edit, can_delete)
select n.id, d.module, d.can_view, d.can_detail, d.can_create, d.can_edit, d.can_delete
  from role_permissions d
  join roles t on t.id = d.role_id and t.key = 'teacher' and t.org_id is null
 cross join roles n where n.key = 'subject_lead' and n.org_id is null
on conflict do nothing;

-- Vai trò gán được ở trường (051 + subject_lead)
create or replace function public.role_fits_org(p_role uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from roles r, organizations o
     where r.id = p_role and o.id = p_org
       and case
             when r.org_id is not null then r.org_id = o.id
             when r.key = 'platform_admin' then o.is_platform
             when r.key = 'judge' then true
             when o.type = 'school' then r.key in ('principal','it_admin','teacher','subject_lead','office_staff','student','parent')
             else r.key = o.type
           end)
$$;

-- Ai soạn được phân phối của trường: KDI, cán bộ có quyền soạn chương trình (176), hoặc Tổ trưởng chuyên môn của chính trường
create or replace function public.ppct_org_can(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or public.curriculum_can_write(p_org, 'edit')
      or coalesce(p_org = public.my_org_id() and public.has_role(array['subject_lead']), false)
$$;
revoke all on function public.ppct_org_can(uuid) from public, anon;
grant execute on function public.ppct_org_can(uuid) to authenticated;
