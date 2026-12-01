-- 179: Phân phối theo trường · phiên bản (ảnh v36a, v36b).
-- • Mỗi lần ban hành lưu ảnh chụp của bản (thông tin + chủ đề) vào ppct_org_versions, đánh số 1, 2, 3…
-- • Sửa bản đã ban hành: bản thành "Phiên bản n+1 · Đang soạn"; giáo viên vẫn dạy theo phiên bản đang dùng (live_version)
--   cho tới khi phiên bản mới được duyệt.
-- • Xoá khi đang soạn phiên bản mới: bỏ phần đang soạn, quay về phiên bản đang dùng (không xoá cả bản).
-- Cần chạy sau 178.

alter table ppct_org_plans add column if not exists version int not null default 1;
alter table ppct_org_plans add column if not exists live_version int;
comment on column ppct_org_plans.version is 'Số phiên bản đang soạn / đang xem của bản (179)';
comment on column ppct_org_plans.live_version is 'Phiên bản đang dùng (đã ban hành gần nhất), null = chưa ban hành lần nào (179)';

create table if not exists ppct_org_versions (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references ppct_org_plans(id) on delete cascade,
  version int not null check (version >= 1),
  meta jsonb not null default '{}'::jsonb,    -- name, weeks_hk1, weeks_hk2, periods_per_week, rest_weeks, note, layout
  items jsonb not null default '[]'::jsonb,   -- như ppct_org_plan_items (seq, track_code, slot, topic_id, periods, week_from, week_to)
  approved_at timestamptz not null default now(),
  approved_by uuid references profiles(id) on delete set null default auth.uid(),
  approved_by_name text not null default '',
  made_by_name text not null default '',
  unique (plan_id, version)
);
create index if not exists ppct_org_versions_plan on ppct_org_versions (plan_id, version desc);
comment on table ppct_org_versions is 'Ảnh chụp từng phiên bản đã ban hành của phân phối theo trường (179)';

alter table ppct_org_versions enable row level security;
drop policy if exists ppct_org_versions_read on ppct_org_versions;
create policy ppct_org_versions_read on ppct_org_versions for select to authenticated
  using (exists (select 1 from ppct_org_plans p where p.id = plan_id
                 and (public.ppct_org_can(p.org_id) or public.ppct_org_can_approve(p.org_id) or p.org_id in (select public.my_org_tree()))));
grant select on ppct_org_versions to authenticated;

-- Giáo viên đọc được bản đã ban hành ít nhất một lần (nội dung đang dùng đọc ở ppct_org_versions)
drop policy if exists ppct_org_plans_read on ppct_org_plans;
create policy ppct_org_plans_read on ppct_org_plans for select to authenticated
  using (public.ppct_org_can(org_id) or public.ppct_org_can_approve(org_id)
         or ((status = 'approved' or live_version is not null) and org_id in (select public.my_org_tree())));

-- Ảnh chụp thông tin + chủ đề hiện tại của bản
create or replace function public.ppct_org_snap(p_plan uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'meta', jsonb_build_object('name', p.name, 'weeks_hk1', p.weeks_hk1, 'weeks_hk2', p.weeks_hk2, 'periods_per_week', p.periods_per_week,
                               'rest_weeks', p.rest_weeks, 'note', p.note, 'layout', p.layout),
    'items', coalesce((select jsonb_agg(jsonb_build_object('seq', i.seq, 'track_code', i.track_code, 'slot', i.slot, 'topic_id', i.topic_id,
                         'periods', i.periods, 'week_from', i.week_from, 'week_to', i.week_to) order by i.seq)
                       from ppct_org_plan_items i where i.plan_id = p.id), '[]'::jsonb))
  from ppct_org_plans p where p.id = p_plan
$$;
revoke all on function public.ppct_org_snap(uuid) from public, anon, authenticated;

-- Bản đã ban hành trước 179: lưu làm phiên bản 1
insert into ppct_org_versions (plan_id, version, meta, items, approved_at, approved_by)
select p.id, 1, s->'meta', s->'items', coalesce(p.approved_at, p.updated_at), p.reviewed_by
  from ppct_org_plans p cross join lateral (select public.ppct_org_snap(p.id) s) x
 where p.status = 'approved'
on conflict (plan_id, version) do nothing;
update ppct_org_plans set live_version = 1 where status = 'approved' and live_version is null;

-- ===== Lưu: đã ban hành mà sửa thì thành phiên bản mới (đang soạn), phiên bản cũ vẫn dùng =====
create or replace function public.ppct_org_save(p_plan uuid, p_meta jsonb, p_items jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status = 'pending' then raise exception 'Bản đang chờ duyệt, chưa sửa được' using errcode = '22023'; end if;
  perform public.ppct_org_write(p_plan, p_meta, p_items);
  if p.status = 'approved' then
    update ppct_org_plans set status = 'draft', version = coalesce(live_version, version) + 1 where id = p_plan;
    perform public.ppct_org_log(p_plan, 'reopen', 'Tạo phiên bản ' || (coalesce(p.live_version, p.version) + 1) || ' từ bản đã ban hành');
    return 'draft';
  end if;
  return p.status;
end $$;
revoke all on function public.ppct_org_save(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_org_save(uuid, jsonb, jsonb) to authenticated;

-- ===== Duyệt: như 176, thêm lưu ảnh chụp phiên bản và đặt phiên bản đang dùng =====
create or replace function public.ppct_org_review(p_plan uuid, p_ok boolean, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; t record; s jsonb;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can_approve(p.org_id) then raise exception 'Chỉ ban giám hiệu của trường hoặc KDI duyệt phân phối' using errcode = '42501'; end if;
  if p.status <> 'pending' then raise exception 'Bản không ở trạng thái chờ duyệt' using errcode = '22023'; end if;
  if not p_ok and btrim(coalesce(p_note, '')) = '' then raise exception 'Nhập lý do trả lại' using errcode = '22023'; end if;
  update ppct_org_plans set status = case when p_ok then 'approved' else 'rejected' end,
         reviewed_at = now(), reviewed_by = auth.uid(), approved_at = case when p_ok then now() else approved_at end,
         live_version = case when p_ok then version else live_version end
   where id = p_plan;
  perform public.ppct_org_log(p_plan, case when p_ok then 'approve' else 'reject' end, p_note);
  if p_ok then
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
  elsif p.submitted_by is not null then
    perform public.notify_user(p.submitted_by, p.org_id, 'status', 'Phân phối khối ' || p.grade || ' bị trả lại',
      btrim(p_note), 'Phân phối chương trình', 'school', p.id);
  end if;
end $$;
revoke all on function public.ppct_org_review(uuid, boolean, text) from public, anon;
grant execute on function public.ppct_org_review(uuid, boolean, text) to authenticated;

-- ===== Xoá: chưa ban hành lần nào thì xoá cả bản; đang soạn phiên bản mới thì bỏ phần đang soạn, quay về phiên bản đang dùng =====
create or replace function public.ppct_org_delete(p_plan uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; v ppct_org_versions;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then return; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status in ('pending', 'approved') then raise exception 'Bản đang chờ duyệt hoặc đã ban hành, không xoá được' using errcode = '22023'; end if;
  if p.live_version is null then delete from ppct_org_plans where id = p_plan; return; end if;
  select * into v from ppct_org_versions where plan_id = p_plan and version = p.live_version;
  if v.id is null then raise exception 'Không tìm thấy phiên bản đang dùng' using errcode = '22023'; end if;
  perform public.ppct_org_write(p_plan, v.meta, v.items);
  update ppct_org_plans set status = 'approved', version = p.live_version where id = p_plan;
  perform public.ppct_org_log(p_plan, 'reopen', 'Bỏ phiên bản ' || p.version || ' đang soạn, quay về phiên bản ' || p.live_version);
end $$;
revoke all on function public.ppct_org_delete(uuid) from public, anon;
grant execute on function public.ppct_org_delete(uuid) to authenticated;

notify pgrst, 'reload schema';
