-- 265 (chốt 24/12, soát luồng C5; soạn với số 263, đổi số vì 263, 264 đã có): ngân hàng câu hỏi dùng chung PH1–PH2 có Đối tượng: Học sinh · Nhà giáo · Cả hai.
-- • E-learning chỉ dùng câu Học sinh / Cả hai; Học liệu đào tạo chỉ dùng câu Nhà giáo / Cả hai (danh sách, ma trận, bốc câu lúc làm bài).
-- • Câu Nhà giáo chỉ người soạn đào tạo (KDI, quyền training.edit) đọc được: giáo viên không xem được đáp án đề đào tạo.
-- • Câu đã chọn sẵn trong đề giữ nguyên dù đối tượng khác (tác giả chọn).

alter table public.question_bank add column if not exists audience text not null default 'student';
do $$ begin
  alter table public.question_bank add constraint question_bank_audience_check check (audience in ('student', 'teacher', 'both'));
exception when duplicate_object then null; end $$;
create index if not exists question_bank_audience on public.question_bank (audience);

-- Tự gán theo nơi đang dùng: đề đào tạo → Nhà giáo; đề luyện / khoá học / bài kiểm tra của chủ đề (practice_exams) → Học sinh;
-- cả hai bên hoặc chưa dùng ở đâu → Cả hai
with t as (
  select distinct x::uuid as id from (
    select jsonb_path_query(detail, 'strict $.**.qids[*]') #>> '{}' as x from training_program_units where detail is not null
    union all select jsonb_path_query(final_exam, 'strict $.**.qids[*]') #>> '{}' from training_programs where final_exam is not null
    union all select jsonb_path_query(coalesce(final, '{}') || jsonb_build_object('t', tests), 'strict $.**.qids[*]') #>> '{}' from training_plan_exams
    union all select unnest(qids)::text from training_practice_exams) s where x ~ '^[0-9a-f-]{36}$'),
s as (select distinct unnest(question_ids) as id from practice_exams)
update public.question_bank q set audience = case
    when q.id in (select id from t) and q.id not in (select id from s) then 'teacher'
    when q.id in (select id from s) and q.id not in (select id from t) then 'student'
    else 'both' end;

-- Người đọc được câu Nhà giáo
create or replace function public.qbank_teacher_reader() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or public.has_perm('training', 'edit')
$$;
grant execute on function public.qbank_teacher_reader() to authenticated;

-- Bên đang bốc câu (đặt trong giao dịch bởi hàm đào tạo); mặc định Học sinh
create or replace function public.q_aud_ok(a text) returns boolean
language sql stable set search_path = public as $$
  select a = 'both' or a = coalesce(nullif(current_setting('app.qaud', true), ''), 'student')
$$;

drop policy if exists question_bank_read on public.question_bank;
create policy question_bank_read on public.question_bank for select using (
  public.is_staff() and (public.can_access_org(org_id) or (shared and (org_id in (select public.my_ancestor_orgs()) or public.is_platform_org(org_id))))
  and (audience <> 'teacher' or public.qbank_teacher_reader()));


CREATE OR REPLACE FUNCTION public.exam_pick_multi(p_org uuid, p_subjects text[], p_grades integer[], p_matrix jsonb, p_qids uuid[], p_shuffle boolean)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; v uuid[] := '{}'; s text[];
begin
  if p_qids is not null and cardinality(p_qids) > 0 then
    v := array(select q.id from unnest(p_qids) with ordinality o(id, n) join question_bank q on q.id = o.id where q.status <> 'retired' order by o.n);
  end if;
  for r in select * from jsonb_array_elements(case when jsonb_typeof(p_matrix) = 'array' then p_matrix else '[]'::jsonb end) loop
    s := case when nullif(btrim(r ->> 'subject'), '') is not null then array[btrim(r ->> 'subject')] else p_subjects end;
    v := v || array(select q.id from question_bank q
      where q.status = 'ready' and public.bank_usable(q.org_id, q.shared, p_org)
        and public.q_fits(q.subject, q.grades, s, p_grades)
        and (coalesce(r ->> 'topic', '') = '' or q.topic = r ->> 'topic')
        and (coalesce(r ->> 'level', '') = '' or q.level = r ->> 'level')
        and public.q_aud_ok(q.audience)
        and not q.id = any(v)
      order by random() limit (r ->> 'count')::int);
  end loop;
  if p_shuffle then v := array(select x from unnest(v) x order by random()); end if;
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.training_practice_start(p_exam uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.my_teacher_id(); x training_practice_exams; a training_practice_attempts; v_q uuid[];
begin
  perform set_config('app.qaud', 'teacher', true);   -- 263: bốc câu Nhà giáo / Cả hai
  if v_teacher is null then raise exception 'Tài khoản chưa liên kết hồ sơ giáo viên' using errcode = '42501'; end if;
  if not public.training_practice_visible(p_exam, v_teacher) then raise exception 'Bạn không làm được đề luyện này' using errcode = '42501'; end if;
  select * into x from training_practice_exams where id = p_exam;
  select * into a from training_practice_attempts where exam_id = p_exam and teacher_id = v_teacher and submitted_at is null
     and (deadline is null or deadline > now()) order by started_at desc limit 1;
  if a.id is null then
    if x.attempts > 0 and (select count(*) from training_practice_attempts where exam_id = p_exam and teacher_id = v_teacher and submitted_at is not null) >= x.attempts then
      raise exception 'Bạn đã hết số lượt làm đề luyện này' using errcode = '22023';
    end if;
    v_q := public.exam_pick_multi(x.org_id, x.subjects, x.grades, x.matrix, x.qids, x.shuffle);
    if coalesce(cardinality(v_q), 0) = 0 then raise exception 'Đề luyện chưa có câu hỏi dùng được' using errcode = '22023'; end if;
    insert into training_practice_attempts (exam_id, teacher_id, questions, deadline)
    values (p_exam, v_teacher, v_q, case when x.minutes is not null then now() + make_interval(mins => x.minutes) end)
    returning * into a;
  end if;
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'questions',
    (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind) order by o.n), '[]'::jsonb)
       from unnest(a.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid));
end $function$;

CREATE OR REPLACE FUNCTION public.training_final_start(p_plan uuid, p_program uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.training_learner(p_plan); f record; g training_programs; a training_final_attempts; v_max int; v_q uuid[];
        v_led boolean; w training_exam_windows;
begin
  perform set_config('app.qaud', 'teacher', true);   -- 263: bốc câu Nhà giáo / Cả hai
  select * into f from public.training_final_programs(p_plan, v_teacher) x where x.program_id = p_program;
  if f.program_id is null then raise exception 'Chương trình này không có đề cuối khoá cho bạn' using errcode = '22023'; end if;
  v_led := public.training_exam_gate(p_plan, null, p_program, v_teacher);
  if not v_led and not f.ready then raise exception 'Học xong mọi nội dung của chương trình rồi mới làm đề cuối khoá' using errcode = '22023'; end if;
  select * into g from training_programs where id = p_program;
  select * into a from training_final_attempts where plan_id = p_plan and program_id = p_program and teacher_id = v_teacher
     and submitted_at is null and (deadline is null or deadline > now()) order by started_at desc limit 1;
  if a.id is null then
    v_max := coalesce((f.exam ->> 'attempts')::int, 0);
    if v_max > 0 then v_max := v_max + coalesce((select extra_attempts from training_results where plan_id = p_plan and teacher_id = v_teacher), 0); end if;
    if v_max > 0 and (select count(*) from training_final_attempts where plan_id = p_plan and program_id = p_program and teacher_id = v_teacher
                        and submitted_at is not null) >= v_max then
      raise exception 'Bạn đã hết số lượt làm đề cuối khoá' using errcode = '22023';
    end if;
    v_q := public.exam_pick_multi(case when exists (select 1 from training_plan_exams e where e.plan_id = p_plan and e.program_id = p_program and e.final is not null)
                                          then (select org_id from training_plans where id = p_plan) else g.org_id end, public.exam_spec_subjects(f.exam), public.exam_spec_grades(f.exam), f.exam -> 'matrix',
             array(select x::uuid from jsonb_array_elements_text(coalesce(f.exam -> 'qids', '[]'::jsonb)) x), coalesce((f.exam ->> 'shuffle')::boolean, true));
    if coalesce(cardinality(v_q), 0) = 0 then raise exception 'Đề cuối khoá chưa có câu hỏi dùng được' using errcode = '22023'; end if;
    if v_led then w := public.training_exam_window_for(p_plan, null, p_program, v_teacher); end if;
    insert into training_final_attempts (plan_id, program_id, teacher_id, questions, deadline)
    values (p_plan, p_program, v_teacher, v_q,
            nullif(least(coalesce(now() + make_interval(mins => (f.exam ->> 'minutes')::int), 'infinity'::timestamptz), coalesce(w.closes_at, 'infinity'::timestamptz)), 'infinity'::timestamptz))
    returning * into a;
  end if;
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'questions',
    (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind) order by o.n), '[]'::jsonb)
       from unnest(a.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid));
end $function$;

CREATE OR REPLACE FUNCTION public.exam_preview(p_org uuid, p_spec jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_kind text := coalesce(p_spec ->> 'kind', 'pick'); v_q uuid[] := '{}'; v_ids uuid[]; v_n int; k text; v_need int;
        v_subjects text[]; v_grades int[];
begin
  if p_spec ->> 'aud' = 'teacher' then   -- 263: làm thử đề đào tạo bốc câu Nhà giáo / Cả hai
    if not public.qbank_teacher_reader() then raise exception 'Không có quyền xem câu hỏi dành cho nhà giáo' using errcode = '42501'; end if;
    perform set_config('app.qaud', 'teacher', true);
  end if;
  if not (public.is_platform_admin() or (public.is_staff() and public.can_access_org(p_org))) then
    raise exception 'Không có quyền làm thử đề của đơn vị này' using errcode = '42501';
  end if;
  if p_spec is null or jsonb_typeof(p_spec) <> 'object' or length(p_spec::text) > 50000 then
    raise exception 'Cấu hình đề không hợp lệ' using errcode = '22023';
  end if;
  v_subjects := public.exam_spec_subjects(p_spec); v_grades := public.exam_spec_grades(p_spec);
  v_ids := array(select x::uuid from jsonb_array_elements_text(case when jsonb_typeof(p_spec -> 'qids') = 'array' then p_spec -> 'qids' else '[]'::jsonb end) x
                  where x ~* '^[0-9a-f-]{36}$' limit 500);
  if v_kind = 'sample' then
    v_n := least(coalesce(case when (p_spec ->> 'count') ~ '^\d+$' then (p_spec ->> 'count')::int end, 200), 200);
    v_q := array(select q.id from question_bank q where q.id = any(v_ids) and q.status <> 'retired' order by random() limit v_n);
  elsif v_kind = 'levels' then
    v_n := least(coalesce(case when (p_spec ->> 'count') ~ '^\d+$' then (p_spec ->> 'count')::int end, 0), 200);
    for k, v_need in select key, value::int from jsonb_each_text(case when jsonb_typeof(p_spec -> 'levels') = 'object' then p_spec -> 'levels' else '{}'::jsonb end)
                      where value ~ '^\d{1,3}$' loop
      v_q := v_q || array(select q.id from question_bank q
        where q.status = 'ready' and q.level = k and public.bank_usable(q.org_id, q.shared, p_org)
          and public.q_fits(q.subject, q.grades, v_subjects, v_grades)
          and (coalesce(jsonb_array_length(case when jsonb_typeof(p_spec -> 'topics') = 'array' then p_spec -> 'topics' end), 0) = 0
               or q.topic in (select jsonb_array_elements_text(p_spec -> 'topics')))
          and not q.id = any(v_q)
        order by random() limit v_need);
    end loop;
    if cardinality(v_q) < v_n then
      v_q := v_q || array(select q.id from question_bank q
        where q.status = 'ready' and public.bank_usable(q.org_id, q.shared, p_org)
          and public.q_fits(q.subject, q.grades, v_subjects, v_grades)
          and (coalesce(jsonb_array_length(case when jsonb_typeof(p_spec -> 'topics') = 'array' then p_spec -> 'topics' end), 0) = 0
               or q.topic in (select jsonb_array_elements_text(p_spec -> 'topics')))
          and not q.id = any(v_q)
        order by random() limit v_n - cardinality(v_q));
    end if;
    v_q := v_q[1:v_n];
  else
    if not public.exam_matrix_ok(p_spec -> 'matrix') then raise exception 'Ma trận đề không hợp lệ' using errcode = '22023'; end if;
    v_q := public.exam_pick_multi(p_org, v_subjects, v_grades, p_spec -> 'matrix', v_ids, coalesce((p_spec ->> 'shuffle')::boolean, false));
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind, 'answer', q.answer,
                                                       'explain', q.explain, 'topic', q.topic, 'level', q.level, 'subject', q.subject, 'grade', q.grade, 'grades', q.grades) order by o.n)
                     from unnest(v_q) with ordinality o(qid, n) join question_bank q on q.id = o.qid
                    where public.bank_usable(q.org_id, q.shared, p_org) or public.is_platform_admin() or public.can_access_org(q.org_id)), '[]'::jsonb);
end $function$;

-- Đếm câu cho ma trận / danh sách môn: thêm bên (p_aud)
drop function if exists public.exam_bank_stats_multi(uuid, text[], integer[]);
drop function if exists public.exam_bank_stats(uuid, text, integer);
drop function if exists public.exam_bank_subjects(uuid);
create function public.exam_bank_aud_check(p_org uuid, p_aud text) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_platform_admin() or (public.is_staff() and public.can_access_org(p_org))) then
    raise exception 'Không có quyền xem ngân hàng câu hỏi của đơn vị này' using errcode = '42501';
  end if;
  if p_aud not in ('student', 'teacher') then raise exception 'Đối tượng không hợp lệ' using errcode = '22023'; end if;
  if p_aud = 'teacher' and not public.qbank_teacher_reader() then
    raise exception 'Không có quyền xem câu hỏi dành cho nhà giáo' using errcode = '42501';
  end if;
end $$;
revoke all on function public.exam_bank_aud_check(uuid, text) from public, anon, authenticated;

create function public.exam_bank_stats_multi(p_org uuid, p_subjects text[], p_grades integer[] default '{}', p_aud text default 'student')
returns table(subject text, topic text, level text, n integer)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.exam_bank_aud_check(p_org, p_aud);
  return query select q.subject, coalesce(q.topic, ''), q.level, count(*)::int from question_bank q
    where q.status = 'ready' and public.bank_usable(q.org_id, q.shared, p_org) and q.audience in (p_aud, 'both')
      and public.q_fits(q.subject, q.grades, p_subjects, p_grades)
    group by 1, 2, 3 order by 1, 2, 3;
end $$;
create function public.exam_bank_stats(p_org uuid, p_subject text, p_grade integer default null, p_aud text default 'student')
returns table(topic text, level text, n integer)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.exam_bank_aud_check(p_org, p_aud);
  return query select coalesce(q.topic, ''), q.level, count(*)::int from question_bank q
    where q.status = 'ready' and public.bank_usable(q.org_id, q.shared, p_org) and q.audience in (p_aud, 'both')
      and (nullif(p_subject, '') is null or q.subject = p_subject) and (p_grade is null or p_grade = any(q.grades))
    group by 1, 2 order by 1, 2;
end $$;
create function public.exam_bank_subjects(p_org uuid, p_aud text default 'student')
returns table(subject text, n integer)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.exam_bank_aud_check(p_org, p_aud);
  return query select q.subject, count(*)::int from question_bank q
    where q.status = 'ready' and public.bank_usable(q.org_id, q.shared, p_org) and q.audience in (p_aud, 'both') group by 1 order by 1;
end $$;
revoke all on function public.exam_bank_stats_multi(uuid, text[], integer[], text), public.exam_bank_stats(uuid, text, integer, text), public.exam_bank_subjects(uuid, text) from public, anon;
grant execute on function public.exam_bank_stats_multi(uuid, text[], integer[], text), public.exam_bank_stats(uuid, text, integer, text), public.exam_bank_subjects(uuid, text) to authenticated;

-- Câu đang dùng ở đề của bên kia (để hỏi lại khi đổi đối tượng)
create or replace function public.qbank_used_in(p_ids uuid[]) returns table (id uuid, student int, teacher int)
language sql stable security definer set search_path = public as $$
  with t as (
    select x::uuid as id from (
      select jsonb_path_query(detail, 'strict $.**.qids[*]') #>> '{}' as x from training_program_units where detail is not null
      union all select jsonb_path_query(final_exam, 'strict $.**.qids[*]') #>> '{}' from training_programs where final_exam is not null
      union all select jsonb_path_query(coalesce(final, '{}') || jsonb_build_object('t', tests), 'strict $.**.qids[*]') #>> '{}' from training_plan_exams
      union all select unnest(qids)::text from training_practice_exams) s where x ~ '^[0-9a-f-]{36}$'),
  s as (select unnest(question_ids) as id from practice_exams)
  select i, (select count(*)::int from s where s.id = i), (select count(*)::int from t where t.id = i)
    from unnest(p_ids) i where exists (select 1 from question_bank q where q.id = i)
$$;
revoke all on function public.qbank_used_in(uuid[]) from public, anon;
grant execute on function public.qbank_used_in(uuid[]) to authenticated;

notify pgrst, 'reload schema';
