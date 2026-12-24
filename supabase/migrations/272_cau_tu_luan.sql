-- 272 (24/12): câu tự luận trong ngân hàng câu hỏi (chốt 24/12)
--   question_bank.kind = 'essay': không có lựa chọn / đáp án; points = điểm tối đa (0,5–10), essay_mode = text | file | both,
--   max_words, rubric = hướng dẫn chấm (chỉ người soạn / chấm thấy, không gửi xuống học sinh), explain = đáp án mẫu.
--   Đề luyện, đề trong khoá học, bài kiểm tra chủ đề làm trên máy (exam_attempts):
--     • Câu tự luận chỉ vào đề khi chọn câu cố định (đề bốc ngẫu nhiên / theo ma trận bỏ qua câu tự luận).
--     • Bài làm câu tự luận: answers[qid] = {"text": "...", "files": ["<lượt>/<tệp>"]}, tệp ở kho riêng tư essay-files.
--     • Nộp bài: máy chấm phần trắc nghiệm; có câu tự luận thì essay_status = 'pending', score để trống tới khi chấm xong.
--     • Chấm (exam_essay_grade): điểm từng câu theo nấc 0,5 + nhận xét; chấm đủ thì
--       score = 10 × (số câu trắc nghiệm đúng + điểm tự luận) / (số câu trắc nghiệm + tổng điểm tối đa tự luận), báo cho học sinh.
--   Bài test / đề cuối khoá đào tạo (phân hệ 2) làm sau.

-- ===== Ngân hàng câu hỏi =====
alter table public.question_bank drop constraint if exists question_bank_kind_check;
alter table public.question_bank add constraint question_bank_kind_check check (kind in ('single', 'multi', 'truefalse', 'essay'));
alter table public.question_bank drop constraint if exists question_bank_options_check;
alter table public.question_bank add constraint question_bank_options_check check (jsonb_typeof(options) = 'array'
  and (kind = 'essay' or jsonb_array_length(options) between 2 and 8));
alter table public.question_bank drop constraint if exists question_bank_answer_check;
alter table public.question_bank add constraint question_bank_answer_check check (jsonb_typeof(answer) = 'array' and (kind = 'essay' or jsonb_array_length(answer) >= 1));
alter table public.question_bank
  add column if not exists points numeric(4,1) not null default 1 check (points between 0.5 and 10),
  add column if not exists essay_mode text not null default 'both' check (essay_mode in ('text', 'file', 'both')),
  add column if not exists max_words int check (max_words is null or max_words between 10 and 5000),
  add column if not exists rubric text not null default '' check (length(rubric) <= 4000);

-- Tên ràng buộc cũ có thể khác (tạo tự động): gỡ mọi ràng buộc kiểm tra cũ trên options / answer / kind không phải của 272
do $c$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.question_bank'::regclass and contype = 'c'
            and conname not in ('question_bank_kind_check', 'question_bank_options_check', 'question_bank_answer_check')
            and (pg_get_constraintdef(oid) ~ 'kind = ANY' or pg_get_constraintdef(oid) ~ 'jsonb_array_length\(options\) >= 2'
                 or pg_get_constraintdef(oid) ~ 'jsonb_array_length\(answer\) >= 1') loop
    execute format('alter table public.question_bank drop constraint %I', r.conname);
  end loop;
end $c$;

-- Đề bốc ngẫu nhiên / theo ma trận và số câu sẵn có: bỏ câu tự luận. Vá thẳng các hàm đang có (chỉ thêm điều kiện q.kind <> 'essay'
-- vào chỗ lọc q.status = 'ready'), để không phải chép lại cả hàm dài.
do $p$ declare r record; d text; begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('exam_questions', 'exam_pick', 'exam_pick_multi', 'exam_bank_stats', 'exam_bank_stats_multi', 'exam_preview') loop
    d := pg_get_functiondef(r.oid);
    if d ~ 'q\.status = ''ready''' and d !~ 'q\.kind <> ''essay''' then
      d := replace(d, 'q.status = ''ready''', 'q.status = ''ready'' and q.kind <> ''essay''');
      -- Làm thử (exam_preview): kèm điểm tối đa câu tự luận
      if r.proname = 'exam_preview' then d := replace(d, '''grades'', q.grades)', '''grades'', q.grades, ''points'', q.points)'); end if;
      execute d;
    end if;
  end loop;
end $p$;

-- Thống kê theo câu (tỉ lệ đúng, câu khó, chủ đề cần ôn): chỉ tính câu trắc nghiệm; bài làm câu tự luận là { text, files }, không phải mảng
do $p$ declare r record; d text; begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('exam_stats', 'elearning_answers', 'elearning_answers_m', 'elearning_my_review') loop
    d := pg_get_functiondef(r.oid);
    if d ~ 'join question_bank q on q\.id = qid' and d !~ 'q\.kind <> ''essay''' then
      execute replace(d, 'join question_bank q on q.id = qid', 'join question_bank q on q.id = qid and q.kind <> ''essay''');
    end if;
  end loop;
end $p$;

-- ===== Lượt làm bài =====
alter table public.exam_attempts
  add column if not exists essay_status text not null default 'none' check (essay_status in ('none', 'pending', 'graded')),
  add column if not exists essay_max numeric(5,1),
  add column if not exists essay_points numeric(5,1),
  add column if not exists essay_grades jsonb not null default '{}'::jsonb;

-- Đề gửi xuống học sinh: câu tự luận kèm điểm tối đa, cách trả lời, số chữ tối đa (không kèm hướng dẫn chấm)
create or replace function public.exam_paper(p_attempt exam_attempts) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind)
      || case when q.kind = 'essay' then jsonb_build_object('points', q.points, 'essay_mode', q.essay_mode, 'max_words', q.max_words) else '{}'::jsonb end
      order by o.n), '[]'::jsonb)
    from unnest(p_attempt.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid
$$;

create or replace function public.exam_score(p_correct int, p_total int, p_pts numeric, p_max numeric) returns numeric
language sql immutable as $$
  select case when coalesce(p_total, 0) + coalesce(p_max, 0) > 0
    then round(10.0 * (coalesce(p_correct, 0) + coalesce(p_pts, 0)) / (coalesce(p_total, 0) + coalesce(p_max, 0)), 1) end
$$;

create or replace function public.exam_submit(p_attempt uuid, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a exam_attempts; e practice_exams; v_ok int := 0; v_total int := 0; v_max numeric := 0; r record; v_given jsonb;
begin
  select * into a from exam_attempts where id = p_attempt for update;
  if not found or a.student_id is distinct from public.my_student_id() then
    raise exception 'Không tìm thấy lượt làm bài' using errcode = '42501';
  end if;
  if a.status = 'submitted' then return public.exam_result(a.id); end if;
  if p_answers is not null and (jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 200000) then raise exception 'Bài làm không hợp lệ' using errcode = '22023'; end if;
  select * into e from practice_exams where id = a.exam_id;
  for r in select q.id, q.answer, q.kind, q.points from question_bank q where q.id = any(a.questions) loop
    if r.kind = 'essay' then v_max := v_max + r.points; continue; end if;
    v_total := v_total + 1;
    v_given := coalesce(p_answers -> r.id::text, '[]'::jsonb);
    if jsonb_typeof(v_given) = 'array'
       and (select coalesce(array_agg(x::int order by x::int), '{}') from jsonb_array_elements_text(v_given) x where x ~ '^\d+$')
         = (select array_agg(x::int order by x::int) from jsonb_array_elements_text(r.answer) x) then
      v_ok := v_ok + 1;
    end if;
  end loop;
  update exam_attempts set answers = p_answers, status = 'submitted', submitted_at = now(), correct = v_ok, total = v_total,
    essay_max = nullif(v_max, 0), essay_status = case when v_max > 0 then 'pending' else 'none' end,
    score = case when v_max > 0 then null else public.exam_score(v_ok, v_total, 0, 0) end,
    late = a.deadline is not null and now() > a.deadline + interval '2 minutes'
  where id = a.id;
  if a.assignment_id is not null then perform public.assignment_exam_record(a.assignment_id, a.student_id, a.deadline); end if;
  return public.exam_result(a.id);
end $$;
revoke all on function public.exam_submit(uuid, jsonb) from public, anon;
grant execute on function public.exam_submit(uuid, jsonb) to authenticated;

create or replace function public.exam_result(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a exam_attempts; e practice_exams; v_reveal boolean; v_teacher boolean; v_grader boolean;
begin
  select * into a from exam_attempts where id = p_attempt;
  if not found or not (public.can_view_student(a.student_id) or (public.is_staff() and exists (select 1 from practice_exams x where x.id = a.exam_id and public.can_access_org(x.org_id)))) then raise exception 'Không tìm thấy lượt làm bài' using errcode = '42501'; end if;
  -- 234: bài kiểm tra đã giao cho lớp: nhân sự chỉ giáo viên của lớp và Ban giám hiệu xem được bài làm, đáp án theo thiết lập lúc giao
  if a.assignment_id is not null then
    v_teacher := a.assignment_id in (select public.my_class_assignment_ids());
    if public.is_staff() and not v_teacher then raise exception 'Không tìm thấy lượt làm bài' using errcode = '42501'; end if;
  end if;
  select * into e from practice_exams where id = a.exam_id;
  v_grader := public.is_staff() and (v_teacher or (a.assignment_id is null and public.can_access_org(e.org_id)));
  v_reveal := a.status = 'submitted' and case when a.assignment_id is not null then v_teacher or public.assignment_exam_reveal(a.assignment_id, a.student_id)
    else public.exam_reveal(e) or (public.is_staff() and public.can_access_org(e.org_id)) end;
  return jsonb_build_object('attempt', a.id, 'exam', e.title, 'status', a.status, 'score', a.score, 'correct', a.correct, 'total', a.total,
    'submitted_at', a.submitted_at, 'late', a.late, 'answers', a.answers, 'revealed', v_reveal,
    'essay_status', a.essay_status, 'essay_max', a.essay_max, 'essay_points', a.essay_points,
    -- Điểm, nhận xét từng câu tự luận: học sinh thấy khi đã chấm xong cả bài
    'essay_grades', case when v_grader or a.essay_status = 'graded' then a.essay_grades else '{}'::jsonb end,
    'questions', case when v_reveal then (select jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind,
        'answer', q.answer, 'explain', q.explain)
        || case when q.kind = 'essay' then jsonb_build_object('points', q.points, 'essay_mode', q.essay_mode, 'max_words', q.max_words)
             || case when v_grader then jsonb_build_object('rubric', q.rubric) else '{}'::jsonb end else '{}'::jsonb end
        order by o.n) from unnest(a.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid)
      else public.exam_paper(a) end);
end $$;
revoke all on function public.exam_result(uuid) from public, anon;
grant execute on function public.exam_result(uuid) to authenticated;

-- Ai chấm được lượt này: bài giao cho lớp → giáo viên của lớp, Ban giám hiệu; đề luyện / đề khoá học → nhân sự đơn vị có đề
create or replace function public.exam_can_grade(a exam_attempts) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() and case when a.assignment_id is not null then a.assignment_id in (select public.my_class_assignment_ids())
    else exists (select 1 from practice_exams e where e.id = a.exam_id and public.can_access_org(e.org_id)) end
$$;

-- Danh sách bài cần chấm tự luận của một đề
create or replace function public.exam_essay_queue(p_exam uuid, p_assignment uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e practice_exams;
begin
  select * into e from practice_exams where id = p_exam;
  if e.id is null or not public.is_staff() then raise exception 'Không tìm thấy đề' using errcode = '42501'; end if;
  return jsonb_build_object(
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'points', q.points, 'rubric', q.rubric, 'explain', q.explain, 'essay_mode', q.essay_mode)), '[]')
       from question_bank q where q.kind = 'essay' and q.id in (select unnest(a.questions) from exam_attempts a where a.exam_id = e.id and a.essay_status <> 'none')),
    'attempts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'student', s.full_name, 'class', c.name, 'submitted_at', a.submitted_at,
         'essay_status', a.essay_status, 'essay_grades', a.essay_grades, 'essay_max', a.essay_max, 'correct', a.correct, 'total', a.total, 'score', a.score,
         'answers', (select coalesce(jsonb_object_agg(k, a.answers -> k), '{}') from unnest(a.questions) x(qid), lateral (select x.qid::text k) kk
                      where exists (select 1 from question_bank q where q.id = x.qid and q.kind = 'essay')))
         order by (a.essay_status = 'graded'), s.full_name, a.submitted_at desc), '[]')
       from exam_attempts a join students s on s.id = a.student_id left join classes c on c.id = s.class_id
      where a.exam_id = e.id and a.status = 'submitted' and a.essay_status <> 'none'
        and (p_assignment is null or a.assignment_id = p_assignment) and public.exam_can_grade(a)));
end $$;

-- Chấm một câu tự luận (điểm theo nấc 0,5, null = bỏ điểm đã chấm)
create or replace function public.exam_essay_grade(p_attempt uuid, p_question uuid, p_points numeric, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare a exam_attempts; q question_bank; v_g jsonb; v_left int; v_pts numeric; v_pid uuid;
begin
  select * into a from exam_attempts where id = p_attempt for update;
  if a.id is null or not public.exam_can_grade(a) then raise exception 'Không có quyền chấm bài này' using errcode = '42501'; end if;
  if a.status <> 'submitted' or a.essay_status = 'none' then raise exception 'Bài chưa nộp hoặc không có câu tự luận' using errcode = '22023'; end if;
  select * into q from question_bank where id = p_question and kind = 'essay' and id = any(a.questions);
  if q.id is null then raise exception 'Câu này không phải câu tự luận của bài' using errcode = '22023'; end if;
  if p_points is not null and (p_points < 0 or p_points > q.points or (p_points * 2) <> round(p_points * 2)) then
    raise exception 'Điểm 0 – % theo nấc 0,5', q.points using errcode = '22023'; end if;
  v_g := case when p_points is null then a.essay_grades - p_question::text
    else a.essay_grades || jsonb_build_object(p_question::text, jsonb_build_object('pts', p_points, 'note', left(coalesce(p_note, ''), 2000), 'by', auth.uid(), 'at', now())) end;
  select count(*) into v_left from unnest(a.questions) x(qid) join question_bank qq on qq.id = x.qid
   where qq.kind = 'essay' and not (v_g ? x.qid::text);
  select coalesce(sum((v.value ->> 'pts')::numeric), 0) into v_pts from jsonb_each(v_g) v;
  update exam_attempts set essay_grades = v_g, essay_points = v_pts,
    essay_status = case when v_left = 0 then 'graded' else 'pending' end,
    score = case when v_left = 0 then public.exam_score(a.correct, a.total, v_pts, a.essay_max) end
   where id = a.id;
  if v_left = 0 then
    if a.assignment_id is not null then perform public.assignment_exam_record(a.assignment_id, a.student_id, a.deadline); end if;
    if a.essay_status <> 'graded' then
      select profile_id into v_pid from students where id = a.student_id;
      if v_pid is not null then
        insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
          select a.org_id, v_pid, 'exam_graded', 'Thầy cô đã chấm xong bài', coalesce(e.title, 'Bài làm') || ': ' || replace(public.exam_score(a.correct, a.total, v_pts, a.essay_max)::text, '.', ',') || ' điểm',
                 case when a.assignment_id is not null then 'Bài tập' else 'E-learning & luyện thi' end, 'student', a.id from practice_exams e where e.id = a.exam_id;
      end if;
    end if;
  end if;
  return jsonb_build_object('essay_status', case when v_left = 0 then 'graded' else 'pending' end, 'left', v_left, 'essay_points', v_pts,
    'score', case when v_left = 0 then public.exam_score(a.correct, a.total, v_pts, a.essay_max) end);
end $$;

revoke all on function public.exam_can_grade(exam_attempts), public.exam_essay_queue(uuid, uuid), public.exam_essay_grade(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.exam_essay_queue(uuid, uuid), public.exam_essay_grade(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.exam_score(int, int, numeric, numeric) to authenticated;

-- ===== Tệp bài làm tự luận (ảnh, PDF) =====
create or replace function public.essay_file_ok(p_name text, p_write boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case when split_part(p_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    exists (select 1 from exam_attempts a where a.id = split_part(p_name, '/', 1)::uuid
             and case when p_write then a.student_id = public.my_student_id() and a.status <> 'submitted'
                 else a.student_id = public.my_student_id() or public.exam_can_grade(a) or public.can_view_student(a.student_id) end)
  else false end
$$;
grant execute on function public.essay_file_ok(text, boolean) to authenticated;

do $st$ begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('essay-files', 'essay-files', false, 20971520, array['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
  begin
    execute $p$drop policy if exists essay_files_read on storage.objects$p$;
    execute $p$create policy essay_files_read on storage.objects for select to authenticated
      using (bucket_id = 'essay-files' and public.essay_file_ok(name, false))$p$;
    execute $p$drop policy if exists essay_files_insert on storage.objects$p$;
    execute $p$create policy essay_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'essay-files' and public.essay_file_ok(name, true))$p$;
    execute $p$drop policy if exists essay_files_delete on storage.objects$p$;
    execute $p$create policy essay_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'essay-files' and public.essay_file_ok(name, true))$p$;
  exception when insufficient_privilege then
    raise warning 'Không tạo được chính sách cho storage.objects — tạo lại bằng SQL Editor với quyền chủ bảng';
  end;
end $st$;
