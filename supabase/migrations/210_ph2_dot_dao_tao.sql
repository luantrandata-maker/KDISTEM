-- 210: Phân hệ 2 · Đợt đào tạo theo tài liệu mô tả v5 (02/12/2026), chốt 11–12/12/2026. Chỉ thêm dữ liệu, chưa đổi màn hình.
-- • Đợt đào tạo = Kế hoạch đào tạo (training_plans), 1 hoặc nhiều trường (training_plan_orgs). Gói đào tạo = chương trình
--   tập huấn có is_package; đợt trỏ tới đúng phiên bản chương trình (training_plan_items.program_id) nên giữ bản lúc tạo.
-- • Mô-đun = nội dung cấp 1 (training_program_units kind 'subject'): thêm mã năng lực, yêu cầu tối thiểu, bộ kit (PH3), bài (PH1).
-- • Danh mục năng lực của mô-đun (training_competency_codes): mã A1.1 + tên, KDI khai báo.
-- • Ghi nhận giáo viên: record_mode 'list' (danh sách) / 'count' (số lượng); đặt ở đợt, đổi được từng trường
--   (training_plan_orgs.record_mode, trống = theo đợt). Trường đã có kết quả thì không đổi được (xoá kết quả trước).
-- • Cách tính kết quả: result_source 'system' (điểm danh, bài kiểm tra như cũ) / 'manual' (nhập tay, Excel).
--   Kế hoạch đang có giữ 'system', 'list' nên chạy như cũ; màn mới tạo đợt mặc định 'manual'.
-- • Nhập tay: training_unit_results (GV × mô-đun) + training_results (source 'manual', điểm, số hiệu chứng nhận).
--   Số lượng: training_unit_counts (trường × mô-đun: đã triển khai, số GV, giờ thực dạy, số đạt) + training_plan_orgs.cert_count.
-- • Chỉ đơn vị lập kế hoạch (KDI) ghi kết quả. Trường đọc của trường mình, Sở đọc của trường trực thuộc.
-- Cần chạy sau 209.

-- ===== 1. Gói đào tạo, mô-đun, danh mục năng lực =====
alter table training_programs add column if not exists is_package boolean not null default false;

alter table training_program_units
  add column if not exists competency_codes text[] not null default '{}',
  add column if not exists min_req text,
  add column if not exists equipment_type_ids uuid[] not null default '{}',
  add column if not exists topic_ids uuid[] not null default '{}';
do $$ begin
  alter table training_program_units add constraint training_program_units_ph2_check check (
    cardinality(competency_codes) <= 50 and cardinality(equipment_type_ids) <= 100 and cardinality(topic_ids) <= 200
    and (min_req is null or length(min_req) <= 1000));
exception when duplicate_object then null; end $$;

create table if not exists training_competency_codes (
  code text primary key check (code ~ '^[A-Z][0-9]+(\.[0-9]+)*$' and length(code) <= 20),
  name text not null check (length(btrim(name)) between 1 and 300),
  grp text check (grp is null or length(grp) <= 120),
  seq int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table training_competency_codes enable row level security;
drop policy if exists training_competency_codes_read on training_competency_codes;
create policy training_competency_codes_read on training_competency_codes for select to authenticated using (true);
drop policy if exists training_competency_codes_write on training_competency_codes;
create policy training_competency_codes_write on training_competency_codes for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select, insert, update, delete on training_competency_codes to authenticated;

-- Mã đang dùng ở mô-đun thì không xoá được (chỉ Ngừng dùng)
create or replace function public.training_competency_code_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from training_program_units where old.code = any(competency_codes)) then
    raise exception 'Mã % đang dùng ở mô-đun: chỉ ngừng dùng, không xoá được', old.code using errcode = '22023';
  end if;
  return old;
end $$;
drop trigger if exists training_competency_code_guard on training_competency_codes;
create trigger training_competency_code_guard before delete on training_competency_codes
  for each row execute function public.training_competency_code_guard();

-- Tạo phiên bản / sao chép chương trình: chép cả các cột mới (thay bản của 097 + 109)
create or replace function public.training_program_clone(p_src uuid, p_family uuid, p_version int, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_new uuid := gen_random_uuid(); v_src training_programs; m record; v_mod uuid;
begin
  select * into v_src from training_programs where id = p_src;
  if v_src.id is null then raise exception 'Không tìm thấy chương trình tập huấn' using errcode = '22023'; end if;
  insert into training_programs (id, org_id, family_id, code, title, ct_code, level, ct_codes, levels, audience, mode, description, competencies, target_level,
    pass_attendance, pass_score, need_product, cert_template_id, version_no, source_id, objectives, entry_conditions, outcomes, prereq_families, final_exam, eval_frame, is_package)
  values (v_new, public.my_org_id(), coalesce(p_family, v_new), p_code, v_src.title, v_src.ct_code, v_src.level, v_src.ct_codes, v_src.levels, v_src.audience,
    v_src.mode, v_src.description, v_src.competencies, v_src.target_level, v_src.pass_attendance, v_src.pass_score, v_src.need_product,
    v_src.cert_template_id, p_version, p_src, v_src.objectives, v_src.entry_conditions, v_src.outcomes, v_src.prereq_families, v_src.final_exam, v_src.eval_frame, v_src.is_package);
  for m in select * from training_program_units where program_id = p_src and kind = 'subject' order by seq loop
    insert into training_program_units (program_id, kind, seq, title, hours, mode, note, competency_codes, min_req, equipment_type_ids, topic_ids)
      values (v_new, 'subject', m.seq, m.title, m.hours, m.mode, m.note, m.competency_codes, m.min_req, m.equipment_type_ids, m.topic_ids)
      returning id into v_mod;
    insert into training_program_units (program_id, parent_id, kind, seq, title, hours, mode, has_test, note, detail,
                                        competency_codes, min_req, equipment_type_ids, topic_ids)
      select v_new, v_mod, 'content', u.seq, u.title, u.hours, u.mode, u.has_test, u.note, u.detail,
             u.competency_codes, u.min_req, u.equipment_type_ids, u.topic_ids
        from training_program_units u where u.parent_id = m.id;
  end loop;
  return v_new;
end $$;
revoke all on function public.training_program_clone(uuid, uuid, int, text) from public, anon, authenticated;

-- ===== 2. Đợt: cách ghi nhận, cách tính kết quả =====
alter table training_plans
  add column if not exists record_mode text not null default 'list',
  add column if not exists result_source text not null default 'system',
  add column if not exists elearning_url text,
  add column if not exists location text;
do $$ begin
  alter table training_plans add constraint training_plans_ph2_check check (
    record_mode in ('list', 'count') and result_source in ('system', 'manual')
    and (elearning_url is null or length(elearning_url) <= 1000) and (location is null or length(location) <= 300));
exception when duplicate_object then null; end $$;

alter table training_plan_orgs
  add column if not exists record_mode text,
  add column if not exists headcount int,
  add column if not exists cert_count int;
do $$ begin
  alter table training_plan_orgs add constraint training_plan_orgs_ph2_check check (
    (record_mode is null or record_mode in ('list', 'count'))
    and (headcount is null or headcount between 0 and 10000) and (cert_count is null or cert_count between 0 and 100000));
exception when duplicate_object then null; end $$;

alter table training_results
  add column if not exists source text not null default 'system',
  add column if not exists score numeric(4,1),
  add column if not exists cert_no text;
do $$ begin
  alter table training_results add constraint training_results_ph2_check check (
    source in ('system', 'manual') and (score is null or score between 0 and 10) and (cert_no is null or length(cert_no) <= 60));
exception when duplicate_object then null; end $$;

-- ===== 3. Kết quả theo mô-đun =====
-- Nhập tay theo danh sách: giáo viên × mô-đun
create table if not exists training_unit_results (
  plan_id uuid not null references training_plans(id) on delete cascade,
  teacher_id uuid not null references teachers(id) on delete cascade,
  unit_id uuid not null references training_program_units(id) on delete cascade,
  hours numeric(5,1) check (hours is null or hours between 0 and 500),
  score numeric(4,1) check (score is null or score between 0 and 10),
  passed boolean,
  updated_by uuid references profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, teacher_id, unit_id)
);
create index if not exists training_unit_results_teacher on training_unit_results (teacher_id);

-- Ghi theo số lượng: trường × mô-đun. hours = giờ thực dạy của mô-đun (không nhân số giáo viên)
create table if not exists training_unit_counts (
  plan_id uuid not null references training_plans(id) on delete cascade,
  org_id uuid not null references organizations(id) on delete cascade,
  unit_id uuid not null references training_program_units(id) on delete cascade,
  deployed boolean not null default false,
  teachers int check (teachers is null or teachers between 0 and 10000),
  hours numeric(5,1) check (hours is null or hours between 0 and 500),
  passed int check (passed is null or passed between 0 and 10000),
  updated_by uuid references profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (plan_id, org_id, unit_id),
  check (passed is null or teachers is null or passed <= teachers)
);
create index if not exists training_unit_counts_org on training_unit_counts (org_id);

-- Cách ghi nhận của một trường trong đợt (trường không đặt riêng thì theo đợt)
create or replace function public.training_org_mode(p_plan uuid, p_org uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select o.record_mode from training_plan_orgs o where o.plan_id = p_plan and o.org_id = p_org),
                  (select p.record_mode from training_plans p where p.id = p_plan))
$$;
-- Trường đã có kết quả trong đợt: đã có số ở bảng số lượng, bảng GV × mô-đun hoặc kết quả nhập tay
create or replace function public.training_org_has_results(p_plan uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from training_unit_counts c where c.plan_id = p_plan and c.org_id = p_org)
      or exists (select 1 from training_unit_results r join teachers t on t.id = r.teacher_id where r.plan_id = p_plan and t.org_id = p_org)
      or exists (select 1 from training_results r join teachers t on t.id = r.teacher_id
                  where r.plan_id = p_plan and t.org_id = p_org and r.source = 'manual')
$$;
revoke all on function public.training_org_mode(uuid, uuid) from public, anon;
revoke all on function public.training_org_has_results(uuid, uuid) from public, anon;
grant execute on function public.training_org_mode(uuid, uuid) to authenticated;
grant execute on function public.training_org_has_results(uuid, uuid) to authenticated;

-- Ghi đúng loại: số lượng chỉ cho trường ghi số lượng; GV × mô-đun chỉ cho trường ghi danh sách và đợt nhập tay
create or replace function public.training_unit_counts_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from training_plan_orgs where plan_id = new.plan_id and org_id = new.org_id) then
    raise exception 'Trường không thuộc đợt đào tạo này' using errcode = '22023';
  end if;
  if public.training_org_mode(new.plan_id, new.org_id) <> 'count' then
    raise exception 'Trường này ghi nhận theo danh sách, không nhập số lượng' using errcode = '22023';
  end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists training_unit_counts_guard on training_unit_counts;
create trigger training_unit_counts_guard before insert or update on training_unit_counts
  for each row execute function public.training_unit_counts_guard();

create or replace function public.training_unit_results_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  if (select result_source from training_plans where id = new.plan_id) <> 'manual' then
    raise exception 'Đợt này tự tính kết quả từ điểm danh và bài kiểm tra, không nhập tay' using errcode = '22023';
  end if;
  select org_id into v_org from teachers where id = new.teacher_id;
  if public.training_org_mode(new.plan_id, v_org) <> 'list' then
    raise exception 'Trường của giáo viên ghi nhận theo số lượng, không nhập kết quả từng người' using errcode = '22023';
  end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists training_unit_results_guard on training_unit_results;
create trigger training_unit_results_guard before insert or update on training_unit_results
  for each row execute function public.training_unit_results_guard();

-- Đổi cách ghi nhận / cách tính của cả đợt khi đã có kết quả: chặn
create or replace function public.training_plans_mode_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.record_mode is distinct from old.record_mode or new.result_source is distinct from old.result_source)
     and exists (select 1 from training_plan_orgs o where o.plan_id = new.id and public.training_org_has_results(new.id, o.org_id)) then
    raise exception 'Đợt đã có kết quả: xoá kết quả trước khi đổi cách ghi nhận hoặc cách tính' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists training_plans_mode_guard on training_plans;
create trigger training_plans_mode_guard before update of record_mode, result_source on training_plans
  for each row execute function public.training_plans_mode_guard();

-- ===== 4. Quyền =====
alter table training_unit_results enable row level security;
alter table training_unit_counts enable row level security;
drop policy if exists training_unit_results_read on training_unit_results;
create policy training_unit_results_read on training_unit_results for select to authenticated
  using (public.training_plan_can_manage(plan_id) or public.training_can_view_teacher(teacher_id));
drop policy if exists training_unit_results_write on training_unit_results;
create policy training_unit_results_write on training_unit_results for all to authenticated
  using (public.training_plan_can_manage(plan_id)) with check (public.training_plan_can_manage(plan_id));
drop policy if exists training_unit_counts_read on training_unit_counts;
create policy training_unit_counts_read on training_unit_counts for select to authenticated
  using (public.training_plan_can_manage(plan_id) or (public.is_staff() and public.can_access_org(org_id)));
drop policy if exists training_unit_counts_write on training_unit_counts;
create policy training_unit_counts_write on training_unit_counts for all to authenticated
  using (public.training_plan_can_manage(plan_id)) with check (public.training_plan_can_manage(plan_id));
grant select, insert, update, delete on training_unit_results, training_unit_counts to authenticated;

-- Kết quả nhập tay: đơn vị lập kế hoạch ghi trực tiếp, chỉ dòng 'manual' của đợt nhập tay. Dòng 'system' vẫn chỉ qua RPC như cũ.
drop policy if exists training_results_manual_write on training_results;
create policy training_results_manual_write on training_results for all to authenticated
  using (source = 'manual' and public.training_plan_can_manage(plan_id))
  with check (source = 'manual' and public.training_plan_can_manage(plan_id)
              and exists (select 1 from training_plans p where p.id = plan_id and p.result_source = 'manual'));
grant insert, update, delete on training_results to authenticated;

-- Trường trong đợt: cách ghi nhận, số GV (khi ghi số lượng), số chứng nhận.
-- p_mode: 'list' / 'count' / '' (theo đợt) / null (giữ nguyên). Đổi cách ghi nhận, số GV: đơn vị lập kế hoạch hoặc Ban giám hiệu
-- (người có quyền sửa tập huấn) của chính trường. Số chứng nhận: chỉ đơn vị lập kế hoạch.
create or replace function public.training_plan_org_update(p_plan uuid, p_org uuid, p_mode text default null,
                                                           p_headcount int default null, p_cert_count int default null) returns void
language plpgsql security definer set search_path = public as $$
declare o training_plan_orgs; v_mgr boolean := public.training_plan_can_manage(p_plan); v_new text;
begin
  select * into o from training_plan_orgs where plan_id = p_plan and org_id = p_org;
  if o.plan_id is null then raise exception 'Trường không thuộc đợt đào tạo này' using errcode = '22023'; end if;
  if not v_mgr and not (p_org = public.my_org_id() and public.is_staff() and (public.has_perm('training', 'edit') or public.is_authority())) then
    raise exception 'Bạn không sửa được đợt đào tạo này' using errcode = '42501';
  end if;
  if p_cert_count is not null and not v_mgr then
    raise exception 'Chỉ đơn vị tổ chức đào tạo ghi số chứng nhận' using errcode = '42501';
  end if;
  if p_mode is not null then
    if p_mode not in ('', 'list', 'count') then raise exception 'Cách ghi nhận không hợp lệ' using errcode = '22023'; end if;
    v_new := nullif(p_mode, '');
    if coalesce(v_new, (select record_mode from training_plans where id = p_plan)) is distinct from public.training_org_mode(p_plan, p_org)
       and public.training_org_has_results(p_plan, p_org) then
      raise exception 'Trường đã có kết quả: xoá kết quả trước khi đổi cách ghi nhận' using errcode = '22023';
    end if;
  end if;
  update training_plan_orgs set
    record_mode = case when p_mode is null then record_mode else v_new end,
    headcount = coalesce(p_headcount, headcount),
    cert_count = coalesce(p_cert_count, cert_count)
  where plan_id = p_plan and org_id = p_org;
end $$;
revoke all on function public.training_plan_org_update(uuid, uuid, text, int, int) from public, anon;
grant execute on function public.training_plan_org_update(uuid, uuid, text, int, int) to authenticated;

-- Xoá kết quả của một trường trong đợt (để đổi cách ghi nhận): chỉ đơn vị lập kế hoạch
create or replace function public.training_plan_org_clear_results(p_plan uuid, p_org uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.training_plan_can_manage(p_plan) then
    raise exception 'Bạn không sửa được đợt đào tạo này' using errcode = '42501';
  end if;
  delete from training_unit_counts where plan_id = p_plan and org_id = p_org;
  delete from training_unit_results r using teachers t where r.plan_id = p_plan and t.id = r.teacher_id and t.org_id = p_org;
  delete from training_results r using teachers t where r.plan_id = p_plan and t.id = r.teacher_id and t.org_id = p_org and r.source = 'manual';
  update training_plan_orgs set cert_count = null where plan_id = p_plan and org_id = p_org;
end $$;
revoke all on function public.training_plan_org_clear_results(uuid, uuid) from public, anon;
grant execute on function public.training_plan_org_clear_results(uuid, uuid) to authenticated;
