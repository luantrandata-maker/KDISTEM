-- 222: Gói đào tạo của trường (PH2 · G4 mục 1–3, chốt 15/12/2026).
-- • package_training: gói STEM kèm gói đào tạo nào (KDI chọn ở form gói STEM). Trường có gói STEM còn hiệu lực thì tự có gói đào tạo kèm.
-- • school_training_packages: mỗi trường × gói đào tạo (họ phiên bản) một dòng, giữ BẢN trường đang dùng (program_id).
--   Quyền dùng gói = gán riêng còn hạn (from_year … to_year, chưa ngừng) HOẶC đi kèm gói STEM còn hiệu lực (tính trực tiếp, không chép hạn).
-- • Giữ bản / chuyển lên: gán nhận bản đã ban hành mới nhất; KDI ban hành bản mới thì trường vẫn giữ bản cũ tới khi KDI chuyển lên
--   (school_training_upgrade). Trường vào đợt dùng bản mới hơn thì tự lên bản đó (đợt chỉ chọn được bản mới nhất).
-- • Khoá nội dung bài (như 201): ngoài KDI, chỉ đọc training_program_units / tệp tài liệu của gói KDI khi đơn vị (hoặc trường trực thuộc)
--   đang có gói, hoặc có đợt dùng gói đó. Gói khác chỉ có tên mô-đun, tên bài, số giờ qua training_units_outline().
--   Đợt do trường / Sở lập chỉ chọn được gói KDI mà đơn vị mình đang có (không thì tự lập đợt là mở được nội dung). Đợt của KDI không giới hạn.
-- • Gói Ngừng dùng: không gán mới; trường đang có gói vẫn xem tới hết hạn (như gói STEM).
-- • Dữ liệu cũ: trường đã có đợt dùng gói nào thì được gán riêng gói đó, đúng bản của đợt, tới hết năm học hiện tại.
-- Nhật ký ghi chung school_package_log (184). Cần chạy sau 221.

-- ===== 1. Bảng =====
create table if not exists public.package_training (
  package_id uuid not null references public.program_packages(id) on delete cascade,
  family_id uuid not null,
  primary key (package_id, family_id)
);
comment on table public.package_training is 'Gói đào tạo đi kèm gói STEM (222); family_id = training_programs.family_id';
create index if not exists package_training_family on public.package_training (family_id);
alter table public.package_training enable row level security;
drop policy if exists package_training_read on public.package_training;
create policy package_training_read on public.package_training for select to authenticated
  using ((select public.is_platform_admin()) or (select public.is_staff()));
drop policy if exists package_training_write on public.package_training;
create policy package_training_write on public.package_training for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.package_training from anon, authenticated;
grant select, insert, delete on public.package_training to authenticated;

create table if not exists public.school_training_packages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  family_id uuid not null,
  program_id uuid not null references public.training_programs(id) on delete restrict,
  from_year text check (from_year ~ '^\d{4}-\d{4}$'),
  to_year text check (to_year ~ '^\d{4}-\d{4}$'),
  stop_reason text check (stop_reason is null or length(stop_reason) <= 500),
  stopped_on date,
  note text not null default '' check (length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (org_id, family_id),
  constraint school_training_term check ((from_year is null) = (to_year is null) and (to_year is null or to_year >= from_year))
);
comment on table public.school_training_packages is 'Gói đào tạo của trường (222): program_id = bản đang giữ; from_year…to_year = gán riêng (trống = chỉ đi kèm gói STEM)';
create index if not exists school_training_packages_family on public.school_training_packages (family_id);
create index if not exists school_training_packages_program on public.school_training_packages (program_id);
alter table public.school_training_packages enable row level security;
drop policy if exists school_training_packages_read on public.school_training_packages;
create policy school_training_packages_read on public.school_training_packages for select to authenticated
  using ((select public.is_platform_admin()) or ((select public.is_staff()) and org_id in (select public.my_org_tree())));
-- Ghi chỉ qua hàm ở mục 4
revoke all on public.school_training_packages from anon, authenticated;
grant select on public.school_training_packages to authenticated;

-- ===== 2. Quyền dùng gói =====
-- Bản đã ban hành mới nhất của một gói (họ phiên bản) do KDI soạn
create or replace function public.training_family_latest(p_family uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from training_programs where family_id = p_family and is_package and not is_library and status = 'published'
     and org_id = public.platform_org_id() order by version_no desc limit 1
$$;
revoke all on function public.training_family_latest(uuid) from public, anon;
grant execute on function public.training_family_latest(uuid) to authenticated;

-- Trường × gói đào tạo kèm qua gói STEM còn hiệu lực hôm nay
create or replace function public.school_training_stem_live() returns table (org_id uuid, family_id uuid)
language sql stable security definer set search_path = public as $$
  select distinct sp.org_id, pt.family_id from school_packages sp join package_training pt on pt.package_id = sp.package_id
   where sp.stop_reason is null and public.school_package_usable(sp, public.school_year_of(current_date))
$$;
revoke all on function public.school_training_stem_live() from public, anon, authenticated;

-- Trường × gói đang dùng được hôm nay
create or replace function public.school_training_live() returns table (org_id uuid, family_id uuid, program_id uuid)
language sql stable security definer set search_path = public as $$
  select s.org_id, s.family_id, s.program_id from school_training_packages s
   where (s.stop_reason is null and public.school_year_of(current_date) between s.from_year and s.to_year)
      or (s.org_id, s.family_id) in (select l.org_id, l.family_id from school_training_stem_live() l)
$$;
revoke all on function public.school_training_live() from public, anon, authenticated;

-- Gói KDI mà tài khoản này đọc được nội dung bài (không gồm KDI: KDI đọc hết). Mọi phiên bản của gói đang có:
-- trường lập đợt phải chọn bản mới nhất, còn giao diện luôn hiện bản đang giữ.
create or replace function public.my_training_program_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with orgs as materialized (select public.my_org_tree() as id)
  select p.id from training_programs p
   where p.is_package and public.is_staff()
     and p.family_id in (select l.family_id from school_training_live() l where l.org_id in (select id from orgs))
  union
  select i.program_id from training_plan_items i join training_plans k on k.id = i.plan_id
   where public.is_staff() and (k.org_id in (select id from orgs)
      or exists (select 1 from training_plan_orgs o where o.plan_id = k.id and o.org_id in (select id from orgs)))
$$;
revoke all on function public.my_training_program_ids() from public, anon;
grant execute on function public.my_training_program_ids() to authenticated;

-- Bản đơn vị đang giữ (đọc được cả khi gói đã Ngừng dùng)
create or replace function public.my_training_held_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select l.program_id from school_training_live() l where public.is_staff() and l.org_id in (select public.my_org_tree())
$$;
revoke all on function public.my_training_held_ids() from public, anon;
grant execute on function public.my_training_held_ids() to authenticated;

-- ===== 3. Chính sách đọc =====
drop policy if exists training_programs_read on public.training_programs;
create policy training_programs_read on public.training_programs for select to authenticated
  using (public.training_can_write(org_id) or public.is_platform_admin()
         or (org_id = public.my_org_id() and public.has_perm('training', 'view'))
         or (status in ('published', 'superseded') and public.training_program_visible(id))
         or id in (select public.my_training_held_ids()));

drop policy if exists training_units_read on public.training_program_units;
create policy training_units_read on public.training_program_units for select to authenticated
  using (exists (select 1 from training_programs p where p.id = program_id
                  and (not p.is_package or p.org_id is distinct from (select public.platform_org_id())
                       or p.org_id = (select public.my_org_id()) or (select public.is_platform_admin())
                       or p.id in (select public.my_training_program_ids()))));

-- Dàn bài (không có nội dung) của các gói / chương trình tài khoản này thấy được; `open` = đọc được nội dung bài.
-- Trường, Sở không thấy số phiên bản bài: les_version chỉ còn 0 (KDI đang soạn) / 1 (đã ban hành).
create or replace function public.training_units_outline(p_programs uuid[] default null)
returns table (id uuid, program_id uuid, parent_id uuid, kind text, seq int, title text, hours numeric, mode text, has_test boolean,
               objective text, competency_codes text[], les_version int, source_id uuid, open boolean)
language sql stable security definer set search_path = public as $$
  with ps as materialized (
    select p.id, (public.is_platform_admin() or not p.is_package or p.org_id <> public.platform_org_id() or p.org_id = public.my_org_id()
                  or p.id in (select public.my_training_program_ids())) as open
      from training_programs p
     where not p.is_library and (p_programs is null or p.id = any(p_programs)) and public.is_staff()
       and (public.is_platform_admin() or public.training_can_write(p.org_id)
            or (p.org_id = public.my_org_id() and public.has_perm('training', 'view'))
            or (p.status in ('published', 'superseded') and public.training_program_visible(p.id))
            or p.id in (select public.my_training_held_ids())))
  select u.id, u.program_id, u.parent_id, u.kind, u.seq, u.title, u.hours, u.mode, u.has_test,
         case when ps.open then u.objective end, u.competency_codes,
         case when public.is_platform_admin() then u.les_version else least(u.les_version, 1) end, u.source_id, ps.open
    from ps join training_program_units u on u.program_id = ps.id
   order by u.id
$$;
revoke all on function public.training_units_outline(uuid[]) from public, anon;
grant execute on function public.training_units_outline(uuid[]) to authenticated;

-- ===== 4. Gán, gia hạn, ngừng, chuyển lên (chỉ KDI) =====
create or replace function public.school_training_kdi() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI gán gói đào tạo' using errcode = '42501'; end if;
end $$;
revoke all on function public.school_training_kdi() from public, anon, authenticated;

create or replace function public.school_training_log(s school_training_packages, p_action text, p_text text, p_note text default '') returns void
language sql security definer set search_path = public as $$
  select public.school_package_log_add(s.org_id, null, p_action,
    'Gói đào tạo ' || coalesce((select title from training_programs where id = s.program_id), '') || ': ' || p_text, null, p_note)
$$;
revoke all on function public.school_training_log(school_training_packages, text, text, text) from public, anon, authenticated;

-- Gán riêng một gói cho nhiều trường. Trường đang giữ bản cũ và còn dùng thì giữ bản; trường mới hoặc đã hết hạn nhận bản mới nhất.
create or replace function public.school_training_assign(p_family uuid, p_orgs uuid[], p_from text, p_to text, p_note text default '') returns int
language plpgsql security definer set search_path = public as $$
declare v uuid := public.training_family_latest(p_family); o uuid; s school_training_packages; n int := 0; live boolean;
begin
  perform public.school_training_kdi();
  if v is null then raise exception 'Gói đào tạo chưa đưa vào dùng hoặc đã ngừng dùng' using errcode = '22023'; end if;
  if p_from is null or p_to is null or p_from !~ '^\d{4}-\d{4}$' or p_to !~ '^\d{4}-\d{4}$' or p_to < p_from then
    raise exception 'Thời hạn không hợp lệ' using errcode = '22023';
  end if;
  foreach o in array coalesce(p_orgs, '{}') loop
    if not exists (select 1 from organizations g where g.id = o and g.type = 'school') then
      raise exception 'Chỉ gán gói cho trường' using errcode = '22023';
    end if;
    live := exists (select 1 from school_training_live() l where l.org_id = o and l.family_id = p_family);
    insert into school_training_packages as t (org_id, family_id, program_id, from_year, to_year, note)
      values (o, p_family, v, p_from, p_to, btrim(coalesce(p_note, '')))
    on conflict (org_id, family_id) do update set from_year = excluded.from_year, to_year = excluded.to_year, note = excluded.note,
      stop_reason = null, stopped_on = null, updated_at = now(), program_id = case when live then t.program_id else excluded.program_id end
    returning * into s;
    perform public.school_training_log(s, 'assign', 'gán riêng ' || p_from || case when p_to <> p_from then ' → ' || p_to else '' end, p_note);
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.school_training_renew(p_ids uuid[], p_years int) returns int
language plpgsql security definer set search_path = public as $$
declare s school_training_packages; n int := 0;
begin
  perform public.school_training_kdi();
  if p_years is null or p_years not between 1 and 10 then raise exception 'Số năm gia hạn từ 1 tới 10' using errcode = '22023'; end if;
  for s in select * from school_training_packages where id = any(p_ids) for update loop
    if s.to_year is null then raise exception 'Gói đi kèm gói STEM: gia hạn ở gói STEM của trường' using errcode = '22023'; end if;
    if s.stop_reason is not null then raise exception 'Gói đã ngừng, bật lại trước khi gia hạn' using errcode = '22023'; end if;
    update school_training_packages set to_year = public.school_year_add(s.to_year, p_years), updated_at = now() where id = s.id returning * into s;
    perform public.school_training_log(s, 'renew', 'gia hạn tới ' || s.to_year);
    n := n + 1;
  end loop;
  return n;
end $$;

-- p_reason trống = bật lại
create or replace function public.school_training_stop(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s school_training_packages; r text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.school_training_kdi();
  select * into s from school_training_packages where id = p_id for update;
  if s.id is null then raise exception 'Không tìm thấy gói của trường' using errcode = 'P0002'; end if;
  if s.to_year is null then raise exception 'Gói đi kèm gói STEM: ngừng ở gói STEM của trường' using errcode = '22023'; end if;
  update school_training_packages set stop_reason = r, stopped_on = case when r is null then null else current_date end, updated_at = now()
   where id = p_id returning * into s;
  perform public.school_training_log(s, case when r is null then 'resume' else 'stop' end, coalesce('ngừng: ' || r, 'bật lại'));
end $$;

-- Bỏ gán riêng (gán nhầm). Còn đi kèm gói STEM thì chỉ bỏ phần gán riêng
create or replace function public.school_training_unassign(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s school_training_packages;
begin
  perform public.school_training_kdi();
  select * into s from school_training_packages where id = p_id for update;
  if s.id is null then raise exception 'Không tìm thấy gói của trường' using errcode = 'P0002'; end if;
  if s.to_year is null then raise exception 'Gói đi kèm gói STEM: không có phần gán riêng để bỏ' using errcode = '22023'; end if;
  perform public.school_training_log(s, 'unassign', 'bỏ gán riêng');
  if exists (select 1 from school_packages sp join package_training pt on pt.package_id = sp.package_id
              where sp.org_id = s.org_id and pt.family_id = s.family_id) then
    update school_training_packages set from_year = null, to_year = null, stop_reason = null, stopped_on = null, updated_at = now() where id = p_id;
  else
    delete from school_training_packages where id = p_id;
  end if;
end $$;

-- Chuyển lên bản đã ban hành mới nhất; trả về số trường đã chuyển
create or replace function public.school_training_upgrade(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare s school_training_packages; v uuid; a int; b int; n int := 0;
begin
  perform public.school_training_kdi();
  for s in select * from school_training_packages where id = any(p_ids) for update loop
    v := public.training_family_latest(s.family_id);
    continue when v is null or v = s.program_id;
    select version_no into a from training_programs where id = s.program_id;
    select version_no into b from training_programs where id = v;
    continue when b <= a;
    update school_training_packages set program_id = v, updated_at = now() where id = s.id returning * into s;
    perform public.school_training_log(s, 'upgrade', 'chuyển v' || a || ' → v' || b);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Trường áp dụng: KDI mọi trường, Sở trường thuộc Sở, trường chính mình
create or replace function public.school_training_list()
returns table (id uuid, org_id uuid, org_name text, level text, province_name text, family_id uuid, title text, program_id uuid, version_no int,
               latest_id uuid, latest_no int, from_year text, to_year text, stop_reason text, stopped_on date, note text,
               stem jsonb, state text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  with live as materialized (select l.org_id, l.family_id from school_training_live() l), y as (select public.school_year_of(current_date) as y)
  select s.id, s.org_id, o.name, o.level, pv.name, s.family_id, p.title, s.program_id, p.version_no,
         lt.id, lt.version_no, s.from_year, s.to_year, s.stop_reason, s.stopped_on, s.note, coalesce(st.j, '[]'::jsonb),
         case when (s.org_id, s.family_id) in (select live.org_id, live.family_id from live) then 'live'
              when s.stop_reason is not null then 'stopped'
              when s.from_year > y.y or exists (select 1 from jsonb_array_elements(st.j) e where (e->>'pending')::boolean) then 'pending'
              else 'expired' end,
         s.created_at
    from school_training_packages s cross join y
    join organizations o on o.id = s.org_id
    join training_programs p on p.id = s.program_id
    left join training_programs lt on lt.id = public.training_family_latest(s.family_id)
    left join organizations pv on pv.id = public.org_ancestor_of_type(o.id, 'province')
    left join lateral (select jsonb_agg(jsonb_build_object('name', k.name, 'from_year', sp.school_year, 'to_year', sp.to_year,
                                'live', sp.stop_reason is null and public.school_package_usable(sp, y.y),
                                'pending', sp.stop_reason is null and (sp.school_year > y.y or coalesce(sp.activated_on > current_date, false))) order by sp.to_year desc) as j
                         from school_packages sp join package_training pt on pt.package_id = sp.package_id join program_packages k on k.id = sp.package_id
                        where sp.org_id = s.org_id and pt.family_id = s.family_id) st on true
   where public.is_platform_admin() or (public.is_staff() and s.org_id in (select public.my_org_tree()))
   order by o.name, p.title, s.id
$$;

-- Trường chưa có gói đào tạo của đợt (cảnh báo khi gán trường, không chặn)
create or replace function public.training_plan_no_package(p_plan uuid, p_orgs uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  with live as materialized (select l.org_id, l.family_id from school_training_live() l)
  select o from unnest(coalesce(p_orgs, '{}')) o
   where public.training_plan_can_manage(p_plan) and (public.is_platform_admin() or o in (select public.my_org_tree()))
     and exists (select 1 from training_plan_items i join training_programs p on p.id = i.program_id
                  where i.plan_id = p_plan and p.is_package and p.org_id = public.platform_org_id()
                    and not exists (select 1 from live l where l.org_id = o and l.family_id = p.family_id))
$$;

do $$ declare f text; begin
  foreach f in array array['school_training_assign(uuid, uuid[], text, text, text)', 'school_training_renew(uuid[], int)', 'school_training_stop(uuid, text)',
    'school_training_unassign(uuid)', 'school_training_upgrade(uuid[])', 'school_training_list()', 'training_plan_no_package(uuid, uuid[])'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- ===== 5. Đi kèm gói STEM: có gói STEM thì có dòng gói đào tạo (giữ bản mới nhất lúc đó) =====
create or replace function public.school_training_sync(p_org uuid default null, p_family uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into school_training_packages (org_id, family_id, program_id)
    select distinct sp.org_id, pt.family_id, public.training_family_latest(pt.family_id)
      from school_packages sp join package_training pt on pt.package_id = sp.package_id
     where (p_org is null or sp.org_id = p_org) and (p_family is null or pt.family_id = p_family)
       and sp.stop_reason is null and sp.to_year >= public.school_year_of(current_date)
       and (sp.ends_on is null or sp.ends_on >= current_date)
       and public.training_family_latest(pt.family_id) is not null
  on conflict (org_id, family_id) do nothing
$$;
revoke all on function public.school_training_sync(uuid, uuid) from public, anon, authenticated;

create or replace function public.school_training_sync_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'school_packages' then perform public.school_training_sync(new.org_id, null);
  elsif tg_table_name = 'package_training' then perform public.school_training_sync(null, new.family_id);
  elsif new.is_package then perform public.school_training_sync(null, new.family_id);   -- gói vừa đưa vào dùng
  end if;
  return null;
end $$;
revoke all on function public.school_training_sync_trg() from public, anon, authenticated;
drop trigger if exists school_packages_training on public.school_packages;
create trigger school_packages_training after insert or update on public.school_packages for each row execute function public.school_training_sync_trg();
drop trigger if exists package_training_sync on public.package_training;
create trigger package_training_sync after insert on public.package_training for each row execute function public.school_training_sync_trg();
drop trigger if exists training_programs_school_sync on public.training_programs;
create trigger training_programs_school_sync after update of status on public.training_programs for each row
  when (new.status = 'published' and old.status is distinct from 'published') execute function public.school_training_sync_trg();

-- Chỉ kèm gói đào tạo của KDI
create or replace function public.package_training_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from training_programs where family_id = new.family_id and is_package and not is_library and org_id = public.platform_org_id()) then
    raise exception 'Không tìm thấy gói đào tạo' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function public.package_training_guard() from public, anon, authenticated;
drop trigger if exists package_training_guard on public.package_training;
create trigger package_training_guard before insert on public.package_training for each row execute function public.package_training_guard();

-- ===== 6. Đợt đào tạo =====
-- Trường đang giữ bản cũ vào đợt dùng bản mới hơn: tự lên bản của đợt (cả khi đợt chuyển phiên bản, 126)
create or replace function public.school_training_plan_bump(p_plan uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record; s school_training_packages;
begin
  for r in select t.id, p.id as prog, p.version_no as b, h.version_no as a
             from training_plans k join training_plan_items i on i.plan_id = k.id join training_programs p on p.id = i.program_id and p.is_package
             join school_training_packages t on t.family_id = p.family_id
              and (t.org_id = k.org_id or exists (select 1 from training_plan_orgs o where o.plan_id = k.id and o.org_id = t.org_id))
             join training_programs h on h.id = t.program_id
            where k.id = p_plan and k.pub_status <> 'draft' and p.version_no > h.version_no loop
    update school_training_packages set program_id = r.prog, updated_at = now() where id = r.id returning * into s;
    perform public.school_training_log(s, 'upgrade', 'tự chuyển v' || r.a || ' → v' || r.b || ' khi vào đợt đào tạo');
  end loop;
end $$;
revoke all on function public.school_training_plan_bump(uuid) from public, anon, authenticated;

create or replace function public.school_training_bump_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'training_plans' then perform public.school_training_plan_bump(new.id);
  else perform public.school_training_plan_bump(new.plan_id); end if;
  return null;
end $$;
revoke all on function public.school_training_bump_trg() from public, anon, authenticated;
drop trigger if exists training_plan_orgs_bump on public.training_plan_orgs;
create trigger training_plan_orgs_bump after insert on public.training_plan_orgs for each row execute function public.school_training_bump_trg();
drop trigger if exists training_plan_items_bump on public.training_plan_items;
create trigger training_plan_items_bump after insert or update of program_id on public.training_plan_items for each row execute function public.school_training_bump_trg();
drop trigger if exists training_plans_bump on public.training_plans;
create trigger training_plans_bump after update of pub_status on public.training_plans for each row
  when (new.pub_status is distinct from old.pub_status) execute function public.school_training_bump_trg();

-- Đợt do trường / Sở lập: chỉ chọn gói KDI mà đơn vị (hoặc một trường trực thuộc) đang có
create or replace function public.training_plan_items_package() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_org uuid; p training_programs;
begin
  select org_id into v_org from training_plans where id = new.plan_id;
  select * into p from training_programs where id = new.program_id;
  if v_org is null or p.id is null or not p.is_package or p.org_id <> public.platform_org_id() or v_org = public.platform_org_id() then return new; end if;
  if tg_op = 'UPDATE' and exists (select 1 from training_programs o where o.id = old.program_id and o.family_id = p.family_id) then return new; end if;
  if not exists (select 1 from school_training_live() l where l.family_id = p.family_id and public.org_in_tree(l.org_id, v_org)) then
    raise exception 'Đơn vị chưa có gói đào tạo "%": liên hệ KDI để được gán gói', p.title using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function public.training_plan_items_package() from public, anon, authenticated;
drop trigger if exists training_plan_items_package on public.training_plan_items;
create trigger training_plan_items_package before insert or update of program_id on public.training_plan_items
  for each row execute function public.training_plan_items_package();

-- ===== 7. Tệp tài liệu của bài: cùng quy tắc với nội dung bài =====
CREATE OR REPLACE FUNCTION public.learning_file_readable(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- 106: tài liệu tập huấn (nội dung của chương trình tập huấn đã phát hành), chỉ nhân sự; 222: gói KDI chỉ đơn vị đang có gói / có đợt (kể cả bản trường đang giữ)
    or (public.is_staff() and exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                where p.status in ('published', 'superseded') and u.detail->'docs' @> jsonb_build_array(jsonb_build_object('file', p_name))
                  and (not p.is_package or p.org_id is distinct from public.platform_org_id() or public.is_platform_admin()
                       or p.org_id = public.my_org_id() or p.id in (select public.my_training_program_ids())))
        )
    -- 164: tệp nội dung chủ đề của khung chương trình KDI; 184: nhân sự trường chỉ tải chủ đề thuộc gói đang dùng
    or (public.is_staff() and exists (select 1 from program_topic_items x where x.file_path = p_name) and public.topic_file_allowed(p_name))
    -- 206: ảnh sản phẩm của chủ đề, cùng quyền với nội dung chủ đề (201: KDI tất cả; trường, Sở chủ đề thuộc gói đang dùng)
    or (public.is_staff() and exists (select 1 from program_topics t where p_name = any(t.product_images) and public.topic_content_allowed(t.id))), false)
$function$;

-- ===== 8. Dữ liệu cũ: trường đã có đợt (được giao hoặc tự lập) dùng gói KDI → gán riêng, đúng bản của đợt, tới hết năm học hiện tại =====
insert into public.school_training_packages (org_id, family_id, program_id, from_year, to_year, note)
  select distinct on (x.org_id, p.family_id) x.org_id, p.family_id, p.id, public.school_year_of(current_date), public.school_year_of(current_date), 'Từ đợt đào tạo đã có (222)'
    from (select o.org_id, o.plan_id from public.training_plan_orgs o join public.training_plans k on k.id = o.plan_id where k.pub_status <> 'draft'
          union select k.org_id, k.id from public.training_plans k join public.organizations g on g.id = k.org_id and g.type = 'school' where k.pub_status <> 'draft') x
    join public.training_plan_items i on i.plan_id = x.plan_id
    join public.training_programs p on p.id = i.program_id and p.is_package and not p.is_library and p.org_id = public.platform_org_id()
   order by x.org_id, p.family_id, p.version_no desc
on conflict (org_id, family_id) do nothing;

notify pgrst, 'reload schema';
