-- 209: Phiên bản gói STEM v1, v2… có bước Phát hành (chốt 11/12/2026). Thay cho "Gói không có phiên bản" của 197.
-- • KDI sửa cấu trúc gói (loại chương trình, khối, học phần, chủ đề theo khối) rồi Lưu như cũ: thành thay đổi chưa phát hành.
--   Bấm Phát hành thì có bản mới vN (program_package_versions). Sửa tên, mô tả, hình nền… chỉ Lưu, không đổi phiên bản.
-- • Trường gán gói, thêm khối, đổi gói, cập nhật nhận nội dung của BẢN ĐÃ PHÁT HÀNH mới nhất (không lấy phần đang sửa dở).
--   school_packages.version_id: bản trường đang dùng. Trường đã gán vẫn giữ nội dung chốt như 197.
-- • Phát hành: trường nào không bị ảnh hưởng (các khối của trường không đổi) tự chuyển lên bản mới.
-- • Gói Đang tạo chưa có phiên bản (gán theo nội dung hiện tại như cũ); Đưa vào dùng thì tự phát hành v1.
-- • Dữ liệu đang có: gói đã dùng có phiên bản từ lịch sử 197 (chỉ các nội dung trường đang dùng + nội dung hiện tại), gán bản cho trường.
-- Cần chạy sau 208.

create table if not exists program_package_versions (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references program_packages(id) on delete cascade,
  no int not null check (no > 0),
  content_id uuid not null references package_contents(id) on delete restrict,
  note text not null default '',
  at timestamptz not null default clock_timestamp(),
  by_id uuid references profiles(id) on delete set null,
  by_name text not null default '',
  unique (package_id, no)
);
comment on table program_package_versions is 'Phiên bản đã phát hành của gói STEM v1, v2… (209)';
alter table program_package_versions enable row level security;
alter table school_packages add column if not exists version_id uuid references program_package_versions(id) on delete set null;
comment on column school_packages.version_id is 'Phiên bản gói trường đang dùng (209); null = nội dung trước khi có phiên bản, hoặc gói Đang tạo';
create index if not exists school_packages_version on school_packages (version_id);
drop policy if exists program_package_versions_read on program_package_versions;
create policy program_package_versions_read on program_package_versions for select to authenticated
  using (public.is_platform_admin() or exists (select 1 from school_packages sp where sp.version_id = program_package_versions.id));
revoke all on program_package_versions from anon, authenticated;
grant select on program_package_versions to authenticated;


-- Nội dung p_content chỉ giữ các khối p_grades (cùng thứ tự như school_content_build)
create or replace function public.package_content_grades(p_content uuid, p_grades int[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(i order by i->>'track_code', (i->>'grade')::int, (i->>'slot')::int), '[]'::jsonb)
    from package_contents c cross join lateral jsonb_array_elements(c.items) i
   where c.id = p_content and (i->>'grade')::int = any(p_grades)
$$;
revoke all on function public.package_content_grades(uuid, int[]) from public, anon, authenticated;

create or replace function public.package_last_version(p_package uuid) returns program_package_versions
language sql stable security definer set search_path = public as $$
  select * from program_package_versions where package_id = p_package order by no desc limit 1
$$;
revoke all on function public.package_last_version(uuid) from public, anon, authenticated;

-- Nội dung trường nhận: bản đã phát hành mới nhất; gói chưa có phiên bản (Đang tạo) thì nội dung hiện tại
create or replace function public.package_items_pub(p_package uuid, p_grades int[] default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v program_package_versions := public.package_last_version(p_package);
begin
  if v.id is null then return public.package_items_now(p_package, p_grades); end if;
  if p_grades is null then return (select items from package_contents where id = v.content_id); end if;
  return public.package_content_grades(v.content_id, p_grades);
end $$;
revoke all on function public.package_items_pub(uuid, int[]) from public, anon, authenticated;

-- 197 → 209: khối lấy theo gói thì lấy bản đã phát hành
create or replace function public.school_content_build(p_package uuid, p_grades int[], p_old uuid, p_keep int[]) returns uuid
language sql volatile security definer set search_path = public as $$
  select public.package_content_put(coalesce((
    select jsonb_agg(i order by i->>'track_code', (i->>'grade')::int, (i->>'slot')::int) from (
      select i from package_contents c cross join lateral jsonb_array_elements(c.items) i
       where c.id = p_old and (i->>'grade')::int = any(p_grades) and (i->>'grade')::int = any(p_keep)
      union all
      select i from jsonb_array_elements(public.package_items_pub(p_package, p_grades)) i
       where p_old is null or (i->>'grade')::int <> all(coalesce(p_keep, '{}'))
    ) s), '[]'::jsonb))
$$;
revoke all on function public.school_content_build(uuid, int[], uuid, int[]) from public, anon, authenticated;

-- Chốt nội dung khi gán / đổi gói / đổi khối: ghi luôn bản trường đang dùng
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
  else
    return new;
  end if;
  new.version_id := (public.package_last_version(new.package_id)).id;
  return new;
end $$;

-- KDI cập nhật một bản gán lên bản đã phát hành mới nhất
create or replace function public.school_package_refresh(p_sp uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare s school_packages; v uuid; lv program_package_versions;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI cập nhật gói của trường' using errcode = '42501'; end if;
  select * into s from school_packages where id = p_sp for update;
  if s.id is null then raise exception 'Không tìm thấy bản gán gói' using errcode = 'P0002'; end if;
  lv := public.package_last_version(s.package_id);
  v := public.school_content_build(s.package_id, s.grades, null, null);
  if v = s.content_id and s.version_id is not distinct from lv.id then return false; end if;
  update school_packages set content_id = v, version_id = lv.id where id = p_sp;
  perform public.school_package_log_add(s.org_id, s.id, 'scope', 'Cập nhật nội dung ' || coalesce((select name from program_packages where id = s.package_id), 'gói')
    || coalesce(' lên v' || lv.no, ''));
  return true;
end $$;
revoke all on function public.school_package_refresh(uuid) from public, anon;
grant execute on function public.school_package_refresh(uuid) to authenticated;

-- Phát hành phiên bản mới từ nội dung hiện tại của gói. Trả về số bản.
create or replace function public.package_publish(p_package uuid, p_note text default '') returns int
language plpgsql security definer set search_path = public as $$
declare p program_packages; c uuid; lv program_package_versions; n int; vid uuid;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ KDI phát hành gói' using errcode = '42501'; end if;
  select * into p from program_packages where id = p_package for update;
  if p.id is null then raise exception 'Không tìm thấy gói' using errcode = 'P0002'; end if;
  if p.draft then raise exception 'Gói đang tạo: bấm Đưa vào dùng để phát hành v1' using errcode = '23514'; end if;
  perform public.package_history_put(p_package, 'frame');   -- ghi thay đổi do Khung chương trình (nếu có) vào nhật ký
  c := public.package_content_put(public.package_items_now(p_package));
  lv := public.package_last_version(p_package);
  if lv.content_id = c then raise exception 'Không có thay đổi để phát hành' using errcode = '23514'; end if;
  n := coalesce(lv.no, 0) + 1;
  insert into program_package_versions (package_id, no, content_id, note, by_id, by_name)
  values (p_package, n, c, coalesce(p_note, ''), auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''))
  returning id into vid;
  -- Trường có các khối không đổi ở bản mới: chuyển lên bản mới luôn (nội dung giữ nguyên)
  update school_packages sp set version_id = vid
   where sp.package_id = p_package and sp.version_id is distinct from vid
     and (select items from package_contents where id = sp.content_id) = public.package_content_grades(c, sp.grades);
  return n;
end $$;
revoke all on function public.package_publish(uuid, text) from public, anon;
grant execute on function public.package_publish(uuid, text) to authenticated;

-- Đưa vào dùng (Đang tạo → Đang dùng): tự phát hành v1
create or replace function public.program_package_first_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.draft and not new.draft and not exists (select 1 from program_package_versions where package_id = new.id) then
    insert into program_package_versions (package_id, no, content_id, note, by_id, by_name)
    values (new.id, 1, public.package_content_put(public.package_items_now(new.id)), 'Đưa vào dùng', auth.uid(),
            coalesce((select full_name from profiles where id = auth.uid()), ''));
  end if;
  return null;
end $$;
drop trigger if exists program_packages_first_version on program_packages;
create trigger program_packages_first_version after update of draft on program_packages for each row execute function public.program_package_first_version();

-- ===== Dữ liệu đang có =====
-- Gói đã dùng: lấy các nội dung trong lịch sử 197 mà trường đang dùng (theo khối của trường) + nội dung hiện tại, đánh v1, v2… theo thời gian
do $$
declare p record; h record; n int; vid uuid; cur uuid; used boolean; lastc uuid;
begin
  for p in select id from program_packages where not draft and not exists (select 1 from program_package_versions v where v.package_id = program_packages.id) loop
    n := 0; lastc := null;
    cur := public.package_content_put(public.package_items_now(p.id));
    for h in select content_id, min(at) as at from program_package_history where package_id = p.id group by content_id order by min(at) loop
      used := exists (select 1 from school_packages sp join package_contents sc on sc.id = sp.content_id
                       where sp.package_id = p.id and sp.version_id is null and sc.items = public.package_content_grades(h.content_id, sp.grades));
      if used or h.content_id = cur then
        n := n + 1;
        insert into program_package_versions (package_id, no, content_id, note, at) values (p.id, n, h.content_id, case when n = 1 then 'Bản đầu' else '' end, h.at)
        returning id into vid;
        lastc := h.content_id;
        update school_packages sp set version_id = vid from package_contents sc
         where sc.id = sp.content_id and sp.package_id = p.id and sp.version_id is null and sc.items = public.package_content_grades(h.content_id, sp.grades);
      end if;
    end loop;
    if lastc is distinct from cur then
      n := n + 1;
      insert into program_package_versions (package_id, no, content_id, note) values (p.id, n, cur, case when n = 1 then 'Bản đầu' else '' end) returning id into vid;
      update school_packages sp set version_id = vid from package_contents sc
       where sc.id = sp.content_id and sp.package_id = p.id and sp.version_id is null and sc.items = public.package_content_grades(cur, sp.grades);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
