-- 194: Phiên bản chủ đề của khung chương trình (thông tin chung + 6 nội dung). Đợt 1 phần phiên bản phân hệ 1, chốt 08/12/2026.
-- Cách chạy giống Phân phối theo trường (179):
-- • Ban hành lần đầu = Phiên bản 1. Mỗi lần ban hành lưu ảnh chụp (thông tin chung + các mục nội dung) vào program_topic_versions.
-- • Chủ đề đã ban hành mà KDI bấm sửa: tạo "Phiên bản n+1 · Đang soạn" ở bảng nháp riêng (program_topic_drafts,
--   program_topic_draft_items). Bảng chính program_topics / program_topic_items vẫn là bản đang dùng: trường, giáo viên,
--   Học liệu, Phân phối đọc như cũ, không thấy phần đang soạn.
-- • Ban hành bản nháp: chép nháp đè lên bản đang dùng, lưu ảnh chụp, live_version = n+1. Bỏ nháp: quay về bản đang dùng.
-- • Dùng lại một phiên bản cũ: chép nội dung phiên bản đó vào bản nháp, ban hành mới thay.
-- • Phiên bản phân phối theo trường lưu kèm số phiên bản chủ đề đang dùng lúc ban hành (topic_version).
-- Học phần, khối, thứ tự bài, phần (HP1/HP2), trạng thái dùng / ngừng là cấu trúc khung: không theo phiên bản, sửa thẳng.
-- Cần chạy sau 193.

alter table program_topics add column if not exists version int not null default 1;
alter table program_topics add column if not exists live_version int;
comment on column program_topics.version is 'Phiên bản đang soạn / đang xem của chủ đề (194)';
comment on column program_topics.live_version is 'Phiên bản đang dùng (ban hành gần nhất), null = chưa ban hành lần nào (194)';

-- ===== 1. Ảnh chụp các phiên bản đã ban hành =====
create table if not exists program_topic_versions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references program_topics(id) on delete cascade,
  version int not null check (version >= 1),
  meta jsonb not null default '{}'::jsonb,    -- code, title, periods, objectives, main_subject, subjects, textbook_ref, product
  items jsonb not null default '[]'::jsonb,   -- các dòng program_topic_items lúc ban hành
  note text not null default '',
  published_at timestamptz not null default now(),
  published_by uuid references profiles(id) on delete set null default auth.uid(),
  published_by_name text not null default '',
  unique (topic_id, version)
);
create index if not exists program_topic_versions_topic on program_topic_versions (topic_id, version desc);
comment on table program_topic_versions is 'Ảnh chụp từng phiên bản đã ban hành của chủ đề (194)';
alter table program_topic_versions enable row level security;
drop policy if exists program_topic_versions_read on program_topic_versions;
create policy program_topic_versions_read on program_topic_versions for select to authenticated using (true);
grant select on program_topic_versions to authenticated;

-- ===== 2. Bản nháp phiên bản mới (chỉ KDI) =====
create table if not exists program_topic_drafts (
  topic_id uuid primary key references program_topics(id) on delete cascade,
  version int not null check (version >= 2),
  code text check (code is null or length(code) <= 40),
  title text not null check (length(btrim(title)) between 1 and 200),
  periods int not null default 1 check (periods between 0 and 200),
  objectives text not null default '',
  main_subject text,
  subjects text[] not null default '{}',
  textbook_ref text not null default '',
  product text not null default '',
  updated_by uuid references profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now()
);
comment on table program_topic_drafts is 'Thông tin chung của phiên bản chủ đề đang soạn (194)';

create table if not exists program_topic_draft_items (like program_topic_items including defaults including constraints including indexes);
alter table program_topic_draft_items drop constraint if exists program_topic_draft_items_topic_fk;
alter table program_topic_draft_items add constraint program_topic_draft_items_topic_fk foreign key (topic_id) references program_topics(id) on delete cascade;
alter table program_topic_draft_items drop constraint if exists program_topic_draft_items_group_fk;
alter table program_topic_draft_items add constraint program_topic_draft_items_group_fk foreign key (material_group_id) references material_groups(id) on delete set null;
alter table program_topic_draft_items drop constraint if exists program_topic_draft_items_exam_fk;
alter table program_topic_draft_items add constraint program_topic_draft_items_exam_fk foreign key (exam_id) references practice_exams(id) on delete set null;
comment on table program_topic_draft_items is '6 nội dung của phiên bản chủ đề đang soạn, cùng cột với program_topic_items (194)';
drop trigger if exists program_topic_draft_items_touch on program_topic_draft_items;
create trigger program_topic_draft_items_touch before insert or update on program_topic_draft_items for each row execute function public.program_topic_items_touch();

create or replace function public.program_topic_drafts_touch() returns trigger
language plpgsql set search_path = public as $$
begin
  new.title := btrim(new.title); new.code := nullif(btrim(coalesce(new.code, '')), '');
  new.objectives := btrim(coalesce(new.objectives, '')); new.textbook_ref := btrim(coalesce(new.textbook_ref, ''));
  new.product := btrim(coalesce(new.product, '')); new.main_subject := nullif(btrim(coalesce(new.main_subject, '')), '');
  new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
drop trigger if exists program_topic_drafts_touch on program_topic_drafts;
create trigger program_topic_drafts_touch before insert or update on program_topic_drafts for each row execute function public.program_topic_drafts_touch();

alter table program_topic_drafts enable row level security;
alter table program_topic_draft_items enable row level security;
drop policy if exists program_topic_drafts_kdi on program_topic_drafts;
create policy program_topic_drafts_kdi on program_topic_drafts for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
drop policy if exists program_topic_draft_items_kdi on program_topic_draft_items;
create policy program_topic_draft_items_kdi on program_topic_draft_items for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select, insert, update, delete on program_topic_drafts, program_topic_draft_items to authenticated;

-- ===== 3. Ảnh chụp =====
create or replace function public.program_topic_meta(t program_topics) returns jsonb
language sql immutable as $$
  select jsonb_build_object('code', t.code, 'title', t.title, 'periods', t.periods, 'objectives', t.objectives, 'main_subject', t.main_subject,
                            'subjects', to_jsonb(t.subjects), 'textbook_ref', t.textbook_ref, 'product', t.product)
$$;

-- Lưu bản đang dùng của chủ đề thành phiên bản p_version
create or replace function public.program_topic_snap(p_topic uuid, p_version int, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into program_topic_versions (topic_id, version, meta, items, note, published_by, published_by_name)
  select t.id, p_version, public.program_topic_meta(t),
         coalesce((select jsonb_agg(to_jsonb(i) order by i.kind, i.seq) from program_topic_items i where i.topic_id = t.id), '[]'::jsonb),
         btrim(coalesce(p_note, '')), auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), '')
    from program_topics t where t.id = p_topic
  on conflict (topic_id, version) do update set meta = excluded.meta, items = excluded.items, note = excluded.note,
    published_at = now(), published_by = excluded.published_by, published_by_name = excluded.published_by_name;
end $$;
revoke all on function public.program_topic_snap(uuid, int, text) from public, anon, authenticated;

-- Chủ đề đã ban hành luôn tính là "Đã ban hành" khi còn dùng; ban hành lần đầu (kể cả chọn ở form) thì lưu Phiên bản 1
create or replace function public.program_topics_version_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.live_version is not null and new.active then new.released := true; end if;
  if tg_op = 'UPDATE' and new.live_version is distinct from old.live_version and not coalesce(current_setting('kdi.topic_publish', true), '') = '1' then
    raise exception 'Không đổi phiên bản của chủ đề' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists program_topics_version_guard on program_topics;
create trigger program_topics_version_guard before insert or update on program_topics for each row execute function public.program_topics_version_guard();

create or replace function public.program_topics_first_release() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.released and new.active and new.live_version is null then
    perform set_config('kdi.topic_publish', '1', true);
    perform public.program_topic_snap(new.id, 1, 'Ban hành lần đầu');
    update program_topics set live_version = 1, version = 1 where id = new.id;
    perform set_config('kdi.topic_publish', '', true);
  end if;
  return null;
end $$;
drop trigger if exists program_topics_first_release on program_topics;
create trigger program_topics_first_release after insert or update of released, active on program_topics for each row execute function public.program_topics_first_release();

-- ===== 4. Thao tác =====
create or replace function public.topic_kdi_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ KDI sửa được chủ đề' using errcode = '42501'; end if;
end $$;
revoke all on function public.topic_kdi_check() from public, anon, authenticated;

-- Mở bản nháp phiên bản mới (đã có thì dùng tiếp). Chủ đề chưa ban hành lần nào: trả null, sửa thẳng như trước.
create or replace function public.topic_draft_open(p_topic uuid) returns int
language plpgsql security definer set search_path = public as $$
declare t program_topics; v int;
begin
  perform public.topic_kdi_check();
  select * into t from program_topics where id = p_topic for update;
  if t.id is null then raise exception 'Không tìm thấy chủ đề' using errcode = '22023'; end if;
  if t.live_version is null then return null; end if;
  select version into v from program_topic_drafts where topic_id = p_topic;
  if v is not null then return v; end if;
  v := t.live_version + 1;
  insert into program_topic_drafts (topic_id, version, code, title, periods, objectives, main_subject, subjects, textbook_ref, product)
  values (t.id, v, t.code, t.title, t.periods, t.objectives, t.main_subject, t.subjects, t.textbook_ref, t.product);
  delete from program_topic_draft_items where topic_id = p_topic;
  insert into program_topic_draft_items
  select * from jsonb_populate_recordset(null::program_topic_draft_items,
    coalesce((select jsonb_agg(to_jsonb(i)) from program_topic_items i where i.topic_id = p_topic), '[]'::jsonb));
  update program_topics set version = v where id = p_topic;
  return v;
end $$;
revoke all on function public.topic_draft_open(uuid) from public, anon;
grant execute on function public.topic_draft_open(uuid) to authenticated;

-- Ban hành: chưa ban hành lần nào → Phiên bản 1; đang soạn phiên bản mới → chép nháp đè lên bản đang dùng
create or replace function public.topic_publish(p_topic uuid, p_note text default '') returns int
language plpgsql security definer set search_path = public as $$
declare t program_topics; d program_topic_drafts; v int;
begin
  perform public.topic_kdi_check();
  select * into t from program_topics where id = p_topic for update;
  if t.id is null then raise exception 'Không tìm thấy chủ đề' using errcode = '22023'; end if;
  select * into d from program_topic_drafts where topic_id = p_topic;
  if t.live_version is null then
    update program_topics set released = true, active = true where id = p_topic;   -- trigger lưu Phiên bản 1
    return 1;
  end if;
  if d.topic_id is null then raise exception 'Chủ đề không có phiên bản đang soạn' using errcode = '22023'; end if;
  v := d.version;
  update program_topics set code = d.code, title = d.title, periods = d.periods, objectives = d.objectives, main_subject = d.main_subject,
         subjects = d.subjects, textbook_ref = d.textbook_ref, product = d.product where id = p_topic;
  delete from program_topic_items where topic_id = p_topic;
  insert into program_topic_items
  select * from jsonb_populate_recordset(null::program_topic_items,
    coalesce((select jsonb_agg(to_jsonb(i)) from program_topic_draft_items i where i.topic_id = p_topic), '[]'::jsonb));
  delete from program_topic_draft_items where topic_id = p_topic;
  delete from program_topic_drafts where topic_id = p_topic;
  perform public.program_topic_snap(p_topic, v, p_note);
  perform set_config('kdi.topic_publish', '1', true);
  update program_topics set live_version = v, version = v where id = p_topic;
  perform set_config('kdi.topic_publish', '', true);
  return v;
end $$;
revoke all on function public.topic_publish(uuid, text) from public, anon;
grant execute on function public.topic_publish(uuid, text) to authenticated;

-- Bỏ phiên bản đang soạn, quay về phiên bản đang dùng
create or replace function public.topic_draft_drop(p_topic uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.topic_kdi_check();
  delete from program_topic_draft_items where topic_id = p_topic;
  delete from program_topic_drafts where topic_id = p_topic;
  update program_topics set version = coalesce(live_version, 1) where id = p_topic and version <> coalesce(live_version, 1);
end $$;
revoke all on function public.topic_draft_drop(uuid) from public, anon;
grant execute on function public.topic_draft_drop(uuid) to authenticated;

-- Dùng lại một phiên bản cũ: chép vào bản nháp (mở nháp nếu chưa có)
create or replace function public.topic_version_restore(p_topic uuid, p_version int) returns int
language plpgsql security definer set search_path = public as $$
declare s program_topic_versions; v int;
begin
  perform public.topic_kdi_check();
  select * into s from program_topic_versions where topic_id = p_topic and version = p_version;
  if s.id is null then raise exception 'Không tìm thấy phiên bản %', p_version using errcode = '22023'; end if;
  v := public.topic_draft_open(p_topic);
  update program_topic_drafts set code = s.meta->>'code', title = s.meta->>'title', periods = coalesce((s.meta->>'periods')::int, 0),
         objectives = coalesce(s.meta->>'objectives', ''), main_subject = s.meta->>'main_subject',
         subjects = coalesce((select array_agg(x) from jsonb_array_elements_text(s.meta->'subjects') x), '{}'),
         textbook_ref = coalesce(s.meta->>'textbook_ref', ''), product = coalesce(s.meta->>'product', '')
   where topic_id = p_topic;
  delete from program_topic_draft_items where topic_id = p_topic;
  insert into program_topic_draft_items select * from jsonb_populate_recordset(null::program_topic_draft_items, s.items);
  return v;
end $$;
revoke all on function public.topic_version_restore(uuid, int) from public, anon;
grant execute on function public.topic_version_restore(uuid, int) to authenticated;

-- ===== 5. Chủ đề đã ban hành trước 194: lưu làm Phiên bản 1 =====
do $$
declare r record;
begin
  perform set_config('kdi.topic_publish', '1', true);
  for r in select id, updated_at from program_topics where released and live_version is null loop
    perform public.program_topic_snap(r.id, 1, '');
    update program_topic_versions set published_at = r.updated_at, published_by = null, published_by_name = '' where topic_id = r.id and version = 1;
    update program_topics set live_version = 1, version = 1 where id = r.id;
  end loop;
  perform set_config('kdi.topic_publish', '', true);
end $$;

-- ===== 6. Phiên bản phân phối theo trường lưu kèm phiên bản chủ đề đang dùng =====
create or replace function public.ppct_org_snap(p_plan uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'meta', jsonb_build_object('name', p.name, 'weeks_hk1', p.weeks_hk1, 'weeks_hk2', p.weeks_hk2, 'periods_per_week', p.periods_per_week,
                               'rest_weeks', p.rest_weeks, 'note', p.note, 'layout', p.layout),
    'items', coalesce((select jsonb_agg(jsonb_build_object('seq', i.seq, 'track_code', i.track_code, 'slot', i.slot, 'topic_id', i.topic_id,
                         'periods', i.periods, 'week_from', i.week_from, 'week_to', i.week_to,
                         'topic_version', (select t.live_version from program_topics t where t.id = i.topic_id)) order by i.seq)
                       from ppct_org_plan_items i where i.plan_id = p.id), '[]'::jsonb))
  from ppct_org_plans p where p.id = p_plan
$$;
revoke all on function public.ppct_org_snap(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
