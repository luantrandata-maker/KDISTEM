-- 253 (22/12/2026): Phân hệ 2 · KDI "Xem như" giáo viên thấy đúng Lịch đào tạo, Khoá đào tạo, Bài giảng của giáo viên đó (chốt 22/12).
-- • training_my_courses, my_training_sessions, my_training_lessons nhận thêm p_teacher (tuỳ chọn).
-- • Chỉ quản trị KDI (is_platform_admin) dùng được p_teacher; người khác luôn là giáo viên của tài khoản đăng nhập (my_teacher_id()).
-- • Chỉ để xem: điểm danh, học bài, làm bài vẫn theo tài khoản đăng nhập.
-- Chạy lại nhiều lần được.

create or replace function public.training_view_teacher(p_teacher uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when p_teacher is not null and public.is_platform_admin() then p_teacher else public.my_teacher_id() end
$$;
revoke all on function public.training_view_teacher(uuid) from public, anon;
grant execute on function public.training_view_teacher(uuid) to authenticated;

drop function if exists public.training_my_courses();
create or replace function public.training_my_courses(p_teacher uuid default null)
returns table (plan_id uuid, plan_code text, name text, org_name text, starts_on date, ends_on date, programs text,
               units int, done int, need_product boolean, product_status text)
language sql stable security definer set search_path = public as $$
  select p.id, p.plan_code, p.name, o.name, p.starts_on, p.ends_on,
         (select string_agg(g.title, ' · ' order by i.seq) from training_plan_items i join training_programs g on g.id = i.program_id where i.plan_id = p.id),
         (select count(*) from public.training_plan_units(p.id))::int,
         (select count(*) from public.training_plan_units(p.id) x where public.training_unit_done(p.id, x.unit_id, e.teacher_id))::int,
         exists (select 1 from training_plan_items i join training_programs g on g.id = i.program_id where i.plan_id = p.id and g.need_product),
         (select d.status from training_products d where d.plan_id = p.id and d.teacher_id = e.teacher_id)
    from training_enrollments e
    join training_plans p on p.id = e.plan_id and p.pub_status = 'published'
    left join organizations o on o.id = p.org_id
   where e.teacher_id = public.training_view_teacher(p_teacher)
   order by p.starts_on desc nulls last, p.name
$$;
revoke all on function public.training_my_courses(uuid) from public, anon;
grant execute on function public.training_my_courses(uuid) to authenticated;

drop function if exists public.my_training_sessions();
create or replace function public.my_training_sessions(p_teacher uuid default null)
returns table (id uuid, plan_id uuid, plan_name text, program text, provider text, title text,
               starts_at timestamptz, ends_at timestamptz, mode text, location text, meeting_url text,
               present boolean, org_name text, trainer text, need_code boolean, closed boolean,
               checked_in_at timestamptz, excuse_status text, excuse_reason text, recording_url text,
               checkin_from timestamptz, checkin_to timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.plan_id, p.name, p.program, p.provider, s.title, s.starts_at, s.ends_at, s.mode, s.location, s.meeting_url,
         a.present, o.name, s.trainer, (s.mode = 'offline' and exists (select 1 from training_session_codes k where k.session_id = s.id)), s.closed_at is not null,
         a.checked_in_at, a.excuse_status, a.excuse_reason, s.recording_url,
         s.starts_at - make_interval(mins => s.checkin_before), s.ends_at + make_interval(mins => s.checkin_after)
  from training_attendance a
  join training_sessions s on s.id = a.session_id
  left join training_plans p on p.id = s.plan_id
  left join organizations o on o.id = s.org_id
  where a.teacher_id = public.training_view_teacher(p_teacher)
  order by s.starts_at
$$;
revoke all on function public.my_training_sessions(uuid) from public, anon;
grant execute on function public.my_training_sessions(uuid) to authenticated;

drop function if exists public.my_training_lessons();
create or replace function public.my_training_lessons(p_teacher uuid default null)
returns table (id uuid, title text, grades text, subject text, author text, created_on date,
               blocks int, materials int, videos int, docs int, plan_id uuid, plan_name text, program text)
language sql stable security definer set search_path = public as $$
  with my_plans as (
    select plan_id from training_enrollments where teacher_id = public.training_view_teacher(p_teacher)
    union
    select s.plan_id from training_attendance a join training_sessions s on s.id = a.session_id
      where a.teacher_id = public.training_view_teacher(p_teacher)
  ), hit as (
    select l.*, coalesce(l.plan_id, (select i.plan_id from training_plan_items i
      where i.program_id = l.program_id and i.plan_id in (select plan_id from my_plans) order by i.plan_id limit 1)) as via
    from training_lessons l
    where l.status = 'published'
      and (l.plan_id in (select plan_id from my_plans)
        or l.program_id in (select i.program_id from training_plan_items i where i.plan_id in (select plan_id from my_plans)))
  )
  select h.id, h.title, h.grades, h.subject, h.author, h.created_on::date,
         h.blocks, h.materials, h.videos, h.docs, h.via, p.name, p.program
  from hit h left join training_plans p on p.id = h.via
  order by h.created_on desc
$$;
revoke all on function public.my_training_lessons(uuid) from public, anon;
grant execute on function public.my_training_lessons(uuid) to authenticated;

notify pgrst, 'reload schema';
