-- 174: Quy trình phân phối chương trình của trường (phương án theo gói): điều chỉnh → gửi duyệt → ban hành → báo giáo viên.
-- • ppct_school_plans.status: draft (trường đang điều chỉnh / chưa gửi), pending (chờ duyệt), approved (đã ban hành), rejected (bị từ chối, sửa rồi gửi lại).
--   Bản đã có trước migration này coi như đã ban hành (approved) để giáo viên đang dùng không bị mất lịch.
--   Bản hệ thống tự tạo khi gán gói / phát hành bản chuẩn từ nay bắt đầu ở draft: trường xem, điều chỉnh nếu cần rồi gửi duyệt
--   (không điều chỉnh thì gửi luôn).
-- • ppct_school_submit: gửi duyệt qua Hộp phê duyệt, loại hồ sơ "Phân phối chương trình" (curriculum_plan).
--   Lưu ý: loại này đang nằm trong approval_bypass (068, tạm tắt duyệt) nên gửi là được duyệt ngay; xoá dòng
--   curriculum_plan khỏi approval_bypass để bật lại bước duyệt.
-- • Đang chờ duyệt thì không sửa được; sửa bản đã ban hành thì bản về nháp và phải gửi duyệt lại.
-- • Giáo viên chỉ đọc được bản đã ban hành. Ban hành xong: báo cho giáo viên của trường.
-- • ppct_school_apply_due: ngày bắt đầu HK II lấy theo lịch của trường, không có thì lịch chung của KDI (curriculum_calendar).
-- Cần chạy sau 173.

alter table ppct_school_plans add column if not exists status text not null default 'approved'
  check (status in ('draft', 'pending', 'approved', 'rejected'));
alter table ppct_school_plans alter column status set default 'draft';
alter table ppct_school_plans add column if not exists submitted_at timestamptz;
alter table ppct_school_plans add column if not exists approved_at timestamptz;
comment on column ppct_school_plans.status is 'draft / pending / approved (đã ban hành, giáo viên thấy) / rejected (174)';

-- Giáo viên chỉ thấy bản đã ban hành; người sửa được PPCT của trường và KDI thấy mọi trạng thái
drop policy if exists ppct_school_plans_read on ppct_school_plans;
create policy ppct_school_plans_read on ppct_school_plans for select to authenticated
  using (public.is_platform_admin()
      or (public.is_staff() and org_id in (select public.my_org_tree())
          and (status = 'approved' or public.curriculum_can_write(org_id, 'edit'))));

-- ===== Gửi duyệt =====
create or replace function public.ppct_school_submit(p_school_plan uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare s ppct_school_plans; p ppct_plans; v_org text; v_sum text;
begin
  select * into s from ppct_school_plans where id = p_school_plan for update;
  if s.id is null then raise exception 'Không tìm thấy bản phân phối' using errcode = '22023'; end if;
  if not public.ppct_school_can_edit(s.id) then raise exception 'Bạn không gửi duyệt được bản phân phối của trường này' using errcode = '42501'; end if;
  if s.status = 'pending' then raise exception 'Bản phân phối đang chờ duyệt' using errcode = '55000'; end if;
  if s.status = 'approved' then raise exception 'Bản phân phối đã ban hành' using errcode = '55000'; end if;
  select * into p from ppct_plans where id = s.plan_id;
  select name into v_org from organizations where id = s.org_id;
  select concat_ws(' · ', v_org, 'Khối ' || s.grade, 'năm học ' || s.school_year, 'chuẩn KDI v' || p.version,
           nullif(concat_ws(', ',
             (select case when count(*) > 0 then 'nghỉ ' || count(*) || ' tuần' end from ppct_school_rest where school_plan_id = s.id),
             (select case when count(*) > 0 then 'dời ' || count(*) || ' chủ đề' end from ppct_school_moves where school_plan_id = s.id)), ''))
    into v_sum;
  update ppct_school_plans set status = 'pending', submitted_at = now(), updated_at = now() where id = s.id;
  perform public.ppct_school_log_add(s.id, 'Gửi duyệt bản phân phối.');
  perform public.approval_open(s.org_id, 'curriculum_plan', 'ppct_school_plans', s.id,
    coalesce(p.name, 'Bản phân phối') || ' · Khối ' || s.grade, v_sum, auth.uid());
  return (select status from ppct_school_plans where id = s.id);
end $$;
revoke all on function public.ppct_school_submit(uuid) from public, anon;
grant execute on function public.ppct_school_submit(uuid) to authenticated;

-- Đổi trạng thái thẳng trên bảng thì phải đi qua quy trình duyệt (như các bảng khác của 022); xoá bản thì huỷ hồ sơ đang chờ
drop trigger if exists ppct_school_plans_approval_guard on ppct_school_plans;
create trigger ppct_school_plans_approval_guard before update of status on ppct_school_plans
  for each row execute function public.approval_source_guard();
drop trigger if exists ppct_school_plans_approval_deleted on ppct_school_plans;
create trigger ppct_school_plans_approval_deleted after delete on ppct_school_plans
  for each row execute function public.approval_source_deleted();

-- ===== Ban hành: ghi lịch sử, báo giáo viên; bị từ chối / rút: ghi lịch sử =====
create or replace function public.ppct_school_plans_status() returns trigger
language plpgsql security definer set search_path = public as $$
declare t record; v_name text;
begin
  if new.status is not distinct from old.status then return null; end if;
  select name into v_name from ppct_plans where id = new.plan_id;
  if new.status = 'approved' then
    update ppct_school_plans set approved_at = now() where id = new.id;
    insert into ppct_school_log (school_plan_id, actor, actor_name, by_kdi, action)
    values (new.id, auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''), public.is_platform_admin(),
            'Bản phân phối được duyệt và ban hành. Giáo viên đã thấy lịch dạy.');
    for t in select distinct profile_id from teachers where org_id = new.org_id and profile_id is not null and coalesce(status, 'active') = 'active' loop
      perform public.notify_user(t.profile_id, new.org_id, 'status', 'Phân phối chương trình khối ' || new.grade || ' đã ban hành',
        coalesce(v_name, 'Bản phân phối') || ' · năm học ' || new.school_year || '. Xem lịch dạy STEM của bạn.',
        'Phân phối chương trình', 'teacher', new.id);
    end loop;
  elsif new.status = 'rejected' and old.status = 'pending' then
    insert into ppct_school_log (school_plan_id, actor, actor_name, by_kdi, action)
    values (new.id, auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''), public.is_platform_admin(),
            'Bản phân phối bị từ chối hoặc đã rút. Sửa lại rồi gửi duyệt lại.');
  end if;
  return null;
end $$;
drop trigger if exists ppct_school_plans_status on ppct_school_plans;
create trigger ppct_school_plans_status after update of status on ppct_school_plans
  for each row execute function public.ppct_school_plans_status();

-- ===== Lưu điều chỉnh (thay bản của 173): chặn khi đang chờ duyệt; sửa bản đã ban hành thì về nháp =====
create or replace function public.ppct_school_save(p_school_plan uuid, p_rest jsonb, p_moves jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_old_rest int[]; v_old_moves jsonb; n int := 0; v_status text;
begin
  if not public.ppct_school_can_edit(p_school_plan) then
    raise exception 'Bạn không sửa được bản phân phối của trường này' using errcode = '42501';
  end if;
  select status into v_status from ppct_school_plans where id = p_school_plan for update;
  if v_status = 'pending' then
    raise exception 'Bản phân phối đang chờ duyệt, chưa sửa được. Rút hồ sơ trong Hộp phê duyệt nếu cần sửa.' using errcode = '55000';
  end if;
  select coalesce(array_agg(week order by week), '{}') into v_old_rest from ppct_school_rest where school_plan_id = p_school_plan;
  select coalesce(jsonb_object_agg(slot || '|' || topic_id, week_from), '{}') into v_old_moves from ppct_school_moves where school_plan_id = p_school_plan;

  delete from ppct_school_rest where school_plan_id = p_school_plan;
  insert into ppct_school_rest (school_plan_id, week, label)
  select p_school_plan, (x->>'week')::int, left(coalesce(nullif(btrim(x->>'label'), ''), 'Nghỉ'), 80) from jsonb_array_elements(coalesce(p_rest, '[]')) x;
  delete from ppct_school_moves where school_plan_id = p_school_plan;
  insert into ppct_school_moves (school_plan_id, slot, topic_id, week_from)
  select p_school_plan, (x->>'slot')::int, (x->>'topic_id')::uuid, (x->>'week_from')::int from jsonb_array_elements(coalesce(p_moves, '[]')) x;
  update ppct_school_plans set updated_at = now() where id = p_school_plan;
  if v_status = 'approved' then
    -- Bản đã ban hành được sửa: về nháp, cần gửi duyệt lại (không qua guard vì không phải duyệt / từ chối)
    update ppct_school_plans set status = 'draft', approved_at = null where id = p_school_plan;
    perform public.ppct_school_log_add(p_school_plan, 'Sửa bản đã ban hành: bản về nháp, cần gửi duyệt lại.');
  end if;

  if coalesce(jsonb_array_length(p_rest), 0) = 0 and coalesce(jsonb_array_length(p_moves), 0) = 0
     and (cardinality(v_old_rest) > 0 or v_old_moves <> '{}') then
    perform public.ppct_school_log_add(p_school_plan, 'Khôi phục theo chuẩn KDI: bỏ hết tuần nghỉ và dời tuần của trường.');
    return;
  end if;
  for r in select x.week, x.label from ppct_school_rest x where x.school_plan_id = p_school_plan and not (x.week = any(v_old_rest)) loop
    perform public.ppct_school_log_add(p_school_plan, format('Đánh dấu tuần %s nghỉ: %s. Các chủ đề sau tự lùi 1 tuần.', r.week, r.label)); n := n + 1;
  end loop;
  for r in select w from unnest(v_old_rest) w where not exists (select 1 from ppct_school_rest x where x.school_plan_id = p_school_plan and x.week = w) loop
    perform public.ppct_school_log_add(p_school_plan, format('Bỏ tuần nghỉ %s.', r.w)); n := n + 1;
  end loop;
  for r in select m.week_from, t.title, (v_old_moves->>(m.slot || '|' || m.topic_id))::int old_w
             from ppct_school_moves m join program_topics t on t.id = m.topic_id
            where m.school_plan_id = p_school_plan and (v_old_moves->>(m.slot || '|' || m.topic_id)) is distinct from m.week_from::text loop
    perform public.ppct_school_log_add(p_school_plan, format('Dời "%s" sang tuần %s%s.', r.title, r.week_from, case when r.old_w is not null then format(' (trước đó tuần %s)', r.old_w) else '' end)); n := n + 1;
  end loop;
  for r in select t.title from jsonb_each_text(v_old_moves) o join program_topics t on t.id = split_part(o.key, '|', 2)::uuid
            where not exists (select 1 from ppct_school_moves m where m.school_plan_id = p_school_plan and m.slot || '|' || m.topic_id = o.key) loop
    perform public.ppct_school_log_add(p_school_plan, format('Bỏ dời tuần "%s", về lại theo lịch.', r.title)); n := n + 1;
  end loop;
end $$;
revoke all on function public.ppct_school_save(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_school_save(uuid, jsonb, jsonb) to authenticated;

-- ===== Áp dụng bản chờ đã tới hạn (thay bản của 171): HK II theo lịch của trường, không có thì lịch chung =====
create or replace function public.ppct_school_apply_due(p_org uuid default null)
returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update ppct_school_plans s set plan_id = s.pending_plan_id, pending_plan_id = null, pending_mode = null,
         pending_deadline = null, pending_at = null, updated_at = now()
   where s.pending_plan_id is not null and (p_org is null or s.org_id = p_org)
     and ((s.pending_mode = 'confirm' and s.pending_deadline is not null and s.pending_deadline < current_date)
       or (s.pending_mode = 'next_term' and exists (select 1 from public.curriculum_calendar(s.org_id, s.school_year) c
             where c.term = 2 and c.starts_on <= current_date)));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.ppct_school_apply_due(uuid) from public, anon;
grant execute on function public.ppct_school_apply_due(uuid) to authenticated;

-- ===== Cảnh báo khi gán gói: khối chưa có bản chuẩn đã phát hành trong năm học =====
create or replace function public.ppct_missing_std(p_package uuid, p_year text, p_grades int[])
returns int[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(g order by g), '{}') from unnest(p_grades) g
   where not exists (select 1 from ppct_plans p where p.package_id = p_package and p.grade = g and p.school_year = p_year and p.status = 'published')
$$;
revoke all on function public.ppct_missing_std(uuid, text, int[]) from public, anon;
grant execute on function public.ppct_missing_std(uuid, text, int[]) to authenticated;

notify pgrst, 'reload schema';
