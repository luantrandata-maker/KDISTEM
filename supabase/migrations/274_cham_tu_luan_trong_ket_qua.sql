-- 274 (25/12): chấm tự luận đào tạo nằm trong Đánh giá và kết quả › Điểm bài kiểm tra (chốt 25/12), bỏ tab riêng ở chi tiết đợt.
--   Danh sách bài chờ chấm trả thêm nhà giáo, nội dung / chương trình, trường để bảng điểm gắn ô "Chờ chấm" đúng chỗ.

-- Bài cần chấm tự luận của một đợt (bài kiểm tra nội dung + đề cuối khoá)
create or replace function public.training_essay_queue(p_plan uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.training_can_grade(p_plan) then raise exception 'Bạn không chấm được bài của đợt này' using errcode = '42501'; end if;
  return (with att as (
      select a.id, 'test' as kind, a.teacher_id, a.unit_id, null::uuid as program_id, u.title, a.questions, a.answers, a.submitted_at, a.essay_status, a.essay_grades, a.essay_max, a.correct, a.total, a.score
        from training_test_attempts a join training_program_units u on u.id = a.unit_id
       where a.plan_id = p_plan and a.submitted_at is not null and a.essay_status <> 'none'
      union all
      select a.id, 'final', a.teacher_id, null::uuid, a.program_id, coalesce(nullif(public.training_plan_final(a.plan_id, g.id) ->> 'title', ''), 'Đề cuối khoá') || ' · ' || g.title,
             a.questions, a.answers, a.submitted_at, a.essay_status, a.essay_grades, a.essay_max, a.correct, a.total, a.score
        from training_final_attempts a join training_programs g on g.id = a.program_id
       where a.plan_id = p_plan and a.submitted_at is not null and a.essay_status <> 'none')
    select jsonb_build_object(
      'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'points', q.points, 'rubric', q.rubric, 'explain', q.explain, 'essay_mode', q.essay_mode)), '[]')
         from question_bank q where q.kind = 'essay' and q.id in (select unnest(questions) from att)),
      'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'student', t.full_name, 'class', x.title,
           'teacher_id', x.teacher_id, 'unit_id', x.unit_id, 'program_id', x.program_id, 'org', o.name, 'submitted_at', x.submitted_at,
           'essay_status', x.essay_status, 'essay_grades', x.essay_grades, 'essay_max', x.essay_max, 'correct', x.correct, 'total', x.total, 'score', x.score,
           'answers', (select coalesce(jsonb_object_agg(k.qid::text, x.answers -> k.qid::text), '{}') from unnest(x.questions) k(qid)
                        where exists (select 1 from question_bank q where q.id = k.qid and q.kind = 'essay')))
           order by (x.essay_status = 'graded'), x.submitted_at), '[]')
         from att x join teachers t on t.id = x.teacher_id left join organizations o on o.id = t.org_id)));
end $$;
