-- 249 (22/12/2026): Phân hệ 2 · Đánh giá năng lực nhà giáo theo tiêu chí, Đạt / Chưa đạt (bản 1, chốt 22/12).
--  • competency_settings: một dòng; pass_pct = năng lực Đạt khi đạt từ pass_pct % số tiêu chí của năng lực (mặc định 80). KDI sửa.
--  • teacher_assessments.criteria = { "A1.1": true | false, … }: kết quả từng tiêu chí (training_competency_codes).
--    Máy chủ tự tính levels của năng lực có tiêu chí: Đạt = mức 2, Chưa đạt = mức 1 (để các hàm cũ — khoảng thiếu hụt, mức hiệu lực,
--    minh chứng — dùng tiếp với mức yêu cầu 2). Năng lực chưa có tiêu chí nào thì chấm thẳng Đạt / Chưa đạt (2 / 1) như trước.
--  • Lịch sử thay đổi ghi cả criteria.
--  • teacher_criteria_trained(p_teacher): tiêu chí đạt qua đào tạo = tiêu chí của mô-đun giáo viên Đạt (kết quả theo mô-đun, 210)
--    hoặc của gói có chứng nhận còn hiệu lực.
--  • Quy trình 2 bước giữ nguyên: giáo viên tự đánh giá (self) → quản trị trường phê duyệt (manager).
create table if not exists competency_settings (
  id int primary key default 1 check (id = 1),
  pass_pct int not null default 80 check (pass_pct between 1 and 100),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null default auth.uid()
);
insert into competency_settings (id) values (1) on conflict (id) do nothing;
alter table competency_settings enable row level security;
drop policy if exists competency_settings_read on competency_settings;
create policy competency_settings_read on competency_settings for select to authenticated using (true);
drop policy if exists competency_settings_write on competency_settings;
create policy competency_settings_write on competency_settings for update to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());
grant select, update on competency_settings to authenticated;

alter table teacher_assessments add column if not exists criteria jsonb not null default '{}'::jsonb;
do $$ begin
  alter table teacher_assessments add constraint teacher_assessments_criteria_obj check (jsonb_typeof(criteria) = 'object');
exception when duplicate_object then null; end $$;
alter table teacher_assessment_log add column if not exists criteria jsonb not null default '{}'::jsonb;

-- Kiểm tra + tính mức năng lực từ tiêu chí (thay bản của 244, giữ nguyên phần khoá theo đợt)
create or replace function public.guard_teacher_assessment() returns trigger
language plpgsql set search_path = public as $$
declare r assessment_rounds; v_round uuid; v_pct int; c record; v_tot int; v_ans int; v_ok int;
begin
  if exists (select 1 from jsonb_each(new.criteria) x
              where x.key not in (select code from training_competency_codes) or jsonb_typeof(x.value) <> 'boolean') then
    raise exception 'Kết quả tiêu chí không hợp lệ' using errcode = '22023';
  end if;
  select pass_pct into v_pct from competency_settings where id = 1;
  v_pct := coalesce(v_pct, 80);
  for c in select k.key from competencies k where k.audience = 'teacher' loop
    select count(*), count(*) filter (where new.criteria ? t.code), count(*) filter (where (new.criteria ->> t.code)::boolean)
      into v_tot, v_ans, v_ok
      from training_competency_codes t where t.comp_key = c.key and t.active;
    if v_tot > 0 then
      if v_ans = 0 then new.levels := new.levels - c.key;
      else new.levels := new.levels || jsonb_build_object(c.key, case when v_ok * 100 >= v_pct * v_tot then 2 else 1 end);
      end if;
    end if;
  end loop;
  if exists (select 1 from jsonb_each(new.levels) l
              where l.key not in (select key from competencies where audience = 'teacher')
                 or jsonb_typeof(l.value) <> 'number' or (l.value)::text::int not between 1 and 4) then
    raise exception 'Mức đánh giá không hợp lệ' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and old.status = 'submitted' and new.kind = 'self' and not public.is_admin() then
    raise exception 'Bản tự đánh giá đã nộp — nhờ quản trị trường mở lại nếu cần sửa' using errcode = '42501';
  end if;
  v_round := coalesce(new.round_id, case when tg_op = 'UPDATE' then old.round_id end);
  if v_round is not null and not public.is_platform_admin() then
    select * into r from assessment_rounds where id = v_round;
    if r.id is null then raise exception 'Không tìm thấy đợt đánh giá' using errcode = '22023'; end if;
    if r.school_year <> new.school_year then raise exception 'Đợt đánh giá thuộc năm học khác' using errcode = '22023'; end if;
    if r.status <> 'open' then raise exception 'Đợt đánh giá đã đóng' using errcode = '22023'; end if;
    if current_date < r.opens_on then raise exception 'Đợt đánh giá chưa mở' using errcode = '22023'; end if;
    if current_date > r.due_on then raise exception 'Đợt đánh giá đã quá hạn' using errcode = '22023'; end if;
  end if;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status <> 'submitted') then new.submitted_at := now(); end if;
  if new.status = 'draft' then new.submitted_at := null; end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.log_teacher_assessment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.levels, new.criteria, new.status, new.comment) is not distinct from (old.levels, old.criteria, old.status, old.comment) then return null; end if;
  insert into teacher_assessment_log (assessment_id, teacher_id, kind, levels, criteria, status, comment)
  values (new.id, new.teacher_id, new.kind, new.levels, new.criteria, new.status, new.comment);
  return null;
end $$;
revoke all on function public.log_teacher_assessment() from public, anon, authenticated;

-- Tiêu chí đạt qua đào tạo của một giáo viên (mỗi tiêu chí một dòng, lần đạt gần nhất)
create or replace function public.teacher_criteria_trained(p_teacher uuid)
returns table (code text, source text, plan text, on_date date)
language sql stable security definer set search_path = public as $$
  select distinct on (x.code) x.code, x.source, x.plan, x.on_date from (
    -- Đạt mô-đun (kết quả theo mô-đun của đợt)
    select unnest(u.competency_codes) code, u.title source, p.name plan, r.updated_at::date on_date
      from training_unit_results r join training_program_units u on u.id = r.unit_id join training_plans p on p.id = r.plan_id
     where r.teacher_id = p_teacher and r.passed
    union all
    -- Đạt gói (chứng nhận còn hiệu lực): mọi mô-đun của gói
    select unnest(u.competency_codes), g.title, p.name, c.issued_on
      from certificates c join training_plan_items i on i.plan_id = c.plan_id join training_programs g on g.id = i.program_id
      join training_program_units u on u.program_id = g.id and u.kind = 'subject' join training_plans p on p.id = c.plan_id
     where c.teacher_id = p_teacher and c.status = 'issued' and c.revoked_at is null and (c.expires_on is null or c.expires_on >= current_date)
  ) x where public.can_view_teacher(p_teacher)
  order by x.code, x.on_date desc nulls last
$$;
revoke all on function public.teacher_criteria_trained(uuid) from public, anon;
grant execute on function public.teacher_criteria_trained(uuid) to authenticated;
-- Đáp ứng chương trình › Tiêu chí còn thiếu (thông tin năng lực, không phải Đạt chuẩn dạy):
-- tiêu chí đã đạt của nhiều giáo viên một lần = đạt qua đào tạo (như trên) hoặc nhà trường đã phê duyệt Đạt (phiếu gần nhất)
create or replace function public.teachers_criteria_met(p_teachers uuid[])
returns table (teacher_id uuid, code text)
language sql stable security definer set search_path = public as $$
  select distinct x.teacher_id, x.code from (
    select r.teacher_id, unnest(u.competency_codes) code
      from training_unit_results r join training_program_units u on u.id = r.unit_id
     where r.teacher_id = any(p_teachers) and r.passed
    union all
    select c.teacher_id, unnest(u.competency_codes)
      from certificates c join training_plan_items i on i.plan_id = c.plan_id
      join training_program_units u on u.program_id = i.program_id and u.kind = 'subject'
     where c.teacher_id = any(p_teachers) and c.status = 'issued' and c.revoked_at is null and (c.expires_on is null or c.expires_on >= current_date)
    union all
    select a.teacher_id, k.key
      from (select distinct on (a.teacher_id) a.teacher_id, a.criteria from teacher_assessments a
             where a.teacher_id = any(p_teachers) and a.kind = 'manager' and a.status = 'submitted'
             order by a.teacher_id, a.school_year desc) a
      cross join lateral jsonb_each(a.criteria) k where k.value = 'true'::jsonb
  ) x where x.code is not null and public.can_view_teacher(x.teacher_id)
$$;
revoke all on function public.teachers_criteria_met(uuid[]) from public, anon;
grant execute on function public.teachers_criteria_met(uuid[]) to authenticated;
-- Giám sát đào tạo › Hiệu quả: tỉ lệ năng lực Đạt trước / sau đợt (thay điểm trung bình mức, 088)
drop function if exists public.training_competency_effect();
create function public.training_competency_effect()
returns table (competency text, competency_name text, teachers int, before_n int, before_pass int, after_n int, after_pass int)
language sql stable security definer set search_path = public as $$
  with x as (
    select distinct r.teacher_id, k.comp, p.year_name
      from training_results r
      join training_plans p on p.id = r.plan_id
      join training_plan_items i on i.plan_id = p.id
      join training_programs g on g.id = i.program_id
      cross join lateral unnest(g.competencies) k(comp)
      join teachers t on t.id = r.teacher_id
     where r.result = 'pass' and p.year_name is not null
       and (public.is_platform_admin() or ((public.is_authority() or public.has_perm('training', 'view')) and t.org_id in (select public.my_org_tree())))),
  v as (select x.comp, x.teacher_id,
          (select (a.levels ->> x.comp)::int from teacher_assessments a where a.teacher_id = x.teacher_id and a.status = 'submitted'
              and a.school_year < x.year_name and a.levels ? x.comp order by a.school_year desc, (a.kind = 'manager') desc limit 1) b,
          (select (a.levels ->> x.comp)::int from teacher_assessments a where a.teacher_id = x.teacher_id and a.status = 'submitted'
              and a.school_year >= x.year_name and a.levels ? x.comp order by a.school_year desc, (a.kind = 'manager') desc limit 1) af
        from x)
  select c.key, c.name, count(distinct v.teacher_id)::int,
         count(v.b)::int, count(*) filter (where v.b >= 2)::int, count(v.af)::int, count(*) filter (where v.af >= 2)::int
    from competencies c join v on v.comp = c.key
   where c.audience = 'teacher'
   group by c.key, c.name, c.sort
   order by c.sort
$$;
revoke all on function public.training_competency_effect() from public, anon;
grant execute on function public.training_competency_effect() to authenticated;

notify pgrst, 'reload schema';
