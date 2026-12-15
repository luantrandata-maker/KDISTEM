-- 220 (đổi số từ 218 vì trùng 218_elearning_lock): Kho mô-đun & bài học dùng chung (PH2 · G1, chốt 15/12/2026, mô hình như PH1: Gói › Mô-đun › Bài học).
-- Một chương trình ẩn "Kho mô-đun" (training_programs.is_library) giữ bản gốc mọi mô-đun (subject) và bài học (content).
-- Gói đào tạo giữ BẢN SAO (training_program_units.source_id → bản gốc), nên mọi chỗ đọc mô-đun / bài theo program_id
-- (đợt, kết quả, tiến độ, bài test, lịch) không phải đổi.
-- Phiên bản (chốt 15/12): ở BÀI HỌC (sửa nội dung → Đang soạn vn+1 → Ban hành) và ở GÓI (đổi cấu trúc = phiên bản chương trình có sẵn);
-- MÔ-ĐUN không có phiên bản: sửa thông tin mô-đun ở kho thì bản sao trong mọi gói đổi ngay.
-- Bài trong kho là bản đang soạn; bản sao trong gói luôn là bản ĐÃ BAN HÀNH (les_version của bản sao = số phiên bản nó đang giữ, 0 = KDI đang soạn).
-- Ban hành bài (training_unit_publish): lưu bản chụp (training_lesson_versions) rồi cập nhật bản sao trong mọi gói (kể cả phiên bản gói cũ trường đang giữ).
-- Dữ liệu (chạy một lần trên CSDL thật, bỏ qua khi app.seed_demo=on): xoá chương trình đào tạo không phải gói (chưa có đợt nào dùng);
-- đưa mô-đun + bài của các gói hiện có vào kho (bài đã ban hành v1) và nối bản sao với bản gốc.

-- 1. Cột, bảng
alter table public.training_programs add column if not exists is_library boolean not null default false;
alter table public.training_program_units
  add column if not exists source_id uuid references public.training_program_units(id) on delete set null,
  add column if not exists mod_code text,
  add column if not exists objective text check (objective is null or length(objective) <= 2000),
  add column if not exists les_status text check (les_status in ('draft', 'published')),
  add column if not exists les_version int not null default 0,
  add column if not exists les_published_at timestamptz,
  add column if not exists les_dirty boolean not null default false;
create index if not exists training_program_units_source_idx on public.training_program_units (source_id);
create unique index if not exists training_program_units_mod_code_key on public.training_program_units (mod_code) where mod_code is not null;
create unique index if not exists training_programs_one_library on public.training_programs (is_library) where is_library;

-- Bản chụp mỗi lần ban hành bài (Lịch sử phiên bản, Xem vn, Dùng lại, Huỷ thay đổi)
create table if not exists public.training_lesson_versions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.training_program_units(id) on delete cascade,
  version int not null check (version >= 1),
  title text not null, hours numeric(5,1) not null default 0, mode text, has_test boolean not null default false, note text,
  detail jsonb not null default '{}'::jsonb,
  pub_note text check (pub_note is null or length(pub_note) <= 500),
  published_at timestamptz not null default now(),
  published_by uuid references public.profiles(id) on delete set null default auth.uid(),
  unique (lesson_id, version)
);
alter table public.training_lesson_versions enable row level security;
drop policy if exists training_lesson_versions_read on public.training_lesson_versions;
create policy training_lesson_versions_read on public.training_lesson_versions for select to authenticated using (public.is_platform_admin());
grant select on public.training_lesson_versions to authenticated;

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
    values (v_lib, v_lib, v_kdi, 'KHO-MODUN', 'Kho mô-đun', 'Bản gốc các mô-đun và bài học dùng chung cho gói đào tạo.', 'hybrid', 'draft', true);
  return v_lib;
end $$;
grant execute on function public.training_library_ensure() to authenticated;

-- 2. Guard: chương trình đã phát hành vẫn khoá (đồng bộ từ kho đi qua bằng app.mod_sync).
-- Kho: mô-đun có mã MD-###; bài mới = Đang soạn; sửa bài đã ban hành = có thay đổi chưa ban hành (les_dirty).
-- Bản sao trong gói: chỉ đổi thứ tự / bỏ khỏi gói; nội dung sửa ở kho. Bài / mô-đun ở kho: không xoá bài đã ban hành, không xoá mô-đun gói đang dùng.
create or replace function public.training_units_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_prog uuid := coalesce(new.program_id, old.program_id); v_st text; v_lib boolean;
        v_sync boolean := coalesce(current_setting('app.mod_sync', true), '') = 'on';
        v_pub boolean := coalesce(current_setting('app.les_publish', true), '') = 'on';
begin
  select status, is_library into v_st, v_lib from training_programs where id = v_prog;
  v_lib := coalesce(v_lib, false);
  if not v_sync and v_st is not null and v_st not in ('draft', 'rejected') then
    raise exception 'Chương trình đào tạo đã gửi duyệt / phát hành: tạo phiên bản mới để sửa' using errcode = '22023';
  end if;
  if tg_op = 'DELETE' then
    if v_lib and not v_sync then
      if old.kind = 'content' and old.les_version > 0 then
        raise exception 'Bài đã ban hành không xoá được' using errcode = '22023';
      end if;
      if old.kind = 'subject' and exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                                           where u.source_id = old.id and not p.is_library) then
        raise exception 'Mô-đun đang có trong gói đào tạo: bỏ khỏi gói trước khi xoá' using errcode = '22023';
      end if;
      -- Bài chưa ban hành lần nào: bỏ luôn dòng "KDI đang soạn" ở các gói
      if old.kind = 'content' then
        perform set_config('app.mod_sync', 'on', true);
        delete from training_program_units where source_id = old.id;
        perform set_config('app.mod_sync', '', true);
      end if;
    end if;
    return old;
  end if;
  new.title := btrim(new.title);
  if new.kind = 'content' and not exists (select 1 from training_program_units p where p.id = new.parent_id and p.program_id = new.program_id and p.kind = 'subject') then
    raise exception 'Nội dung đào tạo phải nằm trong một môn của chương trình' using errcode = '22023';
  end if;
  if new.kind = 'subject' then new.parent_id := null; new.has_test := false; end if;
  if v_lib then
    if new.kind = 'subject' then
      new.les_status := null; new.les_version := 0;
      if new.mod_code is null then
        select 'MD-' || lpad((coalesce(max(substring(mod_code from '^MD-(\d+)$')::int), 0) + 1)::text, 3, '0') into new.mod_code from training_program_units where mod_code is not null;
      end if;
    elsif tg_op = 'INSERT' then
      if not v_pub then new.les_status := 'draft'; new.les_version := 0; new.les_published_at := null; new.les_dirty := false; end if;
    elsif not v_pub then
      new.les_status := old.les_status; new.les_version := old.les_version; new.les_published_at := old.les_published_at;
      new.les_dirty := old.les_dirty or (old.les_version > 0 and (new.title, new.hours, new.mode, new.has_test, new.note, new.detail)
                                           is distinct from (old.title, old.hours, old.mode, old.has_test, old.note, old.detail));
    end if;
  else
    new.mod_code := null; new.les_status := null;
    if new.kind = 'subject' then new.les_version := 0; end if;
    if tg_op = 'UPDATE' and not v_sync and new.source_id is not null then
      if new.kind = 'content' and ((new.title, new.hours, new.mode, new.has_test, new.note, new.detail, new.les_version)
           is distinct from (old.title, old.hours, old.mode, old.has_test, old.note, old.detail, old.les_version)) then
        raise exception 'Bài học lấy từ kho: sửa ở Mô-đun & bài học' using errcode = '22023';
      end if;
      if new.kind = 'subject' and ((new.title, new.hours, new.mode, new.note, new.competency_codes, new.min_req, new.equipment_type_ids, new.topic_ids, new.objective)
           is distinct from (old.title, old.hours, old.mode, old.note, old.competency_codes, old.min_req, old.equipment_type_ids, old.topic_ids, old.objective)) then
        raise exception 'Mô-đun lấy từ kho: sửa ở Mô-đun & bài học' using errcode = '22023';
      end if;
    end if;
  end if;
  return new;
end $$;

-- 3. Đồng bộ kho → gói ngay (không qua ban hành): thông tin mô-đun; thứ tự bài; bài mới (dòng "KDI đang soạn");
-- tên / giờ của bài chưa ban hành lần nào. Nội dung bài chỉ sang gói khi Ban hành.
create or replace function public.training_library_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.mod_sync', true), '') = 'on'
     or not exists (select 1 from training_programs where id = new.program_id and is_library) then return null; end if;
  perform set_config('app.mod_sync', 'on', true);
  if tg_op = 'INSERT' and new.kind = 'content' then
    insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, source_id, les_version)
      select c.program_id, c.id, 'content', new.seq, new.title, new.hours, new.mode, new.has_test, new.note, '{}'::jsonb, new.id, 0
        from training_program_units c join training_programs p on p.id = c.program_id
       where c.source_id = new.parent_id and c.kind = 'subject' and not p.is_library;
  elsif tg_op = 'UPDATE' and new.kind = 'subject' then
    update training_program_units set title = new.title, hours = new.hours, mode = new.mode, note = new.note, competency_codes = new.competency_codes,
      min_req = new.min_req, equipment_type_ids = new.equipment_type_ids, topic_ids = new.topic_ids, objective = new.objective
     where source_id = new.id and kind = 'subject';
  elsif tg_op = 'UPDATE' and new.kind = 'content' then
    update training_program_units set seq = new.seq where source_id = new.id and seq <> new.seq;
    if new.les_version = 0 then
      update training_program_units set title = new.title, hours = new.hours, mode = new.mode, has_test = new.has_test where source_id = new.id;
    end if;
  end if;
  perform set_config('app.mod_sync', '', true);
  return null;
end $$;
drop trigger if exists training_library_sync on public.training_program_units;
create trigger training_library_sync after insert or update on public.training_program_units
  for each row execute function public.training_library_sync();

-- 4. Chép mô-đun (bản gốc ở kho) vào một gói: bài đã ban hành lấy bản chụp mới nhất, bài chưa ban hành chỉ có tên (KDI đang soạn)
create or replace function public.training_module_copy_into(p_module uuid, p_program uuid, p_seq int) returns uuid
language plpgsql security definer set search_path = public as $$
declare m training_program_units; v_id uuid;
begin
  select * into m from training_program_units where id = p_module;
  insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids, objective, source_id)
    values (p_program, 'subject', p_seq, m.title, m.hours, m.mode, m.note, m.competency_codes, m.min_req, m.equipment_type_ids, m.topic_ids, m.objective, m.id)
    returning id into v_id;
  insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, source_id, les_version)
    select p_program, v_id, 'content', c.seq, coalesce(v.title, c.title), coalesce(v.hours, c.hours), case when v.id is null then c.mode else v.mode end,
           coalesce(v.has_test, c.has_test), case when v.id is null then c.note else v.note end, coalesce(v.detail, '{}'::jsonb), c.id, c.les_version
      from training_program_units c left join training_lesson_versions v on v.lesson_id = c.id and v.version = c.les_version
     where c.parent_id = m.id and c.kind = 'content';
  return v_id;
end $$;
revoke all on function public.training_module_copy_into(uuid, uuid, int) from public, anon, authenticated;

-- 5. Ban hành bài: v+1, lưu bản chụp, cập nhật bản sao trong mọi gói. Trả về số gói (bản sao) được cập nhật.
create or replace function public.training_unit_publish(p_lesson uuid, p_note text default null) returns int
language plpgsql security definer set search_path = public as $$
declare l training_program_units; v_n int;
begin
  select u.* into l from training_program_units u join training_programs p on p.id = u.program_id where u.id = p_lesson and u.kind = 'content' and p.is_library;
  if l.id is null then raise exception 'Không tìm thấy bài học trong kho' using errcode = '22023'; end if;
  if not public.training_can_write((select org_id from training_programs where id = l.program_id)) then raise exception 'Bạn không có quyền ban hành bài học' using errcode = '42501'; end if;
  if l.les_version > 0 and not l.les_dirty then raise exception 'Bài không có thay đổi để ban hành' using errcode = '22023'; end if;
  perform set_config('app.les_publish', 'on', true);
  perform set_config('app.mod_sync', 'on', true);
  update training_program_units set les_status = 'published', les_version = les_version + 1, les_published_at = now(), les_dirty = false
   where id = l.id returning * into l;
  insert into training_lesson_versions (lesson_id, version, title, hours, mode, has_test, note, detail, pub_note)
    values (l.id, l.les_version, l.title, l.hours, l.mode, l.has_test, l.note, l.detail, nullif(btrim(coalesce(p_note, '')), ''));
  update training_program_units set title = l.title, hours = l.hours, mode = l.mode, has_test = l.has_test, note = l.note, detail = l.detail, les_version = l.les_version
   where source_id = l.id and kind = 'content';
  get diagnostics v_n = row_count;
  perform set_config('app.mod_sync', '', true);
  perform set_config('app.les_publish', '', true);
  return v_n;
end $$;
grant execute on function public.training_unit_publish(uuid, text) to authenticated;

-- Huỷ thay đổi: bài quay về bản đã ban hành mới nhất
create or replace function public.training_unit_discard(p_lesson uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l training_program_units; v training_lesson_versions;
begin
  select u.* into l from training_program_units u join training_programs p on p.id = u.program_id where u.id = p_lesson and u.kind = 'content' and p.is_library;
  if l.id is null then raise exception 'Không tìm thấy bài học trong kho' using errcode = '22023'; end if;
  if not public.training_can_write((select org_id from training_programs where id = l.program_id)) then raise exception 'Bạn không có quyền sửa bài học' using errcode = '42501'; end if;
  select * into v from training_lesson_versions where lesson_id = l.id and version = l.les_version;
  if v.id is null or not l.les_dirty then raise exception 'Bài không có thay đổi để huỷ' using errcode = '22023'; end if;
  perform set_config('app.les_publish', 'on', true);
  perform set_config('app.mod_sync', 'on', true);
  update training_program_units set title = v.title, hours = v.hours, mode = v.mode, has_test = v.has_test, note = v.note, detail = v.detail, les_dirty = false where id = l.id;
  perform set_config('app.mod_sync', '', true);
  perform set_config('app.les_publish', '', true);
end $$;
grant execute on function public.training_unit_discard(uuid) to authenticated;

-- Dùng lại một bản cũ: chép bản chụp vào bản đang soạn (thành thay đổi chưa ban hành)
create or replace function public.training_unit_restore(p_lesson uuid, p_version int) returns void
language plpgsql security definer set search_path = public as $$
declare l training_program_units; v training_lesson_versions;
begin
  select u.* into l from training_program_units u join training_programs p on p.id = u.program_id where u.id = p_lesson and u.kind = 'content' and p.is_library;
  if l.id is null then raise exception 'Không tìm thấy bài học trong kho' using errcode = '22023'; end if;
  if not public.training_can_write((select org_id from training_programs where id = l.program_id)) then raise exception 'Bạn không có quyền sửa bài học' using errcode = '42501'; end if;
  select * into v from training_lesson_versions where lesson_id = l.id and version = p_version;
  if v.id is null then raise exception 'Không tìm thấy phiên bản' using errcode = '22023'; end if;
  update training_program_units set title = v.title, hours = v.hours, mode = v.mode, has_test = v.has_test, note = v.note, detail = v.detail where id = l.id;
end $$;
grant execute on function public.training_unit_restore(uuid, int) to authenticated;

-- 6. Thêm mô-đun ở kho vào gói đang soạn; không thêm trùng
create or replace function public.training_package_add_module(p_program uuid, p_module uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare g training_programs; v_seq int;
begin
  select * into g from training_programs where id = p_program;
  if g.id is null or g.is_library then raise exception 'Không tìm thấy gói đào tạo' using errcode = '22023'; end if;
  if not public.training_can_write(g.org_id) then raise exception 'Bạn không có quyền sửa gói này' using errcode = '42501'; end if;
  if g.status not in ('draft', 'rejected') then raise exception 'Gói đã phát hành: tạo phiên bản mới để đổi mô-đun' using errcode = '22023'; end if;
  if not exists (select 1 from training_program_units u join training_programs p on p.id = u.program_id
                  where u.id = p_module and u.kind = 'subject' and p.is_library) then
    raise exception 'Không tìm thấy mô-đun trong kho' using errcode = '22023';
  end if;
  if exists (select 1 from training_program_units where program_id = p_program and source_id = p_module) then
    raise exception 'Mô-đun này đã có trong gói' using errcode = '23505';
  end if;
  select coalesce(max(seq), 0) + 1 into v_seq from training_program_units where program_id = p_program and kind = 'subject';
  return public.training_module_copy_into(p_module, p_program, v_seq);
end $$;
grant execute on function public.training_package_add_module(uuid, uuid) to authenticated;

-- 7. Phiên bản chương trình / gói mới: chép cả source_id, les_version để bản sao vẫn nối với kho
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
  perform set_config('app.mod_sync', 'on', true);
  for m in select * from training_program_units where program_id = p_src and kind = 'subject' order by seq loop
    insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids, objective, source_id)
      values (v_new, 'subject', m.seq, m.title, m.hours, m.mode, m.note, m.competency_codes, m.min_req, m.equipment_type_ids, m.topic_ids, m.objective, m.source_id)
      returning id into v_mod;
    insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail,
                                        competency_codes, min_req, equipment_type_ids, topic_ids, source_id, les_version)
      select v_new, v_mod, 'content', u.seq, u.title, u.hours, u.mode, u.has_test, u.note, u.detail,
             u.competency_codes, u.min_req, u.equipment_type_ids, u.topic_ids, u.source_id, u.les_version
        from training_program_units u where u.parent_id = m.id;
  end loop;
  perform set_config('app.mod_sync', '', true);
  return v_new;
end $$;

-- 8. Dữ liệu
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

  -- 7c. Mô-đun của các gói hiện có → bản gốc trong kho; bài → bài đã ban hành v1 (có bản chụp); nối bản sao
  -- (mọi phiên bản gói có mô-đun / bài cùng tên dùng chung một bản gốc)
  for s in select u.* from training_program_units u join training_programs p on p.id = u.program_id
            where p.is_package and not p.is_library and u.kind = 'subject' and u.source_id is null
            order by p.family_id, p.version_no desc, u.seq loop
    select g.id into v_m from training_program_units g where g.program_id = v_lib and g.kind = 'subject' and lower(g.title) = lower(btrim(s.title));
    if v_m is null then
      insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids, mod_code)
        values (v_lib, 'subject', (select coalesce(max(seq), 0) + 1 from training_program_units where program_id = v_lib and kind = 'subject'),
                btrim(s.title), s.hours, s.mode, s.note, s.competency_codes, s.min_req, s.equipment_type_ids, s.topic_ids,
                'MD-' || lpad(((select count(*) from training_program_units where program_id = v_lib and kind = 'subject') + 1)::text, 3, '0'))
        returning id into v_m;
      for c in select * from training_program_units where parent_id = s.id and kind = 'content' order by seq loop
        insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail, les_status, les_version, les_published_at)
          values (v_lib, v_m, 'content', c.seq, c.title, c.hours, c.mode, c.has_test, c.note, c.detail, 'published', 1, now()) returning id into v_c;
        insert into training_lesson_versions (lesson_id, version, title, hours, mode, has_test, note, detail, pub_note)
          values (v_c, 1, c.title, c.hours, c.mode, c.has_test, c.note, c.detail, 'Chuyển từ gói đào tạo cũ');
        update training_program_units set source_id = v_c, les_version = 1 where id = c.id;
      end loop;
    else
      update training_program_units u set source_id = g.id, les_version = 1 from training_program_units g
        where u.parent_id = s.id and u.kind = 'content' and g.parent_id = v_m and lower(g.title) = lower(u.title);
    end if;
    update training_program_units set source_id = v_m where id = s.id;
  end loop;

  foreach t in array v_tabs loop execute format('alter table %s enable trigger user', t); end loop;
end $$;
