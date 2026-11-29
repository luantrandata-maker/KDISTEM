-- 172: Trường điều chỉnh bản phân phối (v242, v250) và giáo viên ghi nhận đã dạy (v251).
-- • Ban giám hiệu / tổ STEM (quyền sửa PPCT của trường) chỉ được:
--     - đánh dấu tuần nghỉ của trường (ppct_school_rest): các chủ đề từ tuần đó lùi lại;
--     - dời một chủ đề sang tuần khác, chỉ trong khoảng giữa chủ đề trước và sau (ppct_school_moves);
--     - "Khôi phục theo chuẩn": bỏ hết tuần nghỉ và dời tuần của trường.
--   Không thêm, bớt hay đổi thứ tự chủ đề. Lịch của trường tính từ bản chuẩn đang dùng + các điều chỉnh này.
-- • Giáo viên xem lịch tuần và bấm "Đã dạy" theo lớp (ppct_taught). Ghi nhận gắn với chủ đề, không gắn với tuần,
--   nên khi trường dời tuần hay lên phiên bản mới vẫn giữ.
-- Cần chạy sau 171.

create table if not exists ppct_school_rest (
  school_plan_id uuid not null references ppct_school_plans(id) on delete cascade,
  week int not null check (week between 1 and 60),
  label text not null default 'Nghỉ' check (char_length(label) <= 80),
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (school_plan_id, week)
);
comment on table ppct_school_rest is 'Tuần nghỉ riêng của trường trong bản phân phối (172)';

create table if not exists ppct_school_moves (
  school_plan_id uuid not null references ppct_school_plans(id) on delete cascade,
  slot int not null,
  topic_id uuid not null references program_topics(id) on delete cascade,
  week_from int not null check (week_from between 1 and 60),
  created_by uuid references profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (school_plan_id, slot, topic_id)
);
comment on table ppct_school_moves is 'Chủ đề trường dời sang tuần khác, trong khoảng giữa chủ đề trước và sau (172)';

create table if not exists ppct_taught (
  school_plan_id uuid not null references ppct_school_plans(id) on delete cascade,
  class_id uuid not null references classes(id) on delete cascade,
  slot int not null,
  topic_id uuid not null references program_topics(id) on delete cascade,
  periods int not null default 0 check (periods between 0 and 200),
  taught_by uuid references profiles(id) on delete set null default auth.uid(),
  taught_at timestamptz not null default now(),
  primary key (school_plan_id, class_id, slot, topic_id)
);
create index if not exists ppct_taught_class on ppct_taught (class_id);
comment on table ppct_taught is 'Giáo viên ghi nhận đã dạy chủ đề cho lớp (172)';

-- Ai sửa được bản của trường: KDI hoặc người có quyền sửa PPCT của trường
create or replace function public.ppct_school_can_edit(p_school_plan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or exists (select 1 from ppct_school_plans s
    where s.id = p_school_plan and public.curriculum_can_write(s.org_id, 'edit'))
$$;
-- Ai ghi nhận được: nhân sự của trường (giáo viên, BGH) hoặc KDI
create or replace function public.ppct_school_can_mark(p_school_plan uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_platform_admin() or exists (select 1 from ppct_school_plans s
    where s.id = p_school_plan and public.is_staff() and s.org_id in (select public.my_org_tree()))
$$;
revoke all on function public.ppct_school_can_edit(uuid), public.ppct_school_can_mark(uuid) from public, anon;
grant execute on function public.ppct_school_can_edit(uuid), public.ppct_school_can_mark(uuid) to authenticated;

alter table ppct_school_rest enable row level security;
alter table ppct_school_moves enable row level security;
alter table ppct_taught enable row level security;
do $$ declare t text; begin
  foreach t in array array['ppct_school_rest', 'ppct_school_moves', 'ppct_taught'] loop
    execute format('drop policy if exists %1$s_read on %1$s', t);
    execute format('create policy %1$s_read on %1$s for select to authenticated using (exists (select 1 from ppct_school_plans s where s.id = school_plan_id))', t);
  end loop;
end $$;
drop policy if exists ppct_school_rest_write on ppct_school_rest;
create policy ppct_school_rest_write on ppct_school_rest for all to authenticated
  using (public.ppct_school_can_edit(school_plan_id)) with check (public.ppct_school_can_edit(school_plan_id));
drop policy if exists ppct_school_moves_write on ppct_school_moves;
create policy ppct_school_moves_write on ppct_school_moves for all to authenticated
  using (public.ppct_school_can_edit(school_plan_id)) with check (public.ppct_school_can_edit(school_plan_id));
drop policy if exists ppct_taught_write on ppct_taught;
create policy ppct_taught_write on ppct_taught for all to authenticated
  using (public.ppct_school_can_mark(school_plan_id)) with check (public.ppct_school_can_mark(school_plan_id));
grant select, insert, update, delete on ppct_school_rest, ppct_school_moves, ppct_taught to authenticated;

-- Lưu điều chỉnh của trường một lần (giao diện kiểm tra khoảng tuần trước khi gửi)
create or replace function public.ppct_school_save(p_school_plan uuid, p_rest jsonb, p_moves jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ppct_school_can_edit(p_school_plan) then
    raise exception 'Bạn không sửa được bản phân phối của trường này' using errcode = '42501';
  end if;
  delete from ppct_school_rest where school_plan_id = p_school_plan;
  insert into ppct_school_rest (school_plan_id, week, label)
  select p_school_plan, (x->>'week')::int, left(coalesce(nullif(btrim(x->>'label'), ''), 'Nghỉ'), 80) from jsonb_array_elements(coalesce(p_rest, '[]')) x;
  delete from ppct_school_moves where school_plan_id = p_school_plan;
  insert into ppct_school_moves (school_plan_id, slot, topic_id, week_from)
  select p_school_plan, (x->>'slot')::int, (x->>'topic_id')::uuid, (x->>'week_from')::int from jsonb_array_elements(coalesce(p_moves, '[]')) x;
  update ppct_school_plans set updated_at = now() where id = p_school_plan;
end $$;
revoke all on function public.ppct_school_save(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.ppct_school_save(uuid, jsonb, jsonb) to authenticated;

-- Lên phiên bản mới thì dời tuần của bản cũ không còn khớp: bỏ dời tuần, giữ tuần nghỉ và tiết đã dạy
create or replace function public.ppct_school_plan_version() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.plan_id is distinct from old.plan_id then
    delete from ppct_school_moves where school_plan_id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists ppct_school_plans_version on ppct_school_plans;
create trigger ppct_school_plans_version after update on ppct_school_plans for each row execute function public.ppct_school_plan_version();

-- Trường cũng đọc được bản chuẩn mình đang dùng (ppct_plans đã cho mọi người đọc) và gọi áp dụng bản chờ đã tới hạn
grant execute on function public.ppct_school_apply_due(uuid) to authenticated;

notify pgrst, 'reload schema';
