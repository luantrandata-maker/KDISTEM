-- 225: Sửa lỗi phân hệ 1 sau đợt rà soát full mạch (chốt 16/12/2026, sau 224).
-- 1. Điều kiện ban hành học liệu: KDI đặt số phần tối thiểu và phần bắt buộc ở Quy trình phê duyệt › Học liệu (mặc định ít nhất 1 phần).
--    Áp dụng cho ban hành lần đầu, phiên bản mới và gửi duyệt. Chủ đề đã ban hành từ trước không bị ảnh hưởng.
-- 2. Bản phân phối đang dùng (ppct_org_current): mỗi khối chỉ một bản theo gói còn hiệu lực. Nâng cấp gói giữa năm: phần đã dạy theo gói cũ
--    giữ ở lịch sử, không cộng vào gói mới; trường chưa ban hành bản theo gói mới thì giáo viên vẫn dạy và ghi nhận theo bản cũ.
-- 3. Không bỏ gán gói đang có phân phối đã ban hành (dùng Ngừng). Báo ban giám hiệu khi được gán / nâng cấp gói.
-- 4. Ghi nhận "Đã dạy": chỉ chủ đề đã tới tuần bắt đầu; giáo viên chỉ ghi cho lớp, loại chương trình được phân công.
-- 5. Phân phối: người gửi duyệt Rút lại được; không ghi đè bản người khác vừa sửa; báo giáo viên theo phân công giảng dạy.
-- 6. Ngừng dùng chủ đề: đếm trường đang xếp chủ đề (topic_used_orgs), báo ban giám hiệu các trường đó.
-- 7. Trường, giáo viên, Sở không đọc học liệu chủ đề đã ngừng dùng.
-- 8. Học sinh đọc được Phiếu học tập, Bài giảng của chủ đề lớp mình học; không đọc phần khác.
-- Cần chạy sau 224.

-- ===== 1. Điều kiện ban hành học liệu =====
alter table topic_review_settings add column if not exists min_parts int not null default 1 check (min_parts between 1 and 6);
alter table topic_review_settings add column if not exists required_parts text[] not null default '{}';
comment on column topic_review_settings.min_parts is 'Số phần học liệu tối thiểu để ban hành chủ đề, 1–6 (225)';
comment on column topic_review_settings.required_parts is 'Phần bắt buộc phải có khi ban hành: plan, lecture, worksheet, test, material, resource (225)';

-- Các phần đang có của chủ đề (bản đang dùng hoặc bản đang soạn); bài giảng tương tác đã xuất bản tính là phần Bài giảng
create or replace function public.topic_parts_have(p_topic uuid, p_draft boolean) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct k), '{}') from (
    select i.kind::text as k from program_topic_items i where i.topic_id = p_topic and not p_draft
    union select i.kind::text from program_topic_draft_items i where i.topic_id = p_topic and p_draft
    union select 'lecture' from library_items l where l.topic_id = p_topic and l.kind = 'lesson' and l.status = 'published') x
$$;
create or replace function public.topic_parts_check(p_topic uuid, p_draft boolean) returns void
language plpgsql stable security definer set search_path = public as $$
declare s topic_review_settings; have text[]; miss text;
begin
  select * into s from topic_review_settings where id = 1;
  have := public.topic_parts_have(p_topic, p_draft);
  if cardinality(have) < coalesce(s.min_parts, 1) then
    raise exception 'Chủ đề mới có %/6 phần học liệu, cần ít nhất % phần để ban hành', cardinality(have), coalesce(s.min_parts, 1) using errcode = '22023';
  end if;
  select string_agg(v.n, ', ' order by v.o) into miss
    from (values ('plan', 'Kế hoạch giảng dạy', 1), ('lecture', 'Bài giảng', 2), ('worksheet', 'Phiếu học tập', 3), ('test', 'Bài kiểm tra', 4),
                 ('material', 'Vật tư', 5), ('resource', 'Kho học liệu', 6)) v(k, n, o)
   where v.k = any(coalesce(s.required_parts, '{}')) and v.k <> all(have);
  if miss is not null then raise exception 'Chưa có phần bắt buộc để ban hành: %', miss using errcode = '22023'; end if;
end $$;
revoke all on function public.topic_parts_have(uuid, boolean), public.topic_parts_check(uuid, boolean) from public, anon, authenticated;

-- Chạy sau program_topics_review_guard (198, theo thứ tự tên): không có quyền ban hành thì báo lỗi quyền trước.
-- Ban hành lần đầu (nút Ban hành, đổi trạng thái trong form, Dùng lại chủ đề chưa ban hành lần nào) đều đi qua đây
create or replace function public.program_topics_parts_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not (new.released and new.active) or new.live_version is not null then return new; end if;
  if tg_op = 'UPDATE' and old.released and old.active then return new; end if;
  perform public.topic_parts_check(new.id, false);
  return new;
end $$;
revoke all on function public.program_topics_parts_guard() from public, anon, authenticated;
drop trigger if exists program_topics_review_parts on program_topics;
create trigger program_topics_review_parts before insert or update of released, active on program_topics
  for each row execute function public.program_topics_parts_guard();

create or replace function public.topic_publish(p_topic uuid, p_note text default '', p_kind text default 'major', p_mode text default 'now',
  p_changes jsonb default '[]'::jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare v text; t program_topics; r topic_reviews;
begin
  perform public.topic_kdi_check();
  if not public.topic_can_publish() then raise exception 'Đang bật duyệt học liệu: hãy gửi duyệt để ban hành' using errcode = '42501'; end if;
  select * into t from program_topics where id = p_topic for update;
  -- Phiên bản mới: kiểm tra trên bản đang soạn (lần đầu thì trigger program_topics_review_parts kiểm tra). Sửa nhỏ không đổi số phần nên bỏ qua
  if t.live_version is not null and p_kind is distinct from 'minor' and exists (select 1 from program_topic_drafts where topic_id = p_topic) then
    perform public.topic_parts_check(p_topic, true);
  end if;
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
  if t.live_version is not null and (not exists (select 1 from program_topic_drafts where topic_id = p_topic) or not public.topic_draft_changed(p_topic)) then
    raise exception 'Chưa có thay đổi nào để gửi duyệt' using errcode = '22023';
  end if;
  perform public.topic_parts_check(p_topic, t.live_version is not null);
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
    'min_parts', s.min_parts, 'required_parts', to_jsonb(s.required_parts),
    'reviewers', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb) from public.topic_reviewer_list() k),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb) from public.topic_kdi_staff() k),
    'positions', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'approve', p.id = any(s.positions),
        'holders', (select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.name), '[]'::jsonb)
                      from public.topic_kdi_staff() k join kdi_position_members m on m.user_id = k.id and m.position_id = p.id)) order by p.sort, p.name), '[]'::jsonb) from kdi_positions p));
end $$;

-- Điều kiện ban hành: cùng quyền với thiết lập duyệt (đang bật duyệt thì chỉ người duyệt đổi được)
create or replace function public.topic_publish_rule_save(p_min int, p_required text[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.topic_kdi_check();
  if not public.topic_review_can_set() then raise exception 'Đang bật duyệt: chỉ người duyệt đổi được thiết lập' using errcode = '42501'; end if;
  if p_min is null or p_min not between 1 and 6 then raise exception 'Số phần tối thiểu từ 1 đến 6' using errcode = '22023'; end if;
  if not coalesce(p_required, '{}') <@ array['plan', 'lecture', 'worksheet', 'test', 'material', 'resource'] then
    raise exception 'Phần học liệu không hợp lệ' using errcode = '22023';
  end if;
  update topic_review_settings set min_parts = p_min, required_parts = coalesce(p_required, '{}'), updated_by = auth.uid(), updated_at = now() where id = 1;
end $$;
revoke all on function public.topic_publish_rule_save(int, text[]) from public, anon;
grant execute on function public.topic_publish_rule_save(int, text[]) to authenticated;

-- ===== 2. Bản phân phối đang dùng =====
-- Gói của bản còn hiệu lực với khối đó; năm học đã qua thì xét ở ngày cuối năm học ấy, để số liệu năm cũ không đổi khi gói kết thúc về sau
create or replace function public.ppct_org_in_force(p ppct_org_plans) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from school_packages sp
    cross join lateral (select least(current_date, make_date(left(p.school_year, 4)::int + 1, 7, 31)) as d) x
   where sp.org_id = p.org_id and sp.package_id = p.package_id and p.grade = any(sp.grades)
     and p.school_year between sp.school_year and coalesce(sp.to_year, sp.school_year)
     and (sp.starts_on is null or sp.starts_on <= x.d)
     and (sp.ends_on is null or sp.ends_on >= x.d or sp.stop_reason is not null))
$$;
-- Mỗi trường × khối × năm học một bản: theo gói còn hiệu lực; chưa ban hành bản đó thì bản gần nhất của gói trước (gói trường từng được gán)
create or replace function public.ppct_org_current(p_plan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.live_version is not null and p.id = (
      select q.id from ppct_org_plans q
       where q.org_id = p.org_id and q.grade = p.grade and q.school_year = p.school_year and q.live_version is not null
         and exists (select 1 from school_packages sp where sp.org_id = q.org_id and sp.package_id = q.package_id and q.grade = any(sp.grades)
                        and q.school_year between sp.school_year and coalesce(sp.to_year, sp.school_year))
       order by public.ppct_org_in_force(q) desc, q.approved_at desc nulls last, q.id limit 1)
    from ppct_org_plans p where p.id = p_plan), false)
$$;
-- Mã các bản đang dùng trong năm học (giao diện lọc theo danh sách này)
create or replace function public.ppct_org_current_ids(p_year text, p_org uuid default null) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from ppct_org_plans p
   where p.school_year = p_year and p.live_version is not null and (p_org is null or p.org_id = p_org)
     and (public.is_platform_admin() or p.org_id in (select public.my_org_tree())) and public.ppct_org_current(p.id)
$$;
revoke all on function public.ppct_org_in_force(ppct_org_plans), public.ppct_org_current(uuid) from public, anon, authenticated;
revoke all on function public.ppct_org_current_ids(text, uuid) from public, anon;
grant execute on function public.ppct_org_current_ids(text, uuid) to authenticated;

-- Tiến độ (như 215), chỉ tính bản đang dùng: không đếm trùng khi trường đổi gói
create or replace function public.ph1_progress(p_year text)
returns table (plan_id uuid, org_id uuid, package_id uuid, grade int, classes int, week_now int, total int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id, p.package_id, p.grade,
           greatest(1, (select count(*) from public.ppct_org_classes(p.id)))::int as cls,
           public.ph1_week_of(p.org_id, p_year, current_date) as wk
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null and public.ppct_org_current(p.id)
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
  )
  select pl.id, pl.org_id, pl.package_id, pl.grade, pl.cls, pl.wk,
         coalesce((select sum(i.periods) from public.ppct_org_live_items(pl.id) i), 0)::int * pl.cls,
         round(coalesce((select sum(i.periods * least(1.0, greatest(0.0, (pl.wk - i.week_from + 1)::numeric / (i.week_to - i.week_from + 1))))
                           from public.ppct_org_live_items(pl.id) i), 0) * pl.cls)::int,
         coalesce((select sum(t.periods) from ppct_org_taught t where t.plan_id = pl.id
                    and t.class_id in (select public.ppct_org_classes(pl.id))), 0)::int
    from pl
$$;
revoke all on function public.ph1_progress(text) from public, anon;
grant execute on function public.ph1_progress(text) to authenticated;

create or replace function public.ph1_progress_classes(p_year text)
returns table (plan_id uuid, org_id uuid, grade int, class_id uuid, class_name text, week_now int,
               total int, planned int, taught int, last_at timestamptz, last_by text)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id, p.grade, public.ph1_week_of(p.org_id, p_year, current_date) as wk
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null and public.ppct_org_current(p.id)
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
  ), it as (
    select pl.id, coalesce(sum(i.periods), 0) as total,
           coalesce(sum(i.periods * least(1.0, greatest(0.0, (pl.wk - i.week_from + 1)::numeric / (i.week_to - i.week_from + 1)))), 0) as planned
      from pl left join lateral public.ppct_org_live_items(pl.id) i on true
     group by pl.id
  )
  select pl.id, pl.org_id, pl.grade, c.id, c.name, pl.wk, it.total::int, round(it.planned)::int,
         coalesce((select sum(t.periods) from ppct_org_taught t where t.plan_id = pl.id and t.class_id = c.id), 0)::int,
         l.taught_at, pr.full_name
    from pl join it on it.id = pl.id
    cross join lateral public.ppct_org_classes(pl.id) k(id)
    join classes c on c.id = k.id
    left join lateral (select t.taught_at, t.taught_by from ppct_org_taught t where t.plan_id = pl.id and t.class_id = c.id
                        order by t.taught_at desc limit 1) l on true
    left join profiles pr on pr.id = l.taught_by
   order by pl.grade, c.name
$$;
revoke all on function public.ph1_progress_classes(text) from public, anon;
grant execute on function public.ph1_progress_classes(text) to authenticated;

create or replace function public.ph1_progress_weeks(p_year text, p_orgs uuid[] default null, p_grades int[] default null, p_classes uuid[] default null)
returns table (week int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id,
           greatest(case when coalesce(cardinality(p_classes), 0) > 0 then 0 else 1 end,
             (select count(*) from public.ppct_org_classes(p.id) k(id)
               where coalesce(cardinality(p_classes), 0) = 0 or k.id = any(p_classes)))::int as cls
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null and public.ppct_org_current(p.id)
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
       and (coalesce(cardinality(p_orgs), 0) = 0 or p.org_id = any(p_orgs))
       and (coalesce(cardinality(p_grades), 0) = 0 or p.grade = any(p_grades))
  ),
  pw as (
    select w as week, sum(i.periods::numeric / (i.week_to - i.week_from + 1) * pl.cls) as n
      from pl cross join lateral public.ppct_org_live_items(pl.id) i, generate_series(i.week_from, i.week_to) w
     where pl.cls > 0
     group by w
  ),
  tw as (
    select public.ph1_week_of(pl.org_id, p_year, t.taught_at::date) as week, sum(t.periods) as n
      from pl join ppct_org_taught t on t.plan_id = pl.id
     where (coalesce(cardinality(p_classes), 0) = 0 or t.class_id = any(p_classes))
       and t.class_id in (select public.ppct_org_classes(pl.id))
     group by 1
  )
  select w.week, round(coalesce(pw.n, 0))::int, coalesce(tw.n, 0)::int
    from (select week from pw union select week from tw) w
    left join pw on pw.week = w.week left join tw on tw.week = w.week
   where w.week >= 1
   order by w.week
$$;
revoke all on function public.ph1_progress_weeks(text, uuid[], int[], uuid[]) from public, anon;
grant execute on function public.ph1_progress_weeks(text, uuid[], int[], uuid[]) to authenticated;

create or replace function public.ph1_progress_tracks(p_year text, p_grades int[] default null, p_classes uuid[] default null)
returns table (track_code text, total int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id, public.ph1_week_of(p.org_id, p_year, current_date) as wk,
           (select count(*) from public.ppct_org_classes(p.id) k(id)
             where coalesce(cardinality(p_classes), 0) = 0 or k.id = any(p_classes))::int as cls
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null and public.ppct_org_current(p.id)
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
       and (coalesce(cardinality(p_grades), 0) = 0 or p.grade = any(p_grades))
  ), it as (
    select pl.id as plan_id, i.track_code, i.topic_id, i.periods * greatest(pl.cls, case when coalesce(cardinality(p_classes), 0) > 0 then 0 else 1 end) as total,
           i.periods * greatest(pl.cls, case when coalesce(cardinality(p_classes), 0) > 0 then 0 else 1 end)
             * least(1.0, greatest(0.0, (pl.wk - i.week_from + 1)::numeric / (i.week_to - i.week_from + 1))) as planned
      from pl cross join lateral public.ppct_org_live_items(pl.id) i
  ), tk as (
    select distinct on (plan_id, topic_id) plan_id, topic_id, track_code from it
  ), tt as (
    select tk.track_code, sum(t.periods) as n
      from ppct_org_taught t join tk on tk.plan_id = t.plan_id and tk.topic_id = t.topic_id
     where (coalesce(cardinality(p_classes), 0) = 0 or t.class_id = any(p_classes))
       and t.class_id in (select public.ppct_org_classes(t.plan_id))
     group by 1
  )
  select it.track_code, sum(it.total)::int, round(sum(it.planned))::int, coalesce(max(tt.n), 0)::int
    from it left join tt on tt.track_code = it.track_code
   group by it.track_code
   order by it.track_code
$$;
revoke all on function public.ph1_progress_tracks(text, int[], uuid[]) from public, anon;
grant execute on function public.ph1_progress_tracks(text, int[], uuid[]) to authenticated;

-- ===== 3. Gán gói =====
create or replace function public.school_packages_keep_live() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; t int;
begin
  if pg_trigger_depth() > 1 or auth.uid() is null then return old; end if;   -- xoá trường, tác vụ hệ thống: không chặn
  select count(*) into n from ppct_org_plans p where p.org_id = old.org_id and p.package_id = old.package_id and p.grade = any(old.grades)
     and p.live_version is not null and p.school_year between old.school_year and coalesce(old.to_year, old.school_year);
  if n > 0 then
    select count(*) into t from ppct_org_taught x join ppct_org_plans p on p.id = x.plan_id
     where p.org_id = old.org_id and p.package_id = old.package_id and p.grade = any(old.grades) and p.school_year between old.school_year and coalesce(old.to_year, old.school_year);
    raise exception 'Không bỏ gán được: gói đang có % khối đã ban hành phân phối%. Dùng nút Ngừng hoặc Nâng cấp.', n,
      case when t > 0 then ', ' || t || ' lượt đã dạy' else '' end using errcode = '22023';
  end if;
  return old;
end $$;
revoke all on function public.school_packages_keep_live() from public, anon, authenticated;
drop trigger if exists school_packages_keep_live on school_packages;
create trigger school_packages_keep_live before delete on school_packages for each row execute function public.school_packages_keep_live();

-- Báo ban giám hiệu khi được gán gói mới hoặc nâng cấp. Phần khối giữ gói cũ khi nâng cấp một phần (cùng gói với bản trước) thì không báo
create or replace function public.school_packages_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare prev uuid; nm text; ks text; m record;
begin
  if new.prev_id is not null then
    select package_id into prev from school_packages where id = new.prev_id;
    if prev = new.package_id then return new; end if;
  end if;
  select name into nm from program_packages where id = new.package_id;
  ks := 'Khối ' || array_to_string(new.grades, ', ');
  for m in select distinct x.user_id from memberships x join roles r on r.id = x.role_id
            where x.org_id = new.org_id and r.key in ('principal', 'vice_principal') loop
    perform public.notify_user(m.user_id, new.org_id, 'status',
      case when prev is null then 'KDI đã gán ' || coalesce(nm, 'gói STEM') else 'KDI đã nâng cấp lên ' || coalesce(nm, 'gói mới') end,
      ks || case when new.starts_on is not null then ' · từ ' || to_char(new.starts_on, 'DD/MM/YYYY') else '' end
        || case when prev is null then '. Tạo phân phối chương trình cho các khối.' else '. Tạo phân phối theo gói mới; giáo viên dạy theo bản cũ tới khi bản mới được ban hành.' end,
      'Phân phối chương trình', 'school', new.id);
  end loop;
  return new;
end $$;
revoke all on function public.school_packages_notify() from public, anon, authenticated;
drop trigger if exists school_packages_notify on school_packages;
create trigger school_packages_notify after insert on school_packages for each row execute function public.school_packages_notify();

-- ===== 4. Ghi nhận "Đã dạy" =====
-- 224 đã chặn giáo viên không được phân công (ppct_org_can_teach); thêm: người duyệt của trường ghi được mọi lớp,
-- chỉ ghi vào bản đang dùng, và chủ đề đã tới tuần bắt đầu
create or replace function public.ppct_org_mark_ok(p_plan uuid, p_class uuid, p_slot int, p_topic uuid, p_insert boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select (public.ppct_org_can_teach(p_plan, p_class, p_topic)
      or (public.ppct_org_can_mark(p_plan) and public.ppct_org_can_approve((select org_id from ppct_org_plans where id = p_plan))))
    and (not p_insert or (public.ppct_org_current(p_plan) and exists (
      select 1 from ppct_org_plans p, public.ppct_org_live_items(p.id) i
       where p.id = p_plan and i.slot = p_slot and i.topic_id = p_topic
         and (i.week_from <= public.ph1_week_of(p.org_id, p.school_year, current_date)
              or not exists (select 1 from public.curriculum_calendar(p.org_id, p.school_year))))))   -- chưa có lịch năm học thì không chặn
$$;
revoke all on function public.ppct_org_mark_ok(uuid, uuid, int, uuid, boolean) from public, anon;
grant execute on function public.ppct_org_mark_ok(uuid, uuid, int, uuid, boolean) to authenticated;

drop policy if exists ppct_org_taught_insert on ppct_org_taught;
create policy ppct_org_taught_insert on ppct_org_taught for insert to authenticated
  with check (class_id in (select public.ppct_org_classes(plan_id)) and public.ppct_org_mark_ok(plan_id, class_id, slot, topic_id, true));
drop policy if exists ppct_org_taught_delete on ppct_org_taught;
create policy ppct_org_taught_delete on ppct_org_taught for delete to authenticated
  using (public.ppct_org_mark_ok(plan_id, class_id, slot, topic_id, false));

-- ===== 5. Phân phối: rút lại, chống ghi đè, người nhận thông báo =====
alter table ppct_org_plan_log drop constraint if exists ppct_org_plan_log_action_check;
alter table ppct_org_plan_log add constraint ppct_org_plan_log_action_check
  check (action in ('create', 'submit', 'approve', 'reject', 'reopen', 'approve_step', 'publish', 'withdraw'));

create or replace function public.ppct_org_withdraw(p_plan uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null or p.status <> 'pending' then raise exception 'Bản không còn chờ duyệt' using errcode = '22023'; end if;
  if not public.ppct_org_can(p.org_id) or p.submitted_by is distinct from auth.uid() then raise exception 'Chỉ người gửi duyệt rút lại được' using errcode = '42501'; end if;
  update ppct_org_plans set status = 'draft', review_route = null, review_step = null where id = p_plan;
  perform public.ppct_org_log(p_plan, 'withdraw', '');
end $$;
revoke all on function public.ppct_org_withdraw(uuid) from public, anon;
grant execute on function public.ppct_org_withdraw(uuid) to authenticated;

-- p_seen: updated_at của bản lúc mở ra sửa; khác với hiện tại thì có người vừa lưu trước
drop function if exists public.ppct_org_save(uuid, jsonb, jsonb);
create or replace function public.ppct_org_save(p_plan uuid, p_meta jsonb, p_items jsonb, p_seen timestamptz default null) returns text
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans;
begin
  select * into p from ppct_org_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_org_can(p.org_id) then raise exception 'Bạn không soạn được phân phối của trường này' using errcode = '42501'; end if;
  if p.status = 'pending' then raise exception 'Bản đang chờ duyệt, chưa sửa được' using errcode = '22023'; end if;
  if p_seen is not null and p.updated_at is distinct from p_seen then
    raise exception 'Chưa lưu: % vừa sửa bản này. Bấm Huỷ để tải bản mới nhất rồi sửa lại.',
      coalesce((select nullif(btrim(full_name), '') from profiles where id = p.updated_by), 'người khác') using errcode = '22023';
  end if;
  perform public.ppct_org_write(p_plan, p_meta, p_items);
  if p.status = 'approved' then
    update ppct_org_plans set status = 'draft', version = coalesce(live_version, version) + 1 where id = p_plan;
    perform public.ppct_org_log(p_plan, 'reopen', 'Tạo phiên bản ' || (coalesce(p.live_version, p.version) + 1) || ' từ bản đã ban hành');
    return 'draft';
  end if;
  return p.status;
end $$;
revoke all on function public.ppct_org_save(uuid, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.ppct_org_save(uuid, jsonb, jsonb, timestamptz) to authenticated;

-- Giáo viên nhận thông báo: được phân công (hoặc có lịch STEM) ở lớp áp dụng của khối; khối chưa phân công ai thì theo ô Khối phụ trách như trước
create or replace function public.ppct_org_teacher_ids(p_org uuid, p_grade int, p_classes uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  with cls as (select c.id from classes c where c.org_id = p_org and c.grade = p_grade and (p_classes is null or c.id = any(p_classes))),
  tc as (select t.id, t.profile_id, t.grade from teachers t where t.org_id = p_org and t.profile_id is not null and coalesce(t.status, 'active') = 'active'),
  asg as (select a.teacher_id from teaching_assignments a where a.class_id in (select id from cls)
          union select e.teacher_id from timetable_entries e where e.kind = 'stem' and e.class_id in (select id from cls))
  select distinct tc.profile_id from tc where tc.id in (select teacher_id from asg)
  union
  select distinct tc.profile_id from tc where not exists (select 1 from asg where teacher_id is not null) and (tc.grade is null or tc.grade = p_grade)
$$;
revoke all on function public.ppct_org_teacher_ids(uuid, int, uuid[]) from public, anon, authenticated;
drop function if exists public.ppct_org_teachers(uuid, int);
create or replace function public.ppct_org_teachers(p_org uuid, p_grade int, p_classes uuid[] default null) returns int
language sql stable security definer set search_path = public as $$
  select case when public.ppct_org_can(p_org) then (select count(*)::int from public.ppct_org_teacher_ids(p_org, p_grade, p_classes)) else 0 end
$$;
revoke all on function public.ppct_org_teachers(uuid, int, uuid[]) from public, anon;
grant execute on function public.ppct_org_teachers(uuid, int, uuid[]) to authenticated;

create or replace function public.ppct_org_publish(p_plan uuid, p_action text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare p ppct_org_plans; t uuid; s jsonb;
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
  for t in select public.ppct_org_teacher_ids(p.org_id, p.grade, p.class_ids) loop
    perform public.notify_user(t, p.org_id, 'status', 'Phân phối chương trình khối ' || p.grade || ' đã ban hành'
      || case when p.version > 1 then ' (phiên bản ' || p.version || ')' else '' end,
      p.name || ' · năm học ' || p.school_year, 'Phân phối chương trình', 'teacher', p.id);
  end loop;
end $$;

-- ===== 6. Ngừng dùng chủ đề =====
create or replace function public.topic_used_orgs_do(p_topic uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct p.org_id from ppct_org_plans p
   where p.school_year >= public.school_year_of(current_date) and p.live_version is not null
     and exists (select 1 from public.ppct_org_live_items(p.id) i where i.topic_id = p_topic) and public.ppct_org_current(p.id)
$$;
create or replace function public.topic_used_orgs(p_topic uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when public.is_platform_admin() then (select count(*)::int from public.topic_used_orgs_do(p_topic)) end
$$;
revoke all on function public.topic_used_orgs_do(uuid) from public, anon, authenticated;
revoke all on function public.topic_used_orgs(uuid) from public, anon;
grant execute on function public.topic_used_orgs(uuid) to authenticated;

create or replace function public.program_topics_stop_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if auth.uid() is null or not (old.active and not new.active) or new.live_version is null then return new; end if;
  for m in select distinct x.user_id, x.org_id from memberships x join roles r on r.id = x.role_id
            where r.key in ('principal', 'vice_principal') and x.org_id in (select public.topic_used_orgs_do(new.id)) loop
    perform public.notify_user(m.user_id, m.org_id, 'status', 'KDI ngừng dùng chủ đề "' || new.title || '"',
      'Khối ' || new.grade || ' · đang có trong phân phối của trường. Mở Phân phối chương trình để thay chủ đề khác.', 'Phân phối chương trình', 'school', new.id);
  end loop;
  return new;
end $$;
revoke all on function public.program_topics_stop_notify() from public, anon, authenticated;
drop trigger if exists program_topics_stop_notify on program_topics;
create trigger program_topics_stop_notify after update of active on program_topics for each row execute function public.program_topics_stop_notify();

-- ===== 7. Chủ đề ngừng dùng: trường, giáo viên, Sở không đọc học liệu (224 đã chặn chủ đề chưa ban hành) =====
create or replace function public.my_topic_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with orgs as materialized (select public.my_org_tree() as id where (select public.is_staff())),
  sps as materialized (
    select sp.* from school_packages sp
     where sp.org_id in (select id from orgs) and sp.stop_reason is null and sp.content_id is not null
       and coalesce(sp.to_year, sp.school_year) >= public.school_year_of(current_date)
       and (sp.activated_on is null or sp.activated_on <= current_date) and (sp.ends_on is null or sp.ends_on >= current_date)),
  ids as (
    select tid::uuid as id from sps
      join package_contents c on c.id = sps.content_id
      cross join lateral jsonb_array_elements(c.items) i
      cross join lateral jsonb_array_elements_text(i->'topics') tid
     where (i->>'grade')::int = any(sps.grades)
       and (sps.full_package or not exists (select 1 from school_package_skips s where s.school_package_id = sps.id
              and ((s.track_code = i->>'track_code' and s.grade = (i->>'grade')::int and s.slot = (i->>'slot')::int) or s.topic_id = tid::uuid)))
    union
    -- Phân phối đã ban hành (trường vừa đổi gói mà phân phối chưa sửa vẫn dạy được)
    select (i->>'topic_id')::uuid from ppct_org_plans pl
      join ppct_org_versions v on v.plan_id = pl.id and v.version = pl.live_version
      cross join lateral jsonb_array_elements(v.items) i
     where pl.org_id in (select id from orgs) and pl.school_year >= public.school_year_of(current_date) and i ? 'topic_id')
  select ids.id from ids join program_topics t on t.id = ids.id where t.released and t.active
$$;

-- ===== 8. Học sinh đọc Phiếu học tập, Bài giảng của lớp mình (chốt 16/12/2026) =====
-- 224 chặn học sinh đọc mọi học liệu chủ đề. Nay mở lại đúng hai phần dành cho học sinh, của chủ đề có trong phân phối đang dùng của lớp.
-- Kế hoạch giảng dạy, bài kiểm tra, vật tư, kho học liệu và các phiên bản cũ vẫn chỉ nhân sự đọc; phụ huynh không đọc.
create or replace function public.my_student_topic_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct t.id from classes c
    join ppct_org_plans p on p.org_id = c.org_id and p.grade = c.grade and p.school_year = public.school_year_of(current_date) and p.live_version is not null
    cross join lateral public.ppct_org_live_items(p.id) i
    join program_topics t on t.id = i.topic_id and t.released and t.active
   where public.is_student() and c.id = public.my_class_id() and c.id in (select public.ppct_org_classes(p.id)) and public.ppct_org_current(p.id)
$$;
revoke all on function public.my_student_topic_ids() from public, anon;
grant execute on function public.my_student_topic_ids() to authenticated;

drop policy if exists program_topic_items_student_read on program_topic_items;
create policy program_topic_items_student_read on program_topic_items for select to authenticated
  using (kind in ('lecture', 'worksheet') and topic_id in (select public.my_student_topic_ids()));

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
    or (public.is_staff() and exists (select 1 from program_topics t where p_name = any(t.product_images) and public.topic_content_allowed(t.id)))
    -- 225: học sinh mở tệp phiếu học tập, bài giảng của chủ đề lớp mình học
    or (public.is_student() and exists (select 1 from program_topic_items x where x.file_path = p_name and x.kind in ('lecture', 'worksheet')
                and x.topic_id in (select public.my_student_topic_ids()))), false)
$function$;

notify pgrst, 'reload schema';
