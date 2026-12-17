-- 234: Giao bài kiểm tra của chủ đề cho lớp (chốt 17/12/2026, sau 233)
-- • Giáo viên giao mục Bài kiểm tra như phiếu học tập (231). Đề có sẵn (exam_id): học sinh làm trên máy, máy chủ chấm ngay. Tệp / link: chụp ảnh nộp, giáo viên chấm.
-- • Thời gian làm, số lần làm, lúc xem đáp án đặt ở từng lần giao (assignments), không đụng tới đề gốc. Hết hạn thì không bắt đầu được nữa.
-- • Mỗi lượt làm ghi ở exam_attempts (assignment_id); điểm cao nhất ghi thành bài nộp đã chấm (submissions) nên Chấm bài, Bài tập, Tổng quan dùng chung.
-- • Giáo viên trả lại = cho làm lại từ đầu (redo_from): lượt và điểm trước đó không tính.
-- • Đề đang dùng làm Bài kiểm tra của chủ đề không hiện ở Luyện thi của học sinh; chỉ thấy khi được giao (hoặc nằm trong khoá học của em).
-- Không chèn dữ liệu mẫu, chạy lại nhiều lần được.

alter table public.assignments
  add column if not exists exam_id uuid references public.practice_exams(id) on delete set null,
  add column if not exists duration_min int check (duration_min between 1 and 300),
  add column if not exists max_attempts int check (max_attempts between 0 and 50),        -- 0 = không giới hạn
  add column if not exists show_answers text check (show_answers in ('after_submit', 'after_close', 'never'));
create index if not exists assignments_exam on public.assignments (exam_id) where exam_id is not null;
alter table public.exam_attempts add column if not exists assignment_id uuid references public.assignments(id) on delete cascade;
create index if not exists exam_attempts_assignment on public.exam_attempts (assignment_id, student_id) where assignment_id is not null;
alter table public.submissions add column if not exists redo_from timestamptz;             -- lần trả lại gần nhất: chỉ tính lượt làm từ lúc này

-- ===== 1. Đề của chủ đề =====
-- Bản đang dùng của một đề: theo chuỗi phiên bản (replaces_id) tới bản đã ban hành mới nhất
create or replace function public.exam_live(p_exam uuid) returns uuid
language sql stable security definer set search_path = public as $$
  with recursive f as (
    select id, status, 0 as d from practice_exams where id = p_exam
    union all select e.id, e.status, f.d + 1 from practice_exams e join f on e.replaces_id = f.id where f.d < 50)
  select id from f where status = 'published' order by d desc limit 1
$$;
revoke all on function public.exam_live(uuid) from public, anon, authenticated;

-- Đề (hoặc bản trước của đề) đang nằm ở mục Bài kiểm tra của một chủ đề
create or replace function public.exam_is_topic_test(p_exam uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with recursive f as (
    select id, replaces_id, 0 as d from practice_exams where id = p_exam
    union all select e.id, e.replaces_id, f.d + 1 from practice_exams e join f on e.id = f.replaces_id where f.d < 50)
  select exists (select 1 from program_topic_items i where i.kind = 'test' and i.exam_id in (select id from f))
$$;
revoke all on function public.exam_is_topic_test(uuid) from public, anon;
grant execute on function public.exam_is_topic_test(uuid) to authenticated;

drop policy if exists practice_exams_read on public.practice_exams;
create policy practice_exams_read on public.practice_exams for select to authenticated using (
  (is_staff() and (can_access_org(org_id) or (shared and status <> 'draft' and (org_id in (select my_ancestor_orgs()) or is_platform_org(org_id)))))
  or (status <> 'draft' and opens_at <= now()
      and ((content_for_me_g(org_id, shared, class_ids, group_ids, student_ids, grades) and not exam_is_topic_test(id)) or exam_in_my_course(id))));

-- ===== 2. Giao bài: máy chủ chụp nội dung (231) + đề có sẵn =====
create or replace function public.assignment_source() returns trigger
language plpgsql security definer set search_path = public as $$
declare i program_topic_items; e practice_exams;
begin
  if new.topic_item_id is null then
    new.source := null; new.exam_id := null; new.duration_min := null; new.max_attempts := null; new.show_answers := null;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.topic_item_id is not distinct from old.topic_item_id then
    new.source := old.source; new.exam_id := case when new.exam_id is null then null else old.exam_id end;   -- null: đề gốc bị xoá (khoá ngoại)
    if old.source->>'kind' = 'test' then new.kind := 'quiz'; new.group_mode := false; end if;
    if old.exam_id is not null then new.rubric := null; else new.duration_min := null; new.max_attempts := null; new.show_answers := null; end if;
    return new;
  end if;
  select * into i from program_topic_items where id = new.topic_item_id and kind in ('worksheet', 'test');
  if i.id is null then raise exception 'Không tìm thấy phiếu học tập hoặc bài kiểm tra này' using errcode = '22023'; end if;
  if auth.uid() is not null and not public.topic_content_allowed(i.topic_id) then
    raise exception '% này không thuộc gói của trường', case i.kind when 'test' then 'Bài kiểm tra' else 'Phiếu học tập' end using errcode = '42501';
  end if;
  new.source := jsonb_build_object('kind', i.kind, 'topic_id', i.topic_id, 'topic', (select title from program_topics where id = i.topic_id),
    'title', i.title, 'detail', i.detail, 'url', i.url, 'file_path', i.file_path, 'file_name', i.file_name, 'content', i.content);
  new.exam_id := null;
  if i.kind = 'test' then new.kind := 'quiz'; new.group_mode := false; end if;
  if i.kind = 'test' and i.exam_id is not null then
    select * into e from practice_exams where id = public.exam_live(i.exam_id);
    if e.id is null then raise exception 'Đề này chưa ban hành hoặc đã ngừng dùng nên chưa giao được' using errcode = '22023'; end if;
    if auth.uid() is not null and not (public.can_access_org(e.org_id) or (e.shared and (e.org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(e.org_id)))) then
      raise exception 'Đề này chưa được chia sẻ cho trường' using errcode = '22023';
    end if;
    new.exam_id := e.id; new.rubric := null;
    new.max_attempts := coalesce(new.max_attempts, 1); new.show_answers := coalesce(new.show_answers, 'after_close');
    new.source := new.source || jsonb_build_object('questions', case when e.mode = 'fixed' then cardinality(e.question_ids) else (e.criteria->>'count')::int end);
  else new.duration_min := null; new.max_attempts := null; new.show_answers := null; end if;
  return new;
end $$;
revoke all on function public.assignment_source() from public, anon, authenticated;

-- Bài kiểm tra hẹn giờ: chưa tới giờ mở thì học sinh chưa đọc được (nội dung, tệp)
drop policy if exists assignments_student_read on public.assignments;
create policy assignments_student_read on public.assignments for select to authenticated using (
  (select is_student()) and class_id = (select my_class_id()) and status <> 'draft' and (kind <> 'quiz' or opens_at <= now()));

-- ===== 3. Làm bài =====
-- Chọn câu hỏi của một đề (tách từ exam_start 216, không đổi cách chọn)
create or replace function public.exam_questions(e practice_exams) returns uuid[]
language plpgsql volatile security definer set search_path = public as $$
declare v_q uuid[]; v_n int; k text; v_need int;
begin
  if e.mode = 'fixed' then
    select array_agg(q.id order by o.n) into v_q from unnest(e.question_ids) with ordinality o(qid, n) join question_bank q on q.id = o.qid where q.status <> 'retired';
  elsif jsonb_typeof(e.criteria -> 'matrix') = 'array' and jsonb_array_length(e.criteria -> 'matrix') > 0 then
    v_q := public.exam_pick_multi(e.org_id, e.subjects, e.grades, e.criteria -> 'matrix', e.question_ids, false);
  else
    v_n := (e.criteria ->> 'count')::int;
    v_q := '{}';
    for k, v_need in select key, value::int from jsonb_each_text(coalesce(e.criteria -> 'levels', '{}'::jsonb)) where value ~ '^\d+$' loop
      v_q := v_q || array(select q.id from question_bank q
        where q.status = 'ready' and q.level = k and public.bank_usable(q.org_id, q.shared, e.org_id)
          and public.q_fits(q.subject, q.grades, e.subjects, e.grades)
          and (jsonb_array_length(coalesce(e.criteria -> 'topics', '[]')) = 0 or q.topic in (select jsonb_array_elements_text(e.criteria -> 'topics')))
          and not q.id = any(v_q)
        order by random() limit v_need);
    end loop;
    if cardinality(v_q) < v_n then
      v_q := v_q || array(select q.id from question_bank q
        where q.status = 'ready' and public.bank_usable(q.org_id, q.shared, e.org_id)
          and public.q_fits(q.subject, q.grades, e.subjects, e.grades)
          and (jsonb_array_length(coalesce(e.criteria -> 'topics', '[]')) = 0 or q.topic in (select jsonb_array_elements_text(e.criteria -> 'topics')))
          and not q.id = any(v_q)
        order by random() limit v_n - cardinality(v_q));
    end if;
    v_q := v_q[1:v_n];
  end if;
  if e.shuffle then v_q := array(select x from unnest(v_q) x order by random()); end if;
  if coalesce(cardinality(v_q), 0) = 0 then raise exception 'Đề chưa có câu hỏi phù hợp — báo thầy cô' using errcode = '22023'; end if;
  return v_q;
end $$;
revoke all on function public.exam_questions(practice_exams) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.exam_start(p_exam uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e practice_exams; a exam_attempts; v_st uuid := public.my_student_id(); v_org uuid := public.my_org_id(); v_q uuid[];
begin
  if not public.is_student() or v_st is null then raise exception 'Chỉ học sinh làm đề luyện' using errcode = '42501'; end if;
  select * into e from practice_exams where id = p_exam and status = 'published' and opens_at <= now()
     and ((public.content_for_me_g(org_id, shared, class_ids, group_ids, student_ids, grades) and not public.exam_is_topic_test(id)) or public.exam_in_my_course(id));
  if not found then raise exception 'Không tìm thấy đề luyện dành cho em' using errcode = '42501'; end if;
  if e.closes_at is not null and now() > e.closes_at then raise exception 'Đề luyện đã đóng' using errcode = '22023'; end if;
  select * into a from exam_attempts where exam_id = e.id and student_id = v_st and assignment_id is null and status = 'in_progress' order by started_at desc limit 1;
  if found and (a.deadline is null or now() < a.deadline) then
    return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'questions', public.exam_paper(a), 'answers', a.answers, 'title', e.title);
  elsif found then
    perform public.exam_submit(a.id, a.answers);
  end if;
  if e.max_attempts > 0 and (select count(*) from exam_attempts where exam_id = e.id and student_id = v_st and assignment_id is null) >= e.max_attempts then
    raise exception 'Em đã hết lượt làm đề này' using errcode = '22023';
  end if;
  v_q := public.exam_questions(e);
  insert into exam_attempts (exam_id, student_id, org_id, questions, deadline)
    values (e.id, v_st, v_org, v_q, case when e.duration_min is not null then now() + make_interval(mins => e.duration_min) end)
    returning * into a;
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'questions', public.exam_paper(a), 'answers', null, 'title', e.title);
end $function$;

-- Số lượt đã làm của một bài giao, tính từ lần trả lại gần nhất
create or replace function public.assignment_exam_tries(p_assignment uuid, p_student uuid, out tries int, out best numeric)
language sql stable security definer set search_path = public as $$
  select count(*)::int, max(t.score) from exam_attempts t
   where t.assignment_id = p_assignment and t.student_id = p_student and t.status = 'submitted'
     and t.started_at >= coalesce((select s.redo_from from submissions s where s.assignment_id = p_assignment and s.student_id = p_student), '-infinity')
$$;
revoke all on function public.assignment_exam_tries(uuid, uuid) from public, anon, authenticated;

-- Xem đáp án: ngay sau khi nộp = đã hết lượt làm (còn lượt mà thấy đáp án thì lượt sau không còn ý nghĩa); sau khi hết hạn = quá hạn hoặc đã đóng bài
create or replace function public.assignment_exam_reveal(p_assignment uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select a.show_answers <> 'never'
      and not exists (select 1 from submissions s where s.assignment_id = a.id and s.student_id = p_student and s.status = 'returned')
      and (a.status = 'closed' or (a.due_at is not null and now() > a.due_at)
           or (a.show_answers = 'after_submit' and a.max_attempts > 0 and (public.assignment_exam_tries(a.id, p_student)).tries >= a.max_attempts))
    from assignments a where a.id = p_assignment), false)
$$;
revoke all on function public.assignment_exam_reveal(uuid, uuid) from public, anon, authenticated;

-- Ghi điểm cao nhất thành bài nộp đã chấm. Nộp tự động lúc hết giờ thì tính nộp đúng giờ
create or replace function public.assignment_exam_record(p_assignment uuid, p_student uuid, p_deadline timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare a assignments; v_best numeric; v_at timestamptz := case when p_deadline is not null and now() > p_deadline and now() <= p_deadline + interval '2 minutes' then p_deadline else now() end;
begin
  select * into a from assignments where id = p_assignment;
  v_best := (public.assignment_exam_tries(p_assignment, p_student)).best;
  if a.id is null or v_best is null then return; end if;
  perform set_config('app.exam_record', p_assignment::text, true);
  insert into submissions as s (org_id, assignment_id, student_id, status, score, submitted_at, graded_at)
    values (a.org_id, a.id, p_student, 'graded', round(v_best * a.max_score / 10, 2), v_at, now())
  on conflict (assignment_id, student_id) do update set
    score = excluded.score, graded_at = now(), status = 'graded',
    resubmitted_at = case when s.redo_from is not null then v_at end,
    submitted_at = case when s.redo_from is not null then s.submitted_at else least(s.submitted_at, v_at) end;
  perform set_config('app.exam_record', '', true);
end $$;
revoke all on function public.assignment_exam_record(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.assignment_exam_start(p_assignment uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a assignments; e practice_exams; t exam_attempts; v_st uuid := public.my_student_id(); v_redo timestamptz; v_q uuid[]; v_due timestamptz; v_end timestamptz;
begin
  if not public.is_student() or v_st is null then raise exception 'Chỉ học sinh làm được bài kiểm tra' using errcode = '42501'; end if;
  select * into a from assignments where id = p_assignment and class_id = public.my_class_id() and status <> 'draft' and opens_at <= now() and exam_id is not null;
  if a.id is null then raise exception 'Không tìm thấy bài kiểm tra dành cho em' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.id::text || v_st::text, 0));   -- bấm hai lần / hai máy: không thành hai lượt
  select * into e from practice_exams where id = a.exam_id;
  select s.redo_from into v_redo from submissions s where s.assignment_id = a.id and s.student_id = v_st;
  select * into t from exam_attempts where assignment_id = a.id and student_id = v_st and status = 'in_progress' order by started_at desc limit 1;
  if t.id is not null and (t.deadline is null or now() < t.deadline) and a.status = 'open' and t.started_at >= coalesce(v_redo, '-infinity') then
    return jsonb_build_object('attempt', t.id, 'deadline', t.deadline, 'questions', public.exam_paper(t), 'answers', t.answers, 'title', a.title);
  elsif t.id is not null then
    perform public.exam_submit(t.id, t.answers);
  end if;
  if a.status <> 'open' then raise exception 'Thầy cô đã đóng bài này' using errcode = '22023'; end if;
  -- Thầy cô cho làm lại sau khi đã hết hạn: bỏ qua hạn cũ
  v_due := case when v_redo is not null and v_redo > a.due_at then null else a.due_at end;
  if v_due is not null and now() >= v_due then raise exception 'Đã hết hạn làm bài này' using errcode = '22023'; end if;
  if a.max_attempts > 0 and (public.assignment_exam_tries(a.id, v_st)).tries >= a.max_attempts then raise exception 'Em đã hết lượt làm bài này' using errcode = '22023'; end if;
  v_q := public.exam_questions(e);
  v_end := least(now() + make_interval(mins => a.duration_min), v_due);   -- least bỏ qua null
  insert into exam_attempts (exam_id, assignment_id, student_id, org_id, questions, deadline) values (e.id, a.id, v_st, a.org_id, v_q, v_end) returning * into t;
  return jsonb_build_object('attempt', t.id, 'deadline', t.deadline, 'questions', public.exam_paper(t), 'answers', null, 'title', a.title);
end $$;
revoke all on function public.assignment_exam_start(uuid) from public, anon;
grant execute on function public.assignment_exam_start(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.exam_submit(p_attempt uuid, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a exam_attempts; e practice_exams; v_ok int := 0; v_total int; r record; v_given jsonb;
begin
  select * into a from exam_attempts where id = p_attempt for update;
  if not found or a.student_id is distinct from public.my_student_id() then
    raise exception 'Không tìm thấy lượt làm bài' using errcode = '42501';
  end if;
  if a.status = 'submitted' then return public.exam_result(a.id); end if;
  if p_answers is not null and (jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 50000) then raise exception 'Bài làm không hợp lệ' using errcode = '22023'; end if;
  select * into e from practice_exams where id = a.exam_id;
  v_total := cardinality(a.questions);
  for r in select q.id, q.answer from question_bank q where q.id = any(a.questions) loop
    v_given := coalesce(p_answers -> r.id::text, '[]'::jsonb);
    if jsonb_typeof(v_given) = 'array'
       and (select coalesce(array_agg(x::int order by x::int), '{}') from jsonb_array_elements_text(v_given) x where x ~ '^\d+$')
         = (select array_agg(x::int order by x::int) from jsonb_array_elements_text(r.answer) x) then
      v_ok := v_ok + 1;
    end if;
  end loop;
  update exam_attempts set answers = p_answers, status = 'submitted', submitted_at = now(), correct = v_ok, total = v_total,
    score = case when v_total > 0 then round(10.0 * v_ok / v_total, 1) end,
    late = a.deadline is not null and now() > a.deadline + interval '2 minutes'
  where id = a.id;
  if a.assignment_id is not null then perform public.assignment_exam_record(a.assignment_id, a.student_id, a.deadline); end if;
  return public.exam_result(a.id);
end $function$;

CREATE OR REPLACE FUNCTION public.exam_result(p_attempt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a exam_attempts; e practice_exams; v_reveal boolean; v_teacher boolean;
begin
  select * into a from exam_attempts where id = p_attempt;
  if not found or not (public.can_view_student(a.student_id) or (public.is_staff() and exists (select 1 from practice_exams x where x.id = a.exam_id and public.can_access_org(x.org_id)))) then raise exception 'Không tìm thấy lượt làm bài' using errcode = '42501'; end if;
  -- 234: bài kiểm tra đã giao cho lớp: nhân sự chỉ giáo viên của lớp và Ban giám hiệu xem được bài làm, đáp án theo thiết lập lúc giao
  if a.assignment_id is not null then
    v_teacher := a.assignment_id in (select public.my_class_assignment_ids());
    if public.is_staff() and not v_teacher then raise exception 'Không tìm thấy lượt làm bài' using errcode = '42501'; end if;
  end if;
  select * into e from practice_exams where id = a.exam_id;
  v_reveal := a.status = 'submitted' and case when a.assignment_id is not null then v_teacher or public.assignment_exam_reveal(a.assignment_id, a.student_id)
    else public.exam_reveal(e) or (public.is_staff() and public.can_access_org(e.org_id)) end;
  return jsonb_build_object('attempt', a.id, 'exam', e.title, 'status', a.status, 'score', a.score, 'correct', a.correct, 'total', a.total,
    'submitted_at', a.submitted_at, 'late', a.late, 'answers', a.answers, 'revealed', v_reveal,
    'questions', case when v_reveal then (select jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind,
        'answer', q.answer, 'explain', q.explain) order by o.n) from unnest(a.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid)
      else public.exam_paper(a) end);
end $function$;

-- Lượt làm bài kiểm tra đã giao: học sinh đó, phụ huynh, giáo viên của lớp và Ban giám hiệu (như bài nộp 231)
drop policy if exists exam_attempts_read on public.exam_attempts;
create policy exam_attempts_read on public.exam_attempts for select to authenticated using (
  case when assignment_id is null then can_view_student(student_id) or exists (select 1 from practice_exams e where e.id = exam_attempts.exam_id and is_staff() and can_access_org(e.org_id))
       when (select is_staff()) then assignment_id in (select my_class_assignment_ids())
       else can_view_student(student_id) end);

-- ===== 4. Bài nộp, thông báo, tệp =====
CREATE OR REPLACE FUNCTION public.guard_submission()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a assignments; pre text;
begin
  -- 234: bài kiểm tra làm trên máy: chỉ máy chủ ghi kết quả (assignment_exam_record), học sinh không tự nộp, tự sửa được
  if current_setting('app.exam_record', true) = new.assignment_id::text then return new; end if;
  if public.is_student() and exists (select 1 from assignments x where x.id = new.assignment_id and x.exam_id is not null) then
    raise exception 'Bài kiểm tra này làm trên máy, em bấm Bắt đầu làm' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then new.redo_from := old.redo_from; end if;
  if tg_op = 'INSERT' or new.files is distinct from old.files then
    if jsonb_typeof(new.files) is distinct from 'array' or jsonb_array_length(new.files) > 10 then
      raise exception 'Mỗi bài nộp tối đa 10 tệp' using errcode = '22023';
    end if;
    pre := new.org_id || '/' || new.assignment_id || '/' || coalesce(new.student_id, new.group_id) || '/';
    if exists (select 1 from jsonb_array_elements(new.files) f where jsonb_typeof(f) <> 'object' or coalesce(left(f->>'path', length(pre)), '') <> pre) then
      raise exception 'Tệp không thuộc bài nộp này' using errcode = '22023';
    end if;
  end if;
  if public.is_student() then
    if tg_op = 'INSERT' then
      new.status := 'submitted'; new.score := null; new.feedback := null; new.graded_at := null; new.graded_by := null;
      new.submitted_at := now(); new.resubmitted_at := null; new.rubric_scores := null;
    else
      if not exists (select 1 from assignments x where x.id = old.assignment_id and x.status = 'open') then
        raise exception 'Thầy cô đã đóng bài này, em không nộp được nữa' using errcode = '22023';
      end if;
      new.assignment_id := old.assignment_id; new.student_id := old.student_id; new.group_id := old.group_id; new.org_id := old.org_id;
      new.status := 'submitted'; new.score := old.score; new.feedback := old.feedback;
      new.graded_at := old.graded_at; new.graded_by := old.graded_by; new.rubric_scores := old.rubric_scores;
      if old.status = 'returned' or old.resubmitted_at is not null then new.submitted_at := old.submitted_at; new.resubmitted_at := now();
      else new.submitted_at := now(); new.resubmitted_at := null; end if;
    end if;
  else
    if tg_op = 'UPDATE' and new.status = 'returned' and old.status is distinct from 'returned' then
      new.score := null; new.rubric_scores := null; new.graded_at := null; new.graded_by := null; new.redo_from := now();
      return new;
    end if;
    if new.rubric_scores is not null and (tg_op = 'INSERT' or new.rubric_scores is distinct from old.rubric_scores) then
      select * into a from assignments where id = new.assignment_id;
      if a.rubric is null then raise exception 'Bài tập này không chấm theo tiêu chí' using errcode = '22023'; end if;
      new.score := coalesce(public.rubric_score(a.rubric, new.rubric_scores, a.max_score), new.score);
    end if;
    if tg_op = 'UPDATE' and new.score is distinct from old.score and new.score is not null then
      new.status := 'graded'; new.graded_at := now(); new.graded_by := coalesce(public.my_teacher_id(), new.graded_by);
    end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.notify_assignment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p uuid;
begin
  if new.status = 'open' and (tg_op = 'INSERT' or old.status is distinct from 'open') then
    for p in select profile_id from students where class_id = new.class_id and profile_id is not null loop
      perform public.notify_user(p, new.org_id, 'assignment', case when new.kind = 'quiz' then 'Bài kiểm tra mới: ' else 'Bài tập mới: ' end || new.title,
        case when new.opens_at > now() then 'Mở lúc ' || to_char(new.opens_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM') || '. ' else '' end || case when new.due_at is not null then 'Hạn nộp ' || to_char(new.due_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM') else 'Không giới hạn thời gian' end,
        'Bài tập', 'student', new.id);
    end loop;
  end if;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public.learning_file_readable(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (public.is_staff() and public.learning_file_org(p_name) in (select public.my_org_tree()))
    or (public.is_student() and public.learning_file_org(p_name) = public.my_org_id())
    or exists (select 1 from library_items i where i.kind = 'material' and i.status = 'published' and i.content->>'path' = p_name
                and (public.library_visible(i.id)
                     or (public.is_student() and (i.scope = 'public'
                          or (i.scope = 'children' and i.owner_org_id in (select public.my_ancestor_orgs()))
                          or (i.scope = 'selected' and exists (select 1 from library_targets t where t.item_id = i.id and t.org_id in (select public.my_scope_orgs())))))))
    or exists (select 1 from library_item_versions v join library_items i on i.id = v.item_id
                where v.content->>'path' = p_name and public.library_visible(i.id))
    or exists (select 1 from course_lessons l where l.path = p_name and public.course_visible(l.course_id))
    or exists (select 1 from course_lessons l join library_items i on i.id = l.library_item_id
                where i.content->>'path' = p_name and i.status = 'published' and public.course_visible(l.course_id))
    -- 106: tài liệu tập huấn (nội dung của chương trình tập huấn đã phát hành), chỉ nhân sự; 222: gói KDI chỉ đơn vị đang có gói / có đợt (kể cả bản trường đang giữ)
    or (public.is_staff() and exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                where p.status in ('published', 'superseded') and u.detail->'docs' @> jsonb_build_array(jsonb_build_object('file', p_name))
                  and (not p.is_package or p.org_id is distinct from public.platform_org_id() or public.is_platform_admin()
                       or p.org_id = public.my_org_id() or p.id in (select public.my_training_program_ids())))
        )
    -- 164: tệp nội dung chủ đề của khung chương trình KDI; 184: nhân sự trường chỉ tải chủ đề thuộc gói đang dùng
    or (public.is_staff() and exists (select 1 from program_topic_items x where x.file_path = p_name) and public.topic_file_allowed(p_name))
    -- 206: ảnh sản phẩm của chủ đề, cùng quyền với nội dung chủ đề (201: KDI tất cả; trường, Sở chủ đề thuộc gói đang dùng)
    or (public.is_staff() and exists (select 1 from program_topics t where p_name = any(t.product_images) and public.topic_content_allowed(t.id)))
    -- 225: học sinh mở tệp phiếu học tập, bài giảng của chủ đề lớp mình học
    or (public.is_student() and exists (select 1 from program_topic_items x where x.file_path = p_name and x.kind in ('lecture', 'worksheet')
                and x.topic_id in (select public.my_student_topic_ids())))
    -- 231: học sinh mở tệp phiếu thầy cô đã giao cho lớp mình (kể cả khi KDI đã ban hành bản mới của chủ đề)
    or (public.is_student() and exists (select 1 from assignments a where a.class_id = public.my_class_id() and a.status <> 'draft' and (a.kind <> 'quiz' or a.opens_at <= now()) and a.source->>'file_path' = p_name)), false)
$function$;

-- Danh sách bài tập: thêm mã đề và thiết lập làm bài (cột mới phải nằm cuối)
create or replace view public.assignment_overview with (security_invoker = true) as
select a.id, a.org_id, a.teacher_id, a.class_id, a.topic_id, a.lesson_id, a.title, a.kind, a.subject, a.instructions, a.max_score, a.group_mode,
  a.opens_at, a.due_at, a.status, a.created_at,
  c.name as class_name,
  case when a.group_mode then (select count(*) from student_groups g where g.class_id = a.class_id)
       else (select count(*) from students s where s.class_id = a.class_id and coalesce(s.status,'studying') = 'studying') end as target_count,
  n.submitted as submitted_count, n.graded as graded_count, n.late as late_count,
  a.topic_item_id, a.source, n.returned as returned_count, a.exam_id
from assignments a join classes c on c.id = a.class_id cross join lateral public.assignment_counts(a.id) n;
grant select on public.assignment_overview to authenticated;

notify pgrst, 'reload schema';
