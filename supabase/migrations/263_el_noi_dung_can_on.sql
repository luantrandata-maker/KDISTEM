-- 263 (23/12/2026): E-learning · Nội dung cần ôn khi câu hỏi chưa gắn chủ đề (chốt 23/12).
-- • Câu chưa có chủ đề: lấy chủ đề của đề luyện; đề cũng chưa có thì ghi "Đề: <tên đề>" (trước đây gom hết vào "Chưa phân chủ đề").
-- • elearning_weak_students_m: học sinh dưới 50% của một dòng (môn × khối × chủ đề × mức độ) để mở khung chi tiết.
-- Chạy lại nhiều lần được.

create or replace function public.elearning_answers_m(p_exams uuid[], p_classes uuid[], p_days int)
returns table (attempt_id uuid, student_id uuid, class_id uuid, org_id uuid, question_id uuid, subject text, grade int, topic text,
               level text, stem text, correct boolean, submitted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.student_id, s.class_id, t.org_id, q.id, q.subject, q.grade,
         coalesce(nullif(trim(q.topic), ''), pt.title, 'Đề: ' || nullif(trim(e.title), ''), 'Chưa phân chủ đề'),
         q.level, q.stem, public.answer_is_correct(t.answers -> q.id::text, q.answer), t.submitted_at
    from exam_attempts t join students s on s.id = t.student_id
         left join practice_exams e on e.id = t.exam_id
         left join program_topics pt on pt.id = e.program_topic_id
         cross join lateral unnest(t.questions) qid join question_bank q on q.id = qid
   where t.status = 'submitted' and public.is_staff()
     and (t.org_id in (select public.my_org_tree()) or exists (select 1 from practice_exams e2 where e2.id = t.exam_id and e2.org_id in (select public.my_org_tree())))
     and (coalesce(cardinality(p_exams), 0) = 0 or t.exam_id = any(p_exams))
     and (coalesce(cardinality(p_classes), 0) = 0 or s.class_id = any(p_classes))
     and (p_days is null or t.submitted_at >= now() - make_interval(days => p_days))
$$;
revoke all on function public.elearning_answers_m(uuid[], uuid[], int) from public, anon, authenticated;

create or replace function public.elearning_weak_students_m(p_exams uuid[], p_classes uuid[], p_days int,
  p_subject text, p_grade int, p_topic text, p_level text)
returns table (student_id uuid, full_name text, class_name text, answers int, rate numeric)
language sql stable security definer set search_path = public as $$
  select a.student_id, min(s.full_name), min(c.name), count(*)::int, round(100.0 * count(*) filter (where a.correct) / count(*), 0)
    from public.elearning_answers_m(p_exams, p_classes, p_days) a
    join students s on s.id = a.student_id left join classes c on c.id = a.class_id
   where a.subject = p_subject and a.grade is not distinct from p_grade and a.topic = p_topic and a.level = p_level
   group by a.student_id
  having avg(case when a.correct then 1.0 else 0 end) < 0.5
   order by 5, 2
$$;
revoke all on function public.elearning_weak_students_m(uuid[], uuid[], int, text, int, text, text) from public, anon;
grant execute on function public.elearning_weak_students_m(uuid[], uuid[], int, text, int, text, text) to authenticated;
