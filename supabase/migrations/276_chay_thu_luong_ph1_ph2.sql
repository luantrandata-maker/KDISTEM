-- 276 (28/12): sửa các lỗi tìm được khi chạy thử luồng PH1, PH2 (supabase/tests/flow_test.sql).
-- (1) Giao Bài kiểm tra của chủ đề có "đề có sẵn" do KDI gắn.
--   Trước: đề của KDI phải bật "Dùng chung" thì trường mới giao được; KDI chọn đề ở form chủ đề không thấy ô này nên
--   mọi trường gặp "Đề này chưa được chia sẻ cho trường". Đề KDI gắn vào chủ đề là học liệu của chủ đề: trường đã được
--   dùng chủ đề (topic_content_allowed, kiểm tra ngay trước) thì giao được đề đó. Đề của đơn vị khác vẫn phải dùng chung.
do $p$ declare d text;
  v_old text := 'e.shared and (e.org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(e.org_id))';
begin
  d := pg_get_functiondef('public.assignment_source'::regproc);
  if position('public.is_platform_org(e.org_id) or (e.shared and' in d) > 0 then return; end if;   -- đã vá
  if position(v_old in d) = 0 then raise exception 'assignment_source: không tìm thấy đoạn cần vá'; end if;
  execute replace(d, v_old, 'public.is_platform_org(e.org_id) or (e.shared and e.org_id in (select public.my_ancestor_orgs()))');
end $p$;

-- (2) Tiến độ khoá học dùng chung (của Sở / Phòng / KDI): trước chỉ đếm học sinh của chính đơn vị soạn khoá, nên Sở
--   thấy 0 học sinh và giáo viên trường bị chặn. Nay: nhân sự xem được khoá dùng chung (đơn vị cấp trên hoặc KDI) xem tiến độ
--   học sinh của các trường mình quản lý (can_access_org), đúng khối của khoá; khoá riêng của đơn vị giữ như cũ.
create or replace function public.course_progress_summary(p_course uuid)
 returns table(student_id uuid, full_name text, class_name text, done integer, total integer, last_done_at timestamp with time zone, exam_avg numeric, overdue boolean)
 language plpgsql stable security definer set search_path to 'public' as $function$
declare c courses; v_share boolean;
begin
  select * into c from courses where id = p_course;
  v_share := c.shared and (public.is_platform_org(c.org_id) or c.org_id in (select public.my_ancestor_orgs()));
  if c.id is null or not (public.is_staff() and (public.can_access_org(c.org_id) or v_share)) then
    raise exception 'Không có quyền xem tiến độ khoá học này' using errcode = '42501';
  end if;
  return query
  select s.id, s.full_name, cl.name,
         (select count(*)::int from course_progress p join course_lessons l on l.id = p.lesson_id where l.course_id = c.id and p.student_id = s.id),
         (select count(*)::int from course_lessons l where l.course_id = c.id),
         (select max(p.done_at) from course_progress p join course_lessons l on l.id = p.lesson_id where l.course_id = c.id and p.student_id = s.id),
         (select round(avg(t.score), 1) from exam_attempts t where t.student_id = s.id and t.status = 'submitted'
             and t.exam_id in (select l.exam_id from course_lessons l where l.course_id = c.id and l.exam_id is not null)),
         c.due_at is not null and now() > c.due_at
           and (select count(*) from course_progress p join course_lessons l on l.id = p.lesson_id where l.course_id = c.id and p.student_id = s.id)
               < (select count(*) from course_lessons l where l.course_id = c.id)
    from students s left join classes cl on cl.id = s.class_id
   where (public.can_access_org(c.org_id) and s.id in (select public.content_audience_g(c.org_id, c.class_ids, c.group_ids, c.student_ids, c.grades)))
      or (c.shared and s.status = 'studying' and s.org_id <> c.org_id and public.can_access_org(s.org_id)
          and (public.is_platform_org(c.org_id) or s.org_id in (select public.org_subtree(c.org_id)))
          and (coalesce(cardinality(c.grades), 0) = 0 or cl.grade = any(c.grades)))
   order by cl.name nulls last, s.full_name;
end $function$;

-- (3) Thống kê đề luyện dùng chung: trường mở đề của Sở / KDI thì trước bị lỗi quyền (403). Nay trường xem thống kê
--   các lượt làm của học sinh trường mình; đơn vị soạn đề và KDI vẫn thấy tất cả.
create or replace function public.exam_stats(p_exam uuid) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare e practice_exams; v_all boolean;
begin
  select * into e from practice_exams where id = p_exam;
  if not found or not public.is_staff() then raise exception 'Không có quyền xem thống kê đề này' using errcode = '42501'; end if;
  v_all := public.is_platform_admin() or public.can_access_org(e.org_id);
  if not v_all and not (e.shared and (public.is_platform_org(e.org_id) or e.org_id in (select public.my_ancestor_orgs()))) then
    raise exception 'Không có quyền xem thống kê đề này' using errcode = '42501';
  end if;
  return (with t as (select * from exam_attempts a where a.exam_id = e.id and (v_all or public.can_access_org(a.org_id)))
    select jsonb_build_object(
    'attempts', (select count(*) from t where status = 'submitted'),
    'students', (select count(distinct student_id) from t where status = 'submitted'),
    'avg', (select round(avg(score), 2) from t where status = 'submitted'),
    'schools', (select count(distinct org_id) from t),
    'items', (select coalesce(jsonb_agg(x order by (x ->> 'rate')::numeric), '[]'::jsonb) from (
      select jsonb_build_object('id', q.id, 'stem', left(q.stem, 160), 'level', q.level, 'shown', count(*),
        'rate', round(100.0 * count(*) filter (where (select coalesce(array_agg(v::int order by v::int), '{}') from jsonb_array_elements_text(coalesce(t.answers -> q.id::text, '[]')) v where v ~ '^\d+$')
                                         = (select array_agg(v::int order by v::int) from jsonb_array_elements_text(q.answer) v)) / count(*), 0)) as x
        from t cross join lateral unnest(t.questions) qid join question_bank q on q.id = qid and q.kind <> 'essay'
       where t.status = 'submitted' group by q.id) s)));
end $function$;

-- (4) Danh sách bài chờ chấm tự luận của đợt đào tạo: người không chấm được nhận danh sách rỗng thay cho lỗi quyền
--   (màn Điểm bài kiểm tra của trường gọi để biết có ô "Chờ chấm" hay không). Chấm vẫn kiểm tra quyền như cũ.
do $p$ declare d text; begin
  d := pg_get_functiondef('public.training_essay_queue'::regproc);
  if position('return jsonb_build_object(''questions'', ''[]''::jsonb' in d) = 0 then
    d := replace(d, 'if not public.training_can_grade(p_plan) then raise exception ''Bạn không chấm được bài của đợt này'' using errcode = ''42501''; end if;',
      'if not public.training_can_grade(p_plan) then return jsonb_build_object(''questions'', ''[]''::jsonb, ''attempts'', ''[]''::jsonb); end if;');
    if position('return jsonb_build_object(''questions'', ''[]''::jsonb' in d) = 0 then raise exception 'training_essay_queue: không tìm thấy đoạn cần vá'; end if;
    execute d;
  end if;
end $p$;
