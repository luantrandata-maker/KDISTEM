-- 215: Phân phối theo trường · Lớp áp dụng (chốt 14/12, phương án A).
-- Có trường không dạy STEM cho cả khối: mỗi bản phân phối khối chọn "Tất cả lớp" hoặc một số lớp của khối.
-- • ppct_org_plans.class_ids: null = tất cả lớp của khối trong năm học (lớp thêm sau tự vào); mảng = chỉ các lớp đó.
-- • Lớp áp dụng là một phần nội dung bản: lưu trong ảnh chụp phiên bản (meta.classes). Đổi lớp ở bản đã ban hành
--   thì thành phiên bản mới, phải duyệt lại; giáo viên vẫn theo lớp của phiên bản đang dùng tới khi được duyệt.
-- • ppct_org_classes(bản): lớp của phiên bản đang dùng. Tiến độ dạy (ph1_progress*), ghi nhận "Đã dạy" chỉ tính các lớp này.
-- • Bản cũ (không có meta.classes) = Tất cả lớp, không đổi số liệu.
-- Cần chạy sau 214.

alter table ppct_org_plans add column if not exists class_ids uuid[];
comment on column ppct_org_plans.class_ids is 'Lớp áp dụng của bản đang soạn; null = tất cả lớp của khối (215)';

-- ===== Ghi: như 178, thêm lớp áp dụng (meta.classes: null / thiếu = tất cả, mảng id lớp = chỉ các lớp đó) =====
create or replace function public.ppct_org_write(p_plan uuid, p_meta jsonb, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_weeks int; v_cls uuid[]; p ppct_org_plans;
begin
  if p_meta is not null then
    select * into p from ppct_org_plans where id = p_plan;
    if jsonb_typeof(p_meta->'classes') = 'array' then
      select coalesce(array_agg(c.id order by c.name), '{}') into v_cls
        from classes c left join academic_years y on y.id = c.year_id
       where c.id in (select x::uuid from jsonb_array_elements_text(p_meta->'classes') x)
         and c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p.school_year);
      if cardinality(v_cls) = 0 then raise exception 'Chọn ít nhất một lớp áp dụng' using errcode = '23514'; end if;
    end if;
    update ppct_org_plans set
      name = coalesce(nullif(btrim(p_meta->>'name'), ''), name),
      weeks_hk1 = coalesce((p_meta->>'weeks_hk1')::int, weeks_hk1),
      weeks_hk2 = coalesce((p_meta->>'weeks_hk2')::int, weeks_hk2),
      periods_per_week = coalesce((p_meta->>'periods_per_week')::int, periods_per_week),
      rest_weeks = coalesce(p_meta->'rest_weeks', rest_weeks),
      note = coalesce(btrim(p_meta->>'note'), note),
      layout = coalesce(p_meta->'layout', layout),
      class_ids = v_cls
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

-- ===== Ảnh chụp phiên bản: thêm meta.classes =====
create or replace function public.ppct_org_snap(p_plan uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'meta', jsonb_build_object('name', p.name, 'weeks_hk1', p.weeks_hk1, 'weeks_hk2', p.weeks_hk2, 'periods_per_week', p.periods_per_week,
                               'rest_weeks', p.rest_weeks, 'note', p.note, 'layout', p.layout, 'classes', to_jsonb(p.class_ids)),
    'items', coalesce((select jsonb_agg(jsonb_build_object('seq', i.seq, 'track_code', i.track_code, 'slot', i.slot, 'topic_id', i.topic_id,
                         'periods', i.periods, 'week_from', i.week_from, 'week_to', i.week_to) order by i.seq)
                       from ppct_org_plan_items i where i.plan_id = p.id), '[]'::jsonb))
  from ppct_org_plans p where p.id = p_plan
$$;
revoke all on function public.ppct_org_snap(uuid) from public, anon, authenticated;

-- ===== Lớp áp dụng của phiên bản đang dùng (chưa ban hành thì của bản đang soạn) =====
create or replace function public.ppct_org_classes(p_plan uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id
    from ppct_org_plans p
    left join ppct_org_versions v on v.plan_id = p.id and v.version = p.live_version
    cross join lateral (select case when p.live_version is null then to_jsonb(p.class_ids) else v.meta->'classes' end as sel) s
    join classes c on c.org_id = p.org_id and c.grade = p.grade
    left join academic_years y on y.id = c.year_id
   where p.id = p_plan and (c.year_id is null or y.name = p.school_year)
     and (jsonb_typeof(s.sel) is distinct from 'array' or s.sel ? c.id::text)
$$;
revoke all on function public.ppct_org_classes(uuid) from public, anon;
grant execute on function public.ppct_org_classes(uuid) to authenticated;

-- ===== Ghi nhận "Đã dạy": chỉ lớp áp dụng của phiên bản đang dùng =====
drop policy if exists ppct_org_taught_insert on ppct_org_taught;
create policy ppct_org_taught_insert on ppct_org_taught for insert to authenticated
  with check (public.ppct_org_can_mark(plan_id) and class_id in (select public.ppct_org_classes(plan_id)));

-- ===== Tiến độ: như 183 / 188, số lớp và lớp theo lớp áp dụng =====
create or replace function public.ph1_progress(p_year text)
returns table (plan_id uuid, org_id uuid, package_id uuid, grade int, classes int, week_now int, total int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id, p.package_id, p.grade,
           greatest(1, (select count(*) from public.ppct_org_classes(p.id)))::int as cls,
           public.ph1_week_of(p.org_id, p_year, current_date) as wk
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null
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
     where p.school_year = p_year and p.live_version is not null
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
     where p.school_year = p_year and p.live_version is not null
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
     where p.school_year = p_year and p.live_version is not null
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

notify pgrst, 'reload schema';
