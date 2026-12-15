-- 218 (chốt 15/12): khoá học "Không cho tua video" + tốc độ phát tối đa; học theo thứ tự khoá TỪNG BÀI và kiểm tra trên máy chủ.
--  • courses.no_seek: học sinh không tua video YouTube vượt phần đã xem (giao diện chặn qua IFrame API).
--  • courses.max_rate: tốc độ phát tối đa (null = không giới hạn).
--  • course_lesson_unlocked(bài, học sinh): khoá không học theo thứ tự → luôn mở; có → mọi bài đứng trước (thứ tự chủ đề, rồi thứ tự bài;
--    bài chưa xếp chủ đề đứng cuối, như groupLessons) đã có trong course_progress.
--  • Ghi "đã học" (course_progress_mark): bài phải đang mở; bài đề luyện phải có lượt nộp đạt Điểm cần đạt (pass_pct, 0 = nộp là xong).
--  • exam_in_my_course (bản 216, có khối): đề chỉ làm được qua khoá khi bài đề đó đang mở (đề giao thẳng cho học sinh không đổi).
alter table courses add column if not exists no_seek boolean not null default false;
alter table courses add column if not exists max_rate numeric(3,2) check (max_rate is null or max_rate between 0.25 and 2);

create or replace function public.course_lesson_unlocked(p_lesson uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  with me as (
    select l.course_id, coalesce(t.position, 2147483647) as tp, l.position as lp, c.sequential
    from course_lessons l join courses c on c.id = l.course_id
    left join course_topics t on t.id = l.topic_id and t.course_id = l.course_id
    where l.id = p_lesson)
  select coalesce((select not me.sequential or not exists (
      select 1 from course_lessons l
      left join course_topics t on t.id = l.topic_id and t.course_id = l.course_id
      where l.course_id = me.course_id and l.id <> p_lesson
        and (coalesce(t.position, 2147483647), l.position) < (me.tp, me.lp)
        and not exists (select 1 from course_progress p where p.lesson_id = l.id and p.student_id = p_student))
    from me), false)
$$;

create or replace function public.course_exam_passed(p_lesson uuid, p_student uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select l.kind <> 'exam' or exists (
      select 1 from exam_attempts a join practice_exams e on e.id = a.exam_id
      where a.exam_id = l.exam_id and a.student_id = p_student and a.status = 'submitted'
        and (e.pass_pct = 0 or coalesce(a.correct, 0) * 100 >= e.pass_pct * nullif(a.total, 0)))
    from course_lessons l where l.id = p_lesson), false)
$$;
revoke all on function public.course_lesson_unlocked(uuid, uuid), public.course_exam_passed(uuid, uuid) from public, anon;
grant execute on function public.course_lesson_unlocked(uuid, uuid), public.course_exam_passed(uuid, uuid) to authenticated;

drop policy if exists course_progress_mark on course_progress;
create policy course_progress_mark on course_progress for insert to authenticated
  with check (student_id = public.my_student_id()
    and exists (select 1 from course_lessons l where l.id = lesson_id and public.course_visible(l.course_id))
    and public.course_lesson_unlocked(lesson_id, student_id)
    and public.course_exam_passed(lesson_id, student_id));

create or replace function public.exam_in_my_course(p_exam uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_student() and exists (select 1 from course_lessons l join courses c on c.id = l.course_id
    where l.kind = 'exam' and l.exam_id = p_exam and c.status = 'published'
      and public.content_for_me_g(c.org_id, c.shared, c.class_ids, c.group_ids, c.student_ids, c.grades)
      and public.course_lesson_unlocked(l.id, public.my_student_id()))
$$;
