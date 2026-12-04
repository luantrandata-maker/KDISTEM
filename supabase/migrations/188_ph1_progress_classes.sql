-- 188: Tổng quan chương trình của trường — tiến độ dạy theo từng lớp
--   Mỗi lớp của khối có phân phối đã ban hành: tổng tiết, tiết theo kế hoạch tới tuần hiện tại, tiết đã ghi nhận,
--   lần ghi nhận gần nhất và người ghi. Quyền như ph1_progress: KDI mọi trường; người khác trường thuộc mình (my_org_tree).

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
    join classes c on c.org_id = pl.org_id and c.grade = pl.grade
    left join academic_years y on y.id = c.year_id
    left join lateral (select t.taught_at, t.taught_by from ppct_org_taught t where t.plan_id = pl.id and t.class_id = c.id
                        order by t.taught_at desc limit 1) l on true
    left join profiles pr on pr.id = l.taught_by
   where c.year_id is null or y.name = p_year
   order by pl.grade, c.name
$$;
revoke all on function public.ph1_progress_classes(text) from public, anon;
grant execute on function public.ph1_progress_classes(text) to authenticated;

-- Biểu đồ theo tuần lọc thêm theo khối / lớp (tổng quan trường bấm khối, lớp để lọc cả màn, chốt 04/12).
-- Trống = như 185. Có lớp: kế hoạch chỉ tính các lớp đó, đã dạy chỉ cộng ghi nhận của các lớp đó.
drop function if exists public.ph1_progress_weeks(text, uuid[]);
create or replace function public.ph1_progress_weeks(p_year text, p_orgs uuid[] default null, p_grades int[] default null, p_classes uuid[] default null)
returns table (week int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id,
           greatest(case when coalesce(cardinality(p_classes), 0) > 0 then 0 else 1 end,
             (select count(*) from classes c left join academic_years y on y.id = c.year_id
               where c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p_year)
                 and (coalesce(cardinality(p_classes), 0) = 0 or c.id = any(p_classes))))::int as cls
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
     where coalesce(cardinality(p_classes), 0) = 0 or t.class_id = any(p_classes)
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

-- Tiết dạy theo loại chương trình (CT1–CT4…): tổng tiết, kế hoạch tới tuần này, đã ghi nhận; lọc khối / lớp như biểu đồ tuần.
create or replace function public.ph1_progress_tracks(p_year text, p_grades int[] default null, p_classes uuid[] default null)
returns table (track_code text, total int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id, public.ph1_week_of(p.org_id, p_year, current_date) as wk,
           (select count(*) from classes c left join academic_years y on y.id = c.year_id
             where c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p_year)
               and (coalesce(cardinality(p_classes), 0) = 0 or c.id = any(p_classes)))::int as cls
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
       and (coalesce(cardinality(p_grades), 0) = 0 or p.grade = any(p_grades))
  ), it as (
    select pl.id as plan_id, i.track_code, i.topic_id, i.periods * greatest(pl.cls, case when coalesce(cardinality(p_classes), 0) > 0 then 0 else 1 end) as total,
           i.periods * greatest(pl.cls, case when coalesce(cardinality(p_classes), 0) > 0 then 0 else 1 end)
             * least(1.0, greatest(0.0, (pl.wk - i.week_from + 1)::numeric / (i.week_to - i.week_from + 1))) as planned
      from pl cross join lateral public.ppct_org_live_items(pl.id) i
  ), tk as (   -- chủ đề → loại chương trình theo bản đang dùng
    select distinct on (plan_id, topic_id) plan_id, topic_id, track_code from it
  ), tt as (
    select tk.track_code, sum(t.periods) as n
      from ppct_org_taught t join tk on tk.plan_id = t.plan_id and tk.topic_id = t.topic_id
     where coalesce(cardinality(p_classes), 0) = 0 or t.class_id = any(p_classes)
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
