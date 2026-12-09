-- 201: Học liệu chủ đề chỉ mở cho đơn vị đang dùng (chốt 09/12/2026, sau 200).
-- Trước đây mọi tài khoản đọc được nội dung 6 phần của mọi chủ đề (program_topic_items, program_topic_versions) và bài giảng KDI gắn chủ đề.
-- Nay: KDI đọc hết; trường (cán bộ, giáo viên, học sinh) chỉ chủ đề trong nội dung gói của trường (đúng khối, trừ phần bỏ), còn hiệu lực
-- từ năm học hiện tại, đã kích hoạt, hoặc trong phân phối đã ban hành; Sở / Phòng chỉ chủ đề các trường thuộc mình đang dùng; đơn vị khác không đọc được.
-- Thông tin gói, tên chủ đề, số tiết (program_topics, program_packages…) vẫn đọc được để giới thiệu và so sánh gói.
-- Cần chạy sau 200.

-- Chủ đề tài khoản này được xem học liệu (không gồm KDI: KDI xem hết)
create or replace function public.my_topic_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with orgs as materialized (select public.my_org_tree() as id),
  sps as materialized (
    select sp.* from school_packages sp
     where sp.org_id in (select id from orgs) and sp.stop_reason is null and sp.content_id is not null
       and coalesce(sp.to_year, sp.school_year) >= public.school_year_of(current_date)
       and (sp.activated_on is null or sp.activated_on <= current_date) and (sp.ends_on is null or sp.ends_on >= current_date))
  select tid::uuid from sps
    join package_contents c on c.id = sps.content_id
    cross join lateral jsonb_array_elements(c.items) i
    cross join lateral jsonb_array_elements_text(i->'topics') tid
   where (i->>'grade')::int = any(sps.grades)
     and (sps.full_package or not exists (select 1 from school_package_skips s where s.school_package_id = sps.id
            and ((s.track_code = i->>'track_code' and s.grade = (i->>'grade')::int and s.slot = (i->>'slot')::int) or s.topic_id = tid::uuid)))
  union
  -- Phân phối đã ban hành (trường vừa đổi gói mà phân phối chưa sửa vẫn dạy được)
  select (i->>'topic_id')::uuid from ppct_org_plans pl
    join ppct_org_versions v on v.plan_id = pl.id and v.version = pl.live_version
    cross join lateral jsonb_array_elements(v.items) i
   where pl.org_id in (select id from orgs) and pl.school_year >= public.school_year_of(current_date) and i ? 'topic_id'
$$;
revoke all on function public.my_topic_ids() from public, anon;
grant execute on function public.my_topic_ids() to authenticated;

create or replace function public.topic_content_allowed(p_topic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or p_topic in (select public.my_topic_ids())
$$;
revoke all on function public.topic_content_allowed(uuid) from public, anon;
grant execute on function public.topic_content_allowed(uuid) to authenticated;

drop policy if exists program_topic_items_read on program_topic_items;
create policy program_topic_items_read on program_topic_items for select to authenticated
  using ((select public.is_platform_admin()) or topic_id in (select public.my_topic_ids()));
drop policy if exists program_topic_versions_read on program_topic_versions;
create policy program_topic_versions_read on program_topic_versions for select to authenticated
  using ((select public.is_platform_admin()) or topic_id in (select public.my_topic_ids()));

-- Bài giảng KDI gắn chủ đề (191): như học liệu chủ đề; mục của chính đơn vị không đổi
drop policy if exists library_items_read on library_items;
create policy library_items_read on library_items for select to authenticated using (
  (select public.is_staff()) and (
    owner_org_id in (select public.my_org_tree())
    or (status = 'published' and (topic_id is null or (select public.is_platform_admin()) or topic_id in (select public.my_topic_ids())) and (
          scope = 'public'
          or (scope = 'children' and owner_org_id in (select public.my_ancestor_orgs()))
          or (scope = 'selected' and exists (select 1 from library_targets t
                where t.item_id = library_items.id and t.org_id in (select public.my_scope_orgs())))))));

-- Tệp học liệu: cùng quy tắc (trước chỉ chặn trường, Sở và đơn vị khác tải được mọi tệp)
create or replace function public.topic_file_allowed(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
      or exists (select 1 from program_topic_items x where x.file_path = p_name and x.topic_id in (select public.my_topic_ids()))
$$;
revoke all on function public.topic_file_allowed(text) from public, anon;
grant execute on function public.topic_file_allowed(text) to authenticated;

notify pgrst, 'reload schema';
