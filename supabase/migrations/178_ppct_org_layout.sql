-- 178: Phân phối theo trường · chọn nội dung từ gói ngay trên màn khối và học song song (ảnh v20–v25).
-- layout: cách xếp tuần của bản. { "mode": "parallel" | "serial",
--   "tracks": { "<mã loại>": { "ppw": tiết/tuần, "ppt": tiết/chủ đề (0 = theo gói), "start": tuần bắt đầu } } }
-- Song song: mỗi loại chương trình xếp riêng từ tuần bắt đầu của loại đó, nhiều loại học cùng tuần; periods_per_week = tổng tiết/tuần các loại.
-- Bản cũ (layout rỗng) giữ cách nối tiếp như trước. Cần chạy sau 176.

alter table ppct_org_plans add column if not exists layout jsonb not null default '{}'::jsonb;
comment on column ppct_org_plans.layout is 'Cách xếp tuần: song song / nối tiếp, tiết/tuần, tiết/chủ đề, tuần bắt đầu của từng loại (178)';

-- Ghi thông tin + toàn bộ chủ đề (giao diện tự xếp tuần rồi gửi lên)
create or replace function public.ppct_org_write(p_plan uuid, p_meta jsonb, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_weeks int;
begin
  if p_meta is not null then
    update ppct_org_plans set
      name = coalesce(nullif(btrim(p_meta->>'name'), ''), name),
      weeks_hk1 = coalesce((p_meta->>'weeks_hk1')::int, weeks_hk1),
      weeks_hk2 = coalesce((p_meta->>'weeks_hk2')::int, weeks_hk2),
      periods_per_week = coalesce((p_meta->>'periods_per_week')::int, periods_per_week),
      rest_weeks = coalesce(p_meta->'rest_weeks', rest_weeks),
      note = coalesce(btrim(p_meta->>'note'), note),
      layout = coalesce(p_meta->'layout', layout)
    where id = p_plan;
  end if;
  if p_items is not null then
    select weeks_hk1 + weeks_hk2 into v_weeks from ppct_org_plans where id = p_plan;
    if exists (select 1 from jsonb_array_elements(p_items) x where (x->>'week_to')::int > v_weeks) then
      raise exception 'Có chủ đề vượt số tuần học (% tuần)', v_weeks using errcode = '23514';
    end if;
    delete from ppct_org_plan_items where plan_id = p_plan;
    insert into ppct_org_plan_items (plan_id, seq, track_code, slot, topic_id, periods, week_from, week_to)
    select p_plan, (x->>'seq')::int, x->>'track_code', (x->>'slot')::int, (x->>'topic_id')::uuid,
           (x->>'periods')::int, (x->>'week_from')::int, (x->>'week_to')::int
      from jsonb_array_elements(p_items) x;
  end if;
  update ppct_org_plans set updated_at = now(), updated_by = auth.uid() where id = p_plan;
end $$;
revoke all on function public.ppct_org_write(uuid, jsonb, jsonb) from public, anon, authenticated;

notify pgrst, 'reload schema';
