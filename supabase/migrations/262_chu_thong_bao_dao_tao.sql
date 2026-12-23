-- 262 (chốt 23/12, soát luồng C1): thông báo của CSDL theo chữ trên giao diện.
-- Đào tạo (training_*): "kế hoạch" → "đợt", "chứng chỉ" → "chứng nhận" (trừ chứng chỉ ngoài); mọi hàm: "phát hành" → "ban hành" (chốt 14/12).
-- Chỉ đổi chuỗi chữ trong thân hàm, không đổi logic; tên màn dùng làm đường dẫn ('Kế hoạch đào tạo'…) giữ nguyên.
-- Sinh tự động từ định nghĩa hiện hành (pg_get_functiondef), quyền và trigger giữ nguyên vì dùng create or replace.

CREATE OR REPLACE FUNCTION public.dist_plan_assign(p_plan uuid, p_orgs uuid[], p_year text DEFAULT NULL::text, p_classes uuid[] DEFAULT NULL::uuid[], p_publish boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d dist_plans; v_org uuid; it record; v_year text; v_book uuid; nb int := 0; ns int := 0; np int := 0; v_cls uuid[];
begin
  select * into d from dist_plans where id = p_plan;
  if d.id is null or not public.dist_plan_visible(p_plan) then raise exception 'Không tìm thấy bản phân phối' using errcode = '42501'; end if;
  if d.status <> 'published' then raise exception 'Chỉ gán được bản phân phối đã ban hành' using errcode = '22023'; end if;
  if not (public.curriculum_can_write(public.my_org_id(), 'edit') or public.is_platform_admin()) then
    raise exception 'Bạn không gán được bản phân phối' using errcode = '42501';
  end if;
  -- 134: trường tự gán cho mình vẫn phải gửi duyệt PPCT như thường lệ; chỉ cấp trên / quản trị nền tảng áp dụng thẳng
  if p_publish and not public.is_platform_admin()
     and exists (select 1 from organizations o where o.id = public.my_org_id() and o.type = 'school') then
    raise exception 'Trường không áp dụng thẳng được, hãy gửi duyệt PPCT' using errcode = '42501';
  end if;
  foreach v_org in array coalesce(p_orgs, '{}') loop
    if not exists (select 1 from organizations o where o.id = v_org and o.type = 'school') then
      raise exception 'Chỉ gán bản phân phối cho trường' using errcode = '22023';
    end if;
    if not (v_org in (select public.my_org_tree()) or public.is_platform_admin()) then
      raise exception 'Trường không thuộc phạm vi quản lý' using errcode = '42501';
    end if;
    v_year := coalesce(nullif(btrim(p_year), ''), (select a.name from academic_years a where a.org_id = v_org and a.is_current limit 1));
    select array_agg(c.id) into v_cls from classes c where c.id = any(coalesce(p_classes, '{}')) and c.org_id = v_org and c.grade = d.grade;
    for it in select i.*, p.title as ptitle, p.main_subject, p.kind as pkind from dist_plan_items i join edu_programs p on p.id = i.program_id
               where i.plan_id = d.id order by i.seq loop
      if exists (select 1 from curriculum_books b where b.org_id = v_org and b.dist_plan_id = d.id and b.program_id = it.program_id
                   and b.year_name is not distinct from v_year) then
        ns := ns + 1;
        -- 134: "Gán và áp dụng": PPCT nháp đã có từ lần gán trước cũng được ban hành
        if p_publish then
          update curriculum_books b set status = 'published'
           where b.org_id = v_org and b.dist_plan_id = d.id and b.program_id = it.program_id
             and b.year_name is not distinct from v_year and b.status = 'draft';
          if found then np := np + 1; end if;
        end if;
        continue;
      end if;
      insert into edu_program_assignments (program_id, org_id, grades, note)
      values (it.program_id, v_org, array[d.grade], 'Gán theo bản phân phối ' || d.code)
      on conflict (program_id, org_id) do update
        set grades = case when edu_program_assignments.grades is null then null
                          else (select array_agg(distinct x order by x) from unnest(edu_program_assignments.grades || d.grade) x) end;
      insert into curriculum_books (org_id, grade, subject, title, year_name, periods_per_week, status, scope, program_id, dist_plan_id, note)
      values (v_org, d.grade, it.main_subject, left(it.ptitle || ' — ' || d.code, 200), v_year, it.ppw, 'draft', 'own', it.program_id, d.id,
              'Tạo từ bản phân phối ' || d.code || ' "' || d.title || '"')
      returning id into v_book;
      perform set_config('app.ppct_import', 'on', true);
      insert into curriculum_lessons (book_id, seq, week, title, kind, unit_id, note)
      select v_book, row_number() over (order by x.wk, x.seq, x.k), x.wk, x.title, x.kind, x.unit_id, x.note
        from (select r.seq, k, r.unit_id,
                     least(60, coalesce(r.weeks[k], r.week + floor((k - 1) / it.ppw)::int)) as wk,
                     u.title || case when k > 1 then ' (tiếp)' else '' end as title,
                     case when u.title ilike 'Kiểm tra%' then 'test' when u.title ilike 'Ôn tập%' then 'review'
                          when it.pkind = 'stem' then 'stem' else 'lesson' end as kind,
                     case when k = 1 then r.note end as note
                from dist_plan_rows r join edu_program_units u on u.id = r.unit_id
                cross join lateral generate_series(1, r.periods) k
               where r.plan_id = d.id and r.program_id = it.program_id and not r.skipped and r.periods > 0) x;
      perform set_config('app.ppct_import', 'off', true);
      if v_cls is not null then
        insert into curriculum_book_classes (book_id, class_id, org_id) select v_book, x, v_org from unnest(v_cls) x on conflict do nothing;
      end if;
      -- 134: ban hành sau khi đã có đủ tiết, để bản lưu phiên bản lúc ban hành có các tiết
      if p_publish then update curriculum_books set status = 'published' where id = v_book; np := np + 1; end if;
      nb := nb + 1;
    end loop;
  end loop;
  return jsonb_build_object('books', nb, 'skipped', ns, 'published', np);
end $function$
;

CREATE OR REPLACE FUNCTION public.dist_plan_errors(p_plan uuid, p_grade integer, p_weeks integer)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    case when not exists (select 1 from dist_plan_items where plan_id = p_plan) then 'chưa chọn chương trình' end,
    (select 'chương trình "' || p.title || '" chưa ban hành' from dist_plan_items i join edu_programs p on p.id = i.program_id
      where i.plan_id = p_plan and p.status <> 'published' limit 1),
    (select 'chương trình "' || p.title || '" không dạy khối ' || p_grade from dist_plan_items i join edu_programs p on p.id = i.program_id
      where i.plan_id = p_plan and not (p_grade = any(p.grades)) limit 1),
    case when not exists (select 1 from dist_plan_rows where plan_id = p_plan and not skipped and periods > 0) then 'chưa có bài nào được xếp' end,
    (select 'bài "' || u.title || '" chưa có tuần' from dist_plan_rows r join edu_program_units u on u.id = r.unit_id
      where r.plan_id = p_plan and not r.skipped and r.periods > 0 and r.week is null order by r.seq limit 1),
    (select 'bài "' || u.title || '" xếp ở tuần ' || greatest(r.week, (select max(w) from unnest(r.weeks) w)) || ', ngoài khung ' || p_weeks || ' tuần'
       from dist_plan_rows r join edu_program_units u on u.id = r.unit_id
      where r.plan_id = p_plan and not r.skipped and r.periods > 0
        and (r.week > p_weeks or exists (select 1 from unnest(r.weeks) w where w > p_weeks)) order by r.seq limit 1))
$function$
;

CREATE OR REPLACE FUNCTION public.dist_plan_parts_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record := coalesce(new, old); v_status text;
begin
  select status into v_status from dist_plans where id = (to_jsonb(r)->>'plan_id')::uuid;
  if v_status is null then return coalesce(new, old); end if;      -- xoá theo dây chuyền
  if v_status <> 'draft' then raise exception 'Bản phân phối đã ban hành: chuyển về nháp hoặc nhân bản để sửa' using errcode = '22023'; end if;
  if tg_op <> 'DELETE' and tg_table_name = 'dist_plan_rows' then
    if not exists (select 1 from dist_plan_items i where i.plan_id = new.plan_id and i.program_id = new.program_id) then
      raise exception 'Bài thuộc chương trình chưa có trong bản phân phối' using errcode = '22023';
    end if;
    if not exists (select 1 from edu_program_units u where u.id = new.unit_id and u.program_id = new.program_id) then
      raise exception 'Bài không thuộc chương trình' using errcode = '22023';
    end if;
    new.note := nullif(btrim(new.note), '');
  end if;
  return coalesce(new, old);
end $function$
;

CREATE OR REPLACE FUNCTION public.dist_plans_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_err text;
begin
  new.title := btrim(new.title); new.updated_at := now();
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'Bản phân phối mới phải là bản nháp' using errcode = '22023'; end if;
    if new.code is null or btrim(new.code) = '' then
      select 'PB-' || lpad((coalesce(max(substring(code from '^PB-(\d+)$')::int), 0) + 1)::text, 3, '0') into new.code
        from dist_plans where org_id = new.org_id;
    end if;
  else
    if new.org_id <> old.org_id then raise exception 'Không đổi đơn vị của bản phân phối' using errcode = '22023'; end if;
    if old.status = 'published' and new.status = 'published'
       and (new.title, new.level, new.grade, new.tier, new.hk1_weeks, new.hk2_weeks, new.code)
           is distinct from (old.title, old.level, old.grade, old.tier, old.hk1_weeks, old.hk2_weeks, old.code) then
      raise exception 'Bản phân phối đã ban hành: chuyển về nháp hoặc nhân bản để sửa' using errcode = '22023';
    end if;
  end if;
  if not exists (select 1 from edu_levels l where l.code = new.level and new.grade between l.grade_from and l.grade_to) then
    raise exception 'Khối % không thuộc cấp học đã chọn', new.grade using errcode = '22023';
  end if;
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    v_err := public.dist_plan_errors(new.id, new.grade, new.hk1_weeks + new.hk2_weeks);
    if v_err is not null then raise exception 'Chưa ban hành được: %', v_err using errcode = '22023'; end if;
    new.published_at := now();
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.dist_plans_node()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a record;
begin
  if new.node_id is null then
    new.node_id := public.dist_node_for(new.level, new.grade, new.tier);
    return new;
  end if;
  if tg_op = 'UPDATE' and new.node_id is not distinct from old.node_id then return new; end if;
  if tg_op = 'UPDATE' and old.node_id is not null and old.status = 'published' and new.status = 'published' then
    raise exception 'Bản phân phối đã ban hành: chuyển về nháp hoặc nhân bản để sửa' using errcode = '22023';
  end if;
  select * into a from public.dist_node_attrs(new.node_id);
  if a.edu_level is null or a.grade is null then
    raise exception 'Mục phân loại chưa thuộc cấp học và khối lớp nào' using errcode = '22023';
  end if;
  new.level := a.edu_level; new.grade := a.grade; new.tier := a.tier;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.edu_program_set_status(p_program uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s edu_programs; v_old uuid;
begin
  select * into s from edu_programs where id = p_program for update;
  if s.id is null or not public.curriculum_can_write(s.org_id, 'edit') then raise exception 'Không có quyền' using errcode = '42501'; end if;
  perform set_config('app.status_note', coalesce(p_note, ''), true);
  if p_status = 'pending' then
    if s.status not in ('draft', 'rejected') then raise exception 'Chỉ gửi duyệt bản nháp' using errcode = '22023'; end if;
    if not exists (select 1 from edu_program_units where program_id = s.id) then raise exception 'Chương trình chưa có chủ đề / bài học' using errcode = '22023'; end if;
        if s.ct_code is null then raise exception 'Chọn nhóm chương trình trước khi gửi duyệt hoặc ban hành' using errcode = '22023'; end if;
  elsif p_status = 'published' then
    if s.status not in ('draft', 'approved') then raise exception 'Chỉ ban hành bản nháp hoặc bản đã duyệt' using errcode = '22023'; end if;
    -- Trường: phải qua duyệt (trừ khi người ban hành là Ban giám hiệu / quản trị trường)
    if s.status = 'draft' and (select type from organizations where id = s.org_id) = 'school' and not (public.is_admin() or public.is_platform_admin()) then
      raise exception 'Gửi duyệt trước khi ban hành' using errcode = '42501';
    end if;
    if not exists (select 1 from edu_program_units where program_id = s.id) then raise exception 'Chương trình chưa có chủ đề / bài học' using errcode = '22023'; end if;
        if s.ct_code is null then raise exception 'Chọn nhóm chương trình trước khi gửi duyệt hoặc ban hành' using errcode = '22023'; end if;
    for v_old in select id from edu_programs where family_id = s.family_id and id <> s.id and status = 'published' loop
      perform set_config('app.status_note', 'Thay thế bởi phiên bản ' || s.version_no, true);
      update edu_programs set status = 'superseded', replaced_by = s.id, effective_to = coalesce(effective_to, public.vn_today()) where id = v_old;
    end loop;
    perform set_config('app.status_note', coalesce(p_note, ''), true);
    update edu_programs set status = 'published', published_at = now(), effective_from = coalesce(effective_from, public.vn_today()) where id = s.id;
    return 'published';
  elsif p_status = 'archived' then
    if s.status = 'pending' then raise exception 'Rút hồ sơ duyệt trước khi lưu trữ' using errcode = '22023'; end if;
  elsif p_status = 'draft' then
    if s.status not in ('rejected', 'approved', 'archived') then raise exception 'Không mở lại được bản này' using errcode = '22023'; end if;
    if s.status = 'archived' and exists (select 1 from edu_programs where family_id = s.family_id and id <> s.id and status in ('draft', 'pending', 'approved', 'rejected')) then
      raise exception 'Chương trình đã có một phiên bản đang soạn' using errcode = '22023';
    end if;
  else
    raise exception 'Trạng thái không hợp lệ' using errcode = '22023';
  end if;
  update edu_programs set status = p_status where id = s.id;
  return p_status;
end $function$
;

CREATE OR REPLACE FUNCTION public.library_adopt(p_item uuid, p_template boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  i library_items; v_org uuid := public.my_org_id(); v_teacher uuid := public.my_teacher_id();
  v_slides jsonb; v_plan uuid; v_doc jsonb := '{}'; v_steps jsonb := '[]'; v_tpl_id uuid; v_periods smallint; v_ids uuid[] := '{}'; v_lesson uuid; v_tpl boolean; v_blocks jsonb := '{}';
begin
  if v_org is null or (select type from organizations where id = v_org) <> 'school' then
    raise exception 'Chỉ trường học dùng được học liệu vào bài giảng' using errcode = '42501';
  end if;
  if not public.library_visible(p_item) then raise exception 'Không tìm thấy học liệu' using errcode = '42501'; end if;
  select * into i from library_items where id = p_item;
  if i.status <> 'published' and i.owner_org_id <> v_org then raise exception 'Học liệu chưa ban hành' using errcode = '42501'; end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.library_items_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.kind = 'material' and coalesce(new.content->>'type', 'link') not in ('video', 'document', 'link', 'image', 'worksheet', 'lesson_plan', 'guide') then
    raise exception 'Loại học liệu không hợp lệ' using errcode = '22023';
  end if;
  if new.content ? 'path' and new.content->>'path' is not null
     and public.learning_file_org(new.content->>'path') is distinct from new.owner_org_id then
    raise exception 'Tệp học liệu phải thuộc thư mục của đơn vị ban hành' using errcode = '22023';
  end if;
  if new.unit_id is not null and not exists (select 1 from edu_program_units u where u.id = new.unit_id and u.program_id = new.program_id) then
    raise exception 'Bài / chủ đề không thuộc chương trình đã chọn' using errcode = '22023';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.library_items_unit_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_checked jsonb; v_kit jsonb; o_kit jsonb;
begin
  if new.kind = 'unit' then
    v_checked := public.library_unit_checked(new.content->'checked');
    -- Lưu không kèm kit (form cũ) thì giữ kit đang có
    v_kit := case when jsonb_typeof(new.content->'kit') = 'object' then new.content->'kit'
                  when tg_op = 'UPDATE' and not (new.content ? 'kit') and jsonb_typeof(old.content->'kit') = 'object' then old.content->'kit'
                  else '{}'::jsonb end;
    if octet_length(v_kit::text) > 600000 then
      raise exception 'Nội dung bộ học liệu quá lớn (tối đa khoảng 600 KB chữ)' using errcode = '22023';
    end if;
    new.content := jsonb_build_object(
      'objectives', nullif(btrim(coalesce(new.content->>'objectives', '')), ''),
      'periods', case when coalesce(new.content->>'periods', '') ~ '^\d{1,3}$' then (new.content->>'periods')::int else null end,
      'plan_ids', public.library_unit_ids(new.content->'plan_ids'),
      'lesson_ids', public.library_unit_ids(new.content->'lesson_ids'),
      'norm_ids', public.library_unit_ids(new.content->'norm_ids'),
      'material_ids', public.library_unit_ids(new.content->'material_ids'),
      'kit', v_kit);
    -- Thẻ đã chốt bị sửa → về "Cần kiểm tra" (trừ khi lần lưu này cũng đổi trạng thái chốt)
    if tg_op = 'UPDATE' and old.kind = 'unit' and v_checked = public.library_unit_checked(old.content->'checked') then
      o_kit := case when jsonb_typeof(old.content->'kit') = 'object' then old.content->'kit' else '{}'::jsonb end;
      if (new.title, new.subject, new.grades, new.program_id, new.unit_id, new.content->>'objectives', new.content->>'periods', v_kit->'info')
         is distinct from (old.title, old.subject, old.grades, old.program_id, old.unit_id, nullif(btrim(coalesce(old.content->>'objectives', '')), ''), old.content->>'periods', o_kit->'info') then
        v_checked := v_checked - 'info';
      end if;
      if (new.content->'plan_ids', new.content->'lesson_ids', v_kit->'sessions')
         is distinct from (public.library_unit_ids(old.content->'plan_ids'), public.library_unit_ids(old.content->'lesson_ids'), o_kit->'sessions') then
        v_checked := v_checked - 'content';
      end if;
      if (new.content->'material_ids', v_kit->'docs') is distinct from (public.library_unit_ids(old.content->'material_ids'), o_kit->'docs') then
        v_checked := v_checked - 'links';
      end if;
      if (new.content->'norm_ids', v_kit->'mats') is distinct from (public.library_unit_ids(old.content->'norm_ids'), o_kit->'mats') then
        v_checked := v_checked - 'norms';
      end if;
      if v_kit->'bank' is distinct from o_kit->'bank' then
        v_checked := v_checked - 'bank';
      end if;
    end if;
    new.content := new.content || jsonb_build_object('checked', v_checked);
    if new.status = 'published' and (tg_op = 'INSERT' or old.status is distinct from 'published' or new.version is distinct from old.version)
       and jsonb_array_length(v_checked) < 5 then
      raise exception 'Bài học cần chốt đủ 5 thẻ (thông tin, nội dung, link tài liệu, định mức vật tư, kho hoạt động) trước khi ban hành' using errcode = '22023';
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.library_publish(p_item uuid, p_note text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare i library_items; u record; v int;
begin
  select * into i from library_items where id = p_item for update;
  if i.id is null or (i.owner_org_id is distinct from public.my_org_id() and not public.is_platform_admin()) or not public.library_can_manage() then
    raise exception 'Bạn không ban hành được mục này' using errcode = '42501';
  end if;
  if i.kind = 'lesson' and i.content->>'mode' = 'interactive' then
    if public.lesson_block_count(i.content->'lesson') = 0 then raise exception 'Bài giảng tương tác chưa có khối nội dung nào'; end if;
  elsif i.kind = 'lesson' and jsonb_array_length(coalesce(i.content->'slides', '[]')) = 0
     and coalesce(trim(i.content->>'url'), '') = '' and coalesce(trim(i.content->>'path'), '') = '' then
    raise exception 'Bài giảng chưa có slide, tệp hoặc đường dẫn';
  end if;
  if i.kind = 'material' and coalesce(trim(i.content->>'url'), '') = '' and coalesce(trim(i.content->>'path'), '') = ''
     and not (i.content->>'type' = 'lesson_plan'
              and (jsonb_array_length(coalesce(i.content->'steps', '[]')) > 0 or exists (select 1 from jsonb_each_text(coalesce(i.content->'doc', '{}')) d where btrim(d.value) <> ''))) then
    raise exception 'Học liệu chưa có tệp hoặc đường dẫn (giáo án: soạn nội dung hoặc đính kèm tệp)';
  end if;
  update library_items set status = 'published', version = version + 1, published_at = now(), change_note = nullif(trim(p_note), '')
   where id = i.id returning version into v;
  insert into library_item_versions (item_id, version, title, summary, content, usage_rights, change_note)
    values (i.id, v, i.title, i.summary, i.content, i.usage_rights, nullif(trim(p_note), ''))
  on conflict (item_id, version) do nothing;
  if v > 1 then
    for u in select distinct c.adopted_by, c.org_id from library_copies c where c.item_id = i.id and c.adopted_by is not null loop
      perform public.notify_user(u.adopted_by, u.org_id, 'library', 'Học liệu có bản cập nhật: ' || i.title,
        'Phiên bản ' || v || coalesce(' — ' || nullif(trim(p_note), ''), '') || '. Bản của bạn không bị thay đổi.',
        'Thư viện STEM', null, i.id, true);
    end loop;
  end if;
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.ppct_plan_publish(p_plans uuid[], p_mode text DEFAULT 'now'::text, p_orgs uuid[] DEFAULT NULL::uuid[], p_deadline date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI ban hành bản phân phối chuẩn' using errcode = '42501'; end if;
  if p_mode not in ('now', 'next_term', 'next_year', 'confirm') then raise exception 'Cách áp dụng không hợp lệ' using errcode = '22023'; end if;
  perform set_config('app.ppct_plan_status', 'on', true);
  for r in select * from ppct_plans where id = any(p_plans) and status = 'draft' loop
    if not exists (select 1 from ppct_plan_items i where i.plan_id = r.id) then
      raise exception '% chưa có chủ đề nào, chưa ban hành được', r.name using errcode = '22023';
    end if;
    update ppct_plans set status = 'superseded'
     where package_id = r.package_id and grade = r.grade and school_year = r.school_year and status = 'published';
    update ppct_plans set status = 'published', published_at = now(), published_by = auth.uid(),
           apply_mode = p_mode, apply_orgs = p_orgs, apply_deadline = case when p_mode = 'confirm' then p_deadline end
     where id = r.id;
    -- Trường đang dùng bản cũ của chuỗi này
    if p_mode = 'now' then
      update ppct_school_plans s set plan_id = r.id, pending_plan_id = null, pending_mode = null, pending_deadline = null, pending_at = null, updated_at = now()
       where s.package_id = r.package_id and s.grade = r.grade and s.school_year = r.school_year and s.plan_id <> r.id
         and (p_orgs is null or s.org_id = any(p_orgs));
    elsif p_mode in ('next_term', 'confirm') then
      update ppct_school_plans s set pending_plan_id = r.id, pending_mode = p_mode,
             pending_deadline = case when p_mode = 'confirm' then p_deadline end, pending_at = now(), updated_at = now()
       where s.package_id = r.package_id and s.grade = r.grade and s.school_year = r.school_year and s.plan_id <> r.id
         and (p_orgs is null or s.org_id = any(p_orgs));
    end if;
    n := n + 1;
  end loop;
  perform set_config('app.ppct_plan_status', 'off', true);
  -- Trường đã gán gói nhưng chưa có bản (bản chuẩn vừa phát hành lần đầu) nhận ngay
  perform public.ppct_school_sync(null);
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.ppct_plan_save(p_plan uuid, p_meta jsonb, p_items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_platform_admin() then raise exception 'Chỉ quản trị nền tảng KDI soạn bản phân phối chuẩn' using errcode = '42501'; end if;
  if not exists (select 1 from ppct_plans where id = p_plan and status = 'draft') then
    raise exception 'Bản đã ban hành không sửa được, hãy tạo phiên bản mới' using errcode = '22023';
  end if;
  if p_meta is not null then
    update ppct_plans set
      name = coalesce(p_meta->>'name', name),
      weeks_hk1 = coalesce((p_meta->>'weeks_hk1')::int, weeks_hk1),
      weeks_hk2 = coalesce((p_meta->>'weeks_hk2')::int, weeks_hk2),
      periods_per_week = coalesce((p_meta->>'periods_per_week')::int, periods_per_week),
      rest_weeks = coalesce(p_meta->'rest_weeks', rest_weeks),
      note = coalesce(p_meta->>'note', note)
    where id = p_plan;
  end if;
  if p_items is not null then
    delete from ppct_plan_items where plan_id = p_plan;
    insert into ppct_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
    select p_plan, (x->>'seq')::int, x->>'track_code', (x->>'slot')::int, (x->>'topic_id')::uuid,
           (x->>'periods')::int, (x->>'week_from')::int, (x->>'week_to')::int
      from jsonb_array_elements(p_items) x;
  end if;
  update ppct_plans set updated_at = now() where id = p_plan;
end $function$
;

CREATE OR REPLACE FUNCTION public.ppct_plan_touch()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_status text; v_weeks int;
begin
  if tg_table_name = 'ppct_plans' then
    if tg_op = 'UPDATE' and old.status <> 'draft' and current_setting('app.ppct_plan_status', true) is distinct from 'on' then
      raise exception 'Bản đã ban hành không sửa được, hãy tạo phiên bản mới' using errcode = '22023';
    end if;
    new.name := btrim(new.name); new.note := btrim(coalesce(new.note, ''));
    new.updated_at := now(); new.updated_by := coalesce(auth.uid(), new.updated_by);
    return new;
  end if;
  select p.status, p.weeks_hk1 + p.weeks_hk2 into v_status, v_weeks from ppct_plans p
   where p.id = case when tg_op = 'DELETE' then old.plan_id else new.plan_id end;
  -- v_status trống: bản đang bị xoá (xoá dây chuyền) thì cho xoá chủ đề
  if v_status is not null and v_status <> 'draft' and current_setting('app.ppct_plan_status', true) is distinct from 'on' then
    raise exception 'Bản đã ban hành không sửa được, hãy tạo phiên bản mới' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.week_to > coalesce(v_weeks, 60) then raise exception 'Tuần % vượt số tuần học của bản (% tuần)', new.week_to, v_weeks using errcode = '23514'; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_capacity_alert(p_plan uuid, p_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p training_plans; o training_plan_orgs; v_used int; v_lvl int; v_old int; v_wait int;
        v_nil constant uuid := '00000000-0000-0000-0000-000000000000';
begin
  select * into p from training_plans where id = p_plan;
  if p.id is null then return; end if;
  -- Cả kế hoạch → đơn vị lập kế hoạch
  if p.max_learners is not null then
    v_used := public.training_seats_used(p_plan);
    v_lvl := case when v_used >= p.max_learners then 100 when v_used * 10 >= p.max_learners * 9 then 90 else 0 end;
    select level into v_old from training_capacity_alerts where plan_id = p_plan and org_id = v_nil;
    v_old := coalesce(v_old, 0);
    if v_lvl <> v_old then
      insert into training_capacity_alerts (plan_id, org_id, level) values (p_plan, v_nil, v_lvl)
      on conflict (plan_id, org_id) do update set level = excluded.level;
      if v_lvl > v_old then
        perform public.training_notify_planners(p.org_id,
          left(case when v_lvl = 100 then 'Đợt đào tạo đã đủ số lượng: ' else 'Đợt đào tạo sắp đủ số lượng: ' end || coalesce(p.plan_code || ' · ', '') || p.name, 200),
          'Đã có ' || v_used || '/' || p.max_learners || ' giáo viên (gồm đăng ký chờ xét). '
            || case when v_lvl = 100 then 'Giáo viên đăng ký thêm sẽ vào danh sách chờ.' else 'Còn ' || (p.max_learners - v_used) || ' chỗ.' end,
          p_plan);
      elsif v_old = 100 then
        select count(*) into v_wait from training_registrations where plan_id = p_plan and status = 'waitlist';
        if v_wait > 0 then
          perform public.training_notify_planners(p.org_id,
            left('Đợt đào tạo có chỗ trống: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
            'Còn ' || (p.max_learners - v_used) || ' chỗ, ' || v_wait || ' giáo viên trong danh sách chờ. Mở đợt để nhận theo thứ tự.',
            p_plan);
        end if;
      end if;
    end if;
  end if;
  -- Chỉ tiêu của trường → cán bộ trường
  if p_org is null then return; end if;
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = p_org;
  if o.plan_id is null or o.quota is null then return; end if;
  v_used := public.training_seats_used(p_plan, p_org);
  v_lvl := case when v_used >= o.quota then 100 else 0 end;
  select level into v_old from training_capacity_alerts where plan_id = p_plan and org_id = p_org;
  v_old := coalesce(v_old, 0);
  if v_lvl = v_old then return; end if;
  insert into training_capacity_alerts (plan_id, org_id, level) values (p_plan, p_org, v_lvl)
  on conflict (plan_id, org_id) do update set level = excluded.level;
  if v_lvl > v_old then
    perform public.notify_staff(p_org, 'training', 'training_capacity',
      left('Trường đã đủ chỉ tiêu đào tạo: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
      'Trường đã có ' || v_used || '/' || o.quota || ' giáo viên (gồm đăng ký chờ xét). Giáo viên đăng ký thêm sẽ vào danh sách chờ.',
      'Kế hoạch đào tạo', p_plan);
  else
    select count(*) into v_wait from training_registrations where plan_id = p_plan and org_id = p_org and status = 'waitlist';
    if v_wait > 0 and o.status in ('assigned', 'returned') then
      perform public.notify_staff(p_org, 'training', 'training_capacity',
        left('Đợt đào tạo có chỗ trống: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
        'Trường còn ' || (o.quota - v_used) || ' chỗ, ' || v_wait || ' giáo viên trong danh sách chờ. Mở đợt để nhận theo thứ tự.',
        'Kế hoạch đào tạo', p_plan);
    end if;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_cert_issue(p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c certificates; n int := 0; v_code text; v_seq int; v_months int; v_y text := to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYY');
begin
  for c in select * from certificates where id = any(p_ids) loop
    if not public.training_plan_can_manage(c.plan_id) then raise exception 'Bạn không cấp được chứng nhận của đợt này' using errcode = '42501'; end if;
    if c.status = 'issued' then continue; end if;
    if not exists (select 1 from training_results where plan_id = c.plan_id and teacher_id = c.teacher_id and result = 'pass') then
      raise exception 'Chỉ cấp chứng nhận cho giáo viên đã kết luận Đạt' using errcode = '22023';
    end if;
    if exists (select 1 from certificates x where x.plan_id = c.plan_id and x.teacher_id = c.teacher_id and x.status = 'issued' and x.id <> c.id) then
      raise exception 'Giáo viên đã có chứng nhận của đợt này' using errcode = '22023';
    end if;
    v_code := c.code;
    if v_code is null then
      select coalesce(max(substring(code from '^CCTH-' || v_y || '-(\d+)$')::int), 0) + 1 into v_seq from certificates where code like 'CCTH-' || v_y || '-%';
      v_code := 'CCTH-' || v_y || '-' || lpad(v_seq::text, 5, '0');
    end if;
    select valid_months into v_months from certificate_templates where id = c.template_id;
    update certificates set status = 'issued', code = v_code, issued_on = current_date, issued_by = auth.uid(),
           expires_on = case when v_months is not null then current_date + make_interval(months => v_months) end,
           revoked_at = null, revoked_reason = null
     where id = c.id;
    insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
    select t.org_id, t.profile_id, 'training_cert', 'Bạn được cấp chứng nhận đào tạo', v_code || ' · ' || (select name from training_plans where id = c.plan_id),
           'Chứng chỉ đào tạo', 'teacher', c.id
      from teachers t where t.id = c.teacher_id and t.profile_id is not null;
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_cert_revoke(p_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c certificates;
begin
  select * into c from certificates where id = p_id;
  if c.id is null or not public.training_plan_can_manage(c.plan_id) then raise exception 'Bạn không thu hồi được chứng nhận này' using errcode = '42501'; end if;
  if nullif(btrim(p_reason), '') is null then raise exception 'Thu hồi thì ghi lý do' using errcode = '22023'; end if;
  if c.status <> 'issued' then raise exception 'Chỉ thu hồi chứng nhận đã cấp' using errcode = '22023'; end if;
  update certificates set status = 'revoked', revoked_at = now(), revoked_reason = btrim(p_reason) where id = p_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_cert_view(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c certificates;
begin
  select * into c from certificates where id = p_id;
  if c.id is null or not (public.training_plan_can_manage(c.plan_id) or public.training_can_view_teacher(c.teacher_id)) then
    raise exception 'Không tìm thấy chứng nhận' using errcode = '42501';
  end if;
  return public.training_cert_payload(c);
end $function$
;

CREATE OR REPLACE FUNCTION public.training_cls_levels_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'DELETE' then
    if old.kind = 'subject' then raise exception 'Không xoá được cấp % (đợt đào tạo cần cấp này)', old.name using errcode = '22023'; end if;
    return old;
  end if;
  new.name := btrim(new.name);
  if new.kind = 'subject' and not new.active then
    raise exception 'Không tắt được cấp % (đợt đào tạo cần cấp này)', new.name using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' then
    if new.kind <> old.kind then raise exception 'Không đổi loại cấp' using errcode = '22023'; end if;
    if new.sort <> old.sort and exists (select 1 from training_nodes where cls_level_id = old.id) then
      raise exception 'Cấp % đã có mục trong cây nên không đổi thứ tự được', old.name using errcode = '22023';
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_count_save(p_plan uuid, p_org uuid, p_rows jsonb, p_cert_count integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k training_plans; r jsonb; v_u uuid; v_t int; v_p int; v_h numeric; n int := 0;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không nhập được kết quả của đợt này' using errcode = '42501'; end if;
  select * into k from training_plans where id = p_plan;
  if k.closed_at is not null then raise exception 'Đợt đã kết thúc: mở lại đợt để sửa kết quả' using errcode = '22023'; end if;
  if public.training_org_mode(p_plan, p_org) <> 'count' then raise exception 'Trường này ghi nhận theo danh sách' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_u := nullif(r ->> 'unit_id', '')::uuid;
    if v_u is null or not exists (select 1 from public.training_plan_modules(p_plan) m where m.unit_id = v_u) then
      raise exception 'Mô-đun không thuộc đợt' using errcode = '22023';
    end if;
    v_t := nullif(r ->> 'teachers', '')::int; v_p := nullif(r ->> 'passed', '')::int; v_h := nullif(r ->> 'hours', '')::numeric;
    if v_p is not null and v_t is not null and v_p > v_t then raise exception 'Số đạt lớn hơn số giáo viên tham gia' using errcode = '22023'; end if;
    insert into training_unit_counts (plan_id, org_id, unit_id, deployed, teachers, hours, passed)
    values (p_plan, p_org, v_u, coalesce((r ->> 'deployed')::boolean, v_t is not null), v_t, v_h, v_p)
    on conflict (plan_id, org_id, unit_id) do update set deployed = excluded.deployed, teachers = excluded.teachers, hours = excluded.hours, passed = excluded.passed;
    n := n + 1;
  end loop;
  if p_cert_count is not null then
    update training_plan_orgs set cert_count = p_cert_count where plan_id = p_plan and org_id = p_org;
  end if;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_enrollments_capacity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_max int; v_n int;
begin
  select max_learners into v_max from training_plans where id = new.plan_id;
  if v_max is null then return new; end if;
  perform 1 from training_plans where id = new.plan_id for update;   -- tránh hai người cùng lấy chỗ cuối
  v_n := public.training_seats_used(new.plan_id, null, new.teacher_id);   -- GV có tên + đăng ký chờ xét của người khác
  if v_n >= v_max then raise exception 'Đợt đã đủ số lượng % giáo viên', v_max using errcode = '22023'; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_enrollments_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record := coalesce(new, old); v_st text; v_all uuid[]; g training_registrations;
begin
  if tg_op = 'INSERT' then
    select * into g from training_registrations where plan_id = new.plan_id and teacher_id = new.teacher_id and status = 'pending';
    if g.plan_id is not null then
      new.units := coalesce(new.units, g.units); new.exempt_units := case when cardinality(new.exempt_units) > 0 then new.exempt_units else g.exempt_units end;
      new.source := 'self';
      update training_registrations set status = 'accepted', decided_at = now(), decided_by = auth.uid()
       where plan_id = new.plan_id and teacher_id = new.teacher_id;
    end if;
  end if;
  if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.units is distinct from old.units or new.exempt_units is distinct from old.exempt_units) then
    v_all := array(select x.unit_id from public.training_plan_units(new.plan_id) x order by x.ord);
    if exists (select 1 from unnest(coalesce(new.units, '{}') || new.exempt_units) x where not (x = any(v_all))) then
      raise exception 'Nội dung không thuộc đợt đào tạo' using errcode = '22023';
    end if;
    if new.units is not null then
      new.units := array(select x from unnest(v_all) with ordinality a(x, k) where x = any(new.units) order by k);
      if cardinality(new.units) = cardinality(v_all) then new.units := null; end if;
    end if;
    new.exempt_units := array(select x from unnest(v_all) with ordinality a(x, k) where x = any(new.exempt_units) order by k);
  end if;
  if tg_op = 'UPDATE' and new.teacher_id = old.teacher_id and new.plan_id = old.plan_id then return new; end if;
  select o.status into v_st from training_plan_orgs o join teachers t on t.org_id = o.org_id
   where o.plan_id = r.plan_id and t.id = r.teacher_id;
  if v_st is null then return coalesce(new, old); end if;      -- kế hoạch cũ / kế hoạch riêng của trường
  if v_st in ('submitted', 'approved') and not public.training_plan_can_manage(r.plan_id)
     and current_setting('app.training_unassign', true) is distinct from 'on' then
    raise exception 'Danh sách giáo viên đã gửi duyệt: chờ đơn vị lập đợt trả lại để sửa' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $function$
;

CREATE OR REPLACE FUNCTION public.training_exam_board(p_plan uuid, p_session uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_unit uuid;
begin
  if not public.training_exam_can(p_plan, p_session) then raise exception 'Bạn không có quyền xem đề của đợt này' using errcode = '42501'; end if;
  if p_session is not null then select unit_id into v_unit from training_sessions where id = p_session; end if;
  return (with ex as (
      select 'unit'::text kind, x.unit_id id, x.unit_id, null::uuid program_id, x.title, x.subject sub, x.ord,
             public.training_unit_test_kind(x.detail) tkind, (x.detail #>> '{test,minutes}')::int minutes
        from public.training_plan_units(p_plan) x where public.training_unit_test_on(x.unit_id)
      union all
      select 'final', g.id, null, g.id, coalesce(nullif(public.training_plan_final(p_plan, g.id) ->> 'title', ''), 'Đề cuối khoá · ' || g.title), g.title, 100000 + i.seq,
             'bank', (public.training_plan_final(p_plan, g.id) ->> 'minutes')::int
        from training_plan_items i join training_programs g on g.id = i.program_id
       where i.plan_id = p_plan and public.training_plan_final(p_plan, g.id) is not null),
    wl as (
      select ex.*, public.training_exam_mode(p_plan, ex.unit_id, ex.program_id) mode,
             (select w from training_exam_windows w where w.plan_id = p_plan and w.unit_id is not distinct from ex.unit_id
                 and w.program_id is not distinct from ex.program_id order by w.opened_at desc limit 1) w
        from ex)
    select coalesce(jsonb_agg(jsonb_build_object(
        'kind', wl.kind, 'unit_id', wl.unit_id, 'program_id', wl.program_id, 'title', wl.title, 'sub', wl.sub, 'test_kind', wl.tkind,
        'minutes', wl.minutes, 'mode', wl.mode, 'this_session', wl.unit_id is not null and wl.unit_id = v_unit,
        'window', case when (wl.w).id is not null then jsonb_build_object('id', (wl.w).id, 'session_id', (wl.w).session_id, 'audience', (wl.w).audience,
            'opened_at', (wl.w).opened_at, 'closes_at', (wl.w).closes_at, 'closed_at', (wl.w).closed_at,
            'open', (wl.w).closed_at is null and ((wl.w).closes_at is null or (wl.w).closes_at > now())) end,
        'rows', case when (wl.w).id is null then '[]'::jsonb else (
          select coalesce(jsonb_agg(jsonb_build_object('teacher_id', t.id, 'name', t.full_name, 'school', o.name,
                   'started_at', st.started_at, 'submitted_at', st.submitted_at, 'score', st.score, 'opened', st.opened) order by t.full_name), '[]'::jsonb)
            from teachers t left join organizations o on o.id = t.org_id
            left join lateral (
              select min(a.started_at) started_at, max(a.submitted_at) submitted_at, max(a.score) filter (where a.submitted_at is not null) score, null::timestamptz opened
                from training_test_attempts a where wl.kind = 'unit' and a.plan_id = p_plan and a.unit_id = wl.unit_id and a.teacher_id = t.id and a.started_at >= (wl.w).opened_at
              union all
              select min(a.started_at), max(a.submitted_at), max(a.score) filter (where a.submitted_at is not null), null
                from training_final_attempts a where wl.kind = 'final' and a.plan_id = p_plan and a.program_id = wl.program_id and a.teacher_id = t.id and a.started_at >= (wl.w).opened_at
              union all
              select null, null, pr.best_score, pr.test_opened_at
                from training_progress pr where wl.kind = 'unit' and wl.tkind = 'link' and pr.plan_id = p_plan and pr.unit_id = wl.unit_id and pr.teacher_id = t.id
            ) st on (st.started_at is not null or st.opened is not null or st.score is not null)
           where t.id in (select e.teacher_id from training_enrollments e where e.plan_id = p_plan
                            and (wl.kind = 'final' or exists (select 1 from public.training_teacher_units(p_plan, e.teacher_id) y where y.unit_id = wl.unit_id))
                            and ((wl.w).audience = 'all' or exists (select 1 from training_attendance a where a.session_id = (wl.w).session_id and a.teacher_id = e.teacher_id and a.present))))
          end) order by (wl.unit_id is not null and wl.unit_id = v_unit) desc, wl.ord), '[]'::jsonb)
      from wl);
end $function$
;

CREATE OR REPLACE FUNCTION public.training_exam_open(p_plan uuid, p_unit uuid, p_program uuid, p_session uuid DEFAULT NULL::uuid, p_audience text DEFAULT 'all'::text, p_minutes integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id uuid; v_pub text;
begin
  if not public.training_exam_can(p_plan, p_session) then raise exception 'Bạn không có quyền mở đề của đợt này' using errcode = '42501'; end if;
  select pub_status into v_pub from training_plans where id = p_plan;
  if v_pub is distinct from 'published' then raise exception 'Đợt chưa ban hành' using errcode = '22023'; end if;
  if (p_unit is null) = (p_program is null) then raise exception 'Chọn một đề để mở' using errcode = '22023'; end if;
  if p_unit is not null and not exists (select 1 from public.training_plan_units(p_plan) x where x.unit_id = p_unit and public.training_unit_test_on(x.unit_id)) then
    raise exception 'Nội dung này không có bài kiểm tra trong đợt' using errcode = '22023';
  end if;
  if p_program is not null and not exists (select 1 from training_plan_items i join training_programs g on g.id = i.program_id
                                             where i.plan_id = p_plan and g.id = p_program and public.training_plan_final(p_plan, g.id) is not null) then
    raise exception 'Chương trình này không có đề cuối khoá trong đợt' using errcode = '22023';
  end if;
  if public.training_exam_mode(p_plan, p_unit, p_program) <> 'trainer' then
    raise exception 'Đề này để giáo viên tự làm, không cần mở đề' using errcode = '22023';
  end if;
  if coalesce(p_audience, 'all') not in ('all', 'session') then raise exception 'Đối tượng làm bài không hợp lệ' using errcode = '22023'; end if;
  if p_audience = 'session' and p_session is null then raise exception 'Chọn buổi học để mở đề cho học viên có mặt' using errcode = '22023'; end if;
  if p_minutes is not null and (p_minutes < 1 or p_minutes > 10080) then raise exception 'Thời gian mở đề không hợp lệ' using errcode = '22023'; end if;
  -- Mở lại thì đóng lần mở trước của đề này
  update training_exam_windows set closed_at = now()
   where plan_id = p_plan and unit_id is not distinct from p_unit and program_id is not distinct from p_program
     and closed_at is null and (closes_at is null or closes_at > now());
  insert into training_exam_windows (plan_id, unit_id, program_id, session_id, audience, closes_at)
  values (p_plan, p_unit, p_program, p_session, coalesce(p_audience, 'all'), case when p_minutes is not null then now() + make_interval(mins => p_minutes) end)
  returning id into v_id;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_feedback_submit(p_plan uuid, p_scores jsonb, p_comment text DEFAULT NULL::text, p_trainers jsonb DEFAULT '[]'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.training_learner(p_plan); v_org uuid; v_tr uuid[]; e jsonb; v_id uuid;
begin
  if not public.training_feedback_is_open(p_plan, v_teacher) then
    raise exception 'Phiếu đánh giá mở khi khoá đào tạo kết thúc' using errcode = '22023';
  end if;
  if p_scores is null or jsonb_typeof(p_scores) <> 'object' then raise exception 'Phiếu đánh giá không hợp lệ' using errcode = '22023'; end if;
  if length(coalesce(p_comment, '')) > 2000 then raise exception 'Góp ý tối đa 2000 ký tự' using errcode = '22023'; end if;
  select org_id into v_org from teachers where id = v_teacher;
  insert into training_feedback (plan_id, teacher_id, org_id, content, method, organize, materials, applicable, overall, comment)
  values (p_plan, v_teacher, v_org,
    public.training_feedback_score(p_scores, 'content'), public.training_feedback_score(p_scores, 'method'),
    public.training_feedback_score(p_scores, 'organize'), public.training_feedback_score(p_scores, 'materials'),
    public.training_feedback_score(p_scores, 'applicable'), public.training_feedback_score(p_scores, 'overall'),
    nullif(btrim(p_comment), ''))
  on conflict (plan_id, teacher_id) do update set content = excluded.content, method = excluded.method, organize = excluded.organize,
    materials = excluded.materials, applicable = excluded.applicable, overall = excluded.overall, comment = excluded.comment,
    org_id = excluded.org_id, updated_at = now();

  if p_trainers is null or jsonb_typeof(p_trainers) <> 'array' or jsonb_array_length(p_trainers) > 40 then
    raise exception 'Đánh giá giảng viên không hợp lệ' using errcode = '22023';
  end if;
  v_tr := public.training_plan_trainers(p_plan);
  for e in select * from jsonb_array_elements(p_trainers) loop
    if jsonb_typeof(e) <> 'object' or coalesce(e ->> 'id', '') !~ '^[0-9a-f-]{36}$' or not ((e ->> 'id')::uuid = any(v_tr)) then
      raise exception 'Giảng viên không thuộc đợt đào tạo này' using errcode = '22023';
    end if;
    if length(coalesce(e ->> 'comment', '')) > 1000 then raise exception 'Góp ý cho giảng viên tối đa 1000 ký tự' using errcode = '22023'; end if;
    v_id := (e ->> 'id')::uuid;
    insert into training_trainer_feedback (plan_id, teacher_id, trainer_id, org_id, expertise, delivery, interaction, comment)
    values (p_plan, v_teacher, v_id, v_org, public.training_feedback_score(e, 'expertise'), public.training_feedback_score(e, 'delivery'),
      public.training_feedback_score(e, 'interaction'), nullif(btrim(e ->> 'comment'), ''))
    on conflict (plan_id, teacher_id, trainer_id) do update set expertise = excluded.expertise, delivery = excluded.delivery,
      interaction = excluded.interaction, comment = excluded.comment, org_id = excluded.org_id, updated_at = now();
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_learn_mark(p_plan uuid, p_unit uuid, p_key text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.training_learner(p_plan); u training_program_units;
begin
  select * into u from training_program_units where id = p_unit;
  if u.id is null or not exists (select 1 from public.training_plan_units(p_plan) x where x.unit_id = p_unit) then
    raise exception 'Nội dung không thuộc đợt đào tạo này' using errcode = '22023';
  end if;
  if not (p_key = any(public.training_unit_keys(u.detail))) then raise exception 'Mục học không hợp lệ' using errcode = '22023'; end if;
  if not public.training_unit_unlocked(p_plan, p_unit, v_teacher) then
    raise exception 'Hoàn thành nội dung trước rồi mới học nội dung này' using errcode = '22023';
  end if;
  insert into training_progress (plan_id, unit_id, teacher_id, seen) values (p_plan, p_unit, v_teacher, array[p_key])
  on conflict (plan_id, unit_id, teacher_id) do update
    set seen = case when p_key = any(training_progress.seen) then training_progress.seen else training_progress.seen || p_key end, updated_at = now();
  return public.training_progress_refresh(p_plan, p_unit, v_teacher);
end $function$
;

CREATE OR REPLACE FUNCTION public.training_learner(p_plan uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.my_teacher_id();
begin
  if v_teacher is null then raise exception 'Tài khoản chưa liên kết hồ sơ giáo viên' using errcode = '42501'; end if;
  if not exists (select 1 from training_enrollments e join training_plans p on p.id = e.plan_id
                  where e.plan_id = p_plan and e.teacher_id = v_teacher and p.pub_status = 'published') then
    raise exception 'Bạn không có tên trong đợt đào tạo này' using errcode = '42501';
  end if;
  return v_teacher;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_manual_save(p_plan uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k training_plans; r jsonb; u jsonb; v_t uuid; v_u uuid; v_line text; v_h numeric; v_s numeric; v_res text; v_org uuid; n int := 0; i int := 0;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không nhập được kết quả của đợt này' using errcode = '42501'; end if;
  select * into k from training_plans where id = p_plan;
  if k.result_source <> 'manual' then raise exception 'Đợt này tự tính kết quả từ điểm danh và bài kiểm tra' using errcode = '22023'; end if;
  if k.closed_at is not null then raise exception 'Đợt đã kết thúc: mở lại đợt để sửa kết quả' using errcode = '22023'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'Dữ liệu không hợp lệ' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_line := coalesce(r ->> 'line', i::text);
    v_t := nullif(r ->> 'teacher_id', '')::uuid;
    if v_t is null or not exists (select 1 from training_enrollments where plan_id = p_plan and teacher_id = v_t) then
      raise exception 'Dòng %: giáo viên không có trong đợt', v_line using errcode = '22023';
    end if;
    select org_id into v_org from teachers where id = v_t;
    if public.training_org_mode(p_plan, v_org) <> 'list' then
      raise exception 'Dòng %: trường của giáo viên ghi theo số lượng', v_line using errcode = '22023';
    end if;
    v_s := nullif(r ->> 'score', '')::numeric;
    if v_s is not null and (v_s < 0 or v_s > 10) then raise exception 'Dòng %: điểm phải từ 0 đến 10', v_line using errcode = '22023'; end if;
    v_res := coalesce(nullif(r ->> 'result', ''), 'pending');
    if v_res not in ('pass', 'fail', 'pending') then raise exception 'Dòng %: kết quả phải là Đạt, Chưa đạt hoặc để trống', v_line using errcode = '22023'; end if;
    for u in select * from jsonb_array_elements(coalesce(r -> 'units', '[]'::jsonb)) loop
      v_u := nullif(u ->> 'unit_id', '')::uuid;
      if v_u is null or not exists (select 1 from public.training_plan_modules(p_plan) m where m.unit_id = v_u) then
        raise exception 'Dòng %: mô-đun không thuộc đợt', v_line using errcode = '22023';
      end if;
      v_h := nullif(u ->> 'hours', '')::numeric;
      if v_h is null then
        delete from training_unit_results where plan_id = p_plan and teacher_id = v_t and unit_id = v_u;
      else
        if v_h < 0 or v_h > 500 then raise exception 'Dòng %: số giờ không hợp lệ', v_line using errcode = '22023'; end if;
        insert into training_unit_results (plan_id, teacher_id, unit_id, hours) values (p_plan, v_t, v_u, v_h)
        on conflict (plan_id, teacher_id, unit_id) do update set hours = excluded.hours;
      end if;
    end loop;
    insert into training_results (plan_id, teacher_id, source, score, total_score, result, decided_by, decided_at)
    values (p_plan, v_t, 'manual', v_s, v_s, v_res, case when v_res <> 'pending' then auth.uid() end, case when v_res <> 'pending' then now() end)
    on conflict (plan_id, teacher_id) do update set source = 'manual', score = excluded.score, total_score = excluded.total_score,
      result = excluded.result, decided_by = excluded.decided_by, decided_at = excluded.decided_at, updated_at = now();
    perform public.training_cert_sync(p_plan, v_t, v_res);
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_ph2_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_plan uuid := coalesce(new.plan_id, old.plan_id); v_src text;
begin
  if tg_table_name = 'training_results' then
    v_src := coalesce(new.source, old.source);
    if v_src <> 'manual' then return coalesce(new, old); end if;
  end if;
  if exists (select 1 from training_plans where id = v_plan and closed_at is not null) then
    raise exception 'Đợt đã kết thúc: mở lại đợt để sửa kết quả' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_add_me(p_plan uuid, p_approve boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_t uuid := public.my_teacher_id(); pr profiles;
begin
  if not public.training_plan_can_manage(p_plan) then
    raise exception 'Bạn không ghi danh được vào đợt này: dùng mục Đăng ký đào tạo' using errcode = '42501';
  end if;
  if v_t is null then
    select * into pr from profiles where id = auth.uid();
    if pr.id is null or public.my_org_id() is null then raise exception 'Tài khoản chưa có đơn vị làm việc' using errcode = '22023'; end if;
    insert into teachers (org_id, profile_id, full_name, email) values (public.my_org_id(), pr.id, pr.full_name, pr.email)
    returning id into v_t;
  end if;
  perform public.training_plan_add_teachers(p_plan, array[v_t], p_approve);
  return v_t;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_add_teachers(p_plan uuid, p_teachers uuid[], p_approve boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p training_plans; n int; v_ids uuid[];
begin
  select * into p from training_plans where id = p_plan;
  if p.id is null or not public.training_plan_can_manage(p_plan) then
    raise exception 'Bạn không thêm được giáo viên vào đợt này' using errcode = '42501';
  end if;
  if p.pub_status <> 'published' then raise exception 'Ban hành đợt trước khi thêm giáo viên' using errcode = '22023'; end if;
  v_ids := array(select distinct x from unnest(coalesce(p_teachers, '{}')) x where x is not null);
  if cardinality(v_ids) = 0 then raise exception 'Chọn ít nhất một giáo viên' using errcode = '22023'; end if;
  if cardinality(v_ids) > 2000 then raise exception 'Mỗi lần thêm tối đa 2000 giáo viên' using errcode = '22023'; end if;
  if (select count(*) from teachers where id = any(v_ids)) <> cardinality(v_ids) then
    raise exception 'Không tìm thấy giáo viên' using errcode = '22023';
  end if;
  if not public.is_platform_admin() and exists (select 1 from teachers t where t.id = any(v_ids)
       and not (t.org_id in (select public.my_org_tree()) or t.profile_id = auth.uid())) then
    raise exception 'Giáo viên không thuộc phạm vi quản lý' using errcode = '42501';
  end if;
  -- Trường chưa được gán thì gán (không đặt chỉ tiêu)
  insert into training_plan_orgs (plan_id, org_id)
  select distinct p_plan, t.org_id from teachers t join organizations o on o.id = t.org_id and o.type = 'school'
   where t.id = any(v_ids)
  on conflict (plan_id, org_id) do nothing;
  perform set_config('app.training_unassign', 'on', true);
  insert into training_enrollments (org_id, plan_id, teacher_id, source)
  select t.org_id, p_plan, t.id, 'admin' from teachers t
   where t.id = any(v_ids) and not exists (select 1 from training_enrollments e where e.plan_id = p_plan and e.teacher_id = t.id);
  get diagnostics n = row_count;
  perform set_config('app.training_unassign', 'off', true);
  -- Trạng thái danh sách của các trường vừa thêm
  update training_plan_orgs o
     set status = case when p_approve then 'approved' else 'submitted' end,
         submitted_at = coalesce(o.submitted_at, now()),
         decided_at = case when p_approve then now() end,
         decided_by = case when p_approve then auth.uid() end,
         note = null
   where o.plan_id = p_plan and o.org_id in (select t.org_id from teachers t where t.id = any(v_ids))
     and not (p_approve and o.status = 'approved');
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_assign(p_plan uuid, p_orgs uuid[], p_quota integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p training_plans; v_org uuid; n int := 0;
begin
  select * into p from training_plans where id = p_plan;
  if p.id is null or not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không gán được đợt này' using errcode = '42501'; end if;
  if p.pub_status <> 'published' then raise exception 'Chỉ gán được đợt đã ban hành' using errcode = '22023'; end if;
  if p_quota is not null and p_quota not between 0 and 10000 then raise exception 'Chỉ tiêu không hợp lệ' using errcode = '22023'; end if;
  foreach v_org in array coalesce(p_orgs, '{}') loop
    if v_org is null or not (v_org in (select public.my_org_tree()) or public.is_platform_admin()) then
      raise exception 'Trường không thuộc phạm vi quản lý' using errcode = '42501';
    end if;
    if not exists (select 1 from organizations o where o.id = v_org and o.type = 'school') then
      raise exception 'Chỉ gán đợt đào tạo cho trường' using errcode = '22023';
    end if;
    insert into training_plan_orgs (plan_id, org_id, quota) values (p_plan, v_org, p_quota)
    on conflict (plan_id, org_id) do update set quota = coalesce(excluded.quota, training_plan_orgs.quota);
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_close(p_plan uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p training_plans; v_future int; v_absent int := 0; v_n int; s record; t record; r jsonb;
begin
  select * into p from training_plans where id = p_plan for update;
  if p.id is null then raise exception 'Không tìm thấy đợt' using errcode = '22023'; end if;
  if not (public.is_platform_admin() or public.training_plan_can_manage(p_plan)) then
    raise exception 'Bạn không kết thúc được đợt này' using errcode = '42501';
  end if;
  if p.pub_status <> 'published' then raise exception 'Chỉ kết thúc được đợt đã ban hành' using errcode = '22023'; end if;
  if p.closed_at is not null then raise exception 'Đợt đã kết thúc' using errcode = '22023'; end if;
  select count(*) into v_future from training_sessions where plan_id = p_plan and starts_at > now();
  if v_future > 0 then
    raise exception 'Còn % buổi chưa diễn ra: xoá hoặc dời lịch các buổi này trước khi kết thúc đợt', v_future using errcode = '22023';
  end if;
  -- Chốt điểm danh các buổi chưa chốt (chưa điểm danh = vắng)
  for s in select id from training_sessions where plan_id = p_plan and closed_at is null loop
    update training_attendance set present = false, updated_by = auth.uid() where session_id = s.id and present is null;
    get diagnostics v_n = row_count; v_absent := v_absent + v_n;
    update training_sessions set closed_at = now() where id = s.id;
  end loop;
  update training_plans set closed_at = now(), closed_by = auth.uid(), close_note = left(nullif(btrim(p_note), ''), 1000), self_register = false
   where id = p_plan;
  -- Đăng ký chưa xử lý: kết thúc
  update training_registrations set status = 'rejected', reason = 'Đợt đã kết thúc', decided_at = now(), decided_by = auth.uid()
   where plan_id = p_plan and status in ('pending', 'waitlist');
  -- Báo cho giáo viên có tên
  for t in select te.profile_id, te.org_id from training_enrollments e join teachers te on te.id = e.teacher_id
            where e.plan_id = p_plan and te.profile_id is not null loop
    perform public.notify_user(t.profile_id, t.org_id, 'training_closed',
      left('Đợt đào tạo đã kết thúc: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
      'Kết quả và chứng nhận được cập nhật ở mục Đào tạo của tôi › Chứng nhận.', 'Chứng chỉ đào tạo', 'teacher', p_plan);
  end loop;
  select jsonb_build_object(
    'enrolled', count(*),
    'passed', count(*) filter (where r.result = 'pass'),
    'failed', count(*) filter (where r.result = 'fail'),
    'pending', count(*) filter (where r.result is null or r.result = 'pending'),
    'absent_marked', v_absent)
    into r
    from training_enrollments e left join training_results r on r.plan_id = e.plan_id and r.teacher_id = e.teacher_id
   where e.plan_id = p_plan;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_closed_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_table_name = 'training_registrations' then
    if new.status not in ('pending', 'waitlist') then return new; end if;
  end if;
  if exists (select 1 from training_plans where id = new.plan_id and closed_at is not null) then
    raise exception 'Đợt đã kết thúc: không ghi danh hoặc đăng ký thêm' using errcode = '22023';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_exams_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g training_programs; k text; v jsonb; u training_program_units; n int; o jsonb; nf jsonb;
begin
  if not public.training_plan_can_manage(new.plan_id) then
    raise exception 'Chỉ đơn vị lập đợt được đổi đề của đợt' using errcode = '42501';
  end if;
  select * into g from training_programs where id = new.program_id;
  if not exists (select 1 from training_plan_items i where i.plan_id = new.plan_id and i.program_id = new.program_id) then
    raise exception 'Chương trình không có trong đợt' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.plan_id, new.program_id) is distinct from (old.plan_id, old.program_id) then
    raise exception 'Không đổi được đợt, chương trình của đề' using errcode = '22023';
  end if;
  if new.final is not null and jsonb_typeof(new.final) = 'null' then new.final := null; end if;
  perform public.training_final_exam_check(new.final);
  -- Bài kiểm tra nội dung: chỉ thay câu hỏi / link
  if new.tests is null or jsonb_typeof(new.tests) <> 'object' then new.tests := '{}'::jsonb; end if;
  for k, v in select * from jsonb_each(new.tests) loop
    if k !~ '^[0-9a-f-]{36}$' then raise exception 'Bài kiểm tra không hợp lệ' using errcode = '22023'; end if;
    select * into u from training_program_units where id = k::uuid and program_id = new.program_id and kind = 'content';
    if u.id is null or not u.has_test then raise exception 'Nội dung không có bài kiểm tra trong chương trình' using errcode = '22023'; end if;
    v := public.training_test_patch(v);
    if public.training_unit_test_kind(u.detail) = 'link' then
      v := v - 'qids' - 'count' - 'minutes';
      if coalesce(btrim(v ->> 'url'), '') !~* '^https?://' or length(v ->> 'url') > 1000 then
        raise exception 'Link bài kiểm tra "%" không hợp lệ', u.title using errcode = '22023';
      end if;
      if length(coalesce(v ->> 'note', '')) > 500 or (v ? 'due' and jsonb_typeof(v -> 'due') <> 'null' and coalesce(v ->> 'due', '') !~ '^\d{4}-\d{2}-\d{2}$') then
        raise exception 'Hướng dẫn hoặc hạn làm bài "%" không hợp lệ', u.title using errcode = '22023';
      end if;
    else
      v := v - 'url' - 'note' - 'due';
      if jsonb_typeof(v -> 'qids') is distinct from 'array' then raise exception 'Chọn câu hỏi cho bài kiểm tra "%"', u.title using errcode = '22023'; end if;
      n := jsonb_array_length(v -> 'qids');
      if n < 1 or n > 200 then raise exception 'Bài kiểm tra "%" cần từ 1 đến 200 câu', u.title using errcode = '22023'; end if;
      if exists (select 1 from jsonb_array_elements_text(v -> 'qids') q
                  where q !~ '^[0-9a-f-]{36}$' or not exists (select 1 from question_bank b where b.id = q::uuid)) then
        raise exception 'Có câu hỏi không còn trong ngân hàng' using errcode = '22023';
      end if;
      if (v ? 'count' and jsonb_typeof(v -> 'count') <> 'null' and ((v ->> 'count')::numeric < 1 or (v ->> 'count')::numeric > n))
         or (v ? 'minutes' and jsonb_typeof(v -> 'minutes') <> 'null' and ((v ->> 'minutes')::numeric < 1 or (v ->> 'minutes')::numeric > 300)) then
        raise exception 'Số câu mỗi lượt hoặc thời gian của "%" không hợp lệ', u.title using errcode = '22023';
      end if;
    end if;
    new.tests := jsonb_set(new.tests, array[k], v);
  end loop;
  -- Đã có người nộp đề cuối khoá: giữ điểm đạt và số lượt
  o := case when tg_op = 'UPDATE' then coalesce(old.final, g.final_exam) else g.final_exam end;
  nf := coalesce(new.final, g.final_exam);
  if ((o ->> 'pass') is distinct from (nf ->> 'pass') or coalesce((o ->> 'attempts')::int, 0) <> coalesce((nf ->> 'attempts')::int, 0))
     and exists (select 1 from training_final_attempts a where a.plan_id = new.plan_id and a.program_id = new.program_id and a.submitted_at is not null) then
    raise exception 'Đã có nhà giáo nộp đề cuối khoá: không đổi được điểm đạt và số lượt làm' using errcode = '22023';
  end if;
  new.reason := nullif(btrim(left(new.reason, 500)), '');
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_item_upgrade(p_plan uuid, p_program uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k training_plans; o training_programs; n training_programs; it training_plan_items;
        v_map jsonb; v_units uuid[]; v_ses int; v_lost int;
begin
  select * into k from training_plans where id = p_plan;
  if k.id is null or not public.training_plan_can_manage(p_plan) then
    raise exception 'Bạn không sửa được đợt này' using errcode = '42501';
  end if;
  if k.pub_status = 'archived' or k.closed_at is not null then
    raise exception 'Đợt đã kết thúc: không đổi phiên bản chương trình' using errcode = '22023';
  end if;
  select * into it from training_plan_items where plan_id = p_plan and program_id = p_program for update;
  if it.plan_id is null then raise exception 'Chương trình không có trong đợt' using errcode = '22023'; end if;
  select * into o from training_programs where id = p_program;
  select * into n from training_programs where family_id = o.family_id and status = 'published' and version_no > o.version_no
   order by version_no desc limit 1;
  if n.id is null then raise exception 'Chưa có phiên bản mới hơn đã ban hành' using errcode = '22023'; end if;
  if exists (select 1 from training_plan_items where plan_id = p_plan and program_id = n.id) then
    raise exception 'Đợt đã có phiên bản mới của chương trình này' using errcode = '22023';
  end if;
  if exists (select 1 from training_progress pr join training_program_units u on u.id = pr.unit_id where pr.plan_id = p_plan and u.program_id = o.id)
     or exists (select 1 from training_test_attempts a join training_program_units u on u.id = a.unit_id where a.plan_id = p_plan and u.program_id = o.id)
     or exists (select 1 from training_sessions s join training_program_units u on u.id = any(s.unit_ids) where s.plan_id = p_plan and u.program_id = o.id and s.closed_at is not null) then
    raise exception 'Giáo viên đã học hoặc đã chốt điểm danh nội dung của phiên bản đang dùng: giữ phiên bản này, hoặc lập đợt mới cho phiên bản mới' using errcode = '22023';
  end if;

  -- Nối nội dung cũ → mới: môn theo tên rồi theo thứ tự; nội dung trong môn đã nối theo tên rồi theo thứ tự
  with os as (select id, seq, lower(btrim(title)) t from training_program_units where program_id = o.id and kind = 'subject'),
       ns as (select id, seq, lower(btrim(title)) t from training_program_units where program_id = n.id and kind = 'subject'),
       sm as (select os.id oid, coalesce((select ns.id from ns where ns.t = os.t order by ns.seq limit 1),
                                         (select ns.id from ns where ns.seq = os.seq and not exists (select 1 from os o2 where o2.t = ns.t) limit 1)) nid from os),
       oc as (select u.id, u.parent_id, u.seq, lower(btrim(u.title)) t from training_program_units u where u.program_id = o.id and u.kind = 'content'),
       nc as (select u.id, u.parent_id, u.seq, lower(btrim(u.title)) t from training_program_units u where u.program_id = n.id and u.kind = 'content'),
       cm as (select oc.id oid, coalesce(
                (select nc.id from nc where nc.parent_id = sm.nid and nc.t = oc.t order by nc.seq limit 1),
                (select nc.id from nc where nc.parent_id = sm.nid and nc.seq = oc.seq
                   and not exists (select 1 from oc o2 where o2.parent_id = oc.parent_id and o2.t = nc.t) limit 1)) nid
                from oc join sm on sm.oid = oc.parent_id)
  select coalesce(jsonb_object_agg(oid::text, nid::text) filter (where nid is not null), '{}') into v_map from cm;

  if it.units is not null then
    v_units := array(select (v_map ->> x::text)::uuid from unnest(it.units) x where v_map ? x::text);
    v_lost := cardinality(it.units) - cardinality(v_units);
    if cardinality(v_units) = 0 then v_units := null; end if;   -- không nội dung nào còn: dùng toàn bộ phiên bản mới
  else
    v_lost := (select count(*) from training_program_units u where u.program_id = o.id and u.kind = 'content' and not (v_map ? u.id::text));
  end if;

  -- Kế hoạch đã ban hành vẫn đổi được phiên bản (bỏ qua chặn sửa của kế hoạch, như khi đổi tên giảng viên)
  perform set_config('app.training_trainer_sync', 'on', true);
  update training_plan_items set program_id = n.id, units = v_units where plan_id = p_plan and program_id = o.id;
  perform set_config('app.training_trainer_sync', '', true);

  update training_sessions s set
         unit_ids = array(select coalesce((v_map ->> su.uid::text)::uuid, su.uid) from unnest(s.unit_ids) with ordinality su(uid, pos)
                           where v_map ? su.uid::text or su.uid not in (select id from training_program_units where program_id = o.id) order by su.pos),
         unit_times = (select jsonb_object_agg(coalesce(v_map ->> ut.key, ut.key), ut.value) from jsonb_each(s.unit_times) ut)
   where s.plan_id = p_plan and s.unit_ids && array(select id from training_program_units where program_id = o.id);
  get diagnostics v_ses = row_count;

  update training_enrollments e set
         units = case when e.units is null then null else nullif(array(select (v_map ->> x::text)::uuid from unnest(e.units) x where v_map ? x::text
                       union select x from unnest(e.units) x where x not in (select id from training_program_units where program_id = o.id)), '{}') end,
         exempt_units = array(select (v_map ->> x::text)::uuid from unnest(e.exempt_units) x where v_map ? x::text
                       union select x from unnest(e.exempt_units) x where x not in (select id from training_program_units where program_id = o.id))
   where e.plan_id = p_plan
     and (e.units && array(select id from training_program_units where program_id = o.id)
          or e.exempt_units && array(select id from training_program_units where program_id = o.id));
  update training_registrations r set
         units = case when r.units is null then null else nullif(array(select (v_map ->> x::text)::uuid from unnest(r.units) x where v_map ? x::text
                       union select x from unnest(r.units) x where x not in (select id from training_program_units where program_id = o.id)), '{}') end,
         exempt_units = array(select (v_map ->> x::text)::uuid from unnest(r.exempt_units) x where v_map ? x::text
                       union select x from unnest(r.exempt_units) x where x not in (select id from training_program_units where program_id = o.id))
   where r.plan_id = p_plan
     and (r.units && array(select id from training_program_units where program_id = o.id)
          or r.exempt_units && array(select id from training_program_units where program_id = o.id));

  return jsonb_build_object('program', n.id, 'version', n.version_no, 'sessions', v_ses, 'dropped', v_lost);
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_items_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record := coalesce(new, old); v_st text; v_org uuid;
begin
  select pub_status, org_id into v_st, v_org from training_plans where id = r.plan_id;
  if v_st is null then return coalesce(new, old); end if;      -- xoá theo dây chuyền
  if current_setting('app.training_trainer_sync', true) = 'on' then return new; end if;   -- đổi tên giảng viên
  if v_st <> 'draft' then raise exception 'Đợt đã ban hành: chuyển về nháp để sửa' using errcode = '22023'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if (tg_op = 'INSERT' or new.program_id <> old.program_id)
     and not exists (select 1 from training_programs t where t.id = new.program_id and t.status = 'published') then
    raise exception 'Chỉ chọn chương trình đào tạo đã ban hành' using errcode = '22023';
  end if;
  new.note := nullif(btrim(new.note), '');
  -- Giảng viên: chọn từ danh sách thì tên hiển thị tự ghép; chưa chọn ai thì giữ tên nhập tay cũ (nếu có)
  new.trainer_ids := public.training_trainers_check(new.trainer_ids, v_org);
  new.trainer := case when cardinality(new.trainer_ids) > 0 then public.trainer_names(new.trainer_ids) else nullif(btrim(new.trainer), '') end;
  -- Nội dung chọn: null = toàn bộ chương trình. Bỏ trùng, giữ thứ tự chương trình; chọn đủ mọi nội dung thì lưu null.
  if new.units is not null then
    if exists (select 1 from unnest(new.units) x where not exists (select 1 from training_program_units u
                 where u.id = x and u.program_id = new.program_id and u.kind = 'content')) then
      raise exception 'Nội dung chọn không thuộc chương trình đào tạo' using errcode = '22023';
    end if;
    new.units := array(select u.id from training_program_units u join training_program_units sj on sj.id = u.parent_id
                        where u.id = any(new.units) order by sj.seq, u.seq);
    if cardinality(new.units) = 0 then raise exception 'Chọn ít nhất một nội dung đào tạo' using errcode = '22023'; end if;
    if not exists (select 1 from training_program_units u where u.program_id = new.program_id and u.kind = 'content' and not (u.id = any(new.units))) then
      new.units := null;
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_items_scope()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_org uuid; g training_programs; v_bad text; v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if tg_op = 'UPDATE' and new.program_id = old.program_id then return new; end if;
  select org_id into v_org from training_plans where id = new.plan_id;
  select * into g from training_programs where id = new.program_id;
  if g.id is null or v_org is null then return new; end if;
  if not public.training_program_usable_by(g.id, v_org) then
    raise exception 'Chương trình "%" không thuộc phạm vi áp dụng của đơn vị lập đợt', g.title using errcode = '22023';
  end if;
  if g.effective_from is not null and g.effective_from > v_today then
    raise exception 'Chương trình "%" có hiệu lực từ %', g.title, to_char(g.effective_from, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if g.effective_to is not null and g.effective_to < v_today then
    raise exception 'Chương trình "%" đã hết hiệu lực (%)', g.title, to_char(g.effective_to, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  select string_agg(og.name, ', ' order by og.name) into v_bad
    from training_plan_orgs o join organizations og on og.id = o.org_id
   where o.plan_id = new.plan_id and not public.training_program_applies(g.id, o.org_id);
  if v_bad is not null then
    raise exception 'Trường ngoài phạm vi áp dụng của chương trình "%": %', g.title, v_bad using errcode = '22023';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_reopen(p_plan uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.is_platform_admin() or public.training_plan_can_manage(p_plan)) then
    raise exception 'Bạn không mở lại được đợt này' using errcode = '42501';
  end if;
  update training_plans set closed_at = null, closed_by = null, close_note = null where id = p_plan and closed_at is not null;
  if not found then raise exception 'Đợt chưa kết thúc' using errcode = '22023'; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_review(p_plan uuid, p_org uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o training_plan_orgs; p training_plans;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không duyệt được đợt này' using errcode = '42501'; end if;
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = p_org for update;
  if o.plan_id is null then raise exception 'Đợt chưa gán cho trường' using errcode = '22023'; end if;
  if p_approve and o.status <> 'submitted' then raise exception 'Trường chưa gửi danh sách' using errcode = '22023'; end if;
  if not p_approve and o.status not in ('submitted', 'approved') then raise exception 'Danh sách chưa gửi nên không trả lại được' using errcode = '22023'; end if;
  if not p_approve and nullif(btrim(p_note), '') is null then raise exception 'Nhập lý do trả lại' using errcode = '22023'; end if;
  update training_plan_orgs set status = case when p_approve then 'approved' else 'returned' end,
         note = left(nullif(btrim(p_note), ''), 1000), decided_at = now(), decided_by = auth.uid()
   where plan_id = p_plan and org_id = p_org;
  if p_approve then
    select * into p from training_plans where id = p_plan;
    perform public.notify_user(t.profile_id, t.org_id, 'training_approved', left('Được duyệt tham gia đào tạo: ' || p.name, 200),
      left('Danh sách của trường đã được duyệt' || coalesce(', bắt đầu ' || to_char(p.starts_on, 'DD/MM/YYYY'), '') || '. Xem lịch ở mục Lịch đào tạo.', 1000),
      'Lịch đào tạo', 'teacher', p_plan)
      from training_enrollments e join teachers t on t.id = e.teacher_id
     where e.plan_id = p_plan and t.org_id = p_org and t.profile_id is not null;
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_schedule(p_plan uuid, p_start date, p_time time without time zone DEFAULT '08:00:00'::time without time zone, p_hours_per_day numeric DEFAULT 4, p_skip_weekend boolean DEFAULT true)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p training_plans; r record; d date := p_start; used numeric := 0; h numeric; n int := 0; v_mode text; v_start timestamptz;
begin
  select * into p from training_plans where id = p_plan;
  if p.id is null or not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không xếp lịch được đợt này' using errcode = '42501'; end if;
  if p.pub_status <> 'published' then raise exception 'Chỉ xếp lịch cho đợt đã ban hành' using errcode = '22023'; end if;
  if p_start is null or p_hours_per_day is null or p_hours_per_day <= 0 or p_hours_per_day > 12 then
    raise exception 'Ngày bắt đầu hoặc số giờ mỗi ngày không hợp lệ' using errcode = '22023';
  end if;
  for r in select u.id, u.title, u.hours, u.mode, i.trainer, i.trainer_ids
             from training_plan_items i
             join training_program_units sj on sj.program_id = i.program_id and sj.kind = 'subject'
             join training_program_units u on u.parent_id = sj.id and u.kind = 'content'
            where i.plan_id = p_plan and (i.units is null or u.id = any(i.units))
              and not exists (select 1 from training_sessions s where s.plan_id = p_plan and u.id = any(s.unit_ids))
            order by i.seq, sj.seq, u.seq loop
    h := least(greatest(coalesce(r.hours, 0), 0.5), 12);
    if used > 0 and used + h > p_hours_per_day then d := d + 1; used := 0; end if;
    while p_skip_weekend and extract(isodow from d) in (6, 7) loop d := d + 1; end loop;
    v_mode := coalesce(r.mode, case when p.mode in ('online', 'offline') then p.mode else 'offline' end);
    v_start := ((d + p_time)::timestamp + make_interval(mins => (used * 60)::int)) at time zone 'Asia/Ho_Chi_Minh';
    insert into training_sessions (org_id, plan_id, unit_id, title, starts_at, ends_at, mode, trainer, trainer_ids)
    values (p.org_id, p_plan, r.id, r.title, v_start, v_start + make_interval(mins => (h * 60)::int), v_mode, r.trainer, r.trainer_ids);
    used := used + h; n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_submit(p_plan uuid, p_org uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare o training_plan_orgs; v_org uuid := coalesce(p_org, public.my_org_id()); v_n int;
begin
  if not public.is_platform_admin() and not (v_org in (select public.my_org_tree()) and public.is_staff() and (public.has_perm('training', 'edit') or public.has_perm('training', 'create'))) then
    raise exception 'Bạn không gửi được danh sách của trường này' using errcode = '42501';
  end if;
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = v_org for update;
  if o.plan_id is null then raise exception 'Đợt chưa gán cho trường' using errcode = '22023'; end if;
  if o.status not in ('assigned', 'returned') then raise exception 'Danh sách đã gửi rồi' using errcode = '22023'; end if;
  if public.training_org_mode(p_plan, v_org) = 'count' then
    if coalesce(o.headcount, 0) = 0 then raise exception 'Chưa nhập số giáo viên tham gia' using errcode = '22023'; end if;
    if o.quota is not null and o.headcount > o.quota then
      raise exception 'Số giáo viên % vượt chỉ tiêu % của trường', o.headcount, o.quota using errcode = '22023';
    end if;
  else
    select count(*) into v_n from training_registrations where plan_id = p_plan and org_id = v_org and status = 'pending';
    if v_n > 0 then raise exception 'Còn % đăng ký của giáo viên chưa xử lý: nhận hoặc từ chối trước khi gửi', v_n using errcode = '22023'; end if;
    select count(*) into v_n from training_enrollments e join teachers t on t.id = e.teacher_id where e.plan_id = p_plan and t.org_id = v_org;
    if v_n = 0 then raise exception 'Chưa chọn giáo viên nào' using errcode = '22023'; end if;
    if o.quota is not null and v_n > o.quota then
      raise exception 'Đã chọn % giáo viên, vượt chỉ tiêu % của trường', v_n, o.quota using errcode = '22023';
    end if;
  end if;
  update training_plan_orgs set status = 'submitted', submitted_at = now() where plan_id = p_plan and org_id = v_org;
  update training_registrations set status = 'rejected', reason = 'Hết chỗ: trường đã gửi danh sách tham gia', decided_at = now(), decided_by = auth.uid()
   where plan_id = p_plan and org_id = v_org and status = 'waitlist';
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plan_unassign(p_plan uuid, p_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không sửa được đợt này' using errcode = '42501'; end if;
  perform set_config('app.training_unassign', 'on', true);
  delete from training_enrollments e using teachers t where e.plan_id = p_plan and t.id = e.teacher_id and t.org_id = p_org;
  perform set_config('app.training_unassign', 'off', true);
  delete from training_registrations where plan_id = p_plan and org_id = p_org;
  delete from training_plan_orgs where plan_id = p_plan and org_id = p_org;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_plans_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_err text;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from training_plan_orgs where plan_id = old.id) then
      raise exception 'Đợt đã gán cho trường: bỏ gán hết trường hoặc chuyển sang Ngừng dùng' using errcode = '22023';
    end if;
    return old;
  end if;
  new.name := btrim(new.name); new.updated_at := now();
  new.year_name := nullif(btrim(new.year_name), ''); new.note := nullif(btrim(new.note), '');
  if tg_op = 'INSERT' then
    if new.plan_code is null or btrim(new.plan_code) = '' then
      select 'KHTH-' || lpad((coalesce(max(substring(plan_code from '^KHTH-(\d+)$')::int), 0) + 1)::text, 3, '0') into new.plan_code
        from training_plans where org_id = new.org_id;
    end if;
    if new.pub_status = 'published' then new.published_at := now(); end if;
    return new;
  end if;
  if new.org_id <> old.org_id or new.plan_code is distinct from old.plan_code then
    raise exception 'Không đổi đơn vị hoặc mã của đợt đào tạo' using errcode = '22023';
  end if;
  if old.pub_status <> 'draft' and new.pub_status <> 'draft'
     and (new.name, new.year_name, new.term, new.mode, new.provider, new.starts_on, new.ends_on, new.budget)
         is distinct from (old.name, old.year_name, old.term, old.mode, old.provider, old.starts_on, old.ends_on, old.budget) then
    raise exception 'Đợt đã ban hành: chuyển về nháp để sửa' using errcode = '22023';
  end if;
  if new.pub_status = 'draft' and old.pub_status <> 'draft' and exists (select 1 from training_plan_orgs where plan_id = new.id) then
    raise exception 'Đợt đã gán cho trường nên không chuyển về nháp được' using errcode = '22023';
  end if;
  if new.pub_status = 'published' and old.pub_status = 'draft' then
    v_err := public.training_plan_errors(new.id);
    if v_err is not null then raise exception 'Chưa ban hành được: %', v_err using errcode = '22023'; end if;
    -- Tóm tắt cho các trang cũ: loại chương trình (CT1–CT5) và tổng số giờ
    select string_agg(distinct c, ',' order by c) into new.program
      from training_plan_items i join training_programs t on t.id = i.program_id
      cross join lateral unnest(coalesce(nullif(t.ct_codes, '{}'), array[t.ct_code])) c
     where i.plan_id = new.id and c is not null;
    new.code := new.program;
    select round(coalesce(sum(u.hours), 0))::int into new.hours
      from training_plan_items i join training_program_units u on u.program_id = i.program_id and u.kind = 'content' where i.plan_id = new.id and (i.units is null or u.id = any(i.units));
    new.published_at := now();
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_product_review(p_plan uuid, p_teacher uuid, p_accept boolean, p_feedback text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không quản lý đợt này' using errcode = '42501'; end if;
  if not p_accept and nullif(btrim(p_feedback), '') is null then raise exception 'Trả lại thì ghi nhận xét để GV sửa' using errcode = '22023'; end if;
  update training_products set status = case when p_accept then 'accepted' else 'returned' end, feedback = nullif(btrim(p_feedback), ''),
         reviewed_by = auth.uid(), reviewed_at = now()
   where plan_id = p_plan and teacher_id = p_teacher;
  if not found then raise exception 'Giáo viên chưa nộp sản phẩm' using errcode = '22023'; end if;
  insert into notifications (org_id, user_id, kind, title, body, page, portal, ref_id)
  select t.org_id, t.profile_id, 'training_product',
         case when p_accept then 'Sản phẩm đào tạo đã được nhận' else 'Sản phẩm đào tạo bị trả lại' end,
         (select name from training_plans where id = p_plan) || coalesce(': ' || nullif(btrim(p_feedback), ''), ''),
         'Bài giảng đào tạo', 'teacher', p_plan
    from teachers t where t.id = p_teacher and t.profile_id is not null;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_register(p_plan uuid, p_units uuid[] DEFAULT NULL::uuid[], p_exempt uuid[] DEFAULT '{}'::uuid[], p_note text DEFAULT NULL::text, p_wait boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_t uuid := public.my_teacher_id(); t teachers; c jsonb; p training_plans; r training_registrations; v_st text := 'pending';
        u uuid;
begin
  if v_t is null then raise exception 'Tài khoản chưa liên kết hồ sơ giáo viên' using errcode = '42501'; end if;
  select * into t from teachers where id = v_t;
  select * into p from training_plans where id = p_plan;
  select * into r from training_registrations where plan_id = p_plan and teacher_id = v_t for update;
  if r.status = 'accepted' then raise exception 'Đăng ký của bạn đã được duyệt' using errcode = '22023'; end if;
  c := public.training_register_check(p_plan, p_units, p_exempt);
  if jsonb_array_length(c -> 'errors') > 0 then
    raise exception '%', (select string_agg(x, '; ') from jsonb_array_elements_text(c -> 'errors') x) using errcode = '22023';
  end if;
  if jsonb_array_length(c -> 'full') > 0 then
    if not coalesce(p_wait, false) then
      raise exception '%', (select string_agg(x, '; ') from jsonb_array_elements_text(c -> 'full') x) || '. Bạn có thể gửi đăng ký chờ.' using errcode = '22023';
    end if;
    v_st := 'waitlist';
  end if;
  insert into training_registrations (plan_id, teacher_id, org_id, units, exempt_units, note, warnings, status, reason, created_at, decided_at, decided_by)
  values (p_plan, v_t, t.org_id,
          case when jsonb_typeof(c -> 'units') = 'array' then array(select jsonb_array_elements_text(c -> 'units')::uuid) end,
          array(select jsonb_array_elements_text(c -> 'exempt')::uuid),
          left(nullif(btrim(p_note), ''), 500), array(select jsonb_array_elements_text(c -> 'warnings')), v_st, null, now(), null, null)
  on conflict (plan_id, teacher_id) do update set units = excluded.units, exempt_units = excluded.exempt_units, note = excluded.note,
    warnings = excluded.warnings, status = excluded.status, reason = null,
    created_at = case when training_registrations.status = 'waitlist' and excluded.status = 'waitlist' then training_registrations.created_at else now() end,
    decided_at = null, decided_by = null;
  if v_st = 'pending' and not p.register_approval then
    -- Không cần duyệt: ghi danh luôn (guard ghi danh chép nội dung đăng ký và chuyển đăng ký sang "đã nhận")
    insert into training_enrollments (org_id, plan_id, teacher_id) values (t.org_id, p_plan, v_t) on conflict do nothing;
    return 'accepted';
  end if;
  if v_st = 'pending' and (r.plan_id is null or r.status <> 'pending') then
    perform public.notify_staff(t.org_id, 'training', 'training_registration',
      left('Giáo viên đăng ký đào tạo: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
      left(t.full_name || ' đăng ký tham gia. Mở đợt ở mục Tổ chức đào tạo để duyệt hoặc từ chối.', 1000),
      'Kế hoạch đào tạo', p_plan);
    -- Kế hoạch của cấp trên: đơn vị tổ chức cũng duyệt được → báo cho cả đơn vị lập kế hoạch
    -- (gộp vào một thông báo theo kế hoạch, đếm số lượt)
    if p.org_id <> t.org_id then
      for u in select distinct m.user_id from memberships m join roles ro on ro.id = m.role_id
                where m.org_id = p.org_id and (public.user_has_perm(m.user_id, 'training', 'edit', p.org_id) or (ro.key = 'platform_admin' and ro.org_id is null)) loop
        perform public.notify_user(u, p.org_id, 'training_registration',
          left('Giáo viên đăng ký đào tạo chờ duyệt: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
          left('Mới nhất: ' || t.full_name || ' (' || coalesce((select name from organizations where id = t.org_id), '') || '). Mở đợt để duyệt hoặc từ chối.', 1000),
          'Kế hoạch đào tạo', 'school_admin', p_plan, true);
      end loop;
    end if;
  end if;
  return v_st;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_register_check(p_plan uuid, p_units uuid[] DEFAULT NULL::uuid[], p_exempt uuid[] DEFAULT '{}'::uuid[], p_teacher uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_t uuid := coalesce(p_teacher, public.my_teacher_id()); t teachers; p training_plans; o training_plan_orgs;
        e text[] := '{}'; w text[] := '{}'; f text[] := '{}'; v_units uuid[]; v_ex uuid[]; v_all uuid[]; v_used int; v_miss text;
begin
  if v_t is null then raise exception 'Tài khoản chưa liên kết hồ sơ giáo viên' using errcode = '42501'; end if;
  if p_teacher is not null and p_teacher is distinct from public.my_teacher_id()
     and not public.training_plan_can_manage(p_plan) and not public.training_teacher_in_my_tree(p_teacher) then
    raise exception 'Bạn không xem được đăng ký của giáo viên này' using errcode = '42501';
  end if;
  select * into t from teachers where id = v_t;
  select * into p from training_plans where id = p_plan;
  if p.id is null or p.pub_status <> 'published' or not p.self_register then
    return jsonb_build_object('errors', jsonb_build_array('Đợt không mở cho giáo viên tự đăng ký'), 'warnings', '[]'::jsonb, 'full', '[]'::jsonb);
  end if;
  if p.register_until is not null and p.register_until < (now() at time zone 'Asia/Ho_Chi_Minh')::date then
    e := e || ('Đã hết hạn đăng ký (' || to_char(p.register_until, 'DD/MM/YYYY') || ')');
  end if;
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = t.org_id;
  if o.plan_id is null then e := e || 'Đợt chưa giao cho trường của bạn'::text;
  elsif o.status in ('submitted', 'approved') then e := e || 'Trường đã gửi danh sách giáo viên, không nhận thêm đăng ký'::text;
  end if;
  if exists (select 1 from training_enrollments where plan_id = p_plan and teacher_id = v_t) then
    e := e || 'Bạn đã có tên trong đợt này'::text;
  end if;
  -- Nội dung
  v_all := array(select x.unit_id from public.training_plan_units(p_plan) x order by x.ord);
  if p_units is not null and exists (select 1 from unnest(p_units) x where not (x = any(v_all))) then
    e := e || 'Nội dung chọn không thuộc đợt'::text;
  end if;
  v_units := case when p_units is null then null else array(select x from unnest(v_all) with ordinality a(x, k) where x = any(p_units) order by k) end;
  v_ex := array(select x from unnest(v_all) with ordinality a(x, k) where x = any(coalesce(p_exempt, '{}'))
                  and public.training_unit_in(v_units, null, x) order by k);
  if exists (select 1 from unnest(v_ex) x where x not in (select public.training_passed_units(p_plan, v_t))) then
    e := e || 'Chỉ đề nghị miễn nội dung đã đạt ở đợt trước'::text;
  end if;
  if not exists (select 1 from unnest(v_all) x where public.training_unit_in(v_units, v_ex, x)) then
    e := e || 'Chọn ít nhất một nội dung để học'::text;
  end if;
  if v_units is not null and cardinality(v_units) = cardinality(v_all) then v_units := null; end if;
  -- Tiên quyết
  select string_agg('"' || m || '"', ', ') into v_miss from public.training_prereq_missing(p_plan, v_t) m;
  if v_miss is not null then e := e || ('Chưa đạt chương trình tiên quyết: ' || v_miss); end if;
  -- Số lượng tối đa của kế hoạch, chỉ tiêu của trường (trừ chính mình)
  if p.max_learners is not null and public.training_seats_used(p_plan, null, v_t) >= p.max_learners then
    f := f || ('Đợt đã đủ số lượng ' || p.max_learners || ' giáo viên');
  end if;
  if o.quota is not null then
    v_used := public.training_seats_used(p_plan, t.org_id, v_t);
    if v_used >= o.quota then f := f || ('Trường đã đủ chỉ tiêu ' || o.quota || ' giáo viên'); end if;
  end if;
  -- Cảnh báo trùng lịch
  w := array(select public.training_register_conflicts(p_plan, v_t, v_units, v_ex));
  return jsonb_build_object('errors', to_jsonb(e), 'warnings', to_jsonb(w), 'full', to_jsonb(f), 'units', to_jsonb(v_units), 'exempt', to_jsonb(v_ex));
end $function$
;

CREATE OR REPLACE FUNCTION public.training_register_invite(p_plan uuid, p_org uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p training_plans; v_mgr boolean; v_n int := 0; x record; v_orgs uuid[]; v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  select * into p from training_plans where id = p_plan;
  if p.id is null then raise exception 'Không tìm thấy đợt' using errcode = '22023'; end if;
  v_mgr := public.is_platform_admin() or public.training_plan_can_manage(p_plan);
  if not v_mgr and not (public.is_staff() and (public.has_perm('training', 'edit') or public.has_perm('training', 'create'))) then
    raise exception 'Bạn không gửi được lời mời cho đợt này' using errcode = '42501';
  end if;
  if p.pub_status <> 'published' or not p.self_register then
    raise exception 'Đợt chưa mở cho giáo viên tự đăng ký' using errcode = '22023';
  end if;
  if p.register_until is not null and p.register_until < v_today then
    raise exception 'Đã hết hạn đăng ký (%)', to_char(p.register_until, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  v_orgs := array(select o.org_id from training_plan_orgs o
                   where o.plan_id = p_plan and o.status in ('assigned', 'returned')
                     and (p_org is null or o.org_id = p_org)
                     and (v_mgr or o.org_id in (select public.my_org_tree())));
  if cardinality(v_orgs) = 0 then
    raise exception 'Không có trường nào đang nhận đăng ký để mời' using errcode = '22023';
  end if;
  for x in select t.profile_id, t.org_id from teachers t
            where t.org_id = any(v_orgs) and t.profile_id is not null and coalesce(t.status, 'active') = 'active'
              and not exists (select 1 from training_enrollments e where e.plan_id = p_plan and e.teacher_id = t.id)
              and not exists (select 1 from training_registrations r where r.plan_id = p_plan and r.teacher_id = t.id
                                and r.status in ('pending', 'waitlist', 'accepted')) loop
    perform public.notify_user(x.profile_id, x.org_id, 'training_invite',
      left('Mời đăng ký đào tạo: ' || coalesce(p.plan_code || ' · ', '') || p.name, 200),
      left(concat_ws(' ', case when p.register_until is not null then 'Hạn đăng ký ' || to_char(p.register_until, 'DD/MM/YYYY') || '.' end,
        'Mở mục Đăng ký đào tạo để chọn nội dung và gửi đăng ký.',
        case when p.register_approval then 'Đăng ký cần được duyệt.' else 'Đăng ký xong là có tên tham gia.' end), 1000),
      'Đăng ký đào tạo', 'teacher', p_plan, true);
    v_n := v_n + 1;
  end loop;
  update training_plan_orgs set invited_at = now() where plan_id = p_plan and org_id = any(v_orgs);
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_registration_review(p_plan uuid, p_teacher uuid, p_accept boolean, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r training_registrations; o training_plan_orgs; v_n int; v_max int;
begin
  select * into r from training_registrations where plan_id = p_plan and teacher_id = p_teacher for update;
  if r.plan_id is null then raise exception 'Không tìm thấy đăng ký' using errcode = '22023'; end if;
  if not (public.is_platform_admin() or public.training_plan_can_manage(p_plan)
          or (r.org_id in (select public.my_org_tree()) and public.is_staff() and (public.has_perm('training', 'edit') or public.has_perm('training', 'create')))) then
    raise exception 'Bạn không xử lý được đăng ký này' using errcode = '42501';
  end if;
  if r.status not in ('pending', 'waitlist') then raise exception 'Đăng ký đã được xử lý' using errcode = '22023'; end if;
  if not p_accept then
    if nullif(btrim(p_reason), '') is null then raise exception 'Nhập lý do từ chối' using errcode = '22023'; end if;
    update training_registrations set status = 'rejected', reason = left(btrim(p_reason), 500), decided_at = now(), decided_by = auth.uid()
     where plan_id = p_plan and teacher_id = p_teacher;
    return;
  end if;
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = r.org_id;
  if o.plan_id is null then raise exception 'Đợt chưa gán cho trường' using errcode = '22023'; end if;
  if o.status in ('submitted', 'approved') and not public.training_plan_can_manage(p_plan) then
    raise exception 'Danh sách giáo viên đã gửi duyệt: chờ đơn vị lập đợt trả lại để sửa' using errcode = '22023';
  end if;
  select count(*) into v_n from training_enrollments e join teachers t on t.id = e.teacher_id where e.plan_id = p_plan and t.org_id = r.org_id;
  if o.quota is not null and (v_n >= o.quota or (r.status = 'waitlist' and public.training_seats_used(p_plan, r.org_id, p_teacher) >= o.quota)) then
    raise exception 'Trường đã đủ chỉ tiêu % giáo viên', o.quota using errcode = '22023';
  end if;
  select max_learners into v_max from training_plans where id = p_plan;
  if v_max is not null and public.training_seats_used(p_plan, null, p_teacher) >= v_max then
    raise exception 'Đợt đã đủ số lượng % giáo viên', v_max using errcode = '22023';
  end if;
  -- Đăng ký chờ → chờ xét để guard ghi danh chép nội dung đăng ký
  if r.status = 'waitlist' then update training_registrations set status = 'pending' where plan_id = p_plan and teacher_id = p_teacher; end if;
  insert into training_enrollments (org_id, plan_id, teacher_id) values (r.org_id, p_plan, p_teacher) on conflict do nothing;
  update training_registrations set status = 'accepted', reason = nullif(btrim(p_reason), ''), decided_at = now(), decided_by = auth.uid()
   where plan_id = p_plan and teacher_id = p_teacher;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_result_check(p_plan uuid, p_teacher uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không quản lý đợt này' using errcode = '42501'; end if;
  if not exists (select 1 from training_enrollments where plan_id = p_plan and teacher_id = p_teacher) then
    raise exception 'Giáo viên không có tên trong đợt' using errcode = '22023';
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_results_confirm(p_plan uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; n int := 0;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không quản lý đợt này' using errcode = '42501'; end if;
  for r in select e.teacher_id from training_enrollments e
            left join training_results x on x.plan_id = e.plan_id and x.teacher_id = e.teacher_id
           where e.plan_id = p_plan and coalesce(x.result, 'pending') = 'pending'
             and public.training_result_metrics(p_plan, e.teacher_id) ->> 'suggest' = 'pass' loop
    perform public.training_result_set(p_plan, r.teacher_id, 'pass', null);
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_sessions_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_pub text; v_org uuid;
begin
  if current_setting('app.training_trainer_sync', true) = 'on' then return new; end if;
  new.title := btrim(new.title); new.note := nullif(btrim(new.note), '');
  new.location := nullif(btrim(new.location), ''); new.meeting_url := nullif(btrim(new.meeting_url), '');
  if new.ends_at <= new.starts_at then raise exception 'Giờ kết thúc phải sau giờ bắt đầu' using errcode = '22023'; end if;
  select pub_status, org_id into v_pub, v_org from training_plans where id = new.plan_id;
  if new.unit_id is not null and (tg_op = 'INSERT' or new.unit_id is distinct from old.unit_id or new.plan_id <> old.plan_id)
     and not exists (select 1 from training_program_units u join training_plan_items i on i.program_id = u.program_id
                      where u.id = new.unit_id and u.kind = 'content' and i.plan_id = new.plan_id and (i.units is null or u.id = any(i.units))) then
    raise exception 'Nội dung đào tạo không thuộc chương trình của đợt (hoặc không được chọn trong đợt)' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' or new.trainer_ids is distinct from old.trainer_ids or new.trainer is distinct from old.trainer then
    new.trainer_ids := public.training_trainers_check(new.trainer_ids, coalesce(v_org, new.org_id));
    new.trainer := case when cardinality(new.trainer_ids) > 0 then public.trainer_names(new.trainer_ids) else nullif(btrim(new.trainer), '') end;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_sessions_units()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if tg_op = 'UPDATE' and new.unit_ids is not distinct from old.unit_ids and new.unit_id is distinct from old.unit_id then
    -- Code cũ chỉ ghi unit_id: thay nội dung đầu tiên
    new.unit_ids := case when new.unit_id is null then coalesce(new.unit_ids[2:], '{}')
                         when old.unit_id is null then array_prepend(new.unit_id, new.unit_ids)
                         else array_replace(new.unit_ids, old.unit_id, new.unit_id) end;
  elsif tg_op = 'INSERT' and coalesce(cardinality(new.unit_ids), 0) = 0 and new.unit_id is not null then
    new.unit_ids := array[new.unit_id];
  end if;
  -- Bỏ trùng, giữ thứ tự
  new.unit_ids := coalesce(array(select x from unnest(new.unit_ids) with ordinality t(x, k) where x is not null
                                  group by x order by min(k)), '{}');
  new.unit_id := new.unit_ids[1];
  if current_setting('app.training_trainer_sync', true) = 'on' then return new; end if;
  if (tg_op = 'INSERT' or new.unit_ids is distinct from old.unit_ids or new.plan_id <> old.plan_id)
     and exists (select 1 from unnest(new.unit_ids) x
                  where not exists (select 1 from training_program_units u join training_plan_items i on i.program_id = u.program_id
                                     where u.id = x and u.kind = 'content' and i.plan_id = new.plan_id and (i.units is null or u.id = any(i.units)))) then
    raise exception 'Nội dung tập huấn không thuộc chương trình của đợt (hoặc không được chọn trong đợt)' using errcode = '22023';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_test_link_open(p_plan uuid, p_unit uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.training_learner(p_plan); u training_program_units; v_led boolean;
begin
  select * into u from training_program_units where id = p_unit;
  if u.id is null or not exists (select 1 from public.training_teacher_units(p_plan, v_teacher) x where x.unit_id = p_unit) then
    raise exception 'Nội dung không thuộc đợt đào tạo của bạn' using errcode = '22023';
  end if;
  u.detail := public.training_plan_unit_detail(p_plan, p_unit, u.detail);
  if not public.training_unit_test_on(p_unit) or public.training_unit_test_kind(u.detail) <> 'link' then
    raise exception 'Nội dung này không có bài kiểm tra qua link' using errcode = '22023';
  end if;
  v_led := public.training_exam_gate(p_plan, p_unit, null, v_teacher);
  if not v_led and not public.training_unit_unlocked(p_plan, p_unit, v_teacher) then
    raise exception 'Hoàn thành nội dung trước rồi mới làm bài kiểm tra này' using errcode = '22023';
  end if;
  if not v_led and not (public.training_unit_keys(u.detail) <@ coalesce((select seen from training_progress where plan_id = p_plan and unit_id = p_unit and teacher_id = v_teacher), '{}')) then
    raise exception 'Mở hết bài giảng và tài liệu trước khi làm bài kiểm tra' using errcode = '22023';
  end if;
  insert into training_progress (plan_id, unit_id, teacher_id, test_opened_at) values (p_plan, p_unit, v_teacher, now())
  on conflict (plan_id, unit_id, teacher_id) do update
    set test_opened_at = coalesce(training_progress.test_opened_at, now()), updated_at = now();
  perform public.training_progress_refresh(p_plan, p_unit, v_teacher);
  return btrim(u.detail #>> '{test,url}');
end $function$
;

CREATE OR REPLACE FUNCTION public.training_test_scores_set(p_plan uuid, p_rows jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; v_t uuid; v_u uuid; v_s numeric; v_auto numeric; n int := 0;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không quản lý đợt này' using errcode = '42501'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then raise exception 'Dữ liệu điểm không hợp lệ' using errcode = '22023'; end if;
  if jsonb_array_length(p_rows) > 20000 then raise exception 'Mỗi lần nhập tối đa 20000 điểm' using errcode = '22023'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      v_t := (r ->> 'teacher_id')::uuid; v_u := (r ->> 'unit_id')::uuid;
    exception when others then raise exception 'Dữ liệu điểm không hợp lệ' using errcode = '22023';
    end;
    if jsonb_typeof(r -> 'score') = 'number' then v_s := (r ->> 'score')::numeric;
    elsif r -> 'score' is null or jsonb_typeof(r -> 'score') = 'null' then v_s := null;
    else raise exception 'Điểm phải là số từ 0 đến 10' using errcode = '22023';
    end if;
    if v_s is not null and (v_s < 0 or v_s > 10) then raise exception 'Điểm bài kiểm tra từ 0 đến 10' using errcode = '22023'; end if;
    v_s := round(v_s, 1);
    perform public.training_result_check(p_plan, v_t);
    if not exists (select 1 from public.training_teacher_units(p_plan, v_t) x where x.unit_id = v_u) or not public.training_unit_test_on(v_u) then
      raise exception 'Bài kiểm tra không thuộc nội dung giáo viên học' using errcode = '22023';
    end if;
    if v_s is null then
      select max(a.score) into v_auto from training_test_attempts a
       where a.plan_id = p_plan and a.unit_id = v_u and a.teacher_id = v_t and a.submitted_at is not null;
      update training_progress set best_score = v_auto, score_manual = false, scored_by = auth.uid(), scored_at = now(), updated_at = now()
       where plan_id = p_plan and unit_id = v_u and teacher_id = v_t and score_manual;
    else
      insert into training_progress (plan_id, unit_id, teacher_id, best_score, score_manual, scored_by, scored_at)
      values (p_plan, v_u, v_t, v_s, true, auth.uid(), now())
      on conflict (plan_id, unit_id, teacher_id) do update
        set best_score = excluded.best_score, score_manual = true, scored_by = auth.uid(), scored_at = now(), updated_at = now();
      perform public.training_progress_refresh(p_plan, v_u, v_t);
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.training_test_start(p_plan uuid, p_unit uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_teacher uuid := public.training_learner(p_plan); u training_program_units; a training_test_attempts;
        v_n int; v_max int; v_min int; v_q uuid[]; v_led boolean; w training_exam_windows;
begin
  select * into u from training_program_units where id = p_unit;
  if u.id is null or not exists (select 1 from public.training_plan_units(p_plan) x where x.unit_id = p_unit) then
    raise exception 'Nội dung không thuộc đợt đào tạo này' using errcode = '22023';
  end if;
  u.detail := public.training_plan_unit_detail(p_plan, p_unit, u.detail);
  if not public.training_unit_test_on(p_unit) then raise exception 'Nội dung này không có bài kiểm tra' using errcode = '22023'; end if;
  if public.training_unit_test_kind(u.detail) = 'link' then raise exception 'Bài kiểm tra này làm qua link' using errcode = '22023'; end if;
  v_led := public.training_exam_gate(p_plan, p_unit, null, v_teacher);
  if not v_led and not public.training_unit_unlocked(p_plan, p_unit, v_teacher) then
    raise exception 'Hoàn thành nội dung trước rồi mới làm bài kiểm tra này' using errcode = '22023';
  end if;
  if not v_led and not (public.training_unit_keys(u.detail) <@ coalesce((select seen from training_progress where plan_id = p_plan and unit_id = p_unit and teacher_id = v_teacher), '{}')) then
    raise exception 'Mở hết bài giảng và tài liệu trước khi làm bài kiểm tra' using errcode = '22023';
  end if;
  select * into a from training_test_attempts where plan_id = p_plan and unit_id = p_unit and teacher_id = v_teacher
     and submitted_at is null and (deadline is null or deadline > now()) order by started_at desc limit 1;
  if a.id is null then
    v_max := coalesce((u.detail #>> '{test,attempts}')::int, 0);
    if v_max > 0 then v_max := v_max + coalesce((select extra_attempts from training_results where plan_id = p_plan and teacher_id = v_teacher), 0); end if;
    if v_max > 0 and (select count(*) from training_test_attempts where plan_id = p_plan and unit_id = p_unit and teacher_id = v_teacher
                        and submitted_at is not null) >= v_max then
      raise exception 'Bạn đã hết số lượt làm bài kiểm tra này' using errcode = '22023';
    end if;
    v_n := coalesce((u.detail #>> '{test,count}')::int, 200);
    v_min := (u.detail #>> '{test,minutes}')::int;
    select array_agg(q.id) into v_q from (
      select q.id from question_bank q join jsonb_array_elements_text(u.detail #> '{test,qids}') x on x::uuid = q.id
       where q.status <> 'retired' order by random() limit v_n) q;
    if v_q is null then raise exception 'Bài kiểm tra chưa có câu hỏi dùng được' using errcode = '22023'; end if;
    if v_led then w := public.training_exam_window_for(p_plan, p_unit, null, v_teacher); end if;
    insert into training_test_attempts (plan_id, unit_id, teacher_id, questions, deadline)
    values (p_plan, p_unit, v_teacher, v_q,
            nullif(least(coalesce(now() + make_interval(mins => v_min), 'infinity'::timestamptz), coalesce(w.closes_at, 'infinity'::timestamptz)), 'infinity'::timestamptz))
    returning * into a;
  end if;
  return jsonb_build_object('attempt', a.id, 'deadline', a.deadline, 'questions',
    (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'stem', q.stem, 'options', q.options, 'kind', q.kind) order by o.n), '[]'::jsonb)
       from unnest(a.questions) with ordinality o(qid, n) join question_bank q on q.id = o.qid));
end $function$
;

notify pgrst, 'reload schema';
