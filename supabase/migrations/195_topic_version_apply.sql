-- 195: Phiên bản chủ đề · sửa nhỏ và thời điểm áp dụng (chốt 08/12/2026, sau 194).
-- • Sửa nhỏ (1.1, 1.2…): chính tả, link, mô tả, thay tệp, đổi tên. Áp dụng ngay, có lịch sử, không báo.
--   Không được là sửa nhỏ khi đổi số tiết, thêm / bỏ mục, đổi số lượng vật tư, thêm / bỏ hoạt động của giáo án.
-- • Phiên bản mới (2, 3…): KDI chọn khi ban hành
--     now       áp dụng ngay cho mọi trường, báo ban giám hiệu và giáo viên dạy khối đó ở các trường có chủ đề trong gói năm nay;
--     next_year áp dụng từ năm học sau: lúc ban hành không báo; nội dung lưu ở program_topic_versions (applied_at null),
--               đầu năm học mới (từ 1/8) topic_apply_due() chép vào bản đang dùng và gửi MỘT thông báo gộp cho mỗi trường.
--   Đang chờ áp dụng thì không ban hành thêm phiên bản mới (sửa nhỏ bản đang dùng vẫn được); huỷ lịch thì nội dung về lại bản nháp.
-- • program_topics.next_version / next_year: ai cũng đọc được để trường thấy dải báo "Có Phiên bản n, áp dụng từ năm học …".
-- • Phiên bản phân phối theo trường lưu thêm topic_minor để xem lại đúng tên chủ đề lúc ban hành.
-- Cần chạy sau 194.

alter table program_topics add column if not exists live_minor int not null default 0;
alter table program_topics add column if not exists next_version int;
alter table program_topics add column if not exists next_year text check (next_year is null or next_year ~ '^\d{4}-\d{4}$');
comment on column program_topics.live_minor is 'Số sửa nhỏ của phiên bản đang dùng: 1.2 = live_version 1, live_minor 2 (195)';
comment on column program_topics.next_version is 'Phiên bản mới đã ban hành, chờ áp dụng từ năm học next_year (195)';

alter table program_topic_versions add column if not exists minor int not null default 0;
alter table program_topic_versions add column if not exists kind text not null default 'major' check (kind in ('major', 'minor'));
alter table program_topic_versions add column if not exists apply_mode text not null default 'now' check (apply_mode in ('now', 'next_year'));
alter table program_topic_versions add column if not exists effective_year text;
alter table program_topic_versions add column if not exists applied_at timestamptz;
alter table program_topic_versions add column if not exists changes jsonb not null default '[]'::jsonb;   -- [{part, before, after}]
update program_topic_versions set applied_at = published_at where applied_at is null and apply_mode = 'now';
alter table program_topic_versions drop constraint if exists program_topic_versions_topic_id_version_key;
alter table program_topic_versions drop constraint if exists program_topic_versions_topic_version_minor_key;
alter table program_topic_versions add constraint program_topic_versions_topic_version_minor_key unique (topic_id, version, minor);
comment on column program_topic_versions.applied_at is 'Lúc phiên bản thành bản đang dùng; null = chờ áp dụng từ năm học effective_year (195)';

-- ===== Chặn đổi phiên bản ngoài các hàm dưới =====
create or replace function public.program_topics_version_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.live_version is not null and new.active then new.released := true; end if;
  if tg_op = 'UPDATE' and (new.live_version, new.live_minor, new.next_version, new.next_year)
       is distinct from (old.live_version, old.live_minor, old.next_version, old.next_year)
     and not coalesce(current_setting('kdi.topic_publish', true), '') = '1' then
    raise exception 'Không đổi phiên bản của chủ đề' using errcode = '22023';
  end if;
  return new;
end $$;

-- ===== Ảnh chụp =====
drop function if exists public.program_topic_snap(uuid, int, text);
-- Ảnh chụp bản đang dùng (bảng chính) hoặc bản nháp (p_draft)
create or replace function public.program_topic_snap(p_topic uuid, p_version int, p_minor int, p_note text, p_draft boolean default false,
  p_kind text default 'major', p_mode text default 'now', p_year text default null, p_changes jsonb default '[]'::jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m jsonb; it jsonb;
begin
  if p_draft then
    select jsonb_build_object('code', d.code, 'title', d.title, 'periods', d.periods, 'objectives', d.objectives, 'main_subject', d.main_subject,
             'subjects', to_jsonb(d.subjects), 'textbook_ref', d.textbook_ref, 'product', d.product) into m
      from program_topic_drafts d where d.topic_id = p_topic;
    it := coalesce((select jsonb_agg(to_jsonb(i) order by i.kind, i.seq) from program_topic_draft_items i where i.topic_id = p_topic), '[]'::jsonb);
  else
    select public.program_topic_meta(t) into m from program_topics t where t.id = p_topic;
    it := coalesce((select jsonb_agg(to_jsonb(i) order by i.kind, i.seq) from program_topic_items i where i.topic_id = p_topic), '[]'::jsonb);
  end if;
  insert into program_topic_versions (topic_id, version, minor, meta, items, note, published_by, published_by_name, kind, apply_mode, effective_year, applied_at, changes)
  values (p_topic, p_version, p_minor, m, it, btrim(coalesce(p_note, '')), auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''),
          p_kind, p_mode, p_year, case when p_mode = 'now' then now() end, coalesce(p_changes, '[]'::jsonb))
  on conflict (topic_id, version, minor) do update set meta = excluded.meta, items = excluded.items, note = excluded.note,
    published_at = now(), published_by = excluded.published_by, published_by_name = excluded.published_by_name, kind = excluded.kind,
    apply_mode = excluded.apply_mode, effective_year = excluded.effective_year, applied_at = excluded.applied_at, changes = excluded.changes;
end $$;
revoke all on function public.program_topic_snap(uuid, int, int, text, boolean, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.program_topics_first_release() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.released and new.active and new.live_version is null then
    perform set_config('kdi.topic_publish', '1', true);
    perform public.program_topic_snap(new.id, 1, 0, 'Ban hành lần đầu');
    update program_topics set live_version = 1, live_minor = 0, version = 1 where id = new.id;
    perform set_config('kdi.topic_publish', '', true);
  end if;
  return null;
end $$;

-- Chép thông tin chung + nội dung (meta, items dạng jsonb) vào bản đang dùng
create or replace function public.program_topic_write_live(p_topic uuid, p_meta jsonb, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  update program_topics set code = p_meta->>'code', title = p_meta->>'title', periods = coalesce((p_meta->>'periods')::int, periods),
         objectives = coalesce(p_meta->>'objectives', ''), main_subject = p_meta->>'main_subject',
         subjects = coalesce((select array_agg(x) from jsonb_array_elements_text(p_meta->'subjects') x), '{}'),
         textbook_ref = coalesce(p_meta->>'textbook_ref', ''), product = coalesce(p_meta->>'product', '')
   where id = p_topic;
  delete from program_topic_items where topic_id = p_topic;
  insert into program_topic_items select * from jsonb_populate_recordset(null::program_topic_items, coalesce(p_items, '[]'::jsonb));
end $$;
revoke all on function public.program_topic_write_live(uuid, jsonb, jsonb) from public, anon, authenticated;

-- ===== Trường có chủ đề trong gói ở năm học p_year =====
create or replace function public.topic_schools(p_topic uuid, p_year text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct sp.org_id
    from program_topics t
    join program_package_items pi on pi.module_id = t.module_id and pi.grade = t.grade
    join school_packages sp on sp.package_id = pi.package_id and t.grade = any(sp.grades)
   where t.id = p_topic and public.school_package_usable(sp, p_year)
     and not exists (select 1 from program_package_topic_skips k where k.package_id = pi.package_id and k.topic_id = t.id)
$$;
revoke all on function public.topic_schools(uuid, text) from public, anon, authenticated;

-- Người nhận ở một trường: ban giám hiệu + giáo viên dạy khối (giáo viên chưa ghi khối cũng nhận)
create or replace function public.topic_notify_people(p_org uuid, p_grade int) returns table (user_id uuid, portal text)
language sql stable security definer set search_path = public as $$
  select distinct m.user_id, 'school_admin' from memberships m join roles r on r.id = m.role_id
   where m.org_id = p_org and r.key in ('principal', 'vice_principal')
  union
  select distinct t.profile_id, 'teacher' from teachers t
   where t.org_id = p_org and t.profile_id is not null and coalesce(t.status, 'active') = 'active' and (t.grade is null or p_grade is null or t.grade = p_grade)
$$;
revoke all on function public.topic_notify_people(uuid, int) from public, anon, authenticated;

create or replace function public.topic_changes_text(p_changes jsonb) returns text
language sql immutable as $$
  select coalesce(left(string_agg(c->>'part' || case when coalesce(c->>'before', '') <> '' or coalesce(c->>'after', '') <> ''
                    then ' (' || coalesce(nullif(c->>'before', ''), '—') || ' → ' || coalesce(nullif(c->>'after', ''), '—') || ')' else '' end, '; '), 400), '')
    from jsonb_array_elements(coalesce(p_changes, '[]'::jsonb)) c
$$;

-- ===== Mở bản nháp: số phiên bản sau cả phiên bản đang chờ áp dụng =====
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
  v := greatest(t.live_version, coalesce(t.next_version, 0)) + 1;
  insert into program_topic_drafts (topic_id, version, code, title, periods, objectives, main_subject, subjects, textbook_ref, product)
  values (t.id, v, t.code, t.title, t.periods, t.objectives, t.main_subject, t.subjects, t.textbook_ref, t.product);
  delete from program_topic_draft_items where topic_id = p_topic;
  insert into program_topic_draft_items
  select * from jsonb_populate_recordset(null::program_topic_draft_items,
    coalesce((select jsonb_agg(to_jsonb(i)) from program_topic_items i where i.topic_id = p_topic), '[]'::jsonb));
  update program_topics set version = v where id = p_topic;
  return v;
end $$;

-- Bản nháp chỉ sửa nhỏ so với bản đang dùng? (cùng số tiết, cùng các mục, vật tư cùng định mức, giáo án cùng số hoạt động)
create or replace function public.topic_draft_is_minor(p_topic uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select d.periods from program_topic_drafts d where d.topic_id = p_topic) = (select t.periods from program_topics t where t.id = p_topic)
     and not exists (
       select 1 from program_topic_items a full join (select * from program_topic_draft_items where topic_id = p_topic) b on b.id = a.id
        where (a.topic_id = p_topic or a.id is null)
          and (a.id is null or b.id is null or a.kind <> b.kind
               or (a.qty, a.unit, a.per) is distinct from (b.qty, b.unit, b.per)
               or coalesce(jsonb_array_length(case when jsonb_typeof(a.content->'steps') = 'array' then a.content->'steps' end), 0)
                  <> coalesce(jsonb_array_length(case when jsonb_typeof(b.content->'steps') = 'array' then b.content->'steps' end), 0)))
$$;
revoke all on function public.topic_draft_is_minor(uuid) from public, anon;
grant execute on function public.topic_draft_is_minor(uuid) to authenticated;

-- ===== Ban hành =====
drop function if exists public.topic_publish(uuid, text);
create or replace function public.topic_publish(p_topic uuid, p_note text default '', p_kind text default 'major', p_mode text default 'now',
  p_changes jsonb default '[]'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare t program_topics; d program_topic_drafts; v int; m int; y text; o uuid; p record; body text;
begin
  perform public.topic_kdi_check();
  select * into t from program_topics where id = p_topic for update;
  if t.id is null then raise exception 'Không tìm thấy chủ đề' using errcode = '22023'; end if;
  if t.live_version is null then
    update program_topics set released = true, active = true where id = p_topic;   -- trigger lưu Phiên bản 1
    return '1';
  end if;
  select * into d from program_topic_drafts where topic_id = p_topic;
  if d.topic_id is null then raise exception 'Chủ đề không có thay đổi đang soạn' using errcode = '22023'; end if;
  if p_kind not in ('major', 'minor') or p_mode not in ('now', 'next_year') then raise exception 'Lựa chọn ban hành không hợp lệ' using errcode = '22023'; end if;
  perform set_config('kdi.topic_publish', '1', true);

  if p_kind = 'minor' then
    if not public.topic_draft_is_minor(p_topic) then
      raise exception 'Thay đổi có số tiết, thêm / bỏ mục hoặc vật tư: phải ban hành phiên bản mới' using errcode = '22023';
    end if;
    m := t.live_minor + 1;
    perform public.program_topic_snap(p_topic, t.live_version, m, p_note, true, 'minor', 'now', null, p_changes);
    perform public.program_topic_write_live(p_topic,
      (select meta from program_topic_versions where topic_id = p_topic and version = t.live_version and minor = m),
      (select items from program_topic_versions where topic_id = p_topic and version = t.live_version and minor = m));
    delete from program_topic_draft_items where topic_id = p_topic;
    delete from program_topic_drafts where topic_id = p_topic;
    update program_topics set live_minor = m, version = live_version where id = p_topic;
    perform set_config('kdi.topic_publish', '', true);
    return t.live_version || '.' || m;
  end if;

  if t.next_version is not null then
    raise exception 'Chủ đề đang có Phiên bản % chờ áp dụng từ năm học %. Huỷ lịch trước khi ban hành phiên bản mới.', t.next_version, t.next_year using errcode = '22023';
  end if;
  v := d.version;
  if p_mode = 'next_year' then
    y := public.school_year_add(public.school_year_of(current_date), 1);
    perform public.program_topic_snap(p_topic, v, 0, p_note, true, 'major', 'next_year', y, p_changes);
    delete from program_topic_draft_items where topic_id = p_topic;
    delete from program_topic_drafts where topic_id = p_topic;
    update program_topics set next_version = v, next_year = y, version = live_version where id = p_topic;
    perform set_config('kdi.topic_publish', '', true);
    return v::text;
  end if;

  perform public.program_topic_snap(p_topic, v, 0, p_note, true, 'major', 'now', null, p_changes);
  perform public.program_topic_write_live(p_topic,
    (select meta from program_topic_versions where topic_id = p_topic and version = v and minor = 0),
    (select items from program_topic_versions where topic_id = p_topic and version = v and minor = 0));
  delete from program_topic_draft_items where topic_id = p_topic;
  delete from program_topic_drafts where topic_id = p_topic;
  update program_topics set live_version = v, live_minor = 0, version = v where id = p_topic;
  perform set_config('kdi.topic_publish', '', true);
  -- Báo các trường đang có chủ đề trong gói năm nay
  select * into t from program_topics where id = p_topic;
  body := public.topic_changes_text(p_changes);
  body := nullif(btrim(concat_ws(' · ', nullif(body, ''), nullif('Ghi chú KDI: ' || btrim(coalesce(p_note, '')), 'Ghi chú KDI: '))), '');
  for o in select public.topic_schools(p_topic, public.school_year_of(current_date)) loop
    for p in select * from public.topic_notify_people(o, t.grade) loop
      perform public.notify_user(p.user_id, o, 'status', 'Chủ đề "' || t.title || '" đã cập nhật Phiên bản ' || v,
        coalesce(body, 'Áp dụng ngay.'), 'Học liệu', p.portal, p_topic);
    end loop;
  end loop;
  return v::text;
end $$;
revoke all on function public.topic_publish(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.topic_publish(uuid, text, text, text, jsonb) to authenticated;

-- Huỷ lịch áp dụng: nội dung phiên bản chờ áp dụng về lại bản nháp để sửa tiếp
create or replace function public.topic_unschedule(p_topic uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t program_topics; s program_topic_versions;
begin
  perform public.topic_kdi_check();
  select * into t from program_topics where id = p_topic for update;
  if t.next_version is null then return; end if;
  if exists (select 1 from program_topic_drafts where topic_id = p_topic) then
    raise exception 'Chủ đề đang có thay đổi đang soạn. Ban hành hoặc bỏ phần đang soạn trước khi huỷ lịch.' using errcode = '22023';
  end if;
  select * into s from program_topic_versions where topic_id = p_topic and version = t.next_version and minor = 0 and applied_at is null;
  insert into program_topic_drafts (topic_id, version, code, title, periods, objectives, main_subject, subjects, textbook_ref, product)
  values (p_topic, t.next_version, s.meta->>'code', coalesce(s.meta->>'title', t.title), coalesce((s.meta->>'periods')::int, t.periods),
          coalesce(s.meta->>'objectives', ''), s.meta->>'main_subject',
          coalesce((select array_agg(x) from jsonb_array_elements_text(s.meta->'subjects') x), '{}'),
          coalesce(s.meta->>'textbook_ref', ''), coalesce(s.meta->>'product', ''));
  insert into program_topic_draft_items select * from jsonb_populate_recordset(null::program_topic_draft_items, coalesce(s.items, '[]'::jsonb));
  delete from program_topic_versions where id = s.id;
  perform set_config('kdi.topic_publish', '1', true);
  update program_topics set next_version = null, next_year = null, version = t.next_version where id = p_topic;
  perform set_config('kdi.topic_publish', '', true);
end $$;
revoke all on function public.topic_unschedule(uuid) from public, anon;
grant execute on function public.topic_unschedule(uuid) to authenticated;

-- Đầu năm học: áp dụng các phiên bản chờ, mỗi trường MỘT thông báo gộp. Chạy hằng ngày (pg_cron), gọi lại không sao.
create or replace function public.topic_apply_due() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; y text := public.school_year_of(current_date); o record; p record; done uuid[] := '{}';
begin
  for r in select t.id, t.next_version, t.next_year from program_topics t
            where t.next_version is not null and t.next_year <= y for update loop
    perform set_config('kdi.topic_publish', '1', true);
    perform public.program_topic_write_live(r.id,
      (select meta from program_topic_versions where topic_id = r.id and version = r.next_version and minor = 0),
      (select items from program_topic_versions where topic_id = r.id and version = r.next_version and minor = 0));
    update program_topic_versions set applied_at = now() where topic_id = r.id and version = r.next_version and minor = 0;
    update program_topics set live_version = r.next_version, live_minor = 0, next_version = null, next_year = null,
           version = greatest(version, r.next_version) where id = r.id;
    perform set_config('kdi.topic_publish', '', true);
    done := done || r.id; n := n + 1;
  end loop;
  if n = 0 then return 0; end if;
  for o in select s.org_id, count(*) as k, string_agg(t.title, ', ' order by t.grade, t.seq) as names, min(t.grade) as g1, max(t.grade) as g2
             from program_topics t cross join lateral public.topic_schools(t.id, y) s(org_id)
            where t.id = any(done) group by s.org_id loop
    for p in select * from public.topic_notify_people(o.org_id, case when o.g1 = o.g2 then o.g1 end) loop
      perform public.notify_user(p.user_id, o.org_id, 'status', 'Năm học ' || replace(y, '-', '–') || ': ' || o.k || ' chủ đề cập nhật phiên bản mới',
        left(o.names, 300), 'Học liệu', p.portal, null);
    end loop;
  end loop;
  return n;
end $$;
revoke all on function public.topic_apply_due() from public, anon;
grant execute on function public.topic_apply_due() to authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('topic-apply-due', '5 17 * * *', 'select public.topic_apply_due()');   -- 00:05 giờ Việt Nam
    exception when others then
      raise notice 'pg_cron: không đặt được lịch topic-apply-due (%). Gọi topic_apply_due() từ bộ lập lịch khác.', sqlerrm;
    end;
  else
    raise notice 'Không có pg_cron: bỏ qua đặt lịch topic-apply-due';
  end if;
end $$;

-- ===== Dùng lại một phiên bản cũ (có số sửa nhỏ) =====
drop function if exists public.topic_version_restore(uuid, int);
create or replace function public.topic_version_restore(p_topic uuid, p_version int, p_minor int default 0) returns int
language plpgsql security definer set search_path = public as $$
declare s program_topic_versions; v int;
begin
  perform public.topic_kdi_check();
  select * into s from program_topic_versions where topic_id = p_topic and version = p_version and minor = p_minor;
  if s.id is null then raise exception 'Không tìm thấy phiên bản %.%', p_version, p_minor using errcode = '22023'; end if;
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
revoke all on function public.topic_version_restore(uuid, int, int) from public, anon;
grant execute on function public.topic_version_restore(uuid, int, int) to authenticated;

-- ===== Phiên bản phân phối theo trường: lưu thêm số sửa nhỏ của chủ đề =====
create or replace function public.ppct_org_snap(p_plan uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'meta', jsonb_build_object('name', p.name, 'weeks_hk1', p.weeks_hk1, 'weeks_hk2', p.weeks_hk2, 'periods_per_week', p.periods_per_week,
                               'rest_weeks', p.rest_weeks, 'note', p.note, 'layout', p.layout),
    'items', coalesce((select jsonb_agg(jsonb_build_object('seq', i.seq, 'track_code', i.track_code, 'slot', i.slot, 'topic_id', i.topic_id,
                         'periods', i.periods, 'week_from', i.week_from, 'week_to', i.week_to,
                         'topic_version', t.live_version, 'topic_minor', t.live_minor) order by i.seq)
                       from ppct_org_plan_items i left join program_topics t on t.id = i.topic_id where i.plan_id = p.id), '[]'::jsonb))
  from ppct_org_plans p where p.id = p_plan
$$;
revoke all on function public.ppct_org_snap(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
