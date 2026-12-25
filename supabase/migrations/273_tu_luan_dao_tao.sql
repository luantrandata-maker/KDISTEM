-- 273 (25/12): câu tự luận trong bài kiểm tra nội dung và đề cuối khoá đào tạo (phân hệ 2), tiếp theo 272.
--   • Giáo viên làm: gõ chữ và / hoặc tải ảnh, PDF (kho essay-files, đường dẫn <lượt làm>/<tệp>).
--   • Nộp: máy chấm câu trắc nghiệm; có câu tự luận thì essay_status = 'pending', score để trống (chưa tính đạt / điểm cao nhất).
--   • Chấm: đơn vị lập đợt (training_plan_can_manage) hoặc KDI, ở Kế hoạch đào tạo › Chấm tự luận. Chấm đủ thì
--     score = 10 × (câu trắc nghiệm đúng + điểm tự luận) / (số câu trắc nghiệm + tổng điểm tự luận); bài kiểm tra nội dung cập nhật
--     điểm cao nhất + tiến độ (như lúc nộp); báo cho giáo viên.
--   • Đề luyện đào tạo (training_practice_*) tự chấm, không có người chấm: bỏ câu tự luận khi phát đề.

alter table public.training_test_attempts
  add column if not exists essay_status text not null default 'none' check (essay_status in ('none', 'pending', 'graded')),
  add column if not exists essay_max numeric(5,1),
  add column if not exists essay_points numeric(5,1),
  add column if not exists essay_grades jsonb not null default '{}'::jsonb;
alter table public.training_final_attempts
  add column if not exists essay_status text not null default 'none' check (essay_status in ('none', 'pending', 'graded')),
  add column if not exists essay_max numeric(5,1),
  add column if not exists essay_points numeric(5,1),
  add column if not exists essay_grades jsonb not null default '{}'::jsonb;

-- Đề phát cho giáo viên: câu tự luận kèm điểm tối đa, cách trả lời, số chữ tối đa (không kèm hướng dẫn chấm)
create or replace function public.training_paper(p_questions uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind)
      || case when q.kind = 'essay' then jsonb_build_object('points', q.points, 'essay_mode', q.essay_mode, 'max_words', q.max_words) else '{}'::jsonb end
      order by o.n), '[]'::jsonb)
    from unnest(p_questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid
$$;
revoke all on function public.training_paper(uuid[]) from public, anon;

-- Vá phần trả về đề của hai hàm phát đề (giữ nguyên phần kiểm tra điều kiện), và bỏ câu tự luận ở đề luyện đào tạo
do $p$ declare d text; v_old text := $o$(select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind) order by o.n), '[]'::jsonb)
       from unnest(a.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid)$o$;
begin
  foreach d in array array['training_test_start', 'training_final_start'] loop
    d := pg_get_functiondef(('public.' || d)::regproc);
    if position(v_old in d) = 0 then raise exception 'Không tìm thấy đoạn trả về đề cần vá'; end if;
    execute replace(d, v_old, 'public.training_paper(a.questions)');
  end loop;
  d := pg_get_functiondef('public.training_practice_start'::regproc);
  if d !~ 'kind = ''essay''' then
    d := replace(d, 'v_q := public.exam_pick_multi(x.org_id, x.subjects, x.grades, x.matrix, x.qids, x.shuffle);',
      'v_q := public.exam_pick_multi(x.org_id, x.subjects, x.grades, x.matrix, x.qids, x.shuffle);
    v_q := array(select y from unnest(v_q) with ordinality t(y, n) where not exists (select 1 from question_bank b where b.id = y and b.kind = ''essay'') order by n);   -- 273');
    execute d;
  end if;
  -- Thống kê câu sai nhiều: chỉ câu trắc nghiệm
  d := pg_get_functiondef('public.training_exam_hard'::regproc);
  if d !~ 'kind <> ''essay''' then execute replace(d, 'join question_bank q on q.id = o.qid', 'join question_bank q on q.id = o.qid and q.kind <> ''essay'''); end if;
end $p$;

-- Chấm phần trắc nghiệm của một bài: (đúng, số câu trắc nghiệm, tổng điểm tối đa tự luận)
create or replace function public.training_objective(p_questions uuid[], p_answers jsonb, out ok int, out total int, out essay_max numeric)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where q.kind <> 'essay' and public.training_answer_ok(p_answers -> q.id::text, q.answer))::int,
         count(*) filter (where q.kind <> 'essay')::int,
         coalesce(sum(q.points) filter (where q.kind = 'essay'), 0)
    from unnest(p_questions) o(qid) join question_bank q on q.id = o.qid
$$;
revoke all on function public.training_objective(uuid[], jsonb) from public, anon;

create or replace function public.training_test_submit(p_attempt uuid, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a training_test_attempts; o record; v_score numeric; v_pass numeric; v_done boolean;
begin
  select * into a from training_test_attempts where id = p_attempt for update;
  if a.id is null or a.teacher_id is distinct from public.my_teacher_id() then
    raise exception 'Không tìm thấy bài làm của bạn' using errcode = '42501';
  end if;
  if a.submitted_at is not null then raise exception 'Bài này đã nộp' using errcode = '22023'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then p_answers := '{}'::jsonb; end if;
  if length(p_answers::text) > 200000 then raise exception 'Bài làm không hợp lệ' using errcode = '22023'; end if;
  select * into o from public.training_objective(a.questions, p_answers);
  v_pass := public.training_unit_pass(a.unit_id);
  if o.essay_max > 0 then   -- 273: chờ chấm tự luận, chưa tính điểm / tiến độ
    update training_test_attempts set answers = p_answers, submitted_at = now(), correct = o.ok, total = o.total, score = null,
      essay_status = 'pending', essay_max = o.essay_max where id = p_attempt;
    return jsonb_build_object('correct', o.ok, 'total', o.total, 'score', null, 'pass', v_pass, 'passed', false, 'done', false, 'essay_status', 'pending');
  end if;
  v_score := case when o.total > 0 then round(o.ok * 10.0 / o.total, 1) else 0 end;
  update training_test_attempts set answers = p_answers, submitted_at = now(), correct = o.ok, total = o.total, score = v_score where id = p_attempt;
  insert into training_progress (plan_id, unit_id, teacher_id, best_score) values (a.plan_id, a.unit_id, a.teacher_id, v_score)
  on conflict (plan_id, unit_id, teacher_id) do update
    set best_score = greatest(coalesce(training_progress.best_score, 0), v_score), updated_at = now();
  v_done := public.training_progress_refresh(a.plan_id, a.unit_id, a.teacher_id);
  return jsonb_build_object('correct', o.ok, 'total', o.total, 'score', v_score, 'pass', v_pass, 'passed', v_score >= v_pass, 'done', v_done);
end $$;

create or replace function public.training_final_submit(p_attempt uuid, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a training_final_attempts; o record; v_score numeric; v_pass numeric;
begin
  select * into a from training_final_attempts where id = p_attempt for update;
  if a.id is null or a.teacher_id is distinct from public.my_teacher_id() then
    raise exception 'Không tìm thấy bài làm của bạn' using errcode = '42501';
  end if;
  if a.submitted_at is not null then raise exception 'Bài này đã nộp' using errcode = '22023'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then p_answers := '{}'::jsonb; end if;
  if length(p_answers::text) > 200000 then raise exception 'Bài làm không hợp lệ' using errcode = '22023'; end if;
  select * into o from public.training_objective(a.questions, p_answers);
  v_pass := (public.training_plan_final(a.plan_id, a.program_id) ->> 'pass')::numeric;
  if o.essay_max > 0 then
    update training_final_attempts set answers = p_answers, submitted_at = now(), correct = o.ok, total = o.total, score = null,
      essay_status = 'pending', essay_max = o.essay_max where id = p_attempt;
    return jsonb_build_object('correct', o.ok, 'total', o.total, 'score', null, 'pass', v_pass, 'passed', false, 'essay_status', 'pending');
  end if;
  v_score := case when o.total > 0 then round(o.ok * 10.0 / o.total, 1) else 0 end;
  update training_final_attempts set answers = p_answers, submitted_at = now(), correct = o.ok, total = o.total, score = v_score where id = p_attempt;
  return jsonb_build_object('correct', o.ok, 'total', o.total, 'score', v_score, 'pass', v_pass, 'passed', v_pass is null or v_score >= v_pass);
end $$;

-- Ai chấm được: KDI hoặc đơn vị lập đợt
create or replace function public.training_can_grade(p_plan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or public.training_plan_can_manage(p_plan)
$$;

-- Bài cần chấm tự luận của một đợt (bài kiểm tra nội dung + đề cuối khoá)
create or replace function public.training_essay_queue(p_plan uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.training_can_grade(p_plan) then raise exception 'Bạn không chấm được bài của đợt này' using errcode = '42501'; end if;
  return (with att as (
      select a.id, 'test' as kind, a.teacher_id, u.title, a.questions, a.answers, a.submitted_at, a.essay_status, a.essay_grades, a.essay_max, a.correct, a.total, a.score
        from training_test_attempts a join training_program_units u on u.id = a.unit_id
       where a.plan_id = p_plan and a.submitted_at is not null and a.essay_status <> 'none'
      union all
      select a.id, 'final', a.teacher_id, coalesce(nullif(public.training_plan_final(a.plan_id, g.id) ->> 'title', ''), 'Đề cuối khoá') || ' · ' || g.title,
             a.questions, a.answers, a.submitted_at, a.essay_status, a.essay_grades, a.essay_max, a.correct, a.total, a.score
        from training_final_attempts a join training_programs g on g.id = a.program_id
       where a.plan_id = p_plan and a.submitted_at is not null and a.essay_status <> 'none')
    select jsonb_build_object(
      'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'points', q.points, 'rubric', q.rubric, 'explain', q.explain, 'essay_mode', q.essay_mode)), '[]')
         from question_bank q where q.kind = 'essay' and q.id in (select unnest(questions) from att)),
      'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'student', t.full_name, 'class', x.title, 'submitted_at', x.submitted_at,
           'essay_status', x.essay_status, 'essay_grades', x.essay_grades, 'essay_max', x.essay_max, 'correct', x.correct, 'total', x.total, 'score', x.score,
           'answers', (select coalesce(jsonb_object_agg(k.qid::text, x.answers -> k.qid::text), '{}') from unnest(x.questions) k(qid)
                        where exists (select 1 from question_bank q where q.id = k.qid and q.kind = 'essay')))
           order by (x.essay_status = 'graded'), x.submitted_at), '[]')
         from att x join teachers t on t.id = x.teacher_id)));
end $$;

-- Chấm một câu tự luận của bài đào tạo (nấc 0,5; null = bỏ điểm đã chấm)
create or replace function public.training_essay_grade(p_attempt uuid, p_question uuid, p_points numeric, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_kind text; v_plan uuid; v_unit uuid; v_teacher uuid; v_qs uuid[]; v_g jsonb; v_st text; v_ok int; v_tot int; v_max numeric;
        q question_bank; v_left int; v_pts numeric; v_score numeric; v_pid uuid; v_title text;
begin
  select 'test', plan_id, unit_id, teacher_id, questions, essay_grades, essay_status, correct, total, essay_max into v_kind, v_plan, v_unit, v_teacher, v_qs, v_g, v_st, v_ok, v_tot, v_max
    from training_test_attempts where id = p_attempt and submitted_at is not null for update;
  if v_kind is null then
    select 'final', plan_id, null, teacher_id, questions, essay_grades, essay_status, correct, total, essay_max into v_kind, v_plan, v_unit, v_teacher, v_qs, v_g, v_st, v_ok, v_tot, v_max
      from training_final_attempts where id = p_attempt and submitted_at is not null for update;
  end if;
  if v_kind is null or not public.training_can_grade(v_plan) then raise exception 'Không có quyền chấm bài này' using errcode = '42501'; end if;
  if v_st = 'none' then raise exception 'Bài không có câu tự luận' using errcode = '22023'; end if;
  select * into q from question_bank where id = p_question and kind = 'essay' and id = any(v_qs);
  if q.id is null then raise exception 'Câu này không phải câu tự luận của bài' using errcode = '22023'; end if;
  if p_points is not null and (p_points < 0 or p_points > q.points or (p_points * 2) <> round(p_points * 2)) then
    raise exception 'Điểm 0 – % theo nấc 0,5', q.points using errcode = '22023'; end if;
  v_g := case when p_points is null then v_g - p_question::text
    else v_g || jsonb_build_object(p_question::text, jsonb_build_object('pts', p_points, 'note', left(coalesce(p_note, ''), 2000), 'by', auth.uid(), 'at', now())) end;
  select count(*) into v_left from unnest(v_qs) x(qid) join question_bank b on b.id = x.qid where b.kind = 'essay' and not (v_g ? x.qid::text);
  select coalesce(sum((e.value ->> 'pts')::numeric), 0) into v_pts from jsonb_each(v_g) e;
  v_score := case when v_left = 0 then public.exam_score(v_ok, v_tot, v_pts, v_max) end;
  if v_kind = 'test' then
    update training_test_attempts set essay_grades = v_g, essay_points = v_pts, essay_status = case when v_left = 0 then 'graded' else 'pending' end, score = v_score where id = p_attempt;
    if v_score is not null then
      insert into training_progress (plan_id, unit_id, teacher_id, best_score) values (v_plan, v_unit, v_teacher, v_score)
      on conflict (plan_id, unit_id, teacher_id) do update
        set best_score = greatest(coalesce(training_progress.best_score, 0), v_score), updated_at = now();
      perform public.training_progress_refresh(v_plan, v_unit, v_teacher);
    end if;
  else
    update training_final_attempts set essay_grades = v_g, essay_points = v_pts, essay_status = case when v_left = 0 then 'graded' else 'pending' end, score = v_score where id = p_attempt;
  end if;
  if v_left = 0 and v_st <> 'graded' then
    select t.profile_id into v_pid from teachers t where t.id = v_teacher;
    select coalesce(name, 'Đợt đào tạo') into v_title from training_plans where id = v_plan;
    if v_pid is not null then
      insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
        select t.org_id, v_pid, 'training_graded', 'Bài kiểm tra đào tạo đã được chấm', v_title || ': ' || replace(v_score::text, '.', ',') || ' điểm',
               'Đào tạo của tôi', 'teacher', p_attempt from teachers t where t.id = v_teacher;
    end if;
  end if;
  return jsonb_build_object('essay_status', case when v_left = 0 then 'graded' else 'pending' end, 'left', v_left, 'essay_points', v_pts, 'score', v_score);
end $$;

revoke all on function public.training_can_grade(uuid), public.training_essay_queue(uuid), public.training_essay_grade(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.training_can_grade(uuid), public.training_essay_queue(uuid), public.training_essay_grade(uuid, uuid, numeric, text) to authenticated;

-- Tệp bài làm: thêm lượt làm bài đào tạo (giáo viên tải lên khi chưa nộp; người chấm của đợt, người xem kết quả đọc được)
create or replace function public.essay_file_ok(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v uuid; t uuid; pl uuid; done boolean;
begin
  if split_part(p_name, '/', 1) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  v := split_part(p_name, '/', 1)::uuid;
  if exists (select 1 from exam_attempts a where a.id = v) then
    return exists (select 1 from exam_attempts a where a.id = v
      and case when p_write then a.student_id = public.my_student_id() and a.status <> 'submitted'
          else a.student_id = public.my_student_id() or public.exam_can_grade(a) or public.can_view_student(a.student_id) end);
  end if;
  select teacher_id, plan_id, submitted_at is not null into t, pl, done from training_test_attempts where id = v;
  if t is null then select teacher_id, plan_id, submitted_at is not null into t, pl, done from training_final_attempts where id = v; end if;
  if t is null then return false; end if;
  if p_write then return t = public.my_teacher_id() and not done; end if;
  return t = public.my_teacher_id() or public.training_can_grade(pl) or public.training_attempt_can_see(pl, t);
end $$;
