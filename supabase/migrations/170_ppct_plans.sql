-- 170: Bản phân phối chuẩn theo Gói × Khối (thiết kế v254, v243, v249).
-- • ppct_plans: mỗi Gói × Khối × Năm học là một chuỗi phiên bản (v1, v2…). Bản Nháp KDI sửa được; bấm Phát hành thì khoá lại.
--   Phát hành v2 thì v1 chuyển "Đã thay thế" nhưng vẫn giữ nguyên để các trường đang dùng v1 dạy tiếp (trường không tự lên bản mới).
-- • ppct_plan_items: chủ đề của gói xếp vào tuần. Tuần là tuần học thứ n của năm học (1 … số tuần HK1 + HK2),
--   tuần nghỉ chung (thi, Tết) ghi ở rest_weeks và không xếp chủ đề.
-- • Thứ tự, nội dung, số tiết luôn lấy theo bản chuẩn; trường không được khác nội dung (phần trường làm ở bước sau).
-- Đọc: mọi người đã đăng nhập. Sửa: quản trị nền tảng KDI. Cần chạy sau 169.

create table if not exists ppct_plans (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references program_packages(id) on delete cascade,
  grade int not null check (grade between 1 and 12),
  school_year text not null check (school_year ~ '^\d{4}-\d{4}$'),
  version int not null default 1 check (version between 1 and 999),
  status text not null default 'draft' check (status in ('draft', 'published', 'superseded')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  weeks_hk1 int not null default 18 check (weeks_hk1 between 1 and 30),
  weeks_hk2 int not null default 17 check (weeks_hk2 between 1 and 30),
  periods_per_week int not null default 2 check (periods_per_week between 1 and 20),
  rest_weeks jsonb not null default '[]'::jsonb,   -- [{ "week": 9, "label": "Thi giữa HK1" }]
  note text not null default '',
  published_at timestamptz,
  published_by uuid references profiles(id) on delete set null,
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (package_id, grade, school_year, version)
);
-- Mỗi chuỗi chỉ có một bản nháp
create unique index if not exists ppct_plans_one_draft on ppct_plans (package_id, grade, school_year) where status = 'draft';
comment on table ppct_plans is 'Bản phân phối chuẩn của KDI theo Gói × Khối × Năm học, có phiên bản (170)';

create table if not exists ppct_plan_items (
  plan_id uuid not null references ppct_plans(id) on delete cascade,
  seq int not null check (seq between 1 and 999),
  track_code text not null references stem_tracks(code),
  slot int not null check (slot between 1 and 9),
  topic_id uuid not null references program_topics(id) on delete cascade,
  periods int not null check (periods between 1 and 200),
  week_from int not null check (week_from between 1 and 60),
  week_to int not null check (week_to between 1 and 60),
  check (week_to >= week_from),
  primary key (plan_id, slot, topic_id)
);
comment on table ppct_plan_items is 'Chủ đề trong bản phân phối chuẩn: thứ tự, số tiết, học từ tuần week_from đến week_to (170)';

create or replace function public.ppct_plan_touch() returns trigger
language plpgsql set search_path = public as $$
declare v_status text; v_weeks int;
begin
  if tg_table_name = 'ppct_plans' then
    if tg_op = 'UPDATE' and old.status <> 'draft' and current_setting('app.ppct_plan_status', true) is distinct from 'on' then
      raise exception 'Bản đã phát hành không sửa được, hãy tạo phiên bản mới' using errcode = '22023';
    end if;
    new.name := btrim(new.name); new.note := btrim(coalesce(new.note, ''));
    new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
    return new;
  end if;
  select p.status, p.weeks_hk1 + p.weeks_hk2 into v_status, v_weeks from ppct_plans p
   where p.id = case when tg_op = 'DELETE' then old.plan_id else new.plan_id end;
  -- v_status trống: bản đang bị xoá (xoá dây chuyền) thì cho xoá chủ đề
  if v_status is not null and v_status <> 'draft' and current_setting('app.ppct_plan_status', true) is distinct from 'on' then
    raise exception 'Bản đã phát hành không sửa được, hãy tạo phiên bản mới' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.week_to > coalesce(v_weeks, 60) then raise exception 'Tuần % vượt số tuần học của bản (% tuần)', new.week_to, v_weeks using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists ppct_plans_touch on ppct_plans;
create trigger ppct_plans_touch before insert or update on ppct_plans for each row execute function public.ppct_plan_touch();
drop trigger if exists ppct_plan_items_touch on ppct_plan_items;
create trigger ppct_plan_items_touch before insert or update or delete on ppct_plan_items for each row execute function public.ppct_plan_touch();

alter table ppct_plans enable row level security;
alter table ppct_plan_items enable row level security;
drop policy if exists ppct_plans_read on ppct_plans;
create policy ppct_plans_read on ppct_plans for select to authenticated using (true);
drop policy if exists ppct_plans_write on ppct_plans;
create policy ppct_plans_write on ppct_plans for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
drop policy if exists ppct_plan_items_read on ppct_plan_items;
create policy ppct_plan_items_read on ppct_plan_items for select to authenticated using (true);
drop policy if exists ppct_plan_items_write on ppct_plan_items;
create policy ppct_plan_items_write on ppct_plan_items for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select, insert, update, delete on ppct_plans, ppct_plan_items to authenticated;

-- ===== Lưu bản nháp: thông tin + toàn bộ chủ đề (giao diện tự xếp tuần rồi gửi lên) =====
create or replace function public.ppct_plan_save(p_plan uuid, p_meta jsonb, p_items jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI soạn bản phân phối chuẩn' using errcode = '42501'; end if;
  if not exists (select 1 from ppct_plans where id = p_plan and status = 'draft') then
    raise exception 'Bản đã phát hành không sửa được, hãy tạo phiên bản mới' using errcode = '22023';
  end if;
  if p_meta is not null then
    update ppct_plans set
      name = coalesce(p_meta->>'name', name),
      weeks_hk1 = coalesce((p_meta->>'weeks_hk1')::int, weeks_hk1),
      weeks_hk2 = coalesce((p_meta->>'weeks_hk2')::int, weeks_hk2),
      periods_per_week = coalesce((p_meta->>'periods_per_week')::int, periods_per_week),
      rest_weeks = coalesce(p_meta->'rest_weeks', rest_weeks),
      note = coalesce(p_meta->>'note', note)
    where id = p_plan;
  end if;
  if p_items is not null then
    delete from ppct_plan_items where plan_id = p_plan;
    insert into ppct_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
    select p_plan, (x->>'seq')::int, x->>'track_code', (x->>'slot')::int, (x->>'topic_id')::uuid,
           (x->>'periods')::int, (x->>'week_from')::int, (x->>'week_to')::int
      from jsonb_array_elements(p_items) x;
  end if;
  update ppct_plans set updated_at = now() where id = p_plan;
end $$;
revoke all on function public.ppct_plan_save(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_plan_save(uuid, jsonb, jsonb) to authenticated;

-- ===== Phát hành (một hoặc nhiều bản cùng lúc) =====
-- Bản trước đã phát hành của cùng Gói × Khối × Năm học chuyển "Đã thay thế"; trường đang dùng bản cũ vẫn giữ (bước sau).
create or replace function public.ppct_plan_publish(p_plans uuid[])
returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI phát hành bản phân phối chuẩn' using errcode = '42501'; end if;
  perform set_config('app.ppct_plan_status', 'on', true);
  for r in select * from ppct_plans where id = any(p_plans) and status = 'draft' loop
    if not exists (select 1 from ppct_plan_items i where i.plan_id = r.id) then
      raise exception '% chưa có chủ đề nào, chưa phát hành được', r.name using errcode = '22023';
    end if;
    update ppct_plans set status = 'superseded'
     where package_id = r.package_id and grade = r.grade and school_year = r.school_year and status = 'published';
    update ppct_plans set status = 'published', published_at = now(), published_by = auth.uid() where id = r.id;
    n := n + 1;
  end loop;
  perform set_config('app.ppct_plan_status', 'off', true);
  return n;
end $$;
revoke all on function public.ppct_plan_publish(uuid[]) from public, anon;
grant execute on function public.ppct_plan_publish(uuid[]) to authenticated;

-- ===== Tạo phiên bản mới: chép bản mới nhất thành bản nháp v(n+1) =====
create or replace function public.ppct_plan_new_version(p_plan uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare s ppct_plans; v_new uuid; v_ver int;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI soạn bản phân phối chuẩn' using errcode = '42501'; end if;
  select * into s from ppct_plans where id = p_plan;
  if s.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  select id into v_new from ppct_plans where package_id = s.package_id and grade = s.grade and school_year = s.school_year and status = 'draft';
  if v_new is not null then return v_new; end if;
  select max(version) + 1 into v_ver from ppct_plans where package_id = s.package_id and grade = s.grade and school_year = s.school_year;
  insert into ppct_plans (package_id, grade, school_year, version, status, name, weeks_hk1, weeks_hk2, periods_per_week, rest_weeks, note)
  values (s.package_id, s.grade, s.school_year, v_ver, 'draft', s.name, s.weeks_hk1, s.weeks_hk2, s.periods_per_week, s.rest_weeks, s.note)
  returning id into v_new;
  insert into ppct_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
  select v_new, seq, track_code, slot, topic_id, periods, week_from, week_to from ppct_plan_items where plan_id = p_plan;
  return v_new;
end $$;
revoke all on function public.ppct_plan_new_version(uuid) from public, anon;
grant execute on function public.ppct_plan_new_version(uuid) to authenticated;

notify pgrst, 'reload schema';
