-- 212: Phân hệ 2 · Kết quả đợt nhập tay / Excel (chốt 12/12/2026), sau 211.
-- • training_plan_modules() (quyền của người gọi): mô-đun của đợt = nội dung cấp 1 (kind 'subject') của chương trình trong đợt có ít nhất một nội dung được chọn.
-- • training_manual_save(): ghi kết quả nhập tay của nhiều giáo viên MỘT LẦN (một dòng lỗi thì không ghi gì): giờ từng mô-đun,
--   điểm, Đạt / Chưa đạt / Chưa kết luận. Đạt thì tạo chứng nhận chờ cấp như đợt tự tính (training_cert_sync); KDI bấm Cấp theo mẫu.
-- • training_count_save(): ghi số lượng theo mô-đun của một trường + số chứng nhận, một lần.
-- • Chốt = Kết thúc kế hoạch (training_plan_close, 118): đợt đã kết thúc thì khoá nhập kết quả (Mở lại kế hoạch để sửa).

-- ===== 1. Mô-đun của đợt =====
create or replace function public.training_plan_modules(p_plan uuid)
returns table (unit_id uuid, program_id uuid, title text, hours numeric, seq int, item_seq int)
language sql stable set search_path = public as $$
  select s.id, s.program_id, s.title,
         coalesce(nullif(s.hours, 0), (select sum(c.hours) from training_program_units c where c.parent_id = s.id
                                         and (i.units is null or c.id = any(i.units))), 0),
         s.seq, i.seq
    from training_plan_items i join training_program_units s on s.program_id = i.program_id and s.kind = 'subject'
   where i.plan_id = p_plan
     and (i.units is null or exists (select 1 from training_program_units c where c.parent_id = s.id and c.id = any(i.units)))
   order by i.seq, s.seq
$$;
revoke all on function public.training_plan_modules(uuid) from public, anon;
grant execute on function public.training_plan_modules(uuid) to authenticated;

-- ===== 2. Khoá khi đợt đã kết thúc =====
create or replace function public.training_ph2_lock() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_plan uuid := coalesce(new.plan_id, old.plan_id); v_src text;
begin
  if tg_table_name = 'training_results' then
    v_src := coalesce(new.source, old.source);
    if v_src <> 'manual' then return coalesce(new, old); end if;
  end if;
  if exists (select 1 from training_plans where id = v_plan and closed_at is not null) then
    raise exception 'Đợt đã kết thúc: mở lại kế hoạch để sửa kết quả' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists training_unit_results_lock on training_unit_results;
create trigger training_unit_results_lock before insert or update or delete on training_unit_results for each row execute function public.training_ph2_lock();
drop trigger if exists training_unit_counts_lock on training_unit_counts;
create trigger training_unit_counts_lock before insert or update or delete on training_unit_counts for each row execute function public.training_ph2_lock();
drop trigger if exists training_results_manual_lock on training_results;
create trigger training_results_manual_lock before insert or update or delete on training_results for each row execute function public.training_ph2_lock();

-- ===== 3. Ghi kết quả nhập tay theo danh sách =====
-- p_rows: [{ "line": 3, "teacher_id": "...", "units": [{ "unit_id": "...", "hours": 12 }], "score": 8.5, "result": "pass" }]
-- units: mô-đun có hours null thì xoá giờ đã ghi của mô-đun đó. result: pass / fail / pending.
create or replace function public.training_manual_save(p_plan uuid, p_rows jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare k training_plans; r jsonb; u jsonb; v_t uuid; v_u uuid; v_line text; v_h numeric; v_s numeric; v_res text; v_org uuid; n int := 0; i int := 0;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không nhập được kết quả của đợt này' using errcode = '42501'; end if;
  select * into k from training_plans where id = p_plan;
  if k.result_source <> 'manual' then raise exception 'Đợt này tự tính kết quả từ điểm danh và bài kiểm tra' using errcode = '22023'; end if;
  if k.closed_at is not null then raise exception 'Đợt đã kết thúc: mở lại kế hoạch để sửa kết quả' using errcode = '22023'; end if;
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
end $$;
revoke all on function public.training_manual_save(uuid, jsonb) from public, anon;
grant execute on function public.training_manual_save(uuid, jsonb) to authenticated;

-- ===== 4. Ghi số lượng theo mô-đun của một trường =====
-- p_rows: [{ "unit_id": "...", "deployed": true, "teachers": 25, "hours": 11, "passed": 22 }]
create or replace function public.training_count_save(p_plan uuid, p_org uuid, p_rows jsonb, p_cert_count int default null) returns int
language plpgsql security definer set search_path = public as $$
declare k training_plans; r jsonb; v_u uuid; v_t int; v_p int; v_h numeric; n int := 0;
begin
  if not public.training_plan_can_manage(p_plan) then raise exception 'Bạn không nhập được kết quả của đợt này' using errcode = '42501'; end if;
  select * into k from training_plans where id = p_plan;
  if k.closed_at is not null then raise exception 'Đợt đã kết thúc: mở lại kế hoạch để sửa kết quả' using errcode = '22023'; end if;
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
end $$;
revoke all on function public.training_count_save(uuid, uuid, jsonb, int) from public, anon;
grant execute on function public.training_count_save(uuid, uuid, jsonb, int) to authenticated;
