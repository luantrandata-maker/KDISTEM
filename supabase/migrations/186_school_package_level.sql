-- 186: Gán gói (chốt 04/12)
--   • Gán gói thì trường tự thành khách hàng "Đang dùng" (nếu trạng thái khách hàng đang trống / Tiềm năng / Đàm phán).
--     Chạy bù cho các trường đang có gói còn hiệu lực năm nay.
--   • Khối của bản gán phải thuộc cấp học của trường (theo edu_levels). Trường chưa ghi cấp, hoặc cấp chưa có trong edu_levels: không chặn.
--     Chỉ kiểm tra khi thêm mới hoặc đổi khối, nên bản gán cũ không bị ảnh hưởng.

create or replace function public.school_package_mark_customer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update organizations set customer_status = 'active'
   where id = new.org_id and (customer_status is null or customer_status in ('prospect', 'negotiating'));
  return new;
end $$;
revoke all on function public.school_package_mark_customer() from public, anon;
drop trigger if exists school_packages_mark_customer on school_packages;
create trigger school_packages_mark_customer after insert on school_packages
  for each row execute function public.school_package_mark_customer();

update organizations o set customer_status = 'active'
 where o.type = 'school' and (o.customer_status is null or o.customer_status in ('prospect', 'negotiating'))
   and exists (select 1 from school_packages sp where sp.org_id = o.id and sp.stop_reason is null
                 and public.school_year_of(current_date) between sp.school_year and sp.to_year);

create or replace function public.school_package_check_level() returns trigger
language plpgsql security definer set search_path = public as $$
declare l edu_levels;
begin
  if tg_op = 'UPDATE' and new.grades = old.grades then return new; end if;
  select e.* into l from organizations o join edu_levels e on e.code = o.level where o.id = new.org_id;
  if found and exists (select 1 from unnest(new.grades) g where g < l.grade_from or g > l.grade_to) then
    raise exception 'Khối ngoài cấp học của trường (% chỉ có K%–K%)', l.name, l.grade_from, l.grade_to using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.school_package_check_level() from public, anon;
drop trigger if exists school_packages_check_level on school_packages;
create trigger school_packages_check_level before insert or update of grades on school_packages
  for each row execute function public.school_package_check_level();
