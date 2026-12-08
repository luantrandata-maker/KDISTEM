-- 197: Chốt nội dung gói của trường khi gán + lịch sử sửa gói (chốt 08/12/2026). Gói không có phiên bản.
-- • Gán gói cho trường thì lưu luôn danh sách học phần, chủ đề của các khối được gán (school_packages.content_id). Phân phối, Học liệu
--   của trường đọc theo nội dung này, nên KDI sửa gói hay thêm chủ đề ở Khung chương trình không làm đổi trường đã gán.
--   Chủ đề ngừng dùng vẫn ẩn ngay. Phần trường không áp dụng (school_package_skips) vẫn trừ trên nội dung này.
-- • Thêm khối: lấy nội dung gói lúc thêm. Đổi gói: lấy nội dung gói mới. Nâng cấp một phần khối: khối còn lại giữ nội dung cũ. Gia hạn: giữ nguyên.
-- • school_package_refresh: KDI cập nhật trường theo gói mới nhất.
-- • program_package_history: mỗi lần nội dung gói đổi ghi một dòng (chỉ KDI xem), dùng lại được.
-- • package_contents: kho nội dung dùng chung, mỗi nội dung khác nhau lưu một lần, không sửa.
-- Cần chạy sau 196.

create table if not exists package_contents (
  id uuid primary key default gen_random_uuid(),
  hash text not null unique,
  items jsonb not null,   -- [{track_code, grade, slot, module_id, topics: [uuid]}]
  created_at timestamptz not null default now()
);
comment on table package_contents is 'Nội dung gói đã chốt (học phần, chủ đề theo khối), dùng cho gói của trường và lịch sử sửa gói (197)';
alter table package_contents enable row level security;
drop policy if exists package_contents_read on package_contents;

alter table school_packages add column if not exists content_id uuid references package_contents(id) on delete restrict;
comment on column school_packages.content_id is 'Nội dung gói chốt lúc gán cho trường (197)';
create index if not exists school_packages_content on school_packages (content_id);

create table if not exists program_package_history (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references program_packages(id) on delete cascade,
  content_id uuid not null references package_contents(id) on delete restrict,
  source text not null check (source in ('first', 'edit', 'frame')),   -- nội dung ban đầu · KDI sửa gói · Khung chương trình đổi
  at timestamptz not null default clock_timestamp(),
  by_id uuid references profiles(id) on delete set null,
  by_name text not null default ''
);
create index if not exists program_package_history_package on program_package_history (package_id, at desc);
comment on table program_package_history is 'Lịch sử nội dung gói STEM, chỉ KDI xem (197)';
alter table program_package_history enable row level security;
drop policy if exists program_package_history_read on program_package_history;
create policy program_package_history_read on program_package_history for select to authenticated using (public.is_platform_admin());
revoke all on package_contents, program_package_history from anon, authenticated;
grant select on package_contents, program_package_history to authenticated;

-- Trường, Sở / Phòng đọc nội dung của các bản gán mình xem được; KDI đọc hết
create policy package_contents_read on package_contents for select to authenticated
  using (public.is_platform_admin() or exists (select 1 from school_packages sp where sp.content_id = package_contents.id));

-- ===== 1. Nội dung gói hiện tại (theo khối; p_grades trống = mọi khối) =====
create or replace function public.package_items_now(p_package uuid, p_grades int[] default null) returns jsonb
language sql stable security definer set search_path = public as $$
  with x as materialized (select * from public.package_topic_list(p_package))
  select coalesce(jsonb_agg(jsonb_build_object('track_code', i.track_code, 'grade', i.grade, 'slot', i.slot, 'module_id', i.module_id,
           'topics', coalesce((select jsonb_agg(x.topic_id order by x.topic_id) from x where x.track_code = i.track_code and x.grade = i.grade and x.slot = i.slot), '[]'::jsonb))
           order by i.track_code, i.grade, i.slot), '[]'::jsonb)
    from program_package_items i where i.package_id = p_package and (p_grades is null or i.grade = any(p_grades))
$$;
revoke all on function public.package_items_now(uuid, int[]) from public, anon, authenticated;

create or replace function public.package_content_put(p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; h text := md5(p_items::text);
begin
  insert into package_contents (hash, items) values (h, p_items) on conflict (hash) do nothing;
  select id into v from package_contents where hash = h;
  return v;
end $$;
revoke all on function public.package_content_put(jsonb) from public, anon, authenticated;

-- Nội dung của trường: khối trong p_keep lấy từ nội dung cũ p_old, khối còn lại lấy theo gói hiện tại
create or replace function public.school_content_build(p_package uuid, p_grades int[], p_old uuid, p_keep int[]) returns uuid
language sql volatile security definer set search_path = public as $$
  select public.package_content_put(coalesce((
    select jsonb_agg(i order by i->>'track_code', (i->>'grade')::int, (i->>'slot')::int) from (
      select i from package_contents c cross join lateral jsonb_array_elements(c.items) i
       where c.id = p_old and (i->>'grade')::int = any(p_grades) and (i->>'grade')::int = any(p_keep)
      union all
      select i from jsonb_array_elements(public.package_items_now(p_package, p_grades)) i
       where p_old is null or (i->>'grade')::int <> all(coalesce(p_keep, '{}'))
    ) s), '[]'::jsonb))
$$;
revoke all on function public.school_content_build(uuid, int[], uuid, int[]) from public, anon, authenticated;

-- ===== 2. Chốt khi gán / đổi gói / đổi khối =====
create or replace function public.school_package_content() returns trigger
language plpgsql security definer set search_path = public as $$
declare o school_packages;
begin
  if tg_op = 'INSERT' then
    if new.prev_id is not null then select * into o from school_packages where id = new.prev_id; end if;
    if o.package_id = new.package_id and o.content_id is not null then
      new.content_id := public.school_content_build(new.package_id, new.grades, o.content_id, o.grades);   -- nâng cấp một phần khối: khối còn lại
    else
      new.content_id := public.school_content_build(new.package_id, new.grades, null, null);
    end if;
  elsif new.package_id <> old.package_id then
    new.content_id := public.school_content_build(new.package_id, new.grades, null, null);
  elsif new.grades <> old.grades then
    new.content_id := public.school_content_build(new.package_id, new.grades, old.content_id, old.grades);
  end if;
  return new;
end $$;
-- Tên bắt đầu bằng zz: chạy sau school_packages_touch (chuẩn hoá khối)
drop trigger if exists zz_school_packages_content on school_packages;
create trigger zz_school_packages_content before insert or update of package_id, grades on school_packages for each row execute function public.school_package_content();

-- KDI cập nhật một bản gán theo gói mới nhất
create or replace function public.school_package_refresh(p_sp uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare s school_packages; v uuid;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI cập nhật gói của trường' using errcode = '42501'; end if;
  select * into s from school_packages where id = p_sp for update;
  if s.id is null then raise exception 'Không tìm thấy bản gán gói' using errcode = 'P0002'; end if;
  v := public.school_content_build(s.package_id, s.grades, null, null);
  if v = s.content_id then return false; end if;
  update school_packages set content_id = v where id = p_sp;
  perform public.school_package_log_add(s.org_id, s.id, 'scope', 'Cập nhật nội dung ' || coalesce((select name from program_packages where id = s.package_id), 'gói'));
  return true;
end $$;
revoke all on function public.school_package_refresh(uuid) from public, anon;
grant execute on function public.school_package_refresh(uuid) to authenticated;

-- ===== 3. Đọc theo nội dung của trường =====
create or replace function public.school_package_topic_list(p_org uuid, p_year text)
returns table (school_package_id uuid, package_id uuid, package_code text, track_code text, grade int, slot int, module_id uuid, module_name text,
               topic_id uuid, topic_seq int, topic_title text, periods int)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.package_id, p.code, x.track_code, x.grade, x.slot, x.module_id, m.name, t.id, t.seq, t.title, t.periods
    from school_packages sp
    join program_packages p on p.id = sp.package_id
    join package_contents c on c.id = sp.content_id
    cross join lateral jsonb_to_recordset(c.items) as x(track_code text, grade int, slot int, module_id uuid, topics uuid[])
    cross join lateral unnest(x.topics) as tid
    join program_topics t on t.id = tid and t.active
    left join program_modules m on m.id = x.module_id
   where sp.org_id = p_org and p_year between sp.school_year and coalesce(sp.to_year, sp.school_year)
     and sp.stop_reason is null and (sp.ends_on is null or sp.ends_on > current_date)
     and x.grade = any(sp.grades)
     and (public.is_platform_admin() or (public.is_staff() and sp.org_id in (select public.my_org_tree())))
     and (sp.full_package or not exists (select 1 from school_package_skips s where s.school_package_id = sp.id
            and ((s.track_code = x.track_code and s.grade = x.grade and s.slot = x.slot) or s.topic_id = t.id)))
   order by x.track_code, x.grade, x.slot, t.seq
$$;
revoke all on function public.school_package_topic_list(uuid, text) from public, anon;
grant execute on function public.school_package_topic_list(uuid, text) to authenticated;

-- Trường có chủ đề ở năm học p_year (195: báo khi chủ đề có phiên bản mới)
create or replace function public.topic_schools(p_topic uuid, p_year text) returns setof uuid
language sql stable security definer set search_path = public as $$
  with c as materialized (
    select c.id, (i->>'grade')::int as grade from package_contents c cross join lateral jsonb_array_elements(c.items) i where i->'topics' ? p_topic::text)
  select distinct sp.org_id from school_packages sp join c on c.id = sp.content_id and c.grade = any(sp.grades)
   where public.school_package_usable(sp, p_year)
$$;
revoke all on function public.topic_schools(uuid, text) from public, anon, authenticated;

-- Tệp học liệu (184): chủ đề trong nội dung gói của trường, hoặc trong phân phối đã ban hành năm nay (vừa cập nhật gói mà phân phối chưa sửa)
create or replace function public.topic_file_allowed(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
      or not exists (select 1 from organizations o where o.id = public.my_org_id() and o.type = 'school')
      or exists (select 1 from program_topic_items x
                   join school_packages sp on sp.org_id = public.my_org_id()
                  where x.file_path = p_name and public.school_package_usable(sp, public.school_year_of(current_date))
                    and (exists (select 1 from package_contents c cross join lateral jsonb_array_elements(c.items) i
                                  where c.id = sp.content_id and (i->>'grade')::int = any(sp.grades) and i->'topics' ? x.topic_id::text)
                      or exists (select 1 from ppct_org_plans pl join ppct_org_versions v on v.plan_id = pl.id and v.version = pl.live_version
                                   cross join lateral jsonb_array_elements(v.items) i
                                  where pl.org_id = sp.org_id and pl.package_id = sp.package_id and pl.grade = any(sp.grades)
                                    and pl.school_year = public.school_year_of(current_date) and i->>'topic_id' = x.topic_id::text)))
$$;
revoke all on function public.topic_file_allowed(text) from public, anon;
grant execute on function public.topic_file_allowed(text) to authenticated;

-- ===== 4. Lịch sử sửa gói =====
-- Ghi nội dung hiện tại nếu khác dòng gần nhất
create or replace function public.package_history_put(p_package uuid, p_source text) returns void
language plpgsql security definer set search_path = public as $$
declare v uuid := public.package_content_put(public.package_items_now(p_package)); last uuid;
begin
  select content_id into last from program_package_history where package_id = p_package order by at desc limit 1;
  if last = v then return; end if;
  insert into program_package_history (package_id, content_id, source, by_id, by_name)
  values (p_package, v, case when last is null then 'first' else p_source end,
          case when p_source = 'frame' then null else auth.uid() end,
          case when p_source = 'frame' then '' else coalesce((select full_name from profiles where id = auth.uid()), '') end);
end $$;
revoke all on function public.package_history_put(uuid, text) from public, anon, authenticated;

-- Mở Lịch sử sửa: ghi nhận thay đổi do Khung chương trình (thêm, ngừng chủ đề) trước khi xem
create or replace function public.package_history_sync(p_package uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ KDI xem lịch sử gói' using errcode = '42501'; end if;
  perform 1 from program_packages where id = p_package for update;
  if found then perform public.package_history_put(p_package, 'frame'); end if;
end $$;
revoke all on function public.package_history_sync(uuid) from public, anon;
grant execute on function public.package_history_sync(uuid) to authenticated;

-- Lưu nội dung gói trong một lần: p_items = [{track_code, grade, slot, module_id}], p_skips = chủ đề không đưa vào gói
create or replace function public.package_content_save(p_package uuid, p_items jsonb, p_skips uuid[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ KDI sửa được gói' using errcode = '42501'; end if;
  perform 1 from program_packages where id = p_package for update;
  if not found then raise exception 'Không tìm thấy gói' using errcode = 'P0002'; end if;
  if exists (select 1 from program_package_items where package_id = p_package) then perform public.package_history_put(p_package, 'frame'); end if;
  delete from program_package_items i where i.package_id = p_package and not exists (
    select 1 from jsonb_to_recordset(p_items) as x(track_code text, grade int, slot int) where x.track_code = i.track_code and x.grade = i.grade and x.slot = i.slot);
  insert into program_package_items (package_id, track_code, grade, slot, module_id)
  select p_package, x.track_code, x.grade, x.slot, x.module_id from jsonb_to_recordset(p_items) as x(track_code text, grade int, slot int, module_id uuid)
  on conflict (package_id, track_code, grade, slot) do update set module_id = excluded.module_id where program_package_items.module_id <> excluded.module_id;
  delete from program_package_topic_skips where package_id = p_package and topic_id <> all(coalesce(p_skips, '{}'));
  insert into program_package_topic_skips (package_id, topic_id) select p_package, t.id from program_topics t where t.id = any(coalesce(p_skips, '{}')) on conflict do nothing;
  perform public.package_history_put(p_package, 'edit');
end $$;
revoke all on function public.package_content_save(uuid, jsonb, uuid[]) from public, anon;
grant execute on function public.package_content_save(uuid, jsonb, uuid[]) to authenticated;

-- ===== 5. Dữ liệu đang có: chốt theo nội dung gói hiện tại =====
alter table school_packages disable trigger user;   -- không ghi nhật ký, không kiểm tra lại bản gán cũ
update school_packages sp set content_id = public.school_content_build(sp.package_id, sp.grades, null, null) where content_id is null;
alter table school_packages enable trigger user;
do $$
declare r record;
begin
  for r in select distinct package_id from program_package_items loop perform public.package_history_put(r.package_id, 'first'); end loop;
end $$;

notify pgrst, 'reload schema';
