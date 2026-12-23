-- 261 (chốt 23/12, soát luồng L1–L2): ghi danh giáo viên vào đợt đào tạo phải kiểm gói của trường và số suất.
-- L1: đợt do trường / Sở lập: giáo viên của trường không có gói đang dùng (chưa gán, chưa tới ngày kích hoạt, hết hạn, ngừng) thì CSDL chặn
--     ghi danh và đăng ký. Đợt của KDI giữ như 222: vẫn ghi danh được, giao diện hỏi xác nhận.
-- L2: số suất chỉ cảnh báo: hàm training_enroll_check cho giao diện hỏi lại ở mọi chỗ ghi danh.

-- Các gói KDI (họ phiên bản) có trong đợt
create or replace function public.training_plan_families(p_plan uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct p.family_id from training_plan_items i join training_programs p on p.id = i.program_id
   where i.plan_id = p_plan and p.is_package and p.org_id = public.platform_org_id() and p.family_id is not null
$$;
revoke all on function public.training_plan_families(uuid) from public, anon, authenticated;

-- Trường có đủ mọi gói KDI của đợt đang dùng được hôm nay. Đơn vị không phải trường, đợt không có gói KDI: luôn đúng.
create or replace function public.training_org_has_plan_pkg(p_plan uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from organizations o where o.id = p_org and o.type = 'school')
      or not exists (select 1 from public.training_plan_families(p_plan) f
                      where not exists (select 1 from school_training_live() l where l.org_id = p_org and l.family_id = f))
$$;
revoke all on function public.training_org_has_plan_pkg(uuid, uuid) from public, anon, authenticated;

-- Chặn ghi danh / đăng ký vào đợt của trường, Sở khi trường của giáo viên không có gói
create or replace function public.training_enroll_pkg_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_title text;
begin
  if tg_op = 'UPDATE' and new.plan_id = old.plan_id and new.org_id is not distinct from old.org_id then return new; end if;
  select org_id into v_owner from training_plans where id = new.plan_id;
  if v_owner is null or v_owner = public.platform_org_id() then return new; end if;   -- đợt của KDI: chỉ cảnh báo ở giao diện
  if public.training_org_has_plan_pkg(new.plan_id, new.org_id) then return new; end if;
  select string_agg(distinct p.title, ', ') into v_title from training_plan_items i join training_programs p on p.id = i.program_id
   where i.plan_id = new.plan_id and p.is_package and p.org_id = public.platform_org_id()
     and not exists (select 1 from school_training_live() l where l.org_id = new.org_id and l.family_id = p.family_id);
  raise exception 'Trường chưa có gói đào tạo "%" hoặc gói chưa kích hoạt / đã hết hạn: liên hệ KDI', coalesce(v_title, '')
    using errcode = '22023';
end $$;
revoke all on function public.training_enroll_pkg_guard() from public, anon, authenticated;

drop trigger if exists training_enrollments_pkg on public.training_enrollments;
create trigger training_enrollments_pkg before insert or update of plan_id, org_id on public.training_enrollments
  for each row execute function public.training_enroll_pkg_guard();
drop trigger if exists training_registrations_pkg on public.training_registrations;
create trigger training_registrations_pkg before insert or update of plan_id, org_id on public.training_registrations
  for each row execute function public.training_enroll_pkg_guard();

-- Kiểm trước khi ghi danh (giao diện hỏi lại): mỗi trường của các giáo viên sắp thêm (chưa có trong đợt) một dòng khi
-- thiếu gói (no_pkg; blocked = đợt của trường / Sở nên CSDL sẽ chặn) hoặc vượt số suất (đã dùng + sắp thêm > số suất).
create or replace function public.training_enroll_check(p_plan uuid, p_teachers uuid[])
returns table (org_id uuid, org_name text, no_pkg boolean, blocked boolean, used int, adding int, seats int)
language sql stable security definer set search_path = public as $$
  with k as (select coalesce(org_id = public.platform_org_id(), true) as kdi from training_plans where id = p_plan),
  t as (select t.org_id, count(*)::int as n from teachers t
         where t.id = any(coalesce(p_teachers, '{}'))
           and not exists (select 1 from training_enrollments e where e.plan_id = p_plan and e.teacher_id = t.id)
           and (public.is_platform_admin() or t.org_id in (select public.my_org_tree()) or t.profile_id = auth.uid())
         group by t.org_id),
  s as (select t.org_id, t.n, not public.training_org_has_plan_pkg(p_plan, t.org_id) as no_pkg, ov.used, ov.seats from t
          left join lateral (select x.used, x.seats from (select public.school_training_used(sp.org_id, sp.family_id) as used, sp.seats
                                 from school_training_packages sp
                                where sp.org_id = t.org_id and sp.seats is not null and sp.stop_reason is null
                                  and sp.family_id in (select public.training_plan_families(p_plan))) x
                              where x.used + t.n > x.seats order by x.used + t.n - x.seats desc limit 1) ov on true)
  select s.org_id, o.name, s.no_pkg, s.no_pkg and not k.kdi, s.used, s.n, s.seats
    from s cross join k join organizations o on o.id = s.org_id
   where s.no_pkg or s.seats is not null
   order by o.name
$$;
revoke all on function public.training_enroll_check(uuid, uuid[]) from public, anon;
grant execute on function public.training_enroll_check(uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
