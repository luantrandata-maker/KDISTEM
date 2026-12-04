-- 184: Thời hạn gói của trường (chốt 04/12/2026, phương án A).
-- • Một bản gán gói (school_packages) có hiệu lực từ năm học school_year tới hết năm học to_year (hợp đồng 1 hoặc nhiều năm).
--   Mọi màn đọc "gói còn hiệu lực trong năm học X" = X nằm trong [school_year, to_year]. Không sinh bản riêng cho từng năm.
--   Dữ liệu cũ: to_year = school_year (thời hạn 1 năm).
-- • Ngày gán = created_at (tự ghi), người gán = created_by. Ngày kích hoạt activated_on: mặc định ngày gán; ngày sau hôm nay
--   = "Sắp áp dụng" (trường thấy gói mờ, chưa tạo được phân phối, giáo viên chưa tải được học liệu của gói).
-- • Ngừng: stop_reason có giá trị + ends_on = ngày ngừng (dùng lại cột kết thúc). Từ ngày ngừng: không tạo phân phối,
--   không tải học liệu; năm cũ vẫn xem lại. Bật lại = xoá stop_reason, ends_on.
-- • Gia hạn (school_package_renew): kéo dài to_year trên chính bản gán; đổi gói thì bản cũ dừng ở năm hiện tại,
--   bản mới bắt đầu từ năm học sau. Ghi số hợp đồng / phụ lục (nhập tay) và ghi chú vào nhật ký.
-- • Nhật ký thay đổi gói (school_package_log): tự ghi khi gán, sửa, gia hạn, ngừng, bật lại, nâng cấp, bỏ gán.
-- • ph1_years(): các năm học có dữ liệu (gói, phân phối) để chọn năm ở các màn.
-- • Học liệu chủ đề: nhân sự của trường chỉ tải được tệp của chủ đề thuộc gói trường đang dùng (còn hiệu lực, đã kích hoạt,
--   chưa ngừng). KDI, Sở / Phòng và đơn vị khác không phải trường giữ như cũ.
-- Cần chạy sau 183.

-- ===== 1. Cột mới =====
alter table school_packages add column if not exists to_year text;
update school_packages set to_year = school_year where to_year is null;
alter table school_packages alter column to_year set not null;
alter table school_packages drop constraint if exists school_packages_to_year;
alter table school_packages add constraint school_packages_to_year check (to_year ~ '^\d{4}-\d{4}$' and to_year >= school_year);
alter table school_packages add column if not exists activated_on date;
alter table school_packages add column if not exists stop_reason text;
alter table school_packages add column if not exists created_by uuid references profiles(id) on delete set null default auth.uid();
comment on column school_packages.school_year is 'Năm học bắt đầu hiệu lực (184: kèm to_year)';
comment on column school_packages.to_year is 'Năm học cuối cùng còn hiệu lực (184); thời hạn = school_year … to_year';
comment on column school_packages.activated_on is 'Ngày kích hoạt (184): sau hôm nay = Sắp áp dụng; trống = từ đầu';
comment on column school_packages.stop_reason is 'Lý do ngừng (184); có giá trị thì ends_on là ngày ngừng';
create index if not exists school_packages_org_range on school_packages (org_id, school_year, to_year);

-- Năm học chứa một ngày: từ tháng 8 tính sang năm học mới (giống currentYear ở giao diện)
create or replace function public.school_year_of(p_day date) returns text
language sql immutable as $$
  select case when extract(month from p_day) >= 8 then extract(year from p_day)::int || '-' || (extract(year from p_day)::int + 1)
              else (extract(year from p_day)::int - 1) || '-' || extract(year from p_day)::int end
$$;
-- Dời năm học n năm: 2026-2027 + 2 = 2028-2029
create or replace function public.school_year_add(p_year text, n int) returns text
language sql immutable as $$
  select (left(p_year, 4)::int + n) || '-' || (left(p_year, 4)::int + n + 1)
$$;

-- Bản gán đang dùng được (đã kích hoạt, chưa ngừng / chưa kết thúc) vào ngày p_day, trong năm học p_year
create or replace function public.school_package_usable(sp school_packages, p_year text, p_day date default current_date) returns boolean
language sql stable as $$
  select p_year between sp.school_year and sp.to_year
     and (sp.activated_on is null or sp.activated_on <= p_day)
     and (sp.ends_on is null or sp.ends_on >= p_day)
$$;

-- ===== 2. Không trùng khối: cùng trường, khối giao nhau, khoảng năm học giao nhau, khoảng ngày giao nhau =====
create or replace function public.school_package_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'school_packages' then
    if not exists (select 1 from organizations o where o.id = new.org_id and o.type = 'school') then
      raise exception 'Chỉ gán gói cho trường' using errcode = '23514';
    end if;
    new.grades := coalesce((select array_agg(distinct g order by g) from unnest(new.grades) g), '{}');
    if cardinality(new.grades) = 0 then
      raise exception 'Chọn ít nhất một khối' using errcode = '23514';
    end if;
    new.to_year := coalesce(new.to_year, new.school_year);
    if exists (select 1 from school_packages o
                where o.org_id = new.org_id and o.id <> new.id
                  and o.school_year <= new.to_year and new.school_year <= o.to_year
                  and o.grades && new.grades
                  and daterange(o.starts_on, o.ends_on, '[]') && daterange(new.starts_on, new.ends_on, '[]')) then
      raise exception 'Khối đã có gói khác trong thời hạn này' using errcode = '23514';
    end if;
    new.note := btrim(coalesce(new.note, ''));
    new.stop_reason := nullif(btrim(coalesce(new.stop_reason, '')), '');
    new.updated_by := coalesce(auth.uid(), new.updated_by);
    new.updated_at := now();
  elsif new.topic_id is not null then
    if not exists (select 1 from program_topics t join program_modules m on m.id = t.module_id
                    where t.id = new.topic_id and m.track_code = new.track_code and t.grade = new.grade) then
      raise exception 'Chủ đề không thuộc loại chương trình % khối %', new.track_code, new.grade using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- ===== 3. Nhật ký thay đổi gói =====
create table if not exists school_package_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  sp_id uuid references school_packages(id) on delete set null,
  action text not null check (action in ('assign', 'edit', 'scope', 'renew', 'stop', 'resume', 'upgrade', 'unassign')),
  detail text not null default '',
  contract_ref text,
  note text not null default '',
  by_id uuid references profiles(id) on delete set null default auth.uid(),
  by_name text not null default '',
  at timestamptz not null default now()
);
create index if not exists school_package_log_org on school_package_log (org_id, at desc);
comment on table school_package_log is 'Nhật ký thay đổi gói của trường (184): gán, sửa, phạm vi, gia hạn, ngừng, bật lại, nâng cấp, bỏ gán';
alter table school_package_log enable row level security;
drop policy if exists school_package_log_read on school_package_log;
create policy school_package_log_read on school_package_log for select to authenticated
  using (public.is_platform_admin() or (public.is_staff() and org_id in (select public.my_org_tree())));
grant select on school_package_log to authenticated;

create or replace function public.school_package_log_add(p_org uuid, p_sp uuid, p_action text, p_detail text, p_contract text default null, p_note text default '')
returns void language sql security definer set search_path = public as $$
  insert into school_package_log (org_id, sp_id, action, detail, contract_ref, note, by_id, by_name)
  values (p_org, p_sp, p_action, coalesce(p_detail, ''), nullif(btrim(coalesce(p_contract, '')), ''), btrim(coalesce(p_note, '')),
          auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''))
$$;
revoke all on function public.school_package_log_add(uuid, uuid, text, text, text, text) from public, anon, authenticated;

-- Giao diện ghi thêm (vd đổi phạm vi áp dụng: bỏ / thêm chủ đề, học phần); chỉ KDI
create or replace function public.school_package_note(p_sp uuid, p_action text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI' using errcode = '42501'; end if;
  if p_action not in ('scope', 'edit') then raise exception 'Loại ghi không hợp lệ' using errcode = '22023'; end if;
  select org_id into v_org from school_packages where id = p_sp;
  if v_org is null then raise exception 'Không tìm thấy bản gán gói' using errcode = 'P0002'; end if;
  perform public.school_package_log_add(v_org, p_sp, p_action, p_detail);
end $$;
revoke all on function public.school_package_note(uuid, text, text) from public, anon;
grant execute on function public.school_package_note(uuid, text, text) to authenticated;

-- Mô tả ngắn một bản gán: "Gói 2 · K6–K9 · 2026–2027 → 2028–2029"
create or replace function public.school_package_desc(sp school_packages) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select name from program_packages where id = sp.package_id), 'Gói') || ' · K' || array_to_string(sp.grades, ', K')
      || ' · ' || sp.school_year || case when sp.to_year <> sp.school_year then ' → ' || sp.to_year else '' end
$$;

create or replace function public.school_package_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare c text := current_setting('app.pkg_contract', true); n text := coalesce(current_setting('app.pkg_note', true), '');
        a text := current_setting('app.pkg_action', true); d text := '';
begin
  if tg_op = 'INSERT' then
    if coalesce(a, '') = 'upgrade' then return new; end if;   -- nâng cấp tự ghi một dòng riêng
    perform public.school_package_log_add(new.org_id, new.id, coalesce(nullif(a, ''), 'assign'),
      public.school_package_desc(new) || case when new.activated_on > current_date then ' · kích hoạt ' || to_char(new.activated_on, 'DD/MM/YYYY') else '' end, c, n);
  elsif tg_op = 'DELETE' then
    perform public.school_package_log_add(old.org_id, null, 'unassign', 'Bỏ gán ' || public.school_package_desc(old), c, n);
    return old;
  else
    if new.stop_reason is not null and old.stop_reason is null then
      perform public.school_package_log_add(new.org_id, new.id, 'stop', 'Ngừng từ ' || to_char(new.ends_on, 'DD/MM/YYYY') || ': ' || new.stop_reason, c, n);
    elsif new.stop_reason is null and old.stop_reason is not null then
      perform public.school_package_log_add(new.org_id, new.id, 'resume', 'Bật lại ' || public.school_package_desc(new), c, n);
    elsif new.to_year <> old.to_year and coalesce(a, '') <> 'upgrade' then
      perform public.school_package_log_add(new.org_id, new.id, case when new.to_year > old.to_year then 'renew' else 'edit' end,
        (case when new.to_year > old.to_year then 'Gia hạn tới ' else 'Đổi hạn tới ' end) || new.to_year, c, n);
    else
      if new.grades <> old.grades then d := d || 'khối K' || array_to_string(old.grades, ', K') || ' → K' || array_to_string(new.grades, ', K') || '; '; end if;
      if new.package_id <> old.package_id then d := d || 'đổi gói; '; end if;
      if new.school_year <> old.school_year then d := d || 'năm bắt đầu ' || new.school_year || '; '; end if;
      if new.activated_on is distinct from old.activated_on then d := d || 'kích hoạt ' || coalesce(to_char(new.activated_on, 'DD/MM/YYYY'), 'từ đầu') || '; '; end if;
      if new.full_package <> old.full_package then d := d || case when new.full_package then 'áp dụng đủ gói; ' else 'áp dụng một phần; ' end; end if;
      if d <> '' and coalesce(a, '') <> 'upgrade' then perform public.school_package_log_add(new.org_id, new.id, 'edit', 'Sửa: ' || rtrim(d, '; '), c, n); end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists school_packages_audit on school_packages;
create trigger school_packages_audit after insert or update or delete on school_packages for each row execute function public.school_package_audit();

-- ===== 4. Nâng cấp giữa chừng: bản cũ dừng ở năm của ngày nâng cấp, bản mới giữ hạn cũ =====
create or replace function public.school_package_upgrade(p_sp uuid, p_package uuid, p_grades int[], p_from date, p_note text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  o school_packages;
  up int[];
  rest int[];
  new_id uuid;
  rest_id uuid;
  y_from text := public.school_year_of(p_from);
begin
  if not public.is_platform_admin() then
    raise exception 'Chỉ quản trị nền tảng KDI nâng cấp gói' using errcode = '42501';
  end if;
  select * into o from school_packages where id = p_sp for update;
  if not found then raise exception 'Không tìm thấy bản gán gói' using errcode = 'P0002'; end if;
  if o.ends_on is not null then raise exception 'Bản gán này đã kết thúc' using errcode = '23514'; end if;
  if p_package = o.package_id then raise exception 'Chọn gói khác gói đang dùng' using errcode = '23514'; end if;
  if p_from is null or (o.starts_on is not null and p_from <= o.starts_on) then
    raise exception 'Ngày áp dụng phải sau ngày bắt đầu của gói đang dùng' using errcode = '23514';
  end if;
  if y_from > o.to_year then raise exception 'Ngày áp dụng sau thời hạn của gói đang dùng' using errcode = '23514'; end if;
  y_from := greatest(y_from, o.school_year);
  up := coalesce((select array_agg(distinct g order by g) from unnest(p_grades) g where g = any(o.grades)), '{}');
  if cardinality(up) = 0 then raise exception 'Chọn ít nhất một khối' using errcode = '23514'; end if;
  rest := coalesce((select array_agg(g order by g) from unnest(o.grades) g where g <> all(up)), '{}');

  perform set_config('app.pkg_action', 'upgrade', true);
  update school_packages set ends_on = p_from - 1, to_year = greatest(o.school_year, public.school_year_of(p_from - 1)) where id = o.id;
  insert into school_packages (org_id, package_id, school_year, to_year, grades, full_package, note, starts_on, prev_id, activated_on)
    values (o.org_id, p_package, y_from, o.to_year, up, true, coalesce(p_note, ''), p_from, o.id, o.activated_on) returning id into new_id;
  if cardinality(rest) > 0 then
    insert into school_packages (org_id, package_id, school_year, to_year, grades, full_package, note, starts_on, prev_id, activated_on)
      values (o.org_id, o.package_id, y_from, o.to_year, rest, o.full_package, o.note, p_from, o.id, o.activated_on) returning id into rest_id;
    insert into school_package_skips (school_package_id, track_code, grade, slot, topic_id)
      select rest_id, s.track_code, s.grade, s.slot, s.topic_id from school_package_skips s
       where s.school_package_id = o.id and s.grade = any(rest);
  end if;
  perform set_config('app.pkg_action', '', true);
  perform public.school_package_log_add(o.org_id, new_id, 'upgrade',
    'Nâng cấp K' || array_to_string(up, ', K') || ' sang ' || coalesce((select name from program_packages where id = p_package), 'gói mới') || ' từ ' || to_char(p_from, 'DD/MM/YYYY'), null, p_note);
  return new_id;
end $$;
revoke all on function public.school_package_upgrade(uuid, uuid, int[], date, text) from public, anon;
grant execute on function public.school_package_upgrade(uuid, uuid, int[], date, text) to authenticated;

-- ===== 5. Gia hạn nhiều bản gán một lần =====
-- p_years: số năm học thêm. p_package: để trống = giữ gói; gói khác = bản cũ giữ tới hết hạn cũ, bản mới (đủ gói, cùng khối)
-- từ năm học sau hạn cũ, thời hạn p_years năm. Trả về số bản đã gia hạn.
create or replace function public.school_package_renew(p_sps uuid[], p_years int, p_package uuid default null, p_contract text default null, p_note text default '')
returns int language plpgsql security definer set search_path = public as $$
declare o school_packages; n int := 0;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI gia hạn gói' using errcode = '42501'; end if;
  if p_years is null or p_years < 1 or p_years > 10 then raise exception 'Số năm gia hạn từ 1 tới 10' using errcode = '22023'; end if;
  perform set_config('app.pkg_contract', coalesce(p_contract, ''), true);
  perform set_config('app.pkg_note', coalesce(p_note, ''), true);
  for o in select * from school_packages where id = any(p_sps) for update loop
    if o.stop_reason is not null then raise exception 'Bản gán đã ngừng, bật lại trước khi gia hạn' using errcode = '23514'; end if;
    if p_package is null or p_package = o.package_id then
      update school_packages set to_year = public.school_year_add(o.to_year, p_years) where id = o.id;
    else
      perform set_config('app.pkg_action', 'renew', true);
      insert into school_packages (org_id, package_id, school_year, to_year, grades, full_package, note, prev_id, activated_on)
        values (o.org_id, p_package, public.school_year_add(o.to_year, 1), public.school_year_add(o.to_year, p_years), o.grades, true, '', o.id, null);
      perform set_config('app.pkg_action', '', true);
    end if;
    n := n + 1;
  end loop;
  perform set_config('app.pkg_contract', '', true);
  perform set_config('app.pkg_note', '', true);
  return n;
end $$;
revoke all on function public.school_package_renew(uuid[], int, uuid, text, text) from public, anon;
grant execute on function public.school_package_renew(uuid[], int, uuid, text, text) to authenticated;

-- ===== 6. Đọc theo thời hạn =====
drop function if exists public.school_package_schools(text);
create function public.school_package_schools(p_year text)
returns table (org_id uuid, name text, code text, level text, province_id uuid, province_name text,
               sp_id uuid, package_id uuid, grades int[], full_package boolean, note text, updated_at timestamptz,
               starts_on date, ends_on date, prev_id uuid,
               from_year text, to_year text, activated_on date, stop_reason text, created_at timestamptz, created_by_name text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.code, o.level, pv.id, pv.name, sp.id, sp.package_id, sp.grades, sp.full_package, sp.note, sp.updated_at,
         sp.starts_on, sp.ends_on, sp.prev_id,
         sp.school_year, sp.to_year, sp.activated_on, sp.stop_reason, sp.created_at, coalesce(pr.full_name, '')
    from school_packages sp
    join organizations o on o.id = sp.org_id
    left join organizations pv on pv.id = public.org_ancestor_of_type(o.id, 'province')
    left join profiles pr on pr.id = sp.created_by
   where p_year between sp.school_year and sp.to_year
     and (public.is_platform_admin() or (public.is_staff() and o.id in (select public.my_org_tree())))
   order by pv.name nulls last, o.name, o.id, sp.starts_on nulls first, sp.id
$$;
revoke all on function public.school_package_schools(text) from public, anon;
grant execute on function public.school_package_schools(text) to authenticated;

create or replace function public.school_package_taken(p_year text) returns table (org_id uuid, grades int[])
language sql stable security definer set search_path = public as $$
  select sp.org_id, array_agg(distinct g order by g)
    from school_packages sp, unnest(sp.grades) g
   where p_year between sp.school_year and sp.to_year and (sp.ends_on is null or sp.ends_on >= current_date)
   group by sp.org_id
$$;
revoke all on function public.school_package_taken(text) from public, anon;

-- Các năm học có dữ liệu (gói theo thời hạn, phân phối) + năm nay + năm sau, mới nhất trước
create or replace function public.ph1_years() returns setof text
language sql stable security definer set search_path = public as $$
  select y from (
    select public.school_year_add(sp.school_year, k) as y
      from school_packages sp, generate_series(0, 20) k
     where public.school_year_add(sp.school_year, k) <= sp.to_year
       and (public.is_platform_admin() or sp.org_id in (select public.my_org_tree()))
    union select p.school_year from ppct_org_plans p where public.is_platform_admin() or p.org_id in (select public.my_org_tree())
    union select public.school_year_of(current_date)
    union select public.school_year_add(public.school_year_of(current_date), 1)
  ) x order by y desc
$$;
revoke all on function public.ph1_years() from public, anon;
grant execute on function public.ph1_years() to authenticated;

-- ===== 7. Tạo phân phối: gói còn hiệu lực trong năm học, đã kích hoạt, chưa ngừng =====
create or replace function public.ppct_org_create(p_org uuid, p_package uuid, p_grade int, p_year text, p_meta jsonb, p_items jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; s school_packages;
begin
  if not public.ppct_org_can(p_org) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  select * into s from school_packages x where x.org_id = p_org and x.package_id = p_package and p_year between x.school_year and x.to_year
     and p_grade = any(x.grades) and (x.ends_on is null or x.stop_reason is not null)
   order by x.school_year desc limit 1;
  if not found then raise exception 'Trường chưa được gán gói này cho khối % trong năm học %', p_grade, p_year using errcode = '22023'; end if;
  if s.stop_reason is not null and s.ends_on <= current_date then raise exception 'Gói của trường đã ngừng từ %', to_char(s.ends_on, 'DD/MM/YYYY') using errcode = '22023'; end if;
  if s.activated_on > current_date then raise exception 'Gói của trường chưa kích hoạt (kích hoạt %)', to_char(s.activated_on, 'DD/MM/YYYY') using errcode = '22023'; end if;
  insert into ppct_org_plans (org_id, package_id, grade, school_year, name, created_by_kdi)
  values (p_org, p_package, p_grade, p_year, coalesce(nullif(btrim(p_meta->>'name'), ''), 'Khối ' || p_grade), public.is_platform_admin())
  returning id into v_id;
  perform public.ppct_org_write(v_id, p_meta, p_items);
  perform public.ppct_org_log(v_id, 'create', '');
  return v_id;
end $$;
revoke all on function public.ppct_org_create(uuid, uuid, int, text, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_org_create(uuid, uuid, int, text, jsonb, jsonb) to authenticated;

-- ===== 8. Học liệu chủ đề: trường chỉ tải chủ đề thuộc gói đang dùng =====
-- Đơn vị đang làm việc là trường → cần gói còn hiệu lực (năm học hiện tại, đã kích hoạt, chưa ngừng) có chủ đề đó.
create or replace function public.topic_file_allowed(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
      or not exists (select 1 from organizations o where o.id = public.my_org_id() and o.type = 'school')
      or exists (select 1 from program_topic_items x join program_topics t on t.id = x.topic_id
                   join school_packages sp on sp.org_id = public.my_org_id() and t.grade = any(sp.grades)
                   join program_package_items pi on pi.package_id = sp.package_id and pi.module_id = t.module_id and pi.grade = t.grade
                  where x.file_path = p_name and public.school_package_usable(sp, public.school_year_of(current_date)))
$$;
revoke all on function public.topic_file_allowed(text) from public, anon;
grant execute on function public.topic_file_allowed(text) to authenticated;

create or replace function public.learning_file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (public.is_staff() and public.learning_file_org(p_name) in (select public.my_org_tree()))
    or (public.is_student() and public.learning_file_org(p_name) = public.my_org_id())
    or exists (select 1 from library_items i where i.kind = 'material' and i.status = 'published' and i.content->>'path' = p_name
                and (public.library_visible(i.id)
                     or (public.is_student() and (i.scope = 'public'
                          or (i.scope = 'children' and i.owner_org_id in (select public.my_ancestor_orgs()))
                          or (i.scope = 'selected' and exists (select 1 from library_targets t where t.item_id = i.id and t.org_id in (select public.my_scope_orgs())))))))
    or exists (select 1 from library_item_versions v join library_items i on i.id = v.item_id
                where v.content->>'path' = p_name and public.library_visible(i.id))
    or exists (select 1 from course_lessons l where l.path = p_name and public.course_visible(l.course_id))
    or exists (select 1 from course_lessons l join library_items i on i.id = l.library_item_id
                where i.content->>'path' = p_name and i.status = 'published' and public.course_visible(l.course_id))
    -- 106: tài liệu tập huấn (nội dung của chương trình tập huấn đã phát hành), chỉ nhân sự (giáo viên, cán bộ)
    or (public.is_staff() and exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                where p.status = 'published' and u.detail->'docs' @> jsonb_build_array(jsonb_build_object('file', p_name))))
    -- 164: tệp nội dung chủ đề của khung chương trình KDI; 184: nhân sự trường chỉ tải chủ đề thuộc gói đang dùng
    or (public.is_staff() and exists (select 1 from program_topic_items x where x.file_path = p_name) and public.topic_file_allowed(p_name)), false)
$$;

notify pgrst, 'reload schema';
