-- 270 (24/12): Bình chọn / bảng ý tưởng (đợt 3, chốt 24/12)
--   Hoạt động kiểu poll (không chấm điểm): {"items":[{"id":"q1","type":"one|many|scale|ideas|cloud","q":"...","options":[...],"max":3,"anon":true}]}
--   Dùng trong Dạy trên lớp: mở tiết từ chính hoạt động (class_sessions.activity_id) hoặc từ bài giảng có khối Hoạt động kiểu poll;
--   mỗi câu là một trang chiếu, mã trang = '<khối>:<câu>'. Học sinh đã vào lớp gửi câu trả lời (poll_submit), giáo viên xem trực tiếp (poll_results).
--   Giáo viên khoá gửi / ẩn kết quả theo trang: class_sessions.poll_state {"<trang>": {"locked": true, "hide": true}}.
--   Ngoài tiết học (tự học, làm thử) chỉ ghi nhận đã làm.

alter table activities drop constraint if exists activities_kind_check;
alter table activities add constraint activities_kind_check
  check (kind in ('quiz','truefalse','match','order','fill','group','flashcard','worksheet','race','wheel','teams','timer','sim','short','labelimg','hotspot',
                  'memory','crossword','wordsearch','hangman','millionaire','poll'));

create or replace function public.activity_problem(p_kind text, c jsonb) returns text
language plpgsql immutable as $$
declare e jsonb; i int := 0; n int;
begin
  if c is null or jsonb_typeof(c) <> 'object' then return 'Nội dung không hợp lệ'; end if;
  case p_kind
  when 'quiz', 'race' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 50 then return 'Cần 1–50 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if jsonb_typeof(e->'options') <> 'array' or jsonb_array_length(e->'options') not between 2 and 6 then return format('Câu %s cần 2–6 phương án', i); end if;
      if exists (select 1 from jsonb_array_elements_text(e->'options') o where public.act_norm(o) = '') then return format('Câu %s có phương án trống', i); end if;
      if jsonb_typeof(e->'answer') <> 'number' or (e->>'answer')::int not between 0 and jsonb_array_length(e->'options') - 1 then return format('Câu %s chưa chọn đáp án', i); end if;
    end loop;
  when 'truefalse' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 50 then return 'Cần 1–50 nhận định'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Nhận định %s chưa có nội dung', i); end if;
      if jsonb_typeof(e->'answer') <> 'boolean' then return format('Nhận định %s chưa chọn Đúng/Sai', i); end if;
    end loop;
  when 'match' then
    if jsonb_typeof(c->'pairs') <> 'array' or jsonb_array_length(c->'pairs') not between 2 and 20 then return 'Cần 2–20 cặp'; end if;
    for e in select * from jsonb_array_elements(c->'pairs') loop
      i := i + 1;
      if public.act_norm(e->>'left') = '' or public.act_norm(e->>'right') = '' then return format('Cặp %s còn trống', i); end if;
    end loop;
    if (select count(distinct public.act_norm(x->>'right')) from jsonb_array_elements(c->'pairs') x) < jsonb_array_length(c->'pairs') then
      return 'Vế phải của các cặp phải khác nhau'; end if;
  when 'order' then
    if jsonb_typeof(c->'steps') <> 'array' or jsonb_array_length(c->'steps') not between 2 and 20 then return 'Cần 2–20 bước'; end if;
    if exists (select 1 from jsonb_array_elements_text(c->'steps') s where public.act_norm(s) = '') then return 'Có bước còn trống'; end if;
    if (select count(distinct public.act_norm(s)) from jsonb_array_elements_text(c->'steps') s) < jsonb_array_length(c->'steps') then
      return 'Các bước phải khác nhau'; end if;
  when 'fill' then
    if public.act_norm(c->>'text') = '' then return 'Chưa có đoạn văn'; end if;
    select count(*) into n from regexp_matches(c->>'text', '\[([^\]]*)\]', 'g') m;
    if n = 0 then return 'Đánh dấu chỗ trống bằng [đáp án]'; end if;
    if n > 30 then return 'Tối đa 30 chỗ trống'; end if;
    if exists (select 1 from regexp_matches(c->>'text', '\[([^\]]*)\]', 'g') m where public.act_norm(m[1]) = '') then return 'Có chỗ trống chưa ghi đáp án'; end if;
  when 'group' then
    if jsonb_typeof(c->'groups') <> 'array' or jsonb_array_length(c->'groups') not between 2 and 6 then return 'Cần 2–6 nhóm'; end if;
    for e in select * from jsonb_array_elements(c->'groups') loop
      i := i + 1;
      if public.act_norm(e->>'name') = '' then return format('Nhóm %s chưa có tên', i); end if;
      if jsonb_typeof(e->'items') <> 'array' or jsonb_array_length(e->'items') = 0 then return format('Nhóm %s chưa có thẻ', i); end if;
      if exists (select 1 from jsonb_array_elements_text(e->'items') s where public.act_norm(s) = '') then return format('Nhóm %s có thẻ trống', i); end if;
    end loop;
    select count(*) into n from jsonb_array_elements(c->'groups') g, jsonb_array_elements_text(g->'items') s;
    if n > 40 then return 'Tối đa 40 thẻ'; end if;
    if (select count(distinct public.act_norm(s)) from jsonb_array_elements(c->'groups') g, jsonb_array_elements_text(g->'items') s) < n then
      return 'Các thẻ phải khác nhau'; end if;
  when 'flashcard' then
    if jsonb_typeof(c->'cards') <> 'array' or jsonb_array_length(c->'cards') not between 1 and 60 then return 'Cần 1–60 thẻ'; end if;
    if exists (select 1 from jsonb_array_elements(c->'cards') x where public.act_norm(x->>'front') = '' or public.act_norm(x->>'back') = '') then return 'Có thẻ còn trống mặt trước hoặc mặt sau'; end if;
  when 'worksheet' then
    if jsonb_typeof(c->'fields') <> 'array' or jsonb_array_length(c->'fields') not between 1 and 30 then return 'Cần 1–30 mục trả lời'; end if;
    if exists (select 1 from jsonb_array_elements(c->'fields') x where public.act_norm(x->>'label') = '' or coalesce(x->>'type', 'text') not in ('text','long','number')) then
      return 'Có mục trả lời chưa đặt tên'; end if;
  when 'wheel' then
    if jsonb_typeof(c->'names') <> 'array' or (select count(*) from jsonb_array_elements_text(c->'names') s where public.act_norm(s) <> '') not between 2 and 60 then
      return 'Vòng quay cần 2–60 tên học sinh / nhóm'; end if;
  when 'teams' then
    if jsonb_typeof(c->'names') <> 'array' or (select count(*) from jsonb_array_elements_text(c->'names') s where public.act_norm(s) <> '') not between 2 and 60 then
      return 'Cần 2–60 tên học sinh'; end if;
    if jsonb_typeof(c->'teams') <> 'number' or (c->>'teams')::int not between 2 and 8 then return 'Số đội 2–8'; end if;
  when 'timer' then
    if jsonb_typeof(c->'seconds') <> 'number' or (c->>'seconds')::int not between 10 and 3600 then return 'Thời gian 10–3600 giây'; end if;
  when 'sim' then
    if coalesce(c->>'model', '') not in ('circuit_series','circuit_parallel','pendulum','lever','ruler','scale','thermometer') then return 'Chưa chọn mô phỏng'; end if;
  when 'short' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 50 then return 'Cần 1–50 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if coalesce(e->>'type', 'text') = 'number' then
        if jsonb_typeof(e->'answer') <> 'number' then return format('Câu %s chưa có đáp án số', i); end if;
        if e ? 'tol' and jsonb_typeof(e->'tol') not in ('number', 'null') or coalesce((e->>'tol')::numeric, 0) < 0 then return format('Câu %s: sai số phải ≥ 0', i); end if;
      elsif coalesce(e->>'type', 'text') = 'text' then
        if jsonb_typeof(e->'alts') <> 'array' or not exists (select 1 from jsonb_array_elements_text(e->'alts') x where public.act_norm(x) <> '') then
          return format('Câu %s chưa có cách viết chấp nhận', i); end if;
      else return format('Câu %s: kiểu trả lời không hợp lệ', i);
      end if;
    end loop;
  when 'labelimg' then
    if public.act_norm(c->>'image') = '' then return 'Chưa tải hình lên'; end if;
    if jsonb_typeof(c->'zones') <> 'array' or jsonb_array_length(c->'zones') not between 1 and 20 then return 'Cần 1–20 ô thả trên hình'; end if;
    for e in select * from jsonb_array_elements(c->'zones') loop
      i := i + 1;
      if public.act_norm(e->>'label') = '' then return format('Ô %s chưa có nhãn đúng', i); end if;
      if not public.act_box_ok(e) then return format('Ô %s nằm ngoài hình', i); end if;
    end loop;
    if (select count(distinct public.act_norm(x->>'label')) from jsonb_array_elements(c->'zones') x) < jsonb_array_length(c->'zones') then
      return 'Nhãn của các ô phải khác nhau'; end if;
    if jsonb_typeof(coalesce(c->'extra', '[]')) <> 'array' or jsonb_array_length(coalesce(c->'extra', '[]')) > 10 then return 'Tối đa 10 nhãn gây nhiễu'; end if;
  when 'hotspot' then
    if public.act_norm(c->>'image') = '' then return 'Chưa tải hình lên'; end if;
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 20 then return 'Cần 1–20 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có yêu cầu', i); end if;
      if jsonb_typeof(e->'regions') <> 'array' or jsonb_array_length(e->'regions') not between 1 and 5 then return format('Câu %s cần 1–5 vùng đúng trên hình', i); end if;
      if exists (select 1 from jsonb_array_elements(e->'regions') r where not public.act_box_ok(r)) then return format('Câu %s có vùng nằm ngoài hình', i); end if;
    end loop;
  when 'memory' then
    if jsonb_typeof(c->'pairs') <> 'array' or jsonb_array_length(c->'pairs') not between 3 and 12 then return 'Cần 3–12 cặp thẻ'; end if;
    for e in select * from jsonb_array_elements(c->'pairs') loop
      i := i + 1;
      if public.act_norm(e->>'a') = '' and public.act_norm(e->>'a_img') = '' then return format('Cặp %s: thẻ A còn trống', i); end if;
      if public.act_norm(e->>'b') = '' and public.act_norm(e->>'b_img') = '' then return format('Cặp %s: thẻ B còn trống', i); end if;
    end loop;
    if c ? 'seconds' and jsonb_typeof(c->'seconds') = 'number' and (c->>'seconds')::int not between 10 and 1800 then return 'Thời gian 10–1800 giây'; end if;
  when 'crossword' then
    if jsonb_typeof(c->'words') <> 'array' or jsonb_array_length(c->'words') not between 2 and 20 then return 'Cần 2–20 từ'; end if;
    for e in select * from jsonb_array_elements(c->'words') loop
      i := i + 1;
      if length(public.act_word(e->>'word')) not between 2 and 15 then return format('Từ %s cần 2–15 chữ cái', i); end if;
      if public.act_norm(e->>'clue') = '' then return format('Từ %s chưa có gợi ý', i); end if;
    end loop;
    if jsonb_typeof(c->'layout') <> 'object' or jsonb_typeof(c->'layout'->'place') <> 'array' then return 'Bấm Xếp lại ô chữ'; end if;
    if jsonb_array_length(c->'layout'->'place') < jsonb_array_length(c->'words') then return 'Có từ chưa xếp được vào ô chữ, hãy đổi từ hoặc bấm Xếp lại'; end if;
    if coalesce((c->'layout'->>'rows')::int, 0) not between 2 and 30 or coalesce((c->'layout'->>'cols')::int, 0) not between 2 and 30 then return 'Ô chữ quá lớn'; end if;
    if (select count(distinct (p->>'i')::int) from jsonb_array_elements(c->'layout'->'place') p
         where (p->>'i')::int between 0 and jsonb_array_length(c->'words') - 1) <> jsonb_array_length(c->'words') then return 'Bấm Xếp lại ô chữ'; end if;
    if exists (select 1 from public.act_cross_cells(c) x
                where x.r < 0 or x.cc < 0 or x.r >= (c->'layout'->>'rows')::int or x.cc >= (c->'layout'->>'cols')::int) then return 'Bấm Xếp lại ô chữ'; end if;
    if exists (select 1 from public.act_cross_cells(c) x group by x.r, x.cc having count(distinct x.ch) > 1) then return 'Ô chữ bị chồng chữ, bấm Xếp lại ô chữ'; end if;
  when 'wordsearch' then
    if jsonb_typeof(c->'words') <> 'array' or jsonb_array_length(c->'words') not between 2 and 15 then return 'Cần 2–15 từ'; end if;
    n := coalesce((c->>'size')::int, 0);
    if n not between 6 and 15 then return 'Cỡ bảng 6–15'; end if;
    if jsonb_typeof(c->'grid') <> 'array' or jsonb_array_length(c->'grid') <> n
       or exists (select 1 from jsonb_array_elements_text(c->'grid') g where g !~ ('^[A-Z0-9]{' || n || '}$')) then return 'Bấm Xếp lại bảng'; end if;
    for e in select * from jsonb_array_elements(c->'words') loop
      i := i + 1;
      if length(public.act_word(e #>> '{}')) not between 2 and n then return format('Từ %s cần 2–%s chữ cái', i, n); end if;
    end loop;
    if jsonb_typeof(c->'places') <> 'array' or exists (
         select 1 from jsonb_array_elements(c->'words') with ordinality w(x, o)
          where public.act_ws_path(c->'grid', (select p from jsonb_array_elements(c->'places') p where (p->>'i')::int = o - 1 limit 1)) is distinct from public.act_word(x #>> '{}'))
      then return 'Có từ chưa giấu được vào bảng, bấm Xếp lại bảng hoặc tăng cỡ bảng'; end if;
    if c ? 'seconds' and jsonb_typeof(c->'seconds') = 'number' and (c->>'seconds')::int not between 10 and 1800 then return 'Thời gian 10–1800 giây'; end if;
  when 'hangman' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 20 then return 'Cần 1–20 từ khoá'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if length(public.act_word(e->>'word')) not between 2 and 20 then return format('Từ khoá %s cần 2–20 chữ cái', i); end if;
      if public.act_norm(e->>'clue') = '' then return format('Từ khoá %s chưa có gợi ý', i); end if;
    end loop;
    if coalesce((c->>'max')::int, 6) not between 3 and 10 then return 'Số lần đoán sai 3–10'; end if;
  when 'millionaire' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 5 and 15 then return 'Cần 5–15 câu hỏi'; end if;
    for e in select * from jsonb_array_elements(c->'items' || coalesce(case when jsonb_typeof(c->'spare') = 'object' then jsonb_build_array(c->'spare') end, '[]')) loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if jsonb_typeof(e->'options') <> 'array' or jsonb_array_length(e->'options') <> 4
         or exists (select 1 from jsonb_array_elements_text(e->'options') o where public.act_norm(o) = '') then return format('Câu %s cần đủ 4 lựa chọn', i); end if;
      if coalesce((e->>'answer')::int, -1) not between 0 and 3 then return format('Câu %s chưa chọn đáp án đúng', i); end if;
    end loop;
    if coalesce((c->>'seconds')::int, 30) not between 0 and 300 then return 'Thời gian mỗi câu 0–300 giây'; end if;
    if jsonb_typeof(coalesce(c->'safe', '[]')) <> 'array' or exists (select 1 from jsonb_array_elements_text(coalesce(c->'safe', '[]')) x
         where x !~ '^[0-9]+$' or x::int >= jsonb_array_length(c->'items')) then return 'Mốc an toàn không hợp lệ'; end if;
  when 'poll' then
    if jsonb_typeof(c->'items') <> 'array' or jsonb_array_length(c->'items') not between 1 and 10 then return 'Cần 1–10 câu'; end if;
    for e in select * from jsonb_array_elements(c->'items') loop
      i := i + 1;
      if public.act_norm(e->>'q') = '' then return format('Câu %s chưa có nội dung', i); end if;
      if coalesce(e->>'type', '') not in ('one', 'many', 'scale', 'ideas', 'cloud') then return format('Câu %s: kiểu câu không hợp lệ', i); end if;
      if e->>'type' in ('one', 'many') and (jsonb_typeof(e->'options') <> 'array'
           or (select count(*) from jsonb_array_elements_text(e->'options') o where public.act_norm(o) <> '') not between 2 and 8) then
        return format('Câu %s cần 2–8 lựa chọn', i); end if;
    end loop;
  else return 'Loại hoạt động không hợp lệ';
  end case;
  return null;
end $$;

-- ===== Phiên lớp mở từ một hoạt động =====
alter table public.class_sessions
  add column if not exists activity_id uuid references public.activities(id) on delete set null,
  add column if not exists poll_state jsonb not null default '{}'::jsonb;

create or replace function public.guard_class_session() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    new.pin := old.pin; new.class_id := old.class_id; new.org_id := old.org_id; new.teacher_id := old.teacher_id;
    new.started_at := old.started_at;
    new.lesson_plan_id := old.lesson_plan_id; new.topic_id := old.topic_id;
    new.library_item_id := old.library_item_id; new.topic_item_id := old.topic_item_id; new.activity_id := old.activity_id;
    if old.status = 'ended' then new.status := 'ended'; end if;
    if new.status = 'ended' and old.status = 'live' then new.ended_at := now(); end if;
  end if;
  return new;
end $$;

drop function if exists public.start_class_lesson(uuid, text, uuid, uuid, uuid, uuid, uuid);
create or replace function public.start_class_lesson(p_class uuid, p_title text default '', p_plan uuid default null,
  p_library uuid default null, p_item uuid default null, p_topic uuid default null, p_teacher uuid default null, p_activity uuid default null)
returns class_sessions
language plpgsql security definer set search_path = public as $$
declare s class_sessions; v_org uuid; v_teacher uuid := public.my_teacher_id(); v_topic uuid := p_topic; v_name text; tries int := 0; v_kdi boolean := public.is_platform_admin();
begin
  if not public.teaches_class(p_class) then raise exception 'Bạn không dạy lớp này' using errcode = '42501'; end if;
  if num_nonnulls(p_plan, p_library, p_item, p_activity) > 1 then raise exception 'Chỉ chọn một bài giảng'; end if;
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
  elsif p_activity is not null then
    select title into v_name from activities
     where id = p_activity and kind = 'poll' and (v_kdi or org_id in (select public.my_org_tree()) or status = 'published');
    if not found then raise exception 'Không mở được hoạt động này' using errcode = '42501'; end if;
  elsif p_topic is not null then
    if not (v_kdi or p_topic in (select public.my_topic_ids())) then raise exception 'Chủ đề không thuộc gói của trường' using errcode = '42501'; end if;
    select title into v_name from program_topics where id = p_topic;
  end if;

  if v_teacher is null and p_teacher is not null and public.is_admin() then
    select id into v_teacher from teachers where id = p_teacher and org_id = v_org;
  end if;

  update class_sessions set status = 'ended', ended_at = now() where class_id = p_class and status = 'live';
  loop
    begin
      insert into class_sessions (org_id, teacher_id, class_id, lesson_plan_id, library_item_id, topic_item_id, activity_id, topic_id, title, pin)
        values (v_org, v_teacher, p_class, p_plan, p_library, p_item, p_activity, v_topic, coalesce(nullif(trim(p_title), ''), v_name, 'Tiết học STEM'),
                lpad((floor(random() * 1000000))::int::text, 6, '0'))
        returning * into s;
      return s;
    exception when unique_violation then
      tries := tries + 1; if tries > 20 then raise; end if;
    end;
  end loop;
end $$;
revoke all on function public.start_class_lesson(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.start_class_lesson(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid) to authenticated;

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
  elsif s.activity_id is not null then
    select jsonb_build_object('kind', 'activity', 'title', title, 'activity', jsonb_build_object('id', id, 'kind', kind, 'title', title, 'content', content)) into r
      from activities where id = s.activity_id and kind = 'poll';
  end if;
  return coalesce(r, jsonb_build_object('kind', 'none', 'title', s.title));
end $$;
revoke all on function public.class_session_content(uuid) from public, anon;
grant execute on function public.class_session_content(uuid) to authenticated;

-- ===== Câu trả lời bình chọn trong tiết =====
create table if not exists public.session_poll_answers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id),
  session_id uuid not null references class_sessions(id) on delete cascade,
  page_id text not null check (length(page_id) <= 120),
  student_id uuid not null references students(id) on delete cascade,
  value jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists session_poll_answers_page on public.session_poll_answers (session_id, page_id);
create table if not exists public.session_poll_likes (
  answer_id uuid not null references public.session_poll_answers(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  primary key (answer_id, student_id)
);
alter table public.session_poll_answers enable row level security;
alter table public.session_poll_likes enable row level security;
-- Chỉ đọc / ghi qua hàm; giáo viên dạy lớp và Ban giám hiệu đọc thẳng được để tải kết quả
drop policy if exists poll_answers_staff_read on public.session_poll_answers;
create policy poll_answers_staff_read on public.session_poll_answers for select to authenticated
  using (exists (select 1 from class_sessions s where s.id = session_id
                  and (public.teaches_class(s.class_id) or (public.is_staff() and s.org_id in (select public.my_org_tree())))));

create or replace function public.poll_live_student(p_session uuid) returns class_sessions
language sql stable security definer set search_path = public as $$
  select s.* from class_sessions s
   where s.id = p_session and s.status = 'live'
     and exists (select 1 from class_session_attendance a where a.session_id = s.id and a.student_id = public.my_student_id())
$$;

-- Gửi câu trả lời. p_type theo câu: one = số thứ tự; many = mảng số; scale = 1–5; ideas / cloud = chữ (mỗi lần một ý, tối đa p_max ý)
create or replace function public.poll_submit(p_session uuid, p_page text, p_type text, p_value jsonb, p_max int default 3) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s class_sessions; v_st uuid := public.my_student_id(); n int;
begin
  s := public.poll_live_student(p_session);
  if s.id is null or v_st is null then raise exception 'Em chưa vào lớp hoặc tiết học đã kết thúc' using errcode = '42501'; end if;
  if coalesce((s.poll_state->p_page->>'locked')::boolean, false) then raise exception 'Thầy cô đã khoá gửi câu này' using errcode = '22023'; end if;
  if p_type = 'one' and not (jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::int between 0 and 7)
     or p_type = 'many' and not (jsonb_typeof(p_value) = 'array' and jsonb_array_length(p_value) between 1 and 8)
     or p_type = 'scale' and not (jsonb_typeof(p_value) = 'number' and (p_value #>> '{}')::int between 1 and 5)
     or p_type in ('ideas', 'cloud') and not (jsonb_typeof(p_value) = 'string' and length(btrim(p_value #>> '{}')) between 1 and case when p_type = 'cloud' then 40 else 200 end)
     or p_type not in ('one', 'many', 'scale', 'ideas', 'cloud') then
    raise exception 'Câu trả lời không hợp lệ' using errcode = '22023';
  end if;
  if p_type in ('one', 'many', 'scale') then
    delete from session_poll_answers where session_id = s.id and page_id = p_page and student_id = v_st;
  else
    select count(*) into n from session_poll_answers where session_id = s.id and page_id = p_page and student_id = v_st;
    if n >= least(greatest(coalesce(p_max, 3), 1), 5) then raise exception 'Em đã gửi đủ số ý' using errcode = '22023'; end if;
    p_value := to_jsonb(btrim(p_value #>> '{}'));
  end if;
  insert into session_poll_answers (org_id, session_id, page_id, student_id, value) values (s.org_id, s.id, p_page, v_st, p_value);
  return public.poll_mine(p_session, p_page);
end $$;

-- Câu trả lời của chính em (để hiện lại khi tải lại trang)
create or replace function public.poll_mine(p_session uuid, p_page text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'value', value) order by created_at), '[]')
    from session_poll_answers where session_id = p_session and page_id = p_page and student_id = public.my_student_id()
$$;

-- Học sinh gỡ một ý của mình (khi chưa khoá)
create or replace function public.poll_unsend(p_answer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a session_poll_answers; s class_sessions;
begin
  select * into a from session_poll_answers where id = p_answer and student_id = public.my_student_id();
  if a.id is null then return; end if;
  s := public.poll_live_student(a.session_id);
  if s.id is null or coalesce((s.poll_state->a.page_id->>'locked')::boolean, false) then raise exception 'Không gỡ được nữa' using errcode = '22023'; end if;
  delete from session_poll_answers where id = a.id;
end $$;

-- Thả / bỏ tim một ý trên bảng ý tưởng (học sinh đã vào lớp, không tự thả cho ý của mình)
create or replace function public.poll_like(p_answer uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare a session_poll_answers; v_st uuid := public.my_student_id();
begin
  select * into a from session_poll_answers where id = p_answer;
  if a.id is null or public.poll_live_student(a.session_id) is null or a.student_id = v_st then return false; end if;
  if exists (select 1 from session_poll_likes where answer_id = a.id and student_id = v_st) then
    delete from session_poll_likes where answer_id = a.id and student_id = v_st; return false;
  end if;
  insert into session_poll_likes values (a.id, v_st); return true;
end $$;

-- Kết quả một trang: giáo viên dạy lớp / Ban giám hiệu xem đủ (kèm tên khi câu không ẩn tên);
-- học sinh đã vào lớp chỉ xem được các ý (để thả tim), không kèm tên, khi giáo viên không ẩn kết quả.
create or replace function public.poll_results(p_session uuid, p_page text, p_anon boolean default true) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s class_sessions; v_staff boolean;
begin
  select * into s from class_sessions where id = p_session;
  if s.id is null then return null; end if;
  v_staff := public.teaches_class(s.class_id) or (public.is_staff() and s.org_id in (select public.my_org_tree()));
  if not v_staff then
    if public.poll_live_student(p_session) is null or coalesce((s.poll_state->p_page->>'hide')::boolean, false) then return null; end if;
  end if;
  return jsonb_build_object(
    'students', (select count(distinct student_id) from session_poll_answers where session_id = s.id and page_id = p_page),
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'value', a.value,
        'likes', (select count(*) from session_poll_likes l where l.answer_id = a.id),
        'liked', exists (select 1 from session_poll_likes l where l.answer_id = a.id and l.student_id = public.my_student_id()),
        'mine', a.student_id = public.my_student_id(),
        'name', case when v_staff and not p_anon then st.full_name end) order by a.created_at), '[]')
      from session_poll_answers a join students st on st.id = a.student_id where a.session_id = s.id and a.page_id = p_page));
end $$;

revoke all on function public.poll_live_student(uuid), public.poll_submit(uuid, text, text, jsonb, int), public.poll_mine(uuid, text),
  public.poll_unsend(uuid), public.poll_like(uuid), public.poll_results(uuid, text, boolean) from public, anon;
grant execute on function public.poll_submit(uuid, text, text, jsonb, int), public.poll_mine(uuid, text),
  public.poll_unsend(uuid), public.poll_like(uuid), public.poll_results(uuid, text, boolean) to authenticated;
