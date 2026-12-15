-- 221: Gói đào tạo như gói STEM PH1 (PH2 · G3, chốt 15/12/2026).
-- • Thẻ gói: màu, ảnh nền, câu giới thiệu, các dòng nổi bật, dòng cuối (giá) — như program_packages (169, 205).
-- • Thông tin gói (tên, mô tả, đối tượng, học xong được gì, điều kiện…) sửa được cả khi đã ban hành, không đổi phiên bản;
--   chỉ đổi cấu trúc (thêm / bỏ / đổi thứ tự mô-đun) mới qua phiên bản gói (training_program_new_version → Ban hành vn+1).
--   Giao diện sửa thông tin cho cả họ phiên bản (family_id) để bản đang soạn và bản trường đang giữ cùng tên.

alter table public.training_programs
  add column if not exists color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists bg_url text check (bg_url is null or length(bg_url) <= 1000),
  add column if not exists card_tagline text check (card_tagline is null or length(card_tagline) <= 300),
  add column if not exists card_highlights text[] not null default '{}',
  add column if not exists card_footer text check (card_footer is null or length(card_footer) <= 200);

create or replace function public.training_programs_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title); new.updated_at := now();
  new.code := nullif(btrim(new.code), '');
  new.objectives := nullif(btrim(new.objectives), ''); new.entry_conditions := nullif(btrim(new.entry_conditions), '');
  new.outcomes := nullif(btrim(new.outcomes), '');
  new.prereq_families := coalesce(array(select distinct x from unnest(coalesce(new.prereq_families, '{}')) x where x is not null order by x), '{}');
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then raise exception 'Chương trình tập huấn mới phải là bản nháp' using errcode = '22023'; end if;
    new.family_id := coalesce(new.family_id, new.id);
    if new.code is null then
      select 'CTTH-' || lpad((coalesce(max(substring(code from '^CTTH-(\d+)$')::int), 0) + 1)::text, 3, '0') into new.code
        from training_programs where org_id = new.org_id;
    end if;
  else
    if new.org_id <> old.org_id then raise exception 'Không đổi đơn vị của chương trình tập huấn' using errcode = '22023'; end if;
    new.family_id := old.family_id;
    if old.is_package and old.status not in ('draft', 'rejected') and new.version_no <> old.version_no then
      raise exception 'Không đổi số phiên bản của gói' using errcode = '22023';
    end if;
    -- Gói đào tạo (220, như gói STEM PH1): thông tin gói sửa được cả khi đã ban hành; chỉ cấu trúc (mô-đun) mới qua phiên bản
    if old.status not in ('draft', 'rejected') and not old.is_package
       and (new.code, new.title, new.ct_code, new.level, new.ct_codes, new.levels, new.audience, new.mode, new.description, new.competencies,
            new.target_level, new.pass_attendance, new.pass_score, new.need_product, new.version_no,
            new.objectives, new.entry_conditions, new.outcomes, new.prereq_families)
           is distinct from (old.code, old.title, old.ct_code, old.level, old.ct_codes, old.levels, old.audience, old.mode, old.description, old.competencies,
            old.target_level, old.pass_attendance, old.pass_score, old.need_product, old.version_no,
            old.objectives, old.entry_conditions, old.outcomes, old.prereq_families) then
      raise exception 'Chương trình tập huấn đã gửi duyệt / phát hành: tạo phiên bản mới để sửa' using errcode = '22023';
    end if;
  end if;
  if new.family_id = any(new.prereq_families) then
    raise exception 'Chương trình không thể là tiên quyết của chính nó' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(new.prereq_families) x where not exists (select 1 from training_programs t where t.family_id = x)) then
    raise exception 'Chương trình tiên quyết không tồn tại' using errcode = '22023';
  end if;
  if exists (select 1 from training_programs t where t.org_id = new.org_id and t.code = new.code and t.family_id <> new.family_id) then
    raise exception 'Mã % đã dùng cho chương trình tập huấn khác', new.code using errcode = '23505';
  end if;
  if tg_op = 'UPDATE' and new.status = 'published' and old.status <> 'published' then
    if not exists (select 1 from training_program_units where program_id = new.id and kind = 'content') then
      raise exception 'Chưa phát hành được: chương trình chưa có nội dung tập huấn nào' using errcode = '22023';
    end if;
    if new.pass_score is not null and not exists (select 1 from training_program_units where program_id = new.id and has_test) then
      raise exception 'Chưa phát hành được: có điều kiện điểm bài test nhưng chưa nội dung nào có bài test' using errcode = '22023';
    end if;
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end $$;

create or replace function public.training_program_clone(p_src uuid, p_family uuid, p_version integer, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_new uuid := gen_random_uuid(); v_src training_programs; m record; v_mod uuid;
begin
  select * into v_src from training_programs where id = p_src;
  if v_src.id is null then raise exception 'Không tìm thấy chương trình tập huấn' using errcode = '22023'; end if;
  if v_src.is_library then raise exception 'Kho mô-đun không tạo phiên bản' using errcode = '22023'; end if;
  insert into training_programs (id, org_id, family_id, code, title, ct_code, level, ct_codes, levels, audience, mode, description, competencies, target_level,
    pass_attendance, pass_score, need_product, cert_template_id, version_no, source_id, objectives, entry_conditions, outcomes, prereq_families, final_exam, eval_frame, is_package,
    color, bg_url, card_tagline, card_highlights, card_footer)
  values (v_new, public.my_org_id(), coalesce(p_family, v_new), p_code, v_src.title, v_src.ct_code, v_src.level, v_src.ct_codes, v_src.levels, v_src.audience,
    v_src.mode, v_src.description, v_src.competencies, v_src.target_level, v_src.pass_attendance, v_src.pass_score, v_src.need_product,
    v_src.cert_template_id, p_version, p_src, v_src.objectives, v_src.entry_conditions, v_src.outcomes, v_src.prereq_families, v_src.final_exam, v_src.eval_frame, v_src.is_package,
    v_src.color, v_src.bg_url, v_src.card_tagline, v_src.card_highlights, v_src.card_footer);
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
