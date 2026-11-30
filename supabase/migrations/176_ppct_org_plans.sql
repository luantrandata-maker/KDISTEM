-- 176: Phương án 1 · Phân phối chương trình theo trường (thiết kế pa1-moi-*).
-- Trường được gán gói (school_packages) tự tạo phân phối cho từng khối từ chủ đề của gói; KDI tạo giúp được.
-- Không có bản chuẩn của KDI: trường xếp chủ đề vào tuần, đánh dấu tuần nghỉ, đổi số tiết.
-- Quy trình mỗi khối: Nháp → Gửi duyệt → Ban giám hiệu trường Duyệt (ban hành, báo giáo viên) hoặc Trả lại (sửa, gửi lại).
-- Người duyệt: quản trị trường (is_admin), cán bộ có quyền duyệt chương trình (curriculum · approve) của chính trường đó, hoặc KDI.
-- Bản đã ban hành mà sửa thì về Nháp và phải duyệt lại.
-- • ppct_org_plans: một bản cho mỗi Trường × Gói × Khối × Năm học. ppct_org_plan_items: chủ đề xếp vào tuần (như 170).
-- • ppct_org_plan_log: lịch sử tạo, gửi duyệt, duyệt, trả lại (ghi người làm, KDI hay trường, lời nhắn).
-- Đọc: KDI, cán bộ của trường có quyền soạn chương trình; giáo viên trong trường chỉ thấy bản đã ban hành.
-- Ghi: qua các hàm bên dưới. Cần chạy sau 173.

create table if not exists ppct_org_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  package_id uuid not null references program_packages(id) on delete cascade,
  grade int not null check (grade between -3 and 12),
  school_year text not null check (school_year ~ '^\d{4}-\d{4}$'),
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  weeks_hk1 int not null default 18 check (weeks_hk1 between 1 and 30),
  weeks_hk2 int not null default 17 check (weeks_hk2 between 1 and 30),
  periods_per_week int not null default 1 check (periods_per_week between 1 and 20),
  rest_weeks jsonb not null default '[]'::jsonb,   -- [{ "week": 9, "label": "Thi giữa HK1", "own": true }]
  note text not null default '',
  submitted_at timestamptz,
  submitted_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz,
  reviewed_by uuid references profiles(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_by_kdi boolean not null default false,
  created_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (org_id, package_id, grade, school_year)
);
create index if not exists ppct_org_plans_year on ppct_org_plans (school_year, org_id);
comment on table ppct_org_plans is 'Phân phối chương trình của trường theo Gói × Khối × Năm học, trường hoặc KDI soạn, KDI duyệt (176)';

create table if not exists ppct_org_plan_items (
  plan_id uuid not null references ppct_org_plans(id) on delete cascade,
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

create table if not exists ppct_org_plan_log (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references ppct_org_plans(id) on delete cascade,
  action text not null check (action in ('create', 'submit', 'approve', 'reject', 'reopen')),
  note text not null default '',
  by_id uuid references profiles(id) on delete set null default auth.uid(),
  by_name text not null default '',
  by_kdi boolean not null default false,
  at timestamptz not null default now()
);
create index if not exists ppct_org_plan_log_plan on ppct_org_plan_log (plan_id, at desc);

-- Ai duyệt được: ban giám hiệu / người có quyền duyệt chương trình của chính trường, và KDI
create or replace function public.ppct_org_can_approve(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin()
      or coalesce(p_org = public.my_org_id() and public.is_staff() and (public.is_admin() or public.has_perm('curriculum', 'approve')), false)
$$;
revoke all on function public.ppct_org_can_approve(uuid) from public, anon;
grant execute on function public.ppct_org_can_approve(uuid) to authenticated;

-- Ai soạn được: KDI, hoặc cán bộ của trường có quyền soạn chương trình
create or replace function public.ppct_org_can(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or public.curriculum_can_write(p_org, 'edit')
$$;
revoke all on function public.ppct_org_can(uuid) from public, anon;
grant execute on function public.ppct_org_can(uuid) to authenticated;

alter table ppct_org_plans enable row level security;
alter table ppct_org_plan_items enable row level security;
alter table ppct_org_plan_log enable row level security;
drop policy if exists ppct_org_plans_read on ppct_org_plans;
create policy ppct_org_plans_read on ppct_org_plans for select to authenticated
  using (public.ppct_org_can(org_id) or public.ppct_org_can_approve(org_id) or (status = 'approved' and org_id in (select public.my_org_tree())));
drop policy if exists ppct_org_plan_items_read on ppct_org_plan_items;
create policy ppct_org_plan_items_read on ppct_org_plan_items for select to authenticated
  using (exists (select 1 from ppct_org_plans p where p.id = plan_id));
drop policy if exists ppct_org_plan_log_read on ppct_org_plan_log;
create policy ppct_org_plan_log_read on ppct_org_plan_log for select to authenticated
  using (exists (select 1 from ppct_org_plans p where p.id = plan_id and (public.ppct_org_can(p.org_id) or public.ppct_org_can_approve(p.org_id))));
grant select on ppct_org_plans, ppct_org_plan_items, ppct_org_plan_log to authenticated;

create or replace function public.ppct_org_log(p_plan uuid, p_action text, p_note text default '') returns void
language sql security definer set search_path = public as $$
  insert into ppct_org_plan_log (plan_id, action, note, by_id, by_name, by_kdi)
  values (p_plan, p_action, btrim(coalesce(p_note, '')), auth.uid(),
          coalesce((select full_name from profiles where id = auth.uid()), ''), public.is_platform_admin())
$$;
revoke all on function public.ppct_org_log(uuid, text, text) from public, anon, authenticated;

-- Ghi thông tin + toàn bộ chủ đề (giao diện tự xếp tuần rồi gửi lên)
create or replace function public.ppct_org_write(p_plan uuid, p_meta jsonb, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_weeks int;
begin
  if p_meta is not null then
    update ppct_org_plans set
      name = coalesce(nullif(btrim(p_meta->>'name'), ''), name),
      weeks_hk1 = coalesce((p_meta->>'weeks_hk1')::int, weeks_hk1),
      weeks_hk2 = coalesce((p_meta->>'weeks_hk2')::int, weeks_hk2),
      periods_per_week = coalesce((p_meta->>'periods_per_week')::int, periods_per_week),
      rest_weeks = coalesce(p_meta->'rest_weeks', rest_weeks),
      note = coalesce(btrim(p_meta->>'note'), note)
    where id = p_plan;
  end if;
  if p_items is not null then
    select weeks_hk1 + weeks_hk2 into v_weeks from ppct_org_plans where id = p_plan;
    if exists (select 1 from jsonb_array_elements(p_items) x where (x->>'week_to')::int > v_weeks) then
      raise exception 'Có chủ đề vượt số tuần học (% tuần)', v_weeks using errcode = '23514';
    end if;
    delete from ppct_org_plan_items where plan_id = p_plan;
    insert into ppct_org_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
    select p_plan, (x->>'seq')::int, x->>'track_code', (x->>'slot')::int, (x->>'topic_id')::uuid,
           (x->>'periods')::int, (x->>'week_from')::int, (x->>'week_to')::int
      from jsonb_array_elements(p_items) x;
  end if;
  update ppct_org_plans set updated_at = now(), updated_by = auth.uid() where id = p_plan;
end $$;
revoke all on function public.ppct_org_write(uuid, jsonb, jsonb) from public, anon, authenticated;

-- ===== Tạo từ gói (trường hoặc KDI tạo giúp) =====
create or replace function public.ppct_org_create(p_org uuid, p_package uuid, p_grade int, p_year text, p_meta jsonb, p_items jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.ppct_org_can(p_org) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if not exists (select 1 from school_packages s where s.org_id = p_org and s.package_id = p_package and s.school_year = p_year
                   and p_grade = any(s.grades) and s.ends_on is null) then
    raise exception 'Trường chưa được gán gói này cho khối %', p_grade using errcode = '22023';
  end if;
  insert into ppct_org_plans (org_id, package_id, grade, school_year, name, created_by_kdi)
  values (p_org, p_package, p_grade, p_year, coalesce(nullif(btrim(p_meta->>'name'), ''), 'Khối ' || p_grade), public.is_platform_admin())
  returning id into v_id;
  perform public.ppct_org_write(v_id, p_meta, p_items);
  perform public.ppct_org_log(v_id, 'create', '');
  return v_id;
end $$;
revoke all on function public.ppct_org_create(uuid, uuid, int, text, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_org_create(uuid, uuid, int, text, jsonb, jsonb) to authenticated;

-- ===== Lưu: đang chờ duyệt thì không sửa được; đã ban hành mà sửa thì về Nháp =====
create or replace function public.ppct_org_save(p_plan uuid, p_meta jsonb, p_items jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status = 'pending' then raise exception 'Bản đang chờ KDI duyệt, chưa sửa được' using errcode = '22023'; end if;
  perform public.ppct_org_write(p_plan, p_meta, p_items);
  if p.status = 'approved' then
    update ppct_org_plans set status = 'draft' where id = p_plan;
    perform public.ppct_org_log(p_plan, 'reopen', 'Sửa bản đã ban hành');
    return 'draft';
  end if;
  return p.status;
end $$;
revoke all on function public.ppct_org_save(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_org_save(uuid, jsonb, jsonb) to authenticated;

-- ===== Gửi duyệt =====
create or replace function public.ppct_org_submit(p_plan uuid, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; t record;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status not in ('draft', 'rejected') then raise exception 'Bản không ở trạng thái gửi duyệt được' using errcode = '22023'; end if;
  if not exists (select 1 from ppct_org_plan_items where plan_id = p_plan) then
    raise exception 'Bản chưa có chủ đề nào' using errcode = '22023';
  end if;
  update ppct_org_plans set status = 'pending', submitted_at = now(), submitted_by = auth.uid(),
         note = case when btrim(coalesce(p_note, '')) <> '' then btrim(p_note) else note end
   where id = p_plan;
  perform public.ppct_org_log(p_plan, 'submit', p_note);
  -- báo ban giám hiệu của trường
  for t in select distinct m.user_id from memberships m join roles r on r.id = m.role_id
            where m.org_id = p.org_id and r.key in ('principal', 'vice_principal') loop
    perform public.notify_user(t.user_id, p.org_id, 'approval', 'Phân phối khối ' || p.grade || ' chờ duyệt', p.name, 'Phân phối chương trình', 'school', p.id);
  end loop;
end $$;
revoke all on function public.ppct_org_submit(uuid, text) from public, anon;
grant execute on function public.ppct_org_submit(uuid, text) to authenticated;

-- ===== Trường duyệt (ban hành, báo giáo viên của khối) hoặc trả lại =====
create or replace function public.ppct_org_review(p_plan uuid, p_ok boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; t record;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can_approve(p.org_id) then raise exception 'Chỉ ban giám hiệu của trường hoặc KDI duyệt phân phối' using errcode = '42501'; end if;
  if p.status <> 'pending' then raise exception 'Bản không ở trạng thái chờ duyệt' using errcode = '22023'; end if;
  if not p_ok and btrim(coalesce(p_note, '')) = '' then raise exception 'Nhập lý do trả lại' using errcode = '22023'; end if;
  update ppct_org_plans set status = case when p_ok then 'approved' else 'rejected' end,
         reviewed_at = now(), reviewed_by = auth.uid(), approved_at = case when p_ok then now() else approved_at end
   where id = p_plan;
  perform public.ppct_org_log(p_plan, case when p_ok then 'approve' else 'reject' end, p_note);
  if p_ok then
    for t in select distinct profile_id from teachers where org_id = p.org_id and profile_id is not null
               and coalesce(status, 'active') = 'active' and (grade is null or grade = p.grade) loop
      perform public.notify_user(t.profile_id, p.org_id, 'status', 'Phân phối chương trình khối ' || p.grade || ' đã ban hành',
        p.name || ' · năm học ' || p.school_year, 'Phân phối chương trình', 'teacher', p.id);
    end loop;
  elsif p.submitted_by is not null then
    perform public.notify_user(p.submitted_by, p.org_id, 'status', 'Phân phối khối ' || p.grade || ' bị trả lại',
      btrim(p_note), 'Phân phối chương trình', 'school', p.id);
  end if;
end $$;
revoke all on function public.ppct_org_review(uuid, boolean, text) from public, anon;
grant execute on function public.ppct_org_review(uuid, boolean, text) to authenticated;

-- ===== Xoá bản chưa ban hành =====
create or replace function public.ppct_org_delete(p_plan uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans;
begin
  select * into p from ppct_org_plans where id = p_plan;
  if p.id is null then return; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status in ('pending', 'approved') then raise exception 'Bản đang chờ duyệt hoặc đã ban hành, không xoá được' using errcode = '22023'; end if;
  delete from ppct_org_plans where id = p_plan;
end $$;
revoke all on function public.ppct_org_delete(uuid) from public, anon;
grant execute on function public.ppct_org_delete(uuid) to authenticated;

-- Số giáo viên nhận thông báo khi ban hành (giáo viên của trường dạy khối đó hoặc chưa ghi khối)
create or replace function public.ppct_org_teachers(p_org uuid, p_grade int) returns int
language sql stable security definer set search_path = public as $$
  select count(distinct profile_id)::int from teachers
   where org_id = p_org and profile_id is not null and coalesce(status, 'active') = 'active' and (grade is null or grade = p_grade)
     and public.ppct_org_can(p_org)
$$;
revoke all on function public.ppct_org_teachers(uuid, int) from public, anon;
grant execute on function public.ppct_org_teachers(uuid, int) to authenticated;

notify pgrst, 'reload schema';
