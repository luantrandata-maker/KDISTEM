-- 199: Chức vụ KDI; duyệt học liệu theo chức vụ thay cho tên tài khoản (chốt 09/12/2026, sau 198).
-- • Danh mục chức vụ (vd Trưởng phòng Học liệu) và người đang giữ: Người dùng & vai trò › KDI. Một người giữ được nhiều chức vụ.
-- • Quy trình phê duyệt › Học liệu chọn chức vụ được duyệt: ai đang giữ thì được duyệt, nhận thông báo; thôi giữ thì hết quyền.
-- • Đang bật duyệt: chỉ người có quyền duyệt gán / gỡ / xoá chức vụ duyệt; luôn còn ít nhất một người duyệt.
-- • Vai trò (Quản trị nền tảng) vẫn quyết định ai vào được màn nào; chức vụ không mở thêm màn.
-- Cần chạy sau 198.

create table if not exists kdi_positions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> '' and length(name) <= 80),
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists kdi_positions_name on kdi_positions (lower(btrim(name)));
create table if not exists kdi_position_members (
  position_id uuid not null references kdi_positions(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (position_id, user_id)
);
create index if not exists kdi_position_members_user on kdi_position_members (user_id);
comment on table kdi_positions is 'Chức vụ của nhân sự KDI, dùng để chọn người duyệt (199)';
comment on table kdi_position_members is 'Tài khoản KDI đang giữ chức vụ (199)';
alter table kdi_positions enable row level security;
alter table kdi_position_members enable row level security;
drop policy if exists kdi_positions_read on kdi_positions;
create policy kdi_positions_read on kdi_positions for select to authenticated using (public.is_platform_admin());
drop policy if exists kdi_position_members_read on kdi_position_members;
create policy kdi_position_members_read on kdi_position_members for select to authenticated using (public.is_platform_admin());
revoke all on kdi_positions, kdi_position_members from anon, authenticated;
grant select on kdi_positions, kdi_position_members to authenticated;   -- ghi qua hàm

alter table topic_review_settings add column if not exists positions uuid[] not null default '{}';
comment on column topic_review_settings.positions is 'Chức vụ được duyệt học liệu (199)';
comment on column topic_review_settings.reviewers is 'Không dùng từ 199 (duyệt theo chức vụ)';

insert into kdi_positions (name, sort)
select v.n, v.s from (values ('Trưởng phòng Học liệu', 1), ('Phó phòng Học liệu', 2), ('Chuyên viên Học liệu', 3)) v(n, s)
 where not exists (select 1 from kdi_positions);

-- Đã bật duyệt theo tài khoản (198): chuyển người duyệt sang chức vụ "Người duyệt học liệu" để không ai mất quyền
do $$
declare p uuid;
begin
  if exists (select 1 from topic_review_settings where id = 1 and enabled and reviewers <> '{}' and positions = '{}') then
    insert into kdi_positions (name, sort) values ('Người duyệt học liệu', 0) returning id into p;
    insert into kdi_position_members (position_id, user_id) select p, u.id from profiles u, topic_review_settings s where s.id = 1 and u.id = any(s.reviewers);
    update topic_review_settings set positions = array[p], reviewers = '{}' where id = 1;
  end if;
end $$;

-- ===== Người đang được duyệt = tài khoản KDI đang giữ một chức vụ duyệt =====
create or replace function public.topic_reviewer_list() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select k.id, k.name from public.topic_kdi_staff() k
   where exists (select 1 from kdi_position_members m join topic_review_settings s on s.id = 1 and m.position_id = any(s.positions) where m.user_id = k.id)
$$;
create or replace function public.topic_is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.topic_reviewer_list() k where k.id = auth.uid())
$$;
-- Đổi thiết lập / chức vụ duyệt: đang tắt, là người duyệt, hoặc không còn người duyệt nào (bị khoá, mất quyền KDI)
create or replace function public.topic_review_can_set() returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select enabled from topic_review_settings where id = 1), false) or public.topic_is_reviewer() or not exists (select 1 from public.topic_reviewer_list())
$$;
create or replace function public.topic_review_keep_one() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if (select enabled from topic_review_settings where id = 1) and not exists (select 1 from public.topic_reviewer_list()) then
    raise exception 'Đang bật duyệt học liệu: phải còn ít nhất một người giữ chức vụ duyệt' using errcode = '22023';
  end if;
end $$;
revoke all on function public.topic_reviewer_list(), public.topic_review_can_set(), public.topic_review_keep_one() from public, anon, authenticated;

create or replace function public.topic_review_send(p_topic uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t program_topics; me text; k record;
begin
  perform public.topic_kdi_check();
  if not coalesce((select enabled from topic_review_settings where id = 1), false) then
    raise exception 'Đang tắt duyệt học liệu, hãy bấm Ban hành' using errcode = '22023';
  end if;
  select * into t from program_topics where id = p_topic for update;
  if t.id is null or not t.active then raise exception 'Không tìm thấy chủ đề đang dùng' using errcode = '22023'; end if;
  if t.review = 'pending' then raise exception 'Chủ đề đang chờ duyệt' using errcode = '22023'; end if;
  if t.live_version is null then
    if not exists (select 1 from program_topic_items where topic_id = p_topic) and not exists (select 1 from library_items where topic_id = p_topic and kind = 'lesson') then
      raise exception 'Chủ đề chưa có nội dung nào để gửi duyệt' using errcode = '22023';
    end if;
  elsif not exists (select 1 from program_topic_drafts where topic_id = p_topic) or not public.topic_draft_changed(p_topic) then
    raise exception 'Chưa có thay đổi nào để gửi duyệt' using errcode = '22023';
  end if;
  me := coalesce((select full_name from profiles where id = auth.uid()), '');
  insert into topic_reviews (topic_id, sent_by, sent_by_name) values (p_topic, auth.uid(), me)
  on conflict (topic_id) do update set sent_by = excluded.sent_by, sent_by_name = excluded.sent_by_name, sent_at = now(), returned_by_name = '', returned_at = null, note = '';
  perform public.topic_review_set(p_topic, 'pending');
  for k in select s.id from public.topic_reviewer_list() s loop
    perform public.notify_user(k.id, public.my_org_id(), 'status', 'Chờ duyệt học liệu: "' || t.title || '"', me || ' gửi duyệt', 'Học liệu', 'platform', p_topic);
  end loop;
end $$;

create or replace function public.topic_review_info() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s topic_review_settings;
begin
  if not public.is_platform_admin() then return null; end if;
  select * into s from topic_review_settings where id = 1;
  return jsonb_build_object('enabled', s.enabled, 'me', auth.uid(), 'can', public.topic_can_publish(), 'can_set', public.topic_review_can_set(),
    'reviewers', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb) from public.topic_reviewer_list() k),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb) from public.topic_kdi_staff() k),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'approve', p.id = any(s.positions),
        'holders', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb)
                      from public.topic_kdi_staff() k join kdi_position_members m on m.user_id = k.id and m.position_id = p.id)) order by p.sort, p.name), '[]'::jsonb) from kdi_positions p));
end $$;

drop function if exists public.topic_review_save(boolean, uuid[]);
create function public.topic_review_save(p_enabled boolean, p_positions uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; r record;
begin
  perform public.topic_kdi_check();
  perform 1 from topic_review_settings where id = 1 for update;
  if not public.topic_review_can_set() then raise exception 'Đang bật duyệt: chỉ người duyệt đổi được thiết lập' using errcode = '42501'; end if;
  select coalesce(array_agg(p.id), '{}') into ids from kdi_positions p where p.id = any(coalesce(p_positions, '{}'));
  if coalesce(p_enabled, false) and ids = '{}' then raise exception 'Chọn ít nhất một chức vụ duyệt' using errcode = '22023'; end if;
  update topic_review_settings set enabled = coalesce(p_enabled, false), positions = ids, updated_by = auth.uid(), updated_at = now() where id = 1;
  perform public.topic_review_keep_one();
  -- Tắt duyệt: chủ đề đang chờ về lại Đang xây dựng / đang soạn
  if not coalesce(p_enabled, false) then
    for r in select id from program_topics where review is not null loop perform public.topic_review_set(r.id, null); end loop;
  end if;
end $$;

-- ===== Danh mục chức vụ, gán cho tài khoản KDI =====
create or replace function public.kdi_position_save(p_id uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid; n text := btrim(coalesce(p_name, ''));
begin
  perform public.topic_kdi_check();
  if n = '' or length(n) > 80 then raise exception 'Nhập tên chức vụ (tối đa 80 ký tự)' using errcode = '22023'; end if;
  if exists (select 1 from kdi_positions where lower(btrim(name)) = lower(n) and id is distinct from p_id) then raise exception 'Đã có chức vụ này' using errcode = '22023'; end if;
  if p_id is null then
    insert into kdi_positions (name, sort) values (n, (select coalesce(max(sort), 0) + 1 from kdi_positions)) returning id into v;
  else
    if p_id = any((select positions from topic_review_settings where id = 1)::uuid[]) and not public.topic_review_can_set() then
      raise exception 'Đang bật duyệt: chỉ người duyệt đổi được chức vụ duyệt' using errcode = '42501';
    end if;
    update kdi_positions set name = n where id = p_id returning id into v;
    if v is null then raise exception 'Không tìm thấy chức vụ' using errcode = '22023'; end if;
  end if;
  return v;
end $$;

create or replace function public.kdi_position_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s topic_review_settings;
begin
  perform public.topic_kdi_check();
  select * into s from topic_review_settings where id = 1 for update;
  if p_id = any(s.positions) then
    if s.enabled then raise exception 'Chức vụ đang dùng để duyệt học liệu. Bỏ chọn ở Quy trình phê duyệt trước khi xoá.' using errcode = '22023'; end if;
    update topic_review_settings set positions = array_remove(positions, p_id) where id = 1;
  end if;
  delete from kdi_positions where id = p_id;
end $$;

create or replace function public.kdi_user_positions_set(p_user uuid, p_positions uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare s topic_review_settings; ids uuid[]; old uuid[];
begin
  perform public.topic_kdi_check();
  select * into s from topic_review_settings where id = 1 for update;
  if not exists (select 1 from public.topic_kdi_staff() k where k.id = p_user) then raise exception 'Chỉ gán chức vụ cho tài khoản KDI đang hoạt động' using errcode = '22023'; end if;
  select coalesce(array_agg(id), '{}') into ids from kdi_positions where id = any(coalesce(p_positions, '{}'));
  select coalesce(array_agg(position_id), '{}') into old from kdi_position_members where user_id = p_user;
  if exists (select 1 from unnest(s.positions) x where (x = any(ids)) <> (x = any(old))) and not public.topic_review_can_set() then
    raise exception 'Đang bật duyệt: chỉ người duyệt gán hoặc gỡ được chức vụ duyệt' using errcode = '42501';
  end if;
  delete from kdi_position_members where user_id = p_user and not position_id = any(ids);
  insert into kdi_position_members (position_id, user_id) select x, p_user from unnest(ids) x on conflict do nothing;
  perform public.topic_review_keep_one();
end $$;

revoke all on function public.topic_review_save(boolean, uuid[]), public.kdi_position_save(uuid, text), public.kdi_position_delete(uuid), public.kdi_user_positions_set(uuid, uuid[]) from public, anon;
grant execute on function public.topic_review_save(boolean, uuid[]), public.kdi_position_save(uuid, text), public.kdi_position_delete(uuid), public.kdi_user_positions_set(uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
