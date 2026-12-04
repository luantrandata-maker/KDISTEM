-- 183: Tổng quan phân hệ 1 (Chương trình & học liệu) và ghi nhận "Đã dạy" theo phân phối của trường (176).
-- • ppct_org_taught: giáo viên / BGH bấm "Đã dạy" một chủ đề cho một lớp, theo bản phân phối đã ban hành (ppct_org_plans).
--   Trước đây "Đã dạy" (ppct_taught, 172) gắn với bản phân phối kiểu cũ đi từ bản chuẩn KDI (ppct_school_plans, đã ẩn),
--   nên phân phối trường tự soạn chưa có số liệu tiến độ dạy. Ghi nhận gắn với chủ đề, không gắn với tuần: dời tuần vẫn giữ.
-- • Nội dung đang dùng của bản = phiên bản đã ban hành gần nhất (ppct_org_versions, live_version, 179): sửa bản đã ban hành
--   thì giáo viên vẫn dạy và ghi nhận theo phiên bản đang dùng.
-- • ph1_progress(năm học): tiến độ dạy từng bản phân phối đã ban hành (tổng tiết cả năm, tiết theo kế hoạch tới tuần hiện tại,
--   tiết đã dạy), số lớp của khối. ph1_progress_weeks(năm học): cộng dồn theo tuần cho biểu đồ.
--   KDI thấy mọi trường; người khác thấy trường thuộc mình (my_org_tree) để Sở / trường dùng lại sau.
-- Cần chạy sau 182.

create table if not exists ppct_org_taught (
  plan_id uuid not null references ppct_org_plans(id) on delete cascade,
  class_id uuid not null references classes(id) on delete cascade,
  slot int not null,
  topic_id uuid not null references program_topics(id) on delete cascade,
  periods int not null default 0 check (periods between 0 and 200),
  taught_by uuid references profiles(id) on delete set null default auth.uid(),
  taught_at timestamptz not null default now(),
  primary key (plan_id, class_id, slot, topic_id)
);
create index if not exists ppct_org_taught_class on ppct_org_taught (class_id);
comment on table ppct_org_taught is 'Giáo viên ghi nhận đã dạy chủ đề cho lớp, theo phân phối của trường đã ban hành (183)';

-- Ai ghi nhận được: KDI, hoặc nhân sự của trường (giáo viên, BGH) khi bản phân phối đã ban hành ít nhất một lần
create or replace function public.ppct_org_can_mark(p_plan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or exists (select 1 from ppct_org_plans p
    where p.id = p_plan and p.live_version is not null and public.is_staff() and p.org_id in (select public.my_org_tree()))
$$;
revoke all on function public.ppct_org_can_mark(uuid) from public, anon;
grant execute on function public.ppct_org_can_mark(uuid) to authenticated;

alter table ppct_org_taught enable row level security;
drop policy if exists ppct_org_taught_read on ppct_org_taught;
create policy ppct_org_taught_read on ppct_org_taught for select to authenticated
  using (public.is_platform_admin() or exists (select 1 from ppct_org_plans p where p.id = plan_id and p.org_id in (select public.my_org_tree())));
drop policy if exists ppct_org_taught_insert on ppct_org_taught;
create policy ppct_org_taught_insert on ppct_org_taught for insert to authenticated
  with check (public.ppct_org_can_mark(plan_id)
    and exists (select 1 from classes c join ppct_org_plans p on p.id = plan_id where c.id = class_id and c.org_id = p.org_id and c.grade = p.grade));
drop policy if exists ppct_org_taught_delete on ppct_org_taught;
create policy ppct_org_taught_delete on ppct_org_taught for delete to authenticated
  using (public.ppct_org_can_mark(plan_id));
grant select, insert, delete on ppct_org_taught to authenticated;

-- Tuần học hiện tại của trường theo lịch năm học (trường chưa có lịch riêng thì lịch chung KDI): số tuần đã bắt đầu
create or replace function public.ph1_week_of(p_org uuid, p_year text, p_day date) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.curriculum_calendar(p_org, p_year) c where c.starts_on <= p_day
$$;
revoke all on function public.ph1_week_of(uuid, text, date) from public, anon, authenticated;

-- Chủ đề của phiên bản đang dùng (đã ban hành gần nhất)
create or replace function public.ppct_org_live_items(p_plan uuid)
returns table (seq int, track_code text, slot int, topic_id uuid, periods int, week_from int, week_to int)
language sql stable security definer set search_path = public as $$
  select x.seq, x.track_code, x.slot, x.topic_id, x.periods, x.week_from, x.week_to
    from ppct_org_plans p join ppct_org_versions v on v.plan_id = p.id and v.version = p.live_version,
         jsonb_to_recordset(v.items) as x(seq int, track_code text, slot int, topic_id uuid, periods int, week_from int, week_to int)
   where p.id = p_plan
$$;
revoke all on function public.ppct_org_live_items(uuid) from public, anon, authenticated;

-- Tiến độ dạy từng bản phân phối đã ban hành
create or replace function public.ph1_progress(p_year text)
returns table (plan_id uuid, org_id uuid, package_id uuid, grade int, classes int, week_now int, total int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id, p.package_id, p.grade,
           greatest(1, (select count(*) from classes c left join academic_years y on y.id = c.year_id
                        where c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p_year)))::int as cls,
           public.ph1_week_of(p.org_id, p_year, current_date) as wk
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
  )
  select pl.id, pl.org_id, pl.package_id, pl.grade, pl.cls, pl.wk,
         coalesce((select sum(i.periods) from public.ppct_org_live_items(pl.id) i), 0)::int * pl.cls,
         round(coalesce((select sum(i.periods * least(1.0, greatest(0.0, (pl.wk - i.week_from + 1)::numeric / (i.week_to - i.week_from + 1))))
                           from public.ppct_org_live_items(pl.id) i), 0) * pl.cls)::int,
         coalesce((select sum(t.periods) from ppct_org_taught t where t.plan_id = pl.id), 0)::int
    from pl
$$;
revoke all on function public.ph1_progress(text) from public, anon;
grant execute on function public.ph1_progress(text) to authenticated;

-- Cộng theo tuần (tuần học của từng trường): tiết theo kế hoạch xong trong tuần, tiết đã dạy ghi nhận trong tuần
create or replace function public.ph1_progress_weeks(p_year text)
returns table (week int, planned int, taught int)
language sql stable security definer set search_path = public as $$
  with pl as (
    select p.id, p.org_id,
           greatest(1, (select count(*) from classes c left join academic_years y on y.id = c.year_id
                        where c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p_year)))::int as cls
      from ppct_org_plans p
     where p.school_year = p_year and p.live_version is not null
       and (public.is_platform_admin() or p.org_id in (select public.my_org_tree()))
  ),
  pw as (   -- tiết của chủ đề chia đều cho các tuần của chủ đề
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
revoke all on function public.ph1_progress_weeks(text) from public, anon;
grant execute on function public.ph1_progress_weeks(text) to authenticated;
