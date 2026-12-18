-- 236: Bài giảng KDI có cả Bài giảng tương tác và Slide (chốt 18/12, như bài giáo viên soạn).
-- content = { mode, lesson, slides, url/path… }; mode = 'interactive' khi đã có khối (màn dạy, học sinh đọc khối trước),
-- 'slides' khi chưa có khối. Trường "dùng" bài giảng nhận cả khối, ảnh bìa và slide.
-- Cần chạy sau 070. Chạy lại nhiều lần được.
-- Dùng một mục kho (như 070): chép cả khối tương tác và slide sang bài giảng của trường
create or replace function public.library_adopt(p_item uuid, p_template boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  i library_items; v_org uuid := public.my_org_id(); v_teacher uuid := public.my_teacher_id();
  v_slides jsonb; v_plan uuid; v_doc jsonb := '{}'; v_steps jsonb := '[]'; v_tpl_id uuid; v_periods smallint; v_ids uuid[] := '{}'; v_lesson uuid; v_tpl boolean; v_blocks jsonb := '{}';
begin
  if v_org is null or (select type from organizations where id = v_org) <> 'school' then
    raise exception 'Chỉ trường học dùng được học liệu vào bài giảng' using errcode = '42501';
  end if;
  if not public.library_visible(p_item) then raise exception 'Không tìm thấy học liệu' using errcode = '42501'; end if;
  select * into i from library_items where id = p_item;
  if i.status <> 'published' and i.owner_org_id <> v_org then raise exception 'Học liệu chưa phát hành' using errcode = '42501'; end if;
  v_tpl := coalesce(p_template, false) or v_teacher is null;
  if v_tpl and not public.is_admin() then raise exception 'Chỉ quản trị trường tạo bài giảng mẫu của trường' using errcode = '42501'; end if;

  if i.kind in ('program', 'unit') then
    for v_lesson in
      select distinct x::uuid from (
        select l.value #>> '{}' as x
          from jsonb_array_elements(case when i.kind = 'program' then coalesce(i.content->'units', '[]') else '[]'::jsonb end) u,
               jsonb_array_elements(coalesce(u->'lesson_ids', '[]')) l
        union all
        select l #>> '{}' from jsonb_array_elements(case when i.kind = 'unit' then coalesce(i.content->'lesson_ids', '[]') else '[]'::jsonb end) l
      ) s
    loop
      if public.library_visible(v_lesson) and exists (select 1 from library_items where id = v_lesson and kind = 'lesson') then
        v_ids := v_ids || ((public.library_adopt(v_lesson, v_tpl))->>'lesson_plan_id')::uuid;
      end if;
    end loop;
    insert into library_copies (item_id, org_id, adopted_version, lesson_plan_id) values (i.id, v_org, i.version, v_ids[1]);
    return jsonb_build_object('kind', i.kind, 'lesson_plan_ids', to_jsonb(v_ids), 'count', coalesce(array_length(v_ids, 1), 0));
  end if;

  -- 236: bài giảng có thể có cả khối tương tác và slide → chép cả hai (khối, ảnh bìa, slide)
  if i.kind = 'lesson' then
    v_blocks := case when jsonb_typeof(i.content->'lesson') = 'object' then i.content->'lesson' else '{}'::jsonb end;
  end if;
  if i.kind = 'lesson' and i.content->>'mode' = 'interactive' then
    v_slides := case when jsonb_typeof(i.content->'slides') = 'array' and jsonb_array_length(i.content->'slides') > 0 then i.content->'slides'
                     else jsonb_build_array(jsonb_build_object('id', 's1', 'kind', 'title', 'title', i.title, 'body', coalesce(i.summary, ''))) end;
  elsif i.kind = 'lesson' then
    v_slides := coalesce(i.content->'slides', '[]'::jsonb);
    -- Bài giảng đính kèm tệp / đường dẫn (067): thêm slide dẫn tới tệp hoặc đường dẫn đó
    if coalesce(trim(i.content->>'url'), '') <> '' or coalesce(trim(i.content->>'path'), '') <> '' then
      if jsonb_array_length(v_slides) = 0 then
        v_slides := jsonb_build_array(jsonb_build_object('id', 's1', 'kind', 'title', 'title', i.title, 'body', coalesce(i.summary, '')));
      end if;
      v_slides := v_slides || jsonb_build_array(jsonb_build_object('id', 'att', 'kind', 'content', 'title', 'Tệp bài giảng',
        'body', coalesce(nullif(trim(i.content->>'url'), ''), coalesce(i.content->>'file_name', 'Tệp') || ' (tệp đính kèm trong kho học liệu)')));
    end if;
  else
    v_slides := jsonb_build_array(
      jsonb_build_object('id', 's1', 'kind', 'title', 'title', i.title, 'body', coalesce(i.summary, '')),
      case when i.content->>'type' in ('video', 'image')
        then jsonb_build_object('id', 's2', 'kind', 'media', 'title', i.title, 'url', coalesce(i.content->>'url', ''))
        else jsonb_build_object('id', 's2', 'kind', 'content', 'title', 'Tài liệu tham khảo', 'body', coalesce(i.content->>'url', '')) end);
  end if;
  -- Giáo án soạn trong kho (066): chép nội dung theo mục và tiến trình các bước sang giáo án của trường
  if i.kind = 'material' and i.content->>'type' = 'lesson_plan' then
    v_doc := public.library_plan_doc(i.content->'doc');
    v_steps := public.library_plan_steps(i.content->'steps');
    v_tpl_id := (select t.id from lesson_templates t where t.id::text = i.content->>'template_id');
    v_periods := case when coalesce(i.content->>'periods', '') ~ '^\d{1,2}$' and (i.content->>'periods')::int between 1 and 20 then (i.content->>'periods')::smallint end;
  end if;
  insert into lesson_plans (org_id, teacher_id, title, subject, grades, program, is_template, status, summary, slides, library_item_id, library_version,
                            template_id, doc, steps, periods, lesson)
    values (v_org, case when v_tpl then null else v_teacher end, case when v_tpl then 'Mẫu: ' || i.title else i.title end,
            i.subject, i.grades, i.program, v_tpl, 'draft', i.summary, v_slides, i.id, i.version, v_tpl_id, v_doc, v_steps, v_periods, v_blocks)
    returning id into v_plan;
  insert into library_copies (item_id, org_id, adopted_version, lesson_plan_id) values (i.id, v_org, i.version, v_plan);
  return jsonb_build_object('kind', i.kind, 'lesson_plan_id', v_plan);
end $$;
grant execute on function public.library_adopt(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
