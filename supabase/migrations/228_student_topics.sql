-- 228: Học liệu tới học sinh (chốt 16/12/2026, sau 227)
-- • Học sinh xem Phiếu học tập, Bài giảng từ tuần bắt đầu của chủ đề (225 cho đọc mọi chủ đề đã ban hành trong phân phối, kể cả tuần chưa tới).
-- • my_student_topics: chủ đề trong phân phối đang dùng của lớp, kèm tuần, ngày mở, giáo viên, đã dạy, số bài giảng / phiếu.
-- Không thêm bảng, không sửa dữ liệu. Cần chạy sau 227.

create or replace function public.my_student_topic_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct t.id from classes c
    join ppct_org_plans p on p.org_id = c.org_id and p.grade = c.grade and p.school_year = public.school_year_of(current_date) and p.live_version is not null
    cross join lateral (select public.ph1_week_of(p.org_id, p.school_year, current_date) as n offset 0) w
    cross join lateral public.ppct_org_live_items(p.id) i
    join program_topics t on t.id = i.topic_id and t.released and t.active
   where public.is_student() and c.id = public.my_class_id() and c.id in (select public.ppct_org_classes(p.id)) and public.ppct_org_current(p.id)
     and i.week_from <= w.n
$$;
revoke all on function public.my_student_topic_ids() from public, anon;
grant execute on function public.my_student_topic_ids() to authenticated;

-- Học sinh: chỉ của chính mình (p_student bị bỏ qua). Quản trị KDI, quản trị trường xem thử cổng Học sinh: truyền học sinh đang xem
create or replace function public.my_student_topics(p_student uuid default null)
returns table (topic_id uuid, title text, track_code text, week_from int, week_to int, week_now int, opens_on date, is_open boolean, taught boolean,
               teachers text, lectures int, worksheets int)
language sql stable security definer set search_path = public as $$
  with me as (
    select s.class_id, s.org_id from students s
     where s.id = case when public.is_student() then public.my_student_id() else p_student end
       and (public.is_student() or public.is_platform_admin() or (public.is_admin() and s.org_id in (select public.my_org_tree())))
  ), pl as materialized (
    select p.id, p.org_id, p.school_year, c.id as class_id, public.ph1_week_of(p.org_id, p.school_year, current_date) as n
      from me join classes c on c.id = me.class_id
      join ppct_org_plans p on p.org_id = c.org_id and p.grade = c.grade and p.school_year = public.school_year_of(current_date) and p.live_version is not null
     where c.id in (select public.ppct_org_classes(p.id)) and public.ppct_org_current(p.id)
  ), cal as materialized (
    select pl.id, k.cal, k.starts_on from pl cross join lateral public.curriculum_calendar(pl.org_id, pl.school_year) k
  ), it as (
    select pl.id as plan_id, pl.class_id, pl.n, i.topic_id, i.track_code, i.week_from, i.week_to, i.slot, t.title, (t.released and t.active) as pub
      from pl cross join lateral public.ppct_org_live_items(pl.id) i join program_topics t on t.id = i.topic_id)
  select it.topic_id, it.title, it.track_code, it.week_from, it.week_to, it.n, cal.starts_on, it.week_from <= it.n,
         exists (select 1 from ppct_org_taught x where x.plan_id = it.plan_id and x.class_id = it.class_id and x.slot = it.slot and x.topic_id = it.topic_id),
         (select string_agg(distinct te.full_name, ', ') from teaching_assignments a join teachers te on te.id = a.teacher_id
           where a.class_id = it.class_id and a.subject = it.track_code and coalesce(te.status, 'active') = 'active'),
         case when it.pub then (select count(*) from program_topic_items m where m.topic_id = it.topic_id and m.kind = 'lecture') else 0 end::int,
         case when it.pub then (select count(*) from program_topic_items m where m.topic_id = it.topic_id and m.kind = 'worksheet') else 0 end::int
    from it left join cal on cal.id = it.plan_id and cal.cal = it.week_from
   order by it.week_from, it.week_to, it.track_code, it.title
$$;
revoke all on function public.my_student_topics(uuid) from public, anon;
grant execute on function public.my_student_topics(uuid) to authenticated;

notify pgrst, 'reload schema';
