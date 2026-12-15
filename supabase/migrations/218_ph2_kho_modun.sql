-- 218: Kho mô-đun dùng chung (PH2 · G1, chốt 15/12/2026).
-- Mô hình: một chương trình ẩn "Kho mô-đun" (training_programs.is_library) giữ bản gốc của mọi mô-đun (subject) và nội dung (content).
-- Gói đào tạo giữ BẢN SAO mô-đun (training_program_units.source_id → bản gốc trong kho), nên mọi chỗ đang đọc mô-đun / nội dung theo
-- program_id (đợt, kết quả, tiến độ, bài test, lịch) không phải đổi. Sửa mô-đun ở kho rồi Ban hành (training_module_publish) thì bản sao
-- trong mọi gói chưa bị thay thế được cập nhật (như chủ đề PH1). Thêm mô-đun vào gói (training_package_add_module) chỉ khi gói còn nháp:
-- đổi cấu trúc gói = tạo phiên bản gói mới (cơ chế phiên bản chương trình hiện có, chép cả source_id).
-- Trạng thái mô-đun: Đang soạn (draft) → Ban hành (published, v1, v2…) → Ngừng dùng (archived). Sửa sau khi ban hành: mod_dirty = có thay đổi chưa ban hành.
-- Dữ liệu (chạy một lần trên CSDL thật, bỏ qua khi app.seed_demo=on): xoá các chương trình đào tạo không phải gói (chưa có đợt nào dùng);
-- đưa mô-đun của các gói hiện có vào kho (bản gốc, đã ban hành v1) và nối bản sao trong gói với bản gốc.

-- 1. Cột
alter table public.training_programs add column if not exists is_library boolean not null default false;
alter table public.training_program_units
  add column if not exists source_id uuid references public.training_program_units(id) on delete set null,
  add column if not exists mod_code text,
  add column if not exists mod_status text check (mod_status in ('draft', 'published', 'archived')),
  add column if not exists mod_version int not null default 0,
  add column if not exists mod_published_at timestamptz,
  add column if not exists mod_dirty boolean not null default false;
create index if not exists training_program_units_source_idx on public.training_program_units (source_id);
create unique index if not exists training_program_units_mod_code_key on public.training_program_units (mod_code) where mod_code is not null;
create unique index if not exists training_programs_one_library on public.training_programs (is_library) where is_library;

create or replace function public.training_library_id() returns uuid
language sql stable security definer set search_path = public as $$ select id from training_programs where is_library limit 1 $$;
grant execute on function public.training_library_id() to authenticated;
-- Tạo kho khi chưa có (CSDL mới không có sẵn dòng nào: kiểm tra CLEAN); KDI gọi trước khi thêm mô-đun đầu tiên
create or replace function public.training_library_ensure() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_lib uuid := public.training_library_id(); v_kdi uuid;
begin
  if v_lib is not null then return v_lib; end if;
  if not public.is_platform_admin() then raise exception 'Chỉ KDI tạo kho mô-đun' using errcode = '42501'; end if;
  select id into v_kdi from organizations where is_platform limit 1;
  v_lib := gen_random_uuid();
  insert into training_programs (id, family_id, org_id, code, title, description, mode, status, is_library)
    values (v_lib, v_lib, v_kdi, 'KHO-MODUN', 'Kho mô-đun', 'Bản gốc các mô-đun dùng chung cho gói đào tạo.', 'hybrid', 'draft', true);
  return v_lib;
end $$;
grant execute on function public.training_library_ensure() to authenticated;

-- 2. Guard mô-đun: chương trình đã phát hành vẫn khoá; đồng bộ từ kho (app.mod_sync) được đi qua.
create or replace function public.training_units_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_prog uuid := coalesce(new.program_id, old.program_id); v_st text; v_lib boolean;
begin
  select status, is_library into v_st, v_lib from training_programs where id = v_prog;
  if coalesce(current_setting('app.mod_sync', true), '') <> 'on' and v_st is not null and v_st not in ('draft', 'rejected') then
    raise exception 'Chương trình đào tạo đã gửi duyệt / phát hành: tạo phiên bản mới để sửa' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.title := btrim(new.title);
  if new.kind = 'content' and not exists (select 1 from training_program_units p where p.id = new.parent_id and p.program_id = new.program_id and p.kind = 'subject') then
    raise exception 'Nội dung đào tạo phải nằm trong một môn của chương trình' using errcode = '22023';
  end if;
  if new.kind = 'subject' then new.parent_id := null; new.has_test := false; end if;
  -- Mô-đun trong kho: mã MD-001…, trạng thái mặc định Đang soạn; sửa nội dung chính sau khi ban hành = có thay đổi chưa ban hành
  if coalesce(v_lib, false) and new.kind = 'subject' then
    new.mod_status := coalesce(new.mod_status, 'draft');
    if new.mod_code is null then
      select 'MD-' || lpad((coalesce(max(substring(mod_code from '^MD-(\d+)$')::int), 0) + 1)::text, 3, '0') into new.mod_code from training_program_units where mod_code is not null;
    end if;
    if tg_op = 'UPDATE' and new.mod_status <> 'draft' and coalesce(current_setting('app.mod_publish', true), '') <> 'on'
       and (new.title, new.hours, new.mode, new.note, new.competency_codes, new.min_req, new.equipment_type_ids, new.topic_ids)
           is distinct from (old.title, old.hours, old.mode, old.note, old.competency_codes, old.min_req, old.equipment_type_ids, old.topic_ids) then
      new.mod_dirty := true;
    end if;
  elsif not coalesce(v_lib, false) and new.kind = 'subject' then
    new.mod_code := null; new.mod_status := null;
  end if;
  return new;
end $$;

-- Nội dung của mô-đun trong kho đổi → mô-đun có thay đổi chưa ban hành
create or replace function public.training_library_content_dirty() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_parent uuid := coalesce(new.parent_id, old.parent_id); v_prog uuid := coalesce(new.program_id, old.program_id);
begin
  if coalesce(current_setting('app.mod_publish', true), '') = 'on' then return null; end if;
  if coalesce(new.kind, old.kind) = 'content' and exists (select 1 from training_programs where id = v_prog and is_library) then
    update training_program_units set mod_dirty = true where id = v_parent and mod_status <> 'draft' and not mod_dirty;
  end if;
  return null;
end $$;
drop trigger if exists training_library_content_dirty on public.training_program_units;
create trigger training_library_content_dirty after insert or update or delete on public.training_program_units
  for each row execute function public.training_library_content_dirty();

-- 3. Chép mô-đun (bản gốc ở kho) vào một chương trình: dùng khi thêm vào gói và khi đồng bộ
create or replace function public.training_module_copy_into(p_module uuid, p_program uuid, p_seq int) returns uuid
language plpgsql security definer set search_path = public as $$
declare m training_program_units; v_id uuid;
begin
  select * into m from training_program_units where id = p_module;
  insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids, source_id)
    values (p_program, 'subject', p_seq, m.title, m.hours, m.mode, m.note, m.competency_codes, m.min_req, m.equipment_type_ids, m.topic_ids, m.id)
    returning id into v_id;
  insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, source_id)
    select p_program, v_id, 'content', c.seq, c.title, c.hours, c.mode, c.has_test, c.note, c.detail, c.id
      from training_program_units c where c.parent_id = m.id and c.kind = 'content';
  return v_id;
end $$;
revoke all on function public.training_module_copy_into(uuid, uuid, int) from public, anon, authenticated;

-- 4. Ban hành mô-đun: v+1, đồng bộ bản sao trong các gói chưa bị thay thế / ngừng dùng. Trả về số gói được cập nhật.
create or replace function public.training_module_publish(p_module uuid) returns int
language plpgsql security definer set search_path = public as $$
declare m training_program_units; c record; lc record; v_n int := 0; v_cc uuid;
begin
  select u.* into m from training_program_units u join training_programs p on p.id = u.program_id where u.id = p_module and u.kind = 'subject' and p.is_library;
  if m.id is null then raise exception 'Không tìm thấy mô-đun trong kho' using errcode = '22023'; end if;
  if not public.training_can_write((select org_id from training_programs where id = m.program_id)) then raise exception 'Bạn không có quyền ban hành mô-đun' using errcode = '42501'; end if;
  if not exists (select 1 from training_program_units where parent_id = m.id and kind = 'content') then
    raise exception 'Chưa ban hành được: mô-đun chưa có nội dung' using errcode = '22023';
  end if;
  if m.mod_status = 'published' and not m.mod_dirty then raise exception 'Mô-đun không có thay đổi để ban hành' using errcode = '22023'; end if;
  perform set_config('app.mod_publish', 'on', true);
  perform set_config('app.mod_sync', 'on', true);
  update training_program_units set mod_status = 'published', mod_version = mod_version + 1, mod_published_at = now(), mod_dirty = false where id = m.id;
  for c in select u.* from training_program_units u join training_programs p on p.id = u.program_id
            where u.source_id = m.id and u.kind = 'subject' and not p.is_library and p.status not in ('superseded', 'archived') loop
    update training_program_units set title = m.title, hours = m.hours, mode = m.mode, note = m.note, competency_codes = m.competency_codes,
      min_req = m.min_req, equipment_type_ids = m.equipment_type_ids, topic_ids = m.topic_ids where id = c.id;
    for lc in select * from training_program_units where parent_id = m.id and kind = 'content' loop
      select id into v_cc from training_program_units where parent_id = c.id and source_id = lc.id;
      if v_cc is null then
        insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, source_id)
          values (c.program_id, c.id, 'content', lc.seq, lc.title, lc.hours, lc.mode, lc.has_test, lc.note, lc.detail, lc.id);
      else
        update training_program_units set seq = lc.seq, title = lc.title, hours = lc.hours, mode = lc.mode, has_test = lc.has_test, note = lc.note, detail = lc.detail where id = v_cc;
      end if;
    end loop;
    -- Nội dung đã bỏ khỏi mô-đun: bỏ khỏi bản sao (chỉ bản sao có gốc; nội dung riêng của gói không đụng tới)
    delete from training_program_units u where u.parent_id = c.id and u.kind = 'content' and u.source_id is not null
      and not exists (select 1 from training_program_units s where s.id = u.source_id and s.parent_id = m.id);
    v_n := v_n + 1;
  end loop;
  perform set_config('app.mod_sync', '', true);
  perform set_config('app.mod_publish', '', true);
  return v_n;
end $$;
grant execute on function public.training_module_publish(uuid) to authenticated;

-- Ngừng dùng ⇄ Dùng lại (chỉ mô-đun đã ban hành ít nhất một lần)
create or replace function public.training_module_set_status(p_module uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare m training_program_units;
begin
  select u.* into m from training_program_units u join training_programs p on p.id = u.program_id where u.id = p_module and u.kind = 'subject' and p.is_library;
  if m.id is null then raise exception 'Không tìm thấy mô-đun trong kho' using errcode = '22023'; end if;
  if not public.training_can_write((select org_id from training_programs where id = m.program_id)) then raise exception 'Bạn không có quyền đổi trạng thái mô-đun' using errcode = '42501'; end if;
  if p_status not in ('published', 'archived') or m.mod_version = 0 then raise exception 'Trạng thái không hợp lệ' using errcode = '22023'; end if;
  perform set_config('app.mod_publish', 'on', true);
  update training_program_units set mod_status = p_status where id = m.id;
  perform set_config('app.mod_publish', '', true);
end $$;
grant execute on function public.training_module_set_status(uuid, text) to authenticated;

-- 5. Thêm mô-đun (đã ban hành) vào gói đang nháp; không thêm trùng
create or replace function public.training_package_add_module(p_program uuid, p_module uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g training_programs; v_seq int;
begin
  select * into g from training_programs where id = p_program;
  if g.id is null or g.is_library then raise exception 'Không tìm thấy gói đào tạo' using errcode = '22023'; end if;
  if not public.training_can_write(g.org_id) then raise exception 'Bạn không có quyền sửa gói này' using errcode = '42501'; end if;
  if g.status not in ('draft', 'rejected') then raise exception 'Gói đã phát hành: tạo phiên bản mới để đổi mô-đun' using errcode = '22023'; end if;
  if not exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                  where u.id = p_module and u.kind = 'subject' and p.is_library and u.mod_status = 'published') then
    raise exception 'Chỉ thêm được mô-đun đã ban hành trong kho' using errcode = '22023';
  end if;
  if exists (select 1 from training_program_units where program_id = p_program and source_id = p_module) then
    raise exception 'Mô-đun này đã có trong gói' using errcode = '23505';
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from training_program_units where program_id = p_program and kind = 'subject';
  return public.training_module_copy_into(p_module, p_program, v_seq);
end $$;
grant execute on function public.training_package_add_module(uuid, uuid) to authenticated;

-- 6. Phiên bản chương trình / gói mới: chép cả source_id để bản sao vẫn nối với kho
create or replace function public.training_program_clone(p_src uuid, p_family uuid, p_version integer, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_new uuid := gen_random_uuid(); v_src training_programs; m record; v_mod uuid;
begin
  select * into v_src from training_programs where id = p_src;
  if v_src.id is null then raise exception 'Không tìm thấy chương trình tập huấn' using errcode = '22023'; end if;
  if v_src.is_library then raise exception 'Kho mô-đun không tạo phiên bản' using errcode = '22023'; end if;
  insert into training_programs (id, org_id, family_id, code, title, ct_code, level, ct_codes, levels, audience, mode, description, competencies, target_level,
    pass_attendance, pass_score, need_product, cert_template_id, version_no, source_id, objectives, entry_conditions, outcomes, prereq_families, final_exam, eval_frame, is_package)
  values (v_new, public.my_org_id(), coalesce(p_family, v_new), p_code, v_src.title, v_src.ct_code, v_src.level, v_src.ct_codes, v_src.levels, v_src.audience,
    v_src.mode, v_src.description, v_src.competencies, v_src.target_level, v_src.pass_attendance, v_src.pass_score, v_src.need_product,
    v_src.cert_template_id, p_version, p_src, v_src.objectives, v_src.entry_conditions, v_src.outcomes, v_src.prereq_families, v_src.final_exam, v_src.eval_frame, v_src.is_package);
  for m in select * from training_program_units where program_id = p_src and kind = 'subject' order by seq loop
    insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids, source_id)
      values (v_new, 'subject', m.seq, m.title, m.hours, m.mode, m.note, m.competency_codes, m.min_req, m.equipment_type_ids, m.topic_ids, m.source_id)
      returning id into v_mod;
    insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail,
                                        competency_codes, min_req, equipment_type_ids, topic_ids, source_id)
      select v_new, v_mod, 'content', u.seq, u.title, u.hours, u.mode, u.has_test, u.note, u.detail,
             u.competency_codes, u.min_req, u.equipment_type_ids, u.topic_ids, u.source_id
        from training_program_units u where u.parent_id = m.id;
  end loop;
  return v_new;
end $$;

-- 7. Dữ liệu
do $$
declare v_kdi uuid; v_lib uuid; t text; v_tabs text[]; s record; v_m uuid; c record; v_c uuid; v_del int;
begin
  select id into v_kdi from organizations where is_platform limit 1;
  -- CSDL mới (chưa có KDI hoặc chưa có chương trình nào): không tạo gì, kho tạo khi KDI thêm mô-đun đầu tiên (training_library_ensure)
  if v_kdi is null or not exists (select 1 from training_programs) then return; end if;
  v_tabs := array['training_programs', 'training_program_units', 'training_lessons'];
  foreach t in array v_tabs loop execute format('alter table %s disable trigger user', t); end loop;

  -- 7a. Xoá chương trình không phải gói, chưa có đợt nào dùng (chỉ CSDL thật)
  if coalesce(current_setting('app.seed_demo', true), '') <> 'on' then
    delete from training_lessons l where l.program_id in (select id from training_programs p where not p.is_package and not p.is_library
      and not exists (select 1 from training_plan_items i where i.program_id = p.id));
    delete from training_programs p where not p.is_package and not p.is_library
      and not exists (select 1 from training_plan_items i where i.program_id = p.id);
    get diagnostics v_del = row_count;
    raise notice '218: đã xoá % chương trình đào tạo không phải gói', v_del;
  end if;

  -- 7b. Kho mô-đun (một dòng, ẩn khỏi danh sách chương trình)
  select id into v_lib from training_programs where is_library;
  if v_lib is null then
    v_lib := gen_random_uuid();
    insert into training_programs (id, family_id, org_id, code, title, description, mode, status, is_library)
      values (v_lib, v_lib, v_kdi, 'KHO-MODUN', 'Kho mô-đun', 'Bản gốc các mô-đun dùng chung cho gói đào tạo.', 'hybrid', 'draft', true);
  end if;

  -- 7c. Mô-đun của các gói hiện có → bản gốc trong kho (đã ban hành v1), nối bản sao (mọi phiên bản gói cùng mô-đun cùng tên dùng chung một bản gốc)
  for s in select u.* from training_program_units u join training_programs p on p.id = u.program_id
            where p.is_package and not p.is_library and u.kind = 'subject' and u.source_id is null
            order by p.family_id, p.version_no desc, u.seq loop
    select g.id into v_m from training_program_units g where g.program_id = v_lib and g.kind = 'subject' and lower(g.title) = lower(btrim(s.title));
    if v_m is null then
      insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids,
                                          mod_code, mod_status, mod_version, mod_published_at)
        values (v_lib, 'subject', (select coalesce(max(seq), 0) + 1 from training_program_units where program_id = v_lib and kind = 'subject'),
                btrim(s.title), s.hours, s.mode, s.note, s.competency_codes, s.min_req, s.equipment_type_ids, s.topic_ids,
                'MD-' || lpad(((select count(*) from training_program_units where program_id = v_lib and kind = 'subject') + 1)::text, 3, '0'), 'published', 1, now())
        returning id into v_m;
      for c in select * from training_program_units where parent_id = s.id and kind = 'content' order by seq loop
        insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail)
          values (v_lib, v_m, 'content', c.seq, c.title, c.hours, c.mode, c.has_test, c.note, c.detail) returning id into v_c;
        update training_program_units set source_id = v_c where id = c.id;
      end loop;
    else
      update training_program_units u set source_id = g.id from training_program_units g
        where u.parent_id = s.id and u.kind = 'content' and g.parent_id = v_m and lower(g.title) = lower(u.title);
    end if;
    update training_program_units set source_id = v_m where id = s.id;
  end loop;

  foreach t in array v_tabs loop execute format('alter table %s enable trigger user', t); end loop;
end $$;
