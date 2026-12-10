-- 200: Thiết lập duyệt phân phối chương trình (chốt 09/12/2026, sau 199).
-- • KDI đặt mặc định cho toàn hệ thống: có cần duyệt không, ai duyệt (Ban giám hiệu · KDI · Trường duyệt rồi KDI duyệt),
--   và có cho trường tự thiết lập không. Trường được phép thì đặt riêng, hoặc Bỏ để quay về mặc định.
-- • Không cần duyệt: người soạn bấm Ban hành, ban hành ngay (báo giáo viên như khi duyệt).
-- • Chưa có thiết lập nào thì giữ đúng như trước: cần duyệt, Ban giám hiệu duyệt (KDI duyệt thay được).
-- • Bản đang chờ duyệt đi theo đường duyệt chốt lúc gửi (review_route), đổi thiết lập không ảnh hưởng.
-- • ppct_org_can_approve giữ nguyên (dùng trong RLS đọc của 176, 179).
-- Cần chạy sau 199.

-- ===== 1. Thiết lập: một dòng hệ thống (org_id trống) + dòng riêng của trường =====
create table if not exists ppct_review_settings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references organizations(id) on delete cascade,
  enabled boolean not null default true,
  approver text not null default 'school' check (approver in ('school', 'kdi', 'school_kdi')),
  allow_school boolean not null default true,
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
create unique index if not exists ppct_review_settings_org on ppct_review_settings (org_id) where org_id is not null;
create unique index if not exists ppct_review_settings_sys on ppct_review_settings ((org_id is null)) where org_id is null;
insert into ppct_review_settings (org_id) select null where not exists (select 1 from ppct_review_settings where org_id is null);
alter table ppct_review_settings enable row level security;   -- không có policy: đọc / ghi qua hàm
revoke all on ppct_review_settings from anon, authenticated;
comment on table ppct_review_settings is 'Duyệt phân phối chương trình: dòng org_id trống là mặc định của KDI, dòng có org_id là thiết lập riêng của trường (200)';

-- Đường duyệt chốt lúc gửi và bước đang chờ
alter table ppct_org_plans add column if not exists review_route text check (review_route in ('school', 'kdi', 'school_kdi'));
alter table ppct_org_plans add column if not exists review_step text check (review_step in ('school', 'kdi'));
comment on column ppct_org_plans.review_route is 'Đường duyệt chốt lúc gửi (200); trống = Ban giám hiệu duyệt như trước';
comment on column ppct_org_plans.review_step is 'Bước đang chờ duyệt: school / kdi (200); trống = school';

alter table ppct_org_plan_log drop constraint if exists ppct_org_plan_log_action_check;
alter table ppct_org_plan_log add constraint ppct_org_plan_log_action_check
  check (action in ('create', 'submit', 'approve', 'reject', 'reopen', 'approve_step', 'publish'));

-- ===== 2. Đọc thiết lập =====
create or replace function public.ppct_review_effective(p_org uuid) returns table (enabled boolean, approver text, source text)
language sql stable security definer set search_path = public as $$
  select coalesce(o.enabled, s.enabled, true), coalesce(o.approver, s.approver, 'school'),
         case when o.id is not null then 'own' when s.id is not null then 'system' else 'default' end
    from (select 1) x
    left join ppct_review_settings s on s.org_id is null
    left join ppct_review_settings o on p_org is not null and o.org_id = p_org and coalesce(s.allow_school, true)
$$;

create or replace function public.ppct_review_can_own(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_org is not null
     and coalesce((select allow_school from ppct_review_settings where org_id is null), true)
     and (public.is_platform_admin() or coalesce(p_org = public.my_org_id() and public.is_staff() and public.is_admin(), false))
$$;

create or replace function public.ppct_review_get(p_org uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'system', (select jsonb_build_object('enabled', enabled, 'approver', approver, 'allow_school', allow_school) from ppct_review_settings where org_id is null),
    'own', (select jsonb_build_object('enabled', enabled, 'approver', approver) from ppct_review_settings where p_org is not null and org_id = p_org),
    'effective', (select to_jsonb(e) from public.ppct_review_effective(p_org) e),
    'can_system', public.is_platform_admin(),
    'can_own', public.ppct_review_can_own(p_org))
$$;
revoke all on function public.ppct_review_effective(uuid), public.ppct_review_can_own(uuid), public.ppct_review_get(uuid) from public, anon;
grant execute on function public.ppct_review_effective(uuid), public.ppct_review_can_own(uuid), public.ppct_review_get(uuid) to authenticated;

-- ===== 3. Ghi thiết lập: p_org trống = mặc định hệ thống (chỉ KDI) =====
create or replace function public.ppct_review_save(p_org uuid, p_enabled boolean, p_approver text, p_allow boolean default true) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_approver not in ('school', 'kdi', 'school_kdi') then raise exception 'Người duyệt không hợp lệ' using errcode = '22023'; end if;
  if p_org is null then
    if not public.is_platform_admin() then raise exception 'Chỉ KDI đặt thiết lập mặc định' using errcode = '42501'; end if;
    update ppct_review_settings set enabled = p_enabled, approver = p_approver, allow_school = coalesce(p_allow, true),
           updated_by = auth.uid(), updated_at = now() where org_id is null;
    if not found then
      insert into ppct_review_settings (org_id, enabled, approver, allow_school, updated_by) values (null, p_enabled, p_approver, coalesce(p_allow, true), auth.uid());
    end if;
  else
    if not public.ppct_review_can_own(p_org) then raise exception 'Bạn không đặt được thiết lập duyệt của trường này' using errcode = '42501'; end if;
    insert into ppct_review_settings (org_id, enabled, approver, updated_by) values (p_org, p_enabled, p_approver, auth.uid())
    on conflict (org_id) where org_id is not null do update set enabled = excluded.enabled, approver = excluded.approver,
      updated_by = excluded.updated_by, updated_at = now();
  end if;
end $$;

create or replace function public.ppct_review_reset(p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_platform_admin() or public.ppct_review_can_own(p_org)) then
    raise exception 'Bạn không đặt được thiết lập duyệt của trường này' using errcode = '42501';
  end if;
  delete from ppct_review_settings where org_id = p_org;
end $$;
revoke all on function public.ppct_review_save(uuid, boolean, text, boolean), public.ppct_review_reset(uuid) from public, anon;
grant execute on function public.ppct_review_save(uuid, boolean, text, boolean), public.ppct_review_reset(uuid) to authenticated;

-- ===== 4. Người đang xem làm được gì với bản chờ duyệt: publish (duyệt & ban hành), forward (trường duyệt, chuyển KDI), trống =====
create or replace function public.ppct_org_review_mode(p_plan uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when p.status <> 'pending' then null
              when public.is_platform_admin() then 'publish'
              when coalesce(p.review_step, 'school') = 'school' and public.ppct_org_can_approve(p.org_id)
                then case when p.review_route = 'school_kdi' then 'forward' else 'publish' end
         end
    from ppct_org_plans p where p.id = p_plan
$$;
revoke all on function public.ppct_org_review_mode(uuid) from public, anon;
grant execute on function public.ppct_org_review_mode(uuid) to authenticated;

-- ===== 5. Ban hành (dùng chung cho Duyệt & ban hành và Ban hành khi không cần duyệt) =====
create or replace function public.ppct_org_publish(p_plan uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; t record; s jsonb;
begin
  update ppct_org_plans set status = 'approved', reviewed_at = now(), reviewed_by = auth.uid(), approved_at = now(),
         live_version = version, review_step = null
   where id = p_plan returning * into p;
  perform public.ppct_org_log(p_plan, p_action, p_note);
  s := public.ppct_org_snap(p_plan);
  insert into ppct_org_versions (plan_id, version, meta, items, approved_by, approved_by_name, made_by_name)
  values (p_plan, p.version, s->'meta', s->'items', auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''),
          coalesce((select full_name from profiles where id = p.submitted_by), ''))
  on conflict (plan_id, version) do update set meta = excluded.meta, items = excluded.items, approved_at = now(),
    approved_by = excluded.approved_by, approved_by_name = excluded.approved_by_name, made_by_name = excluded.made_by_name;
  for t in select distinct profile_id from teachers where org_id = p.org_id and profile_id is not null
             and coalesce(status, 'active') = 'active' and (grade is null or grade = p.grade) loop
    perform public.notify_user(t.profile_id, p.org_id, 'status', 'Phân phối chương trình khối ' || p.grade || ' đã ban hành'
      || case when p.version > 1 then ' (phiên bản ' || p.version || ')' else '' end,
      p.name || ' · năm học ' || p.school_year, 'Phân phối chương trình', 'teacher', p.id);
  end loop;
end $$;
revoke all on function public.ppct_org_publish(uuid, text, text) from public, anon, authenticated;

-- Báo người duyệt: ban giám hiệu của trường, hoặc các tài khoản KDI
create or replace function public.ppct_org_notify_review(p ppct_org_plans, p_step text) returns void
language plpgsql security definer set search_path = public as $$
declare t record; kdi uuid := (select id from organizations where is_platform limit 1);
begin
  if p_step = 'kdi' then
    for t in select k.id from public.topic_kdi_staff() k loop
      perform public.notify_user(t.id, kdi, 'approval', 'Phân phối khối ' || p.grade || ' chờ KDI duyệt',
        p.name || ' · ' || coalesce((select name from organizations where id = p.org_id), ''), 'Phân phối chương trình', 'platform', p.id);
    end loop;
  else
    for t in select distinct m.user_id from memberships m join roles r on r.id = m.role_id
              where m.org_id = p.org_id and r.key in ('principal', 'vice_principal') loop
      perform public.notify_user(t.user_id, p.org_id, 'approval', 'Phân phối khối ' || p.grade || ' chờ duyệt', p.name, 'Phân phối chương trình', 'school', p.id);
    end loop;
  end if;
end $$;
revoke all on function public.ppct_org_notify_review(ppct_org_plans, text) from public, anon, authenticated;

-- ===== 6. Gửi duyệt / Ban hành =====
create or replace function public.ppct_org_submit(p_plan uuid, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; e record; st text;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status not in ('draft', 'rejected') then raise exception 'Bản không ở trạng thái gửi duyệt được' using errcode = '22023'; end if;
  if not exists (select 1 from ppct_org_plan_items where plan_id = p_plan) then
    raise exception 'Bản chưa có chủ đề nào' using errcode = '22023';
  end if;
  select * into e from public.ppct_review_effective(p.org_id);
  update ppct_org_plans set submitted_at = now(), submitted_by = auth.uid(),
         note = case when btrim(coalesce(p_note, '')) <> '' then btrim(p_note) else note end
   where id = p_plan;
  if not e.enabled then
    update ppct_org_plans set review_route = null where id = p_plan;
    perform public.ppct_org_publish(p_plan, 'publish', p_note);
    return;
  end if;
  st := case when e.approver = 'kdi' then 'kdi' else 'school' end;
  update ppct_org_plans set status = 'pending', review_route = e.approver, review_step = st where id = p_plan returning * into p;
  perform public.ppct_org_log(p_plan, 'submit', p_note);
  perform public.ppct_org_notify_review(p, st);
end $$;
revoke all on function public.ppct_org_submit(uuid, text) from public, anon;
grant execute on function public.ppct_org_submit(uuid, text) to authenticated;

-- ===== 7. Duyệt: bước trường (chuyển KDI nếu đường duyệt có KDI) hoặc ban hành; trả lại =====
create or replace function public.ppct_org_review(p_plan uuid, p_ok boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; m text;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if p.status <> 'pending' then raise exception 'Bản không ở trạng thái chờ duyệt' using errcode = '22023'; end if;
  m := public.ppct_org_review_mode(p_plan);
  if m is null then
    raise exception '%', case when p.review_step = 'kdi' then 'Bản đang chờ KDI duyệt' else 'Chỉ ban giám hiệu của trường hoặc KDI duyệt phân phối' end using errcode = '42501';
  end if;
  if not p_ok then
    if btrim(coalesce(p_note, '')) = '' then raise exception 'Nhập lý do trả lại' using errcode = '22023'; end if;
    update ppct_org_plans set status = 'rejected', review_step = null, reviewed_at = now(), reviewed_by = auth.uid() where id = p_plan;
    perform public.ppct_org_log(p_plan, 'reject', p_note);
    if p.submitted_by is not null then
      perform public.notify_user(p.submitted_by, p.org_id, 'status', 'Phân phối khối ' || p.grade || ' bị trả lại',
        btrim(p_note), 'Phân phối chương trình', 'school', p.id);
    end if;
  elsif m = 'forward' then
    update ppct_org_plans set review_step = 'kdi', reviewed_at = now(), reviewed_by = auth.uid() where id = p_plan returning * into p;
    perform public.ppct_org_log(p_plan, 'approve_step', p_note);
    perform public.ppct_org_notify_review(p, 'kdi');
  else
    perform public.ppct_org_publish(p_plan, 'approve', p_note);
  end if;
end $$;
revoke all on function public.ppct_org_review(uuid, boolean, text) from public, anon;
grant execute on function public.ppct_org_review(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
