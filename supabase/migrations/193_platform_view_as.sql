-- 193. Quản trị KDI xem như Sở / Phòng / Trường để demo (chốt 07/12/2026)
--  • platform_home(): đơn vị KDI của quản trị nền tảng (null nếu không phải quản trị KDI), để nút "Về Quản trị KDI".
--  • platform_org_list(): Sở, Phòng trong hệ thống cho ô chọn "Sở" ở menu tài khoản (người khác nhận danh sách rỗng).
--  • platform_enter_org(đơn vị): như platform_enter_school (122) nhưng nhận cả Sở / Phòng / Tỉnh:
--    gán vai trò của cấp đó cho tài khoản KDI (một lần, ghi nhật ký qua audit_memberships) rồi chuyển sang làm việc tại đó.
--    Quyền, menu, dữ liệu tính theo đơn vị đang làm việc nên thấy đúng như tài khoản Sở / trường thật.
-- Cần chạy sau 122.

create or replace function public.platform_home() returns uuid
language sql stable security definer set search_path = public as $$
  select o.id from memberships m
    join roles r on r.id = m.role_id
    join organizations o on o.id = m.org_id
   where m.user_id = auth.uid() and r.key = 'platform_admin' and r.org_id is null and o.is_platform
     and public.platform_staff_anywhere()
   limit 1
$$;

create or replace function public.platform_org_list()
returns table(org_id uuid, name text, type text, parent_name text, schools int, member boolean)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.type, par.name,
         (with recursive t as (select o.id as id union all select c.id from organizations c join t on c.parent_id = t.id)
          select count(*) from organizations s join t on t.id = s.id where s.type = 'school')::int,
         exists (select 1 from memberships m where m.user_id = auth.uid() and m.org_id = o.id)
    from organizations o
    left join organizations par on par.id = o.parent_id
   where public.platform_staff_anywhere() and o.type in ('department', 'district') and not o.is_platform
   order by (o.type = 'district'), o.name
$$;

create or replace function public.platform_enter_org(p_org uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_type text;
begin
  if not public.platform_staff_anywhere() then
    raise exception 'Chỉ quản trị KDI xem như đơn vị khác được' using errcode = '42501';
  end if;
  select type into v_type from organizations where id = p_org and not is_platform;
  if v_type = 'school' then return public.platform_enter_school(p_org); end if;
  if v_type is null or v_type not in ('department', 'district', 'province') then
    raise exception 'Chỉ chọn được Sở, Phòng hoặc trường' using errcode = '22023';
  end if;
  if not exists (select 1 from memberships where user_id = auth.uid() and org_id = p_org) then
    insert into memberships (user_id, org_id, role_id, created_by)
      select auth.uid(), p_org, r.id, auth.uid() from roles r where r.key = v_type and r.org_id is null
    on conflict do nothing;
  end if;
  update profiles set org_id = p_org where id = auth.uid();
  return p_org;
end $$;

revoke all on function public.platform_home(), public.platform_org_list(), public.platform_enter_org(uuid) from public, anon;
grant execute on function public.platform_home(), public.platform_org_list(), public.platform_enter_org(uuid) to authenticated;

notify pgrst, 'reload schema';
