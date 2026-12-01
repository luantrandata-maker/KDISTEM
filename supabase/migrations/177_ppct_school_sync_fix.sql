-- 177: Sửa lỗi "DELETE requires a WHERE clause" (21000) khi lưu gói cho trường.
-- Supabase bật safeupdate cho vai trò API: lệnh delete không có where trong ppct_school_sync
-- (gọi từ trigger sau khi thêm / sửa / xoá school_packages) bị chặn, nên không lưu được gói.
create or replace function public.ppct_school_sync(p_org uuid default null)
returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; k int;
begin
  -- Khối trường đang dùng gói nào (bản gán còn hiệu lực)
  create temp table if not exists _ppct_want (org_id uuid, school_year text, grade int, package_id uuid, plan_id uuid) on commit drop;
  delete from _ppct_want where true;
  insert into _ppct_want
  select sp.org_id, sp.school_year, g, sp.package_id,
         (select p.id from ppct_plans p where p.package_id = sp.package_id and p.grade = g and p.school_year = sp.school_year
            and p.status = 'published' order by p.version desc limit 1)
    from school_packages sp cross join unnest(sp.grades) g
   where sp.ends_on is null and g between 1 and 12 and (p_org is null or sp.org_id = p_org);

  -- Khối đã đổi gói: chuyển sang bản chuẩn của gói mới (nếu gói mới đã có bản phát hành)
  update ppct_school_plans s set package_id = w.package_id, plan_id = w.plan_id,
         pending_plan_id = null, pending_mode = null, pending_deadline = null, pending_at = null, updated_at = now()
    from _ppct_want w
   where w.org_id = s.org_id and w.school_year = s.school_year and w.grade = s.grade
     and w.package_id <> s.package_id and w.plan_id is not null;
  get diagnostics k = row_count; n := n + k;

  -- Khối mới dùng gói: tạo bản theo bản chuẩn đã phát hành mới nhất
  insert into ppct_school_plans (org_id, school_year, grade, package_id, plan_id)
  select w.org_id, w.school_year, w.grade, w.package_id, w.plan_id from _ppct_want w
   where w.plan_id is not null
  on conflict (org_id, school_year, grade) do nothing;
  get diagnostics k = row_count; n := n + k;

  -- Khối trường không còn dùng gói: bỏ bản của trường
  delete from ppct_school_plans s
   where (p_org is null or s.org_id = p_org)
     and not exists (select 1 from _ppct_want w where w.org_id = s.org_id and w.school_year = s.school_year and w.grade = s.grade);
  return n;
end $$;
revoke all on function public.ppct_school_sync(uuid) from public, anon;
grant execute on function public.ppct_school_sync(uuid) to authenticated;
