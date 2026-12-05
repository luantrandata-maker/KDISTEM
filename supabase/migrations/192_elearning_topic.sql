-- 192: E-learning gắn chủ đề của chương trình (program_topics), như bài giảng (191). Chốt 05/12/2026.
--   question_bank.program_topic_id, practice_exams.program_topic_id. Cột chữ question_bank.topic giữ lại: có chủ đề thì tự lấy tên chủ đề
--   (các thống kê Câu hỏi khó, Nội dung cần ôn, bài ôn của học sinh vẫn nhóm theo tên).
--   Thống kê lọc được nhiều đề, nhiều lớp (bản *_m nhận mảng).

alter table question_bank add column if not exists program_topic_id uuid references program_topics(id) on delete set null;
alter table practice_exams add column if not exists program_topic_id uuid references program_topics(id) on delete set null;
create index if not exists question_bank_ptopic on question_bank (program_topic_id) where program_topic_id is not null;
create index if not exists practice_exams_ptopic on practice_exams (program_topic_id) where program_topic_id is not null;
comment on column question_bank.program_topic_id is 'Chủ đề của chương trình (192); topic (chữ) tự lấy theo tên chủ đề';
comment on column practice_exams.program_topic_id is 'Đề luyện cho chủ đề (192)';

create or replace function public.question_bank_topic_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.program_topic_id is not null then
    select title into new.topic from program_topics where id = new.program_topic_id;
  end if;
  return new;
end $$;
drop trigger if exists question_bank_topic_fill on question_bank;
create trigger question_bank_topic_fill before insert or update of program_topic_id, topic on question_bank
  for each row execute function public.question_bank_topic_fill();

-- Dữ liệu cũ: câu hỏi ghi tên chủ đề trùng đúng một chủ đề của chương trình thì gắn luôn
update question_bank q set program_topic_id = m.id
  from (select lower(btrim(title)) as k, min(id::text)::uuid as id from program_topics group by 1 having count(*) = 1) m
 where q.program_topic_id is null and q.topic is not null and lower(btrim(q.topic)) = m.k;
-- Đề đang là "Bài kiểm tra" của một chủ đề trong Học liệu thì gắn chủ đề đó
update practice_exams e set program_topic_id = i.topic_id
  from (select exam_id, min(topic_id::text)::uuid as topic_id from program_topic_items where kind = 'test' and exam_id is not null group by 1) i
 where e.program_topic_id is null and e.id = i.exam_id;

-- ===== Thống kê lọc nhiều đề / nhiều lớp =====
create or replace function public.elearning_answers_m(p_exams uuid[], p_classes uuid[], p_days int)
returns table (attempt_id uuid, student_id uuid, class_id uuid, org_id uuid, question_id uuid, subject text, grade int, topic text,
               level text, stem text, correct boolean, submitted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.student_id, s.class_id, t.org_id, q.id, q.subject, q.grade, coalesce(nullif(trim(q.topic), ''), 'Chưa phân chủ đề'),
         q.level, q.stem, public.answer_is_correct(t.answers -> q.id::text, q.answer), t.submitted_at
    from exam_attempts t join students s on s.id = t.student_id
         cross join lateral unnest(t.questions) qid join question_bank q on q.id = qid
   where t.status = 'submitted' and public.is_staff()
     and (t.org_id in (select public.my_org_tree()) or exists (select 1 from practice_exams e where e.id = t.exam_id and e.org_id in (select public.my_org_tree())))
     and (coalesce(cardinality(p_exams), 0) = 0 or t.exam_id = any(p_exams))
     and (coalesce(cardinality(p_classes), 0) = 0 or s.class_id = any(p_classes))
     and (p_days is null or t.submitted_at >= now() - make_interval(days => p_days))
$$;
revoke all on function public.elearning_answers_m(uuid[], uuid[], int) from public, anon, authenticated;

create or replace function public.elearning_hard_questions_m(p_exams uuid[] default null, p_classes uuid[] default null, p_days int default 180, p_min int default 3)
returns table (question_id uuid, stem text, subject text, grade int, topic text, level text, shown int, correct int, rate numeric,
               students int, wrong_option jsonb)
language sql stable security definer set search_path = public as $$
  with a as (select * from public.elearning_answers_m(p_exams, p_classes, p_days))
  select a.question_id, left(min(a.stem), 300), min(a.subject), min(a.grade), min(a.topic), min(a.level), count(*)::int,
         count(*) filter (where a.correct)::int, round(100.0 * count(*) filter (where a.correct) / count(*), 0),
         count(distinct a.student_id)::int,
         (select jsonb_build_object('index', x.v, 'label', q.options ->> x.v, 'times', x.n) from question_bank q,
            lateral (select v::int as v, count(*) as n from exam_attempts t2 cross join lateral jsonb_array_elements_text(coalesce(t2.answers -> q.id::text, '[]')) v
                      where t2.id in (select b.attempt_id from a b where b.question_id = q.id)
                        and v ~ '^\d+$' and not (q.answer @> to_jsonb(v::int))
                      group by v::int order by count(*) desc limit 1) x
           where q.id = a.question_id)
    from a
   group by a.question_id
  having count(*) >= greatest(coalesce(p_min, 1), 1)
   order by 9, 7 desc
$$;

create or replace function public.elearning_topic_stats_m(p_exams uuid[] default null, p_classes uuid[] default null, p_days int default 180)
returns table (subject text, grade int, topic text, level text, questions int, answers int, rate numeric, students int, weak_students int)
language sql stable security definer set search_path = public as $$
  with a as (select * from public.elearning_answers_m(p_exams, p_classes, p_days)),
  per_student as (
    select a.subject, a.grade, a.topic, a.level, a.student_id, avg(case when a.correct then 1.0 else 0 end) as r
      from a group by 1, 2, 3, 4, 5)
  select a.subject, a.grade, a.topic, a.level, count(distinct a.question_id)::int, count(*)::int,
         round(100.0 * count(*) filter (where a.correct) / count(*), 0), count(distinct a.student_id)::int,
         (select count(*)::int from per_student p where p.subject = a.subject and p.grade is not distinct from a.grade
             and p.topic = a.topic and p.level = a.level and p.r < 0.5)
    from a group by a.subject, a.grade, a.topic, a.level
   order by 7, 6 desc
$$;
revoke all on function public.elearning_hard_questions_m(uuid[], uuid[], int, int), public.elearning_topic_stats_m(uuid[], uuid[], int) from public, anon;
grant execute on function public.elearning_hard_questions_m(uuid[], uuid[], int, int), public.elearning_topic_stats_m(uuid[], uuid[], int) to authenticated;
