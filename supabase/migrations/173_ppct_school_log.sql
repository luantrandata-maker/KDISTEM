-- 173: Lịch sử thay đổi bản phân phối của trường (v255): ai sửa, lúc nào, sửa gì.
-- Ghi khi trường / KDI lưu điều chỉnh (tuần nghỉ, dời tuần, khôi phục theo chuẩn) và khi trường lên phiên bản mới.
-- Cần chạy sau 172.

create table if not exists ppct_school_log (
  id bigint generated always as identity primary key,
  school_plan_id uuid not null references ppct_school_plans(id) on delete cascade,
  actor uuid references profiles(id) on delete set null default auth.uid(),
  actor_name text not null default '',
  by_kdi boolean not null default false,
  action text not null,
  created_at timestamptz not null default now()
);
create index if not exists ppct_school_log_plan on ppct_school_log (school_plan_id, created_at desc);
comment on table ppct_school_log is 'Lịch sử thay đổi bản phân phối của trường (173)';
alter table ppct_school_log enable row level security;
drop policy if exists ppct_school_log_read on ppct_school_log;
create policy ppct_school_log_read on ppct_school_log for select to authenticated
  using (exists (select 1 from ppct_school_plans s where s.id = school_plan_id));
grant select on ppct_school_log to authenticated;

create or replace function public.ppct_school_log_add(p_school_plan uuid, p_action text) returns void
language sql security definer set search_path = public as $$
  insert into ppct_school_log (school_plan_id, actor, actor_name, by_kdi, action)
  values (p_school_plan, auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''), public.is_platform_admin(), left(p_action, 500))
$$;
revoke all on function public.ppct_school_log_add(uuid, text) from public, anon, authenticated;

-- Lưu điều chỉnh (thay bản của 172): ghi lịch sử những gì đổi
create or replace function public.ppct_school_save(p_school_plan uuid, p_rest jsonb, p_moves jsonb)
returns void
language plpgsql security definer set search_path = public as $$
declare r record; v_old_rest int[]; v_old_moves jsonb; n int := 0;
begin
  if not public.ppct_school_can_edit(p_school_plan) then
    raise exception 'Bạn không sửa được bản phân phối của trường này' using errcode = '42501';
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

-- Trường lên phiên bản mới: ghi lịch sử
create or replace function public.ppct_school_plan_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_id is distinct from old.plan_id then
    delete from ppct_school_moves where school_plan_id = new.id;
    insert into ppct_school_log (school_plan_id, actor, actor_name, by_kdi, action)
    values (new.id, auth.uid(), coalesce((select full_name from profiles where id = auth.uid()), ''), public.is_platform_admin(),
            format('Lên phiên bản v%s của bản chuẩn (giữ tuần nghỉ và tiết đã dạy).', (select version from ppct_plans where id = new.plan_id)));
  end if;
  return null;
end $$;

notify pgrst, 'reload schema';
