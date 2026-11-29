-- 171: Bản phân phối của trường (quy trình v260, bước 4–5) và 4 cách áp dụng phiên bản mới.
-- • ppct_school_plans: mỗi trường × năm học × khối một bản ghi nhỏ, chỉ ghi trường đang dùng bản chuẩn nào, phiên bản nào.
--   Nội dung, thứ tự, số tiết luôn lấy theo bản chuẩn; chủ đề "Trường chọn" trường không chọn (school_package_skips) thì bỏ và lịch dồn lên.
--   Tuần nghỉ, dời tuần, tiết đã dạy của trường làm ở bước sau.
-- • Tự tạo: khi KDI gán gói cho trường (school_packages) hoặc khi phát hành bản chuẩn, mỗi khối trường dùng gói đó có một bản theo
--   bản chuẩn đã phát hành mới nhất. Đổi / nâng cấp gói thì bản của khối chuyển sang bản chuẩn của gói mới.
-- • Phát hành phiên bản mới (v2, v3…): trường không tự lên. KDI chọn một trong 4 cách, cho tất cả hoặc một số trường:
--     now        Áp dụng ngay
--     next_term  Từ học kỳ sau (tự chuyển khi tới ngày bắt đầu HK II trong năm học của trường)
--     next_year  Từ năm học sau (năm nay giữ bản cũ; KDI nhân bản sang năm học sau)
--     confirm    Để trường xác nhận (có thể đặt hạn; quá hạn thì tự áp dụng)
-- Cần chạy sau 170.

create table if not exists ppct_school_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  school_year text not null check (school_year ~ '^\d{4}-\d{4}$'),
  grade int not null check (grade between 1 and 12),
  package_id uuid not null references program_packages(id) on delete cascade,
  plan_id uuid not null references ppct_plans(id) on delete restrict,
  pending_plan_id uuid references ppct_plans(id) on delete set null,
  pending_mode text check (pending_mode in ('next_term', 'confirm')),
  pending_deadline date,
  pending_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, school_year, grade)
);
create index if not exists ppct_school_plans_plan on ppct_school_plans (plan_id);
create index if not exists ppct_school_plans_pending on ppct_school_plans (pending_plan_id) where pending_plan_id is not null;
comment on table ppct_school_plans is 'Bản phân phối của trường: khối của trường dùng bản chuẩn nào, phiên bản nào; bản mới đang chờ áp dụng (171)';

alter table ppct_plans add column if not exists apply_mode text check (apply_mode in ('now', 'next_term', 'next_year', 'confirm'));
alter table ppct_plans add column if not exists apply_orgs uuid[];
alter table ppct_plans add column if not exists apply_deadline date;
comment on column ppct_plans.apply_mode is 'Cách áp dụng khi phát hành phiên bản mới cho trường đang dùng bản cũ (171)';
comment on column ppct_plans.apply_orgs is 'Trường được áp dụng; trống = tất cả trường đang dùng';

alter table ppct_school_plans enable row level security;
drop policy if exists ppct_school_plans_read on ppct_school_plans;
create policy ppct_school_plans_read on ppct_school_plans for select to authenticated
  using (public.is_platform_admin() or (public.is_staff() and org_id in (select public.my_org_tree())));
drop policy if exists ppct_school_plans_write on ppct_school_plans;
create policy ppct_school_plans_write on ppct_school_plans for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select on ppct_school_plans to authenticated;
grant insert, update, delete on ppct_school_plans to authenticated;

-- ===== Đồng bộ bản của trường theo gói đã gán =====
-- p_org trống = mọi trường. Trả về số bản tạo mới / đổi gói.
create or replace function public.ppct_school_sync(p_org uuid default null)
returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; k int;
begin
  -- Khối trường đang dùng gói nào (bản gán còn hiệu lực)
  create temp table if not exists _ppct_want (org_id uuid, school_year text, grade int, package_id uuid, plan_id uuid) on commit drop;
  delete from _ppct_want;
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

create or replace function public.ppct_school_sync_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.ppct_school_sync(coalesce(new.org_id, old.org_id));
  return null;
end $$;
drop trigger if exists school_packages_ppct_sync on school_packages;
create trigger school_packages_ppct_sync after insert or update or delete on school_packages
  for each row execute function public.ppct_school_sync_trg();

-- ===== Áp dụng bản chờ đã tới hạn =====
-- next_term: tới ngày bắt đầu HK II của năm học (academic_years của trường, term chứa "II" hoặc "2").
-- confirm có hạn: quá hạn thì tự áp dụng.
create or replace function public.ppct_school_apply_due(p_org uuid default null)
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update ppct_school_plans s set plan_id = s.pending_plan_id, pending_plan_id = null, pending_mode = null,
         pending_deadline = null, pending_at = null, updated_at = now()
   where s.pending_plan_id is not null and (p_org is null or s.org_id = p_org)
     and ((s.pending_mode = 'confirm' and s.pending_deadline is not null and s.pending_deadline < current_date)
       or (s.pending_mode = 'next_term' and exists (select 1 from academic_years a where a.org_id = s.org_id and a.name = s.school_year
             and (a.term ~* '(II|2)\s*$') and a.starts_on is not null and a.starts_on <= current_date)));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.ppct_school_apply_due(uuid) from public, anon;
grant execute on function public.ppct_school_apply_due(uuid) to authenticated;

-- ===== Trường xác nhận lên phiên bản mới =====
create or replace function public.ppct_school_accept(p_school_plan uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare s ppct_school_plans;
begin
  select * into s from ppct_school_plans where id = p_school_plan;
  if s.id is null or s.pending_plan_id is null then raise exception 'Không có phiên bản mới chờ áp dụng' using errcode = '22023'; end if;
  if not (public.is_platform_admin() or public.curriculum_can_write(s.org_id, 'edit')) then
    raise exception 'Bạn không xác nhận được cho trường này' using errcode = '42501';
  end if;
  update ppct_school_plans set plan_id = pending_plan_id, pending_plan_id = null, pending_mode = null,
         pending_deadline = null, pending_at = null, updated_at = now() where id = s.id;
end $$;
revoke all on function public.ppct_school_accept(uuid) from public, anon;
grant execute on function public.ppct_school_accept(uuid) to authenticated;

-- ===== Phát hành (thay bản của 170): thêm cách áp dụng cho trường đang dùng bản cũ =====
drop function if exists public.ppct_plan_publish(uuid[]);
create or replace function public.ppct_plan_publish(p_plans uuid[], p_mode text default 'now', p_orgs uuid[] default null, p_deadline date default null)
returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI phát hành bản phân phối chuẩn' using errcode = '42501'; end if;
  if p_mode not in ('now', 'next_term', 'next_year', 'confirm') then raise exception 'Cách áp dụng không hợp lệ' using errcode = '22023'; end if;
  perform set_config('app.ppct_plan_status', 'on', true);
  for r in select * from ppct_plans where id = any(p_plans) and status = 'draft' loop
    if not exists (select 1 from ppct_plan_items i where i.plan_id = r.id) then
      raise exception '% chưa có chủ đề nào, chưa phát hành được', r.name using errcode = '22023';
    end if;
    update ppct_plans set status = 'superseded'
     where package_id = r.package_id and grade = r.grade and school_year = r.school_year and status = 'published';
    update ppct_plans set status = 'published', published_at = now(), published_by = auth.uid(),
           apply_mode = p_mode, apply_orgs = p_orgs, apply_deadline = case when p_mode = 'confirm' then p_deadline end
     where id = r.id;
    -- Trường đang dùng bản cũ của chuỗi này
    if p_mode = 'now' then
      update ppct_school_plans s set plan_id = r.id, pending_plan_id = null, pending_mode = null, pending_deadline = null, pending_at = null, updated_at = now()
       where s.package_id = r.package_id and s.grade = r.grade and s.school_year = r.school_year and s.plan_id <> r.id
         and (p_orgs is null or s.org_id = any(p_orgs));
    elsif p_mode in ('next_term', 'confirm') then
      update ppct_school_plans s set pending_plan_id = r.id, pending_mode = p_mode,
             pending_deadline = case when p_mode = 'confirm' then p_deadline end, pending_at = now(), updated_at = now()
       where s.package_id = r.package_id and s.grade = r.grade and s.school_year = r.school_year and s.plan_id <> r.id
         and (p_orgs is null or s.org_id = any(p_orgs));
    end if;
    n := n + 1;
  end loop;
  perform set_config('app.ppct_plan_status', 'off', true);
  -- Trường đã gán gói nhưng chưa có bản (bản chuẩn vừa phát hành lần đầu) nhận ngay
  perform public.ppct_school_sync(null);
  return n;
end $$;
revoke all on function public.ppct_plan_publish(uuid[], text, uuid[], date) from public, anon;
grant execute on function public.ppct_plan_publish(uuid[], text, uuid[], date) to authenticated;

-- ===== Nhân bản sang năm học khác (dùng cho "Từ năm học sau") =====
create or replace function public.ppct_plan_copy_year(p_plan uuid, p_year text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare s ppct_plans; v_new uuid; v_ver int;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI soạn bản phân phối chuẩn' using errcode = '42501'; end if;
  select * into s from ppct_plans where id = p_plan;
  if s.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if exists (select 1 from ppct_plans where package_id = s.package_id and grade = s.grade and school_year = p_year and status = 'draft') then
    raise exception 'Năm học % đã có bản nháp của gói và khối này', p_year using errcode = '22023';
  end if;
  select coalesce(max(version), 0) + 1 into v_ver from ppct_plans where package_id = s.package_id and grade = s.grade and school_year = p_year;
  insert into ppct_plans (package_id, grade, school_year, version, status, name, weeks_hk1, weeks_hk2, periods_per_week, rest_weeks, note)
  values (s.package_id, s.grade, p_year, v_ver, 'draft', s.name, s.weeks_hk1, s.weeks_hk2, s.periods_per_week, s.rest_weeks, s.note)
  returning id into v_new;
  insert into ppct_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
  select v_new, seq, track_code, slot, topic_id, periods, week_from, week_to from ppct_plan_items where plan_id = p_plan;
  return v_new;
end $$;
revoke all on function public.ppct_plan_copy_year(uuid, text) from public, anon;
grant execute on function public.ppct_plan_copy_year(uuid, text) to authenticated;

-- Trường đã gán gói trước khi có migration này
select public.ppct_school_sync(null);

notify pgrst, 'reload schema';
