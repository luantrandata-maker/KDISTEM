-- 229: chủ đề của bài giảng đi theo phiên bản.
-- Lỗi: bấm Sửa bài đã ban hành thì bản đang soạn vn+1 mất chủ đề; chọn lại chủ đề ở vn+1 rồi ban hành cũng không ghi vào bài.
-- Sửa: bản đang soạn chép chủ đề của bài gốc; ban hành ghi chủ đề vào bài; phiên bản lưu kèm chủ đề, khôi phục trả lại chủ đề.

CREATE OR REPLACE FUNCTION public.lesson_plan_content(p lesson_plans)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select jsonb_build_object('title', p.title, 'subject', p.subject, 'grades', p.grades, 'program', p.program, 'summary', p.summary,
    'slides', p.slides, 'template_id', p.template_id, 'doc', p.doc, 'steps', p.steps, 'program_id', p.program_id, 'unit_id', p.unit_id,
    'library_ids', to_jsonb(p.library_ids), 'rubric_ids', to_jsonb(p.rubric_ids), 'norm_id', p.norm_id, 'norm_adjust', p.norm_adjust, 'periods', p.periods,
    'lesson', p.lesson, 'cover_url', p.cover_url, 'topic_id', p.topic_id)
$function$;

CREATE OR REPLACE FUNCTION public.lesson_plan_draft(p_plan uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p lesson_plans; v_new uuid;
begin
  select * into p from lesson_plans where id = p_plan for update;
  if p.id is null or not public.lesson_plan_can_edit(p) then raise exception 'Bạn không sửa được bài giảng này' using errcode = '42501'; end if;
  if p.status <> 'published' then raise exception 'Chỉ tạo bản nháp cho bài đã ban hành' using errcode = '22023'; end if;
  if p.draft_of is not null then raise exception 'Đây đã là bản nháp' using errcode = '22023'; end if;
  select id into v_new from lesson_plans where draft_of = p.id;
  if v_new is not null then return v_new; end if;
  perform set_config('app.lesson_engine', 'on', true);
  insert into lesson_plans (org_id, teacher_id, title, subject, grades, program, from_package, is_template, status, summary, slides, source_id,
                            library_item_id, library_version, template_id, doc, steps, program_id, unit_id, library_ids, rubric_ids, norm_id,
                            norm_adjust, periods, lesson, cover_url, version_no, draft_of, topic_id)
  values (p.org_id, p.teacher_id, p.title, p.subject, p.grades, p.program, p.from_package, p.is_template, 'editing', p.summary, p.slides, p.source_id,
          p.library_item_id, p.library_version, p.template_id, p.doc, p.steps, p.program_id, p.unit_id, p.library_ids, p.rubric_ids, p.norm_id,
          p.norm_adjust, p.periods, p.lesson, p.cover_url, p.version_no, p.id, p.topic_id)
  returning id into v_new;
  perform set_config('app.lesson_engine', '', true);
  return v_new;
end $function$;

CREATE OR REPLACE FUNCTION public.lesson_plan_publish(p_plan uuid, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p lesson_plans; o lesson_plans; v int;
begin
  select * into p from lesson_plans where id = p_plan for update;
  if p.id is null or not public.lesson_plan_can_edit(p) then raise exception 'Bạn không ban hành được bài giảng này' using errcode = '42501'; end if;
  if p.status not in ('draft', 'editing', 'approved', 'rejected') then raise exception 'Bài giảng không ở trạng thái ban hành được' using errcode = '22023'; end if;
  if p.status <> 'approved' and not p.is_template and not public.is_admin() and public.lesson_review_required(p.org_id) then
    raise exception 'Trường yêu cầu duyệt bài giảng: gửi duyệt trước khi ban hành' using errcode = '42501';
  end if;
  if jsonb_array_length(p.slides) = 0 and jsonb_array_length(p.steps) = 0 and p.doc = '{}'::jsonb and public.lesson_block_count(p.lesson) = 0 then
    raise exception 'Bài giảng chưa có nội dung' using errcode = '22023';
  end if;
  -- 076: bản nháp để sửa → chép nội dung sang bài gốc (giữ id để lớp, học sinh đang dùng không bị đứt), rồi bỏ bản nháp
  if p.draft_of is not null then
    select * into o from lesson_plans where id = p.draft_of for update;
    if o.id is null then raise exception 'Không còn bài giảng gốc của bản nháp này' using errcode = '22023'; end if;
    v := o.version_no + 1;
    perform set_config('app.lesson_engine', 'on', true);
    update lesson_plans set title = p.title, subject = p.subject, grades = p.grades, program = p.program, summary = p.summary,
           slides = p.slides, template_id = p.template_id, doc = p.doc, steps = p.steps, program_id = p.program_id, unit_id = p.unit_id,
           library_ids = p.library_ids, rubric_ids = p.rubric_ids, norm_id = p.norm_id, norm_adjust = p.norm_adjust, periods = p.periods,
           lesson = p.lesson, cover_url = p.cover_url, topic_id = p.topic_id, status = 'published', version_no = v, published_at = now()
     where id = o.id;
    insert into lesson_plan_versions (plan_id, version_no, snapshot, note) values (o.id, v, public.lesson_plan_content(p), nullif(trim(p_note), ''));
    -- Góp ý dạy thử trên bản nháp chuyển sang bài gốc
    update lesson_plan_reviews set plan_id = o.id where plan_id = p.id;
    delete from lesson_plans where id = p.id;
    perform set_config('app.lesson_engine', '', true);
    return v;
  end if;
  v := p.version_no + 1;
  perform set_config('app.lesson_engine', 'on', true);
  update lesson_plans set status = 'published', version_no = v, published_at = now() where id = p.id;
  perform set_config('app.lesson_engine', '', true);
  insert into lesson_plan_versions (plan_id, version_no, snapshot, note) values (p.id, v, public.lesson_plan_content(p), nullif(trim(p_note), ''));
  return v;
end $function$;

CREATE OR REPLACE FUNCTION public.lesson_plan_restore(p_plan uuid, p_version integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p lesson_plans; s jsonb;
begin
  select * into p from lesson_plans where id = p_plan for update;
  if p.id is null or not public.lesson_plan_can_edit(p) then raise exception 'Bạn không sửa được giáo án này' using errcode = '42501'; end if;
  if p.status not in ('draft', 'editing', 'rejected') then raise exception 'Tạo phiên bản mới trước khi khôi phục' using errcode = '22023'; end if;
  select snapshot into s from lesson_plan_versions where plan_id = p_plan and version_no = p_version;
  if s is null then raise exception 'Không có phiên bản này' using errcode = '22023'; end if;
  update lesson_plans set title = s->>'title', subject = s->>'subject', grades = s->>'grades', program = s->>'program', summary = s->>'summary',
         slides = coalesce(s->'slides', '[]'), template_id = (s->>'template_id')::uuid, doc = coalesce(s->'doc', '{}'),
         steps = coalesce(s->'steps', '[]'), program_id = (s->>'program_id')::uuid, unit_id = (s->>'unit_id')::uuid,
         library_ids = coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(s->'library_ids') x), '{}'),
         rubric_ids = coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(s->'rubric_ids') x), '{}'),
         norm_id = (s->>'norm_id')::uuid, norm_adjust = coalesce(s->'norm_adjust', '[]'), periods = (s->>'periods')::smallint,
         lesson = coalesce(s->'lesson', '{}'), cover_url = s->>'cover_url',
         topic_id = case when s ? 'topic_id' then (s->>'topic_id')::uuid else topic_id end   -- phiên bản cũ chưa lưu chủ đề: giữ chủ đề hiện tại
   where id = p.id;
end $function$;

-- Bản đang soạn đã mở trước đó mà mất chủ đề: lấy lại từ bài gốc
update public.lesson_plans d set topic_id = o.topic_id
  from public.lesson_plans o
 where d.draft_of = o.id and d.topic_id is null and o.topic_id is not null;
