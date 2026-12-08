-- 198: Duyệt học liệu (chủ đề) trước khi ban hành (chốt 08/12/2026, sau 197).
-- • Bật / tắt và chọn người duyệt ở Quy trình phê duyệt của KDI. Mặc định TẮT: mọi tài khoản KDI ban hành thẳng như trước.
-- • Bật: người soạn Gửi duyệt → Chờ duyệt (khoá sửa) → người duyệt Duyệt & ban hành, hoặc Trả lại kèm lý do; người gửi Rút lại được.
--   Áp dụng cho ban hành lần đầu và mọi thay đổi của chủ đề đã ban hành. Người duyệt ban hành thẳng phần mình soạn.
-- • Đang bật thì chỉ người duyệt đổi được thiết lập; mọi người duyệt đều mất quyền KDI / bị khoá thì tài khoản KDI khác đổi được.
-- • Chặn ở CSDL: ban hành, và sửa thẳng bản đang dùng của chủ đề đã ban hành (chỉ khi đang bật).
-- Cần chạy sau 197.

-- ===== 1. Thiết lập và lượt gửi duyệt (ghi qua hàm) =====
create table if not exists topic_review_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  reviewers uuid[] not null default '{}',
  updated_by uuid references profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into topic_review_settings (id) values (1) on conflict (id) do nothing;
alter table topic_review_settings enable row level security;   -- không có policy: đọc / ghi qua hàm
revoke all on topic_review_settings from anon, authenticated;
comment on table topic_review_settings is 'Duyệt học liệu trước khi ban hành: bật / tắt, người duyệt (198)';

create table if not exists topic_reviews (
  topic_id uuid primary key references program_topics(id) on delete cascade,
  sent_by uuid references profiles(id) on delete set null,
  sent_by_name text not null default '',
  sent_at timestamptz not null default now(),
  returned_by_name text not null default '',
  returned_at timestamptz,
  note text not null default ''
);
alter table topic_reviews enable row level security;
drop policy if exists topic_reviews_kdi on topic_reviews;
create policy topic_reviews_kdi on topic_reviews for select to authenticated using (public.is_platform_admin());
revoke all on topic_reviews from anon, authenticated;
grant select on topic_reviews to authenticated;
comment on table topic_reviews is 'Lượt gửi duyệt gần nhất của chủ đề và lý do trả lại (198)';

alter table program_topics add column if not exists review text check (review in ('pending', 'returned'));
comment on column program_topics.review is 'pending = đang chờ duyệt, returned = bị trả lại, trống = không trong lượt duyệt (198)';

-- ===== 2. Ai được ban hành =====
create or replace function public.topic_kdi_staff() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select distinct p.id, coalesce(nullif(btrim(p.full_name), ''), 'Chưa có tên')
    from profiles p join memberships m on m.user_id = p.id join roles r on r.id = m.role_id join organizations o on o.id = m.org_id
   where r.key = 'platform_admin' and r.org_id is null and o.is_platform and p.locked_at is null
$$;
revoke all on function public.topic_kdi_staff() from public, anon, authenticated;

create or replace function public.topic_is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from topic_review_settings s join public.topic_kdi_staff() k on k.id = any(s.reviewers) where s.id = 1 and k.id = auth.uid())
$$;
-- Đang tắt duyệt, là người duyệt, hoặc tác vụ hệ thống (không có người đăng nhập)
create or replace function public.topic_can_publish() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is null or not coalesce((select enabled from topic_review_settings where id = 1), false) or public.topic_is_reviewer()
$$;
revoke all on function public.topic_is_reviewer(), public.topic_can_publish() from public, anon;
grant execute on function public.topic_is_reviewer(), public.topic_can_publish() to authenticated;

-- ===== 3. Chặn ở bảng =====
create or replace function public.program_topics_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare pub boolean := coalesce(current_setting('kdi.topic_publish', true), '') = '1';
        rev boolean := coalesce(current_setting('kdi.topic_review', true), '') = '1';
begin
  if tg_op = 'INSERT' then
    new.review := null;
    if (new.released or new.live_version is not null) and not public.topic_can_publish() then
      raise exception 'Đang bật duyệt học liệu: hãy gửi duyệt để ban hành' using errcode = '42501';
    end if;
    return new;
  end if;
  if pub then return new; end if;
  if not rev then
    if new.review is distinct from old.review then raise exception 'Không đổi trực tiếp trạng thái duyệt' using errcode = '22023'; end if;
    if old.review = 'pending' and public.program_topic_meta(new) is distinct from public.program_topic_meta(old) then
      raise exception 'Chủ đề đang chờ duyệt. Rút lại hoặc trả lại để sửa.' using errcode = '22023';
    end if;
    if not new.active then new.review := null; end if;   -- ngừng dùng thì bỏ lượt duyệt
  end if;
  -- Ban hành lần đầu
  if new.released and new.live_version is null and not old.released and not public.topic_can_publish() then
    raise exception 'Đang bật duyệt học liệu: hãy gửi duyệt để ban hành' using errcode = '42501';
  end if;
  -- Dùng lại chủ đề chưa từng ban hành nhưng đã đánh dấu released
  if new.active and not old.active and new.released and new.live_version is null and not public.topic_can_publish() then
    raise exception 'Đang bật duyệt học liệu: hãy gửi duyệt để ban hành' using errcode = '42501';
  end if;
  -- Chủ đề đã ban hành: nội dung chỉ đổi qua Ban hành
  if old.live_version is not null and (new.title, new.periods, new.objectives, new.product, new.textbook_ref)
       is distinct from (old.title, old.periods, old.objectives, old.product, old.textbook_ref) and not public.topic_can_publish() then
    raise exception 'Đang bật duyệt học liệu: sửa ở bản đang soạn rồi gửi duyệt' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.program_topics_review_guard() from public, anon, authenticated;
drop trigger if exists program_topics_review_guard on program_topics;
create trigger program_topics_review_guard before insert or update on program_topics for each row execute function public.program_topics_review_guard();

-- 6 nội dung, bản nháp: khoá khi chờ duyệt. Thao tác dây chuyền (xoá chủ đề, xoá đề luyện tập…) không chặn.
create or replace function public.topic_content_review_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record; ids uuid[];
begin
  if pg_trigger_depth() > 1 or coalesce(current_setting('kdi.topic_publish', true), '') = '1' then return coalesce(new, old); end if;
  ids := case tg_op when 'INSERT' then array[new.topic_id] when 'DELETE' then array[old.topic_id] else array[old.topic_id, new.topic_id] end;
  for t in select review, live_version from program_topics where id = any(ids) loop
    if t.review = 'pending' then raise exception 'Chủ đề đang chờ duyệt. Rút lại hoặc trả lại để sửa.' using errcode = '22023'; end if;
    if tg_table_name = 'program_topic_items' and t.live_version is not null and not public.topic_can_publish() then
      raise exception 'Đang bật duyệt học liệu: sửa ở bản đang soạn rồi gửi duyệt' using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end $$;
revoke all on function public.topic_content_review_guard() from public, anon, authenticated;
drop trigger if exists program_topic_items_review on program_topic_items;
create trigger program_topic_items_review before insert or update or delete on program_topic_items for each row execute function public.topic_content_review_guard();
drop trigger if exists program_topic_draft_items_review on program_topic_draft_items;
create trigger program_topic_draft_items_review before insert or update or delete on program_topic_draft_items for each row execute function public.topic_content_review_guard();
drop trigger if exists program_topic_drafts_review on program_topic_drafts;
create trigger program_topic_drafts_review before insert or update or delete on program_topic_drafts for each row execute function public.topic_content_review_guard();

create or replace function public.topic_review_set(p_topic uuid, p_review text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('kdi.topic_review', '1', true);
  update program_topics set review = p_review where id = p_topic and review is distinct from p_review;
  perform set_config('kdi.topic_review', '', true);
end $$;
revoke all on function public.topic_review_set(uuid, text) from public, anon, authenticated;

-- ===== 4. Ban hành: hàm của 196 đổi tên thành topic_publish_do, bọc thêm kiểm tra người duyệt =====
do $$
begin
  if to_regprocedure('public.topic_publish_do(uuid, text, text, text, jsonb)') is null then
    alter function public.topic_publish(uuid, text, text, text, jsonb) rename to topic_publish_do;
  end if;
end $$;
revoke all on function public.topic_publish_do(uuid, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.topic_publish(p_topic uuid, p_note text default '', p_kind text default 'major', p_mode text default 'now',
  p_changes jsonb default '[]'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v text; t program_topics; r topic_reviews;
begin
  perform public.topic_kdi_check();
  if not public.topic_can_publish() then raise exception 'Đang bật duyệt học liệu: hãy gửi duyệt để ban hành' using errcode = '42501'; end if;
  select * into t from program_topics where id = p_topic for update;
  v := public.topic_publish_do(p_topic, p_note, p_kind, p_mode, p_changes);
  if t.review is not null then
    perform public.topic_review_set(p_topic, null);
    select * into r from topic_reviews where topic_id = p_topic;
    if t.review = 'pending' then
      perform public.notify_user(r.sent_by, public.my_org_id(), 'status', 'Đã duyệt và ban hành "' || t.title || '"', null, 'Học liệu', 'platform', p_topic);
    end if;
  end if;
  return v;
end $$;
revoke all on function public.topic_publish(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.topic_publish(uuid, text, text, text, jsonb) to authenticated;

-- ===== 5. Gửi duyệt · Rút lại · Trả lại =====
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
  for k in select s.id from public.topic_kdi_staff() s where s.id = any((select reviewers from topic_review_settings where id = 1)::uuid[]) loop
    perform public.notify_user(k.id, public.my_org_id(), 'status', 'Chờ duyệt học liệu: "' || t.title || '"', me || ' gửi duyệt', 'Học liệu', 'platform', p_topic);
  end loop;
end $$;

create or replace function public.topic_review_withdraw(p_topic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.topic_kdi_check();
  perform 1 from program_topics where id = p_topic and review = 'pending' for update;
  if not found then raise exception 'Chủ đề không còn chờ duyệt' using errcode = '22023'; end if;
  if (select sent_by from topic_reviews where topic_id = p_topic) is distinct from auth.uid() then
    raise exception 'Chỉ người gửi duyệt rút lại được' using errcode = '42501';
  end if;
  perform public.topic_review_set(p_topic, null);
end $$;

create or replace function public.topic_review_return(p_topic uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare t program_topics; n text := left(btrim(coalesce(p_note, '')), 500);
begin
  perform public.topic_kdi_check();
  if not public.topic_is_reviewer() then raise exception 'Chỉ người duyệt trả lại được' using errcode = '42501'; end if;
  if n = '' then raise exception 'Nhập lý do trả lại' using errcode = '22023'; end if;
  select * into t from program_topics where id = p_topic and review = 'pending' for update;
  if t.id is null then raise exception 'Chủ đề không còn chờ duyệt' using errcode = '22023'; end if;
  update topic_reviews set note = n, returned_at = now(), returned_by_name = coalesce((select full_name from profiles where id = auth.uid()), '') where topic_id = p_topic;
  perform public.topic_review_set(p_topic, 'returned');
  perform public.notify_user((select sent_by from topic_reviews where topic_id = p_topic), public.my_org_id(), 'status', 'Trả lại học liệu: "' || t.title || '"', n, 'Học liệu', 'platform', p_topic);
end $$;

-- ===== 6. Thiết lập =====
create or replace function public.topic_review_info() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s topic_review_settings; act jsonb;
begin
  if not public.is_platform_admin() then return null; end if;
  select * into s from topic_review_settings where id = 1;
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb) into act from public.topic_kdi_staff() k where k.id = any(s.reviewers);
  return jsonb_build_object('enabled', s.enabled, 'me', auth.uid(), 'can', public.topic_can_publish(), 'reviewers', act,
    'can_set', not s.enabled or public.topic_is_reviewer() or act = '[]'::jsonb,
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb) from public.topic_kdi_staff() k));
end $$;

create or replace function public.topic_review_save(p_enabled boolean, p_reviewers uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare ids uuid[]; r record;
begin
  perform public.topic_kdi_check();
  perform 1 from topic_review_settings where id = 1 for update;
  if not (public.topic_review_info()->>'can_set')::boolean then raise exception 'Đang bật duyệt: chỉ người duyệt đổi được thiết lập' using errcode = '42501'; end if;
  select coalesce(array_agg(k.id), '{}') into ids from public.topic_kdi_staff() k where k.id = any(coalesce(p_reviewers, '{}'));
  if coalesce(p_enabled, false) and ids = '{}' then raise exception 'Chọn ít nhất một người duyệt' using errcode = '22023'; end if;
  update topic_review_settings set enabled = coalesce(p_enabled, false), reviewers = ids, updated_by = auth.uid(), updated_at = now() where id = 1;
  -- Tắt duyệt: chủ đề đang chờ về lại Đang xây dựng / đang soạn
  if not coalesce(p_enabled, false) then
    for r in select id from program_topics where review is not null loop perform public.topic_review_set(r.id, null); end loop;
  end if;
end $$;

revoke all on function public.topic_review_send(uuid), public.topic_review_withdraw(uuid), public.topic_review_return(uuid, text),
  public.topic_review_info(), public.topic_review_save(boolean, uuid[]) from public, anon;
grant execute on function public.topic_review_send(uuid), public.topic_review_withdraw(uuid), public.topic_review_return(uuid, text),
  public.topic_review_info(), public.topic_review_save(boolean, uuid[]) to authenticated;

notify pgrst, 'reload schema';
