-- 185: Tổng quan phân hệ 1 lọc theo trường (chốt 04/12): biểu đồ tiến độ dạy theo tuần chỉ tính các trường được chọn.
-- ph1_progress_weeks(năm học, các trường): p_orgs trống = mọi trường trong phạm vi người xem (như 183).
-- Cần chạy sau 184.

drop function if exists public.ph1_progress_weeks(text);
create or replace function public.ph1_progress_weeks(p_year text, p_orgs uuid[] default null)
returns table (week int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id,
           greatest(1, (select count(*) from classes c left join academic_years y on y.id = c.year_id
                        where c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p_year)))::int as cls
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
       and (p_orgs is null or cardinality(p_orgs) = 0 or p.org_id = any(p_orgs))
  ),
  pw as (
    select w as week, sum(i.periods::numeric / (i.week_to - i.week_from + 1) * pl.cls) as n
      from pl cross join lateral public.ppct_org_live_items(pl.id) i, generate_series(i.week_from, i.week_to) w
     group by w
  ),
  tw as (
    select public.ph1_week_of(pl.org_id, p_year, t.taught_at::date) as week, sum(t.periods) as n
      from pl join ppct_org_taught t on t.plan_id = pl.id
     group by 1
  )
  select w.week, round(coalesce(pw.n, 0))::int, coalesce(tw.n, 0)::int
    from (select week from pw union select week from tw) w
    left join pw on pw.week = w.week left join tw on tw.week = w.week
   where w.week >= 1
   order by w.week
$$;
revoke all on function public.ph1_progress_weeks(text, uuid[]) from public, anon;
grant execute on function public.ph1_progress_weeks(text, uuid[]) to authenticated;

notify pgrst, 'reload schema';
