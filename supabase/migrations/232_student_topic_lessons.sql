-- 232: Bài giảng tương tác gắn chủ đề (library_items, 191) hiện ở Chủ đề của học sinh (chốt 17/12/2026).
--  • my_topic_lessons: học sinh đọc bài của chủ đề lớp mình, từ tuần bắt đầu (như 228); không đọc thẳng kho học liệu (library_items vẫn chỉ nhân sự).
--  • Câu hỏi trắc nghiệm gửi KHÔNG kèm đáp án, giải thích; bỏ gợi ý cho giáo viên ở từng giai đoạn.
--  • my_student_topics: số bài giảng tính cả bài tương tác, nên chủ đề chỉ có bài tương tác không còn báo "Chưa có học liệu".
-- Không thêm bảng, không sửa dữ liệu. Cần chạy sau 231.

-- Bài đã ban hành và dùng chung tới đơn vị này không (đơn vị, hoặc cấp trên của đơn vị)
create or replace function public.lesson_reaches_org(p_item uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive up as (
    select id, parent_id from organizations where id = p_org
    union select o.id, o.parent_id from organizations o join up on o.id = up.parent_id)
  select exists (select 1 from library_items i where i.id = p_item and i.kind = 'lesson' and i.status = 'published' and (
    i.scope = 'public' or i.owner_org_id = p_org
    or (i.scope = 'children' and i.owner_org_id in (select id from up))
    or (i.scope = 'selected' and exists (select 1 from library_targets t where t.item_id = i.id and t.org_id in (select id from up)))))
$$;
revoke all on function public.lesson_reaches_org(uuid, uuid) from public, anon, authenticated;

-- Nội dung bài cho học sinh: bỏ đáp án trắc nghiệm, giải thích, gợi ý của giáo viên
create or replace function public.lesson_for_student(p jsonb) returns jsonb
language sql immutable set search_path = public as $$
  select case when jsonb_typeof(p->'phases') is distinct from 'array' then null else jsonb_set(p, '{phases}', coalesce((
    select jsonb_agg((ph - 'hint') || jsonb_build_object('blocks', coalesce((
             select jsonb_agg(case when b->>'type' = 'quiz' then b - 'answer' - 'explain' else b end order by bo)
               from jsonb_array_elements(case when jsonb_typeof(ph->'blocks') = 'array' then ph->'blocks' else '[]'::jsonb end) with ordinality y(b, bo)), '[]'::jsonb)) order by po)
      from jsonb_array_elements(p->'phases') with ordinality x(ph, po)), '[]'::jsonb)) end
$$;
revoke all on function public.lesson_for_student(jsonb) from public, anon;
grant execute on function public.lesson_for_student(jsonb) to authenticated;

-- Học sinh: chỉ chủ đề đã mở của lớp mình (p_student bị bỏ qua). Quản trị KDI, quản trị trường xem thử: theo học sinh đang xem, như my_student_topics
create or replace function public.my_topic_lessons(p_topic uuid, p_student uuid default null)
returns table (id uuid, title text, program text, slides jsonb, lesson jsonb)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, i.program,
         coalesce((select jsonb_agg(s - 'answer' order by o) from jsonb_array_elements(case when jsonb_typeof(i.content->'slides') = 'array' then i.content->'slides' else '[]'::jsonb end) with ordinality x(s, o)), '[]'::jsonb),
         public.lesson_for_student(i.content->'lesson')
    from students s join library_items i on i.topic_id = p_topic and i.kind = 'lesson' and public.lesson_reaches_org(i.id, s.org_id)
   where s.id = case when public.is_student() then public.my_student_id() else p_student end
     and case when public.is_student() then p_topic in (select public.my_student_topic_ids())
              else (public.is_platform_admin() or (public.is_admin() and s.org_id in (select public.my_org_tree())))
                   and exists (select 1 from public.my_student_topics(p_student) t where t.topic_id = p_topic and t.is_open)
                   and exists (select 1 from program_topics t where t.id = p_topic and t.released and t.active) end
   order by i.title
$$;
revoke all on function public.my_topic_lessons(uuid, uuid) from public, anon;
grant execute on function public.my_topic_lessons(uuid, uuid) to authenticated;

-- 228, chỉ đổi cột lectures: cộng bài giảng tương tác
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
    select pl.id as plan_id, pl.org_id, pl.class_id, pl.n, i.topic_id, i.track_code, i.week_from, i.week_to, i.slot, t.title, (t.released and t.active) as pub
      from pl cross join lateral public.ppct_org_live_items(pl.id) i join program_topics t on t.id = i.topic_id)
  select it.topic_id, it.title, it.track_code, it.week_from, it.week_to, it.n, cal.starts_on, it.week_from <= it.n,
         exists (select 1 from ppct_org_taught x where x.plan_id = it.plan_id and x.class_id = it.class_id and x.slot = it.slot and x.topic_id = it.topic_id),
         (select string_agg(distinct te.full_name, ', ') from teaching_assignments a join teachers te on te.id = a.teacher_id
           where a.class_id = it.class_id and a.subject = it.track_code and coalesce(te.status, 'active') = 'active'),
         case when it.pub then (select count(*) from program_topic_items m where m.topic_id = it.topic_id and m.kind = 'lecture')
                             + (select count(*) from library_items l where l.topic_id = it.topic_id and l.kind = 'lesson' and public.lesson_reaches_org(l.id, it.org_id)) else 0 end::int,
         case when it.pub then (select count(*) from program_topic_items m where m.topic_id = it.topic_id and m.kind = 'worksheet') else 0 end::int
    from it left join cal on cal.id = it.plan_id and cal.cal = it.week_from
   order by it.week_from, it.week_to, it.track_code, it.title
$$;
revoke all on function public.my_student_topics(uuid) from public, anon;
grant execute on function public.my_student_topics(uuid) to authenticated;

notify pgrst, 'reload schema';
