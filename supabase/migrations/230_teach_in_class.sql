-- 230: Dạy trên lớp từ bài giảng của chủ đề (chốt 16/12).
-- Trước đây phiên lớp (class_sessions) chỉ nhận bài giảng của trường (lesson_plans), nên muốn dạy bài KDI phải chép về.
--  • Phiên lớp ghi thêm chủ đề và nguồn bài: bài giảng tương tác KDI (library_items) hoặc tệp / link của phần Bài giảng (program_topic_items).
--  • start_class_lesson: mở lớp từ một trong ba nguồn, kiểm tra quyền đọc theo gói của trường như Học liệu.
--  • class_session_content: giáo viên của lớp và học sinh đã vào lớp đọc nội dung đang chiếu (học sinh không đọc thẳng kho học liệu).

alter table public.class_sessions
  add column if not exists topic_id uuid references public.program_topics(id) on delete set null,
  add column if not exists library_item_id uuid references public.library_items(id) on delete set null,
  add column if not exists topic_item_id uuid references public.program_topic_items(id) on delete set null;

-- Nguồn bài không đổi được giữa phiên
create or replace function public.guard_class_session() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    new.pin := old.pin; new.class_id := old.class_id; new.org_id := old.org_id; new.teacher_id := old.teacher_id;
    new.started_at := old.started_at;
    new.lesson_plan_id := old.lesson_plan_id; new.topic_id := old.topic_id;
    new.library_item_id := old.library_item_id; new.topic_item_id := old.topic_item_id;
    if old.status = 'ended' then new.status := 'ended'; end if;
    if new.status = 'ended' and old.status = 'live' then new.ended_at := now(); end if;
  end if;
  return new;
end $$;

create or replace function public.start_class_lesson(p_class uuid, p_title text default '', p_plan uuid default null,
  p_library uuid default null, p_item uuid default null, p_topic uuid default null, p_teacher uuid default null)
returns class_sessions
language plpgsql security definer set search_path = public as $$
declare s class_sessions; v_org uuid; v_teacher uuid := public.my_teacher_id(); v_topic uuid := p_topic; v_name text; tries int := 0; v_kdi boolean := public.is_platform_admin();
begin
  if not public.teaches_class(p_class) then raise exception 'Bạn không dạy lớp này' using errcode = '42501'; end if;
  if num_nonnulls(p_plan, p_library, p_item) > 1 then raise exception 'Chỉ chọn một bài giảng'; end if;
  select org_id into v_org from classes where id = p_class;

  if p_plan is not null then
    select title, coalesce(topic_id, v_topic) into v_name, v_topic from lesson_plans where id = p_plan and org_id = v_org;
    if not found then raise exception 'Bài giảng không thuộc trường này' using errcode = '42501'; end if;
  elsif p_library is not null then
    select title, topic_id into v_name, v_topic from library_items
     where id = p_library and kind = 'lesson' and status = 'published' and public.library_visible(id)
       and (topic_id is null or v_kdi or topic_id in (select public.my_topic_ids()));
    if not found then raise exception 'Bài giảng chưa ban hành hoặc không thuộc gói của trường' using errcode = '42501'; end if;
  elsif p_item is not null then
    select title, topic_id into v_name, v_topic from program_topic_items
     where id = p_item and kind = 'lecture' and (v_kdi or topic_id in (select public.my_topic_ids()));
    if not found then raise exception 'Bài giảng chưa ban hành hoặc không thuộc gói của trường' using errcode = '42501'; end if;
  elsif p_topic is not null then
    if not (v_kdi or p_topic in (select public.my_topic_ids())) then raise exception 'Chủ đề không thuộc gói của trường' using errcode = '42501'; end if;
    select title into v_name from program_topics where id = p_topic;
  end if;

  -- Quản trị trường xem như giáo viên: phiên đứng tên giáo viên đang xem
  if v_teacher is null and p_teacher is not null and public.is_admin() then
    select id into v_teacher from teachers where id = p_teacher and org_id = v_org;
  end if;

  update class_sessions set status = 'ended', ended_at = now() where class_id = p_class and status = 'live';
  loop
    begin
      insert into class_sessions (org_id, teacher_id, class_id, lesson_plan_id, library_item_id, topic_item_id, topic_id, title, pin)
        values (v_org, v_teacher, p_class, p_plan, p_library, p_item, v_topic, coalesce(nullif(trim(p_title), ''), v_name, 'Tiết học STEM'),
                lpad((floor(random() * 1000000))::int::text, 6, '0'))
        returning * into s;
      return s;
    exception when unique_violation then
      tries := tries + 1; if tries > 20 then raise; end if;
    end;
  end loop;
end $$;
revoke all on function public.start_class_lesson(uuid, text, uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.start_class_lesson(uuid, text, uuid, uuid, uuid, uuid, uuid) to authenticated;

-- Nội dung đang chiếu. Học sinh: chỉ khi đã vào lớp bằng mã và tiết còn mở; tệp / link không gửi cho học sinh (theo dõi trên màn chiếu).
create or replace function public.class_session_content(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s class_sessions; v_staff boolean; r jsonb;
begin
  select * into s from class_sessions where id = p_session;
  if s.id is null then return null; end if;
  v_staff := public.teaches_class(s.class_id) or (public.is_staff() and s.org_id in (select public.my_org_tree()));
  if not v_staff and not (s.status = 'live' and exists (select 1 from class_session_attendance a where a.session_id = s.id and a.student_id = public.my_student_id())) then
    raise exception 'Bạn chưa vào lớp này' using errcode = '42501';
  end if;
  if s.lesson_plan_id is not null then
    select jsonb_build_object('kind', 'plan', 'title', title, 'program', program, 'slides', slides, 'lesson', lesson) into r from lesson_plans where id = s.lesson_plan_id;
  elsif s.library_item_id is not null then
    select jsonb_build_object('kind', 'library', 'title', title, 'program', program, 'slides', coalesce(content->'slides', '[]'::jsonb), 'lesson', content->'lesson') into r
      from library_items where id = s.library_item_id;
  elsif s.topic_item_id is not null then
    select jsonb_build_object('kind', 'item', 'title', title) || case when v_staff then jsonb_build_object('item', to_jsonb(i)) else '{}'::jsonb end into r
      from program_topic_items i where id = s.topic_item_id;
  end if;
  return coalesce(r, jsonb_build_object('kind', 'none', 'title', s.title));
end $$;
revoke all on function public.class_session_content(uuid) from public, anon;
grant execute on function public.class_session_content(uuid) to authenticated;
