-- 247 (trước đặt số 246, trùng số với 246_ph2_so_lop_toi_da đã chạy trên Supabase) · Phân phối của trường: cho lưu nháp khi còn chủ đề vượt số tuần học (chốt 22/12/2026)
-- Trước đây ppct_org_write báo lỗi ngay khi lưu, người soạn mất phần đang làm.
-- Nay: lưu được bản nháp. Chỉ chặn khi bản chuyển sang Chờ duyệt (pending) hoặc Đã ban hành (approved)
-- (Gửi duyệt, Duyệt & ban hành, Ban hành thẳng khi tắt duyệt), bằng trigger trên ppct_org_plans.

-- ===== Lưu: bỏ kiểm tra vượt số tuần (giữ nguyên phần còn lại của 215) =====
create or replace function public.ppct_org_write(p_plan uuid, p_meta jsonb, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_cls uuid[]; p ppct_org_plans;
begin
  if p_meta is not null then
    select * into p from ppct_org_plans where id = p_plan;
    if jsonb_typeof(p_meta->'classes') = 'array' then
      select coalesce(array_agg(c.id order by c.name), '{}') into v_cls
        from classes c left join academic_years y on y.id = c.year_id
       where c.id in (select x::uuid from jsonb_array_elements_text(p_meta->'classes') x)
         and c.org_id = p.org_id and c.grade = p.grade and (c.year_id is null or y.name = p.school_year);
      if cardinality(v_cls) = 0 then raise exception 'Chọn ít nhất một lớp áp dụng' using errcode = '23514'; end if;
    end if;
    update ppct_org_plans set
      name = coalesce(nullif(btrim(p_meta->>'name'), ''), name),
      weeks_hk1 = coalesce((p_meta->>'weeks_hk1')::int, weeks_hk1),
      weeks_hk2 = coalesce((p_meta->>'weeks_hk2')::int, weeks_hk2),
      periods_per_week = coalesce((p_meta->>'periods_per_week')::int, periods_per_week),
      rest_weeks = coalesce(p_meta->'rest_weeks', rest_weeks),
      note = coalesce(btrim(p_meta->>'note'), note),
      layout = coalesce(p_meta->'layout', layout),
      class_ids = v_cls
    where id = p_plan;
  end if;
  if p_items is not null then
    delete from ppct_org_plan_items where plan_id = p_plan;
    insert into ppct_org_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
    select p_plan, (x->>'seq')::int, x->>'track_code', (x->>'slot')::int, (x->>'topic_id')::uuid,
           (x->>'periods')::int, (x->>'week_from')::int, (x->>'week_to')::int
      from jsonb_array_elements(p_items) x;
  end if;
  update ppct_org_plans set updated_at = now(), updated_by = auth.uid() where id = p_plan;
end $$;
revoke all on function public.ppct_org_write(uuid, jsonb, jsonb) from public, anon, authenticated;

-- ===== Gửi duyệt / ban hành: chặn khi còn chủ đề vượt số tuần học =====
create or replace function public.ppct_org_weeks_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_weeks int := coalesce(new.weeks_hk1, 0) + coalesce(new.weeks_hk2, 0);
begin
  if new.status in ('pending', 'approved') and new.status is distinct from old.status
     and exists (select 1 from ppct_org_plan_items i where i.plan_id = new.id and i.week_to > v_weeks) then
    raise exception 'Có chủ đề vượt số tuần học (% tuần). Sửa xong mới gửi duyệt / ban hành được', v_weeks using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.ppct_org_weeks_guard() from public, anon, authenticated;
drop trigger if exists ppct_org_weeks_guard on public.ppct_org_plans;
create trigger ppct_org_weeks_guard before update of status on public.ppct_org_plans
  for each row execute function public.ppct_org_weeks_guard();
