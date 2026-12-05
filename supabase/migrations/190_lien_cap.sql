-- 190: Trường liên cấp (chốt 05/12)
--   • Danh mục cấp học thêm cờ combined (liên cấp: một dải khối gồm nhiều cấp) và 3 mục: TH–THCS (K1–9), THCS–THPT (K6–12), TH–THCS–THPT (K1–12).
--     Các danh sách khối / cây Cấp › Khối chỉ dùng cấp thường (combined = false); cấp liên cấp chỉ để ghi cấp của trường.
--   • organizations.level: bỏ ràng buộc cứng 4 giá trị, thay bằng kiểm tra theo danh mục cấp học (gồm liên cấp).
--   • Chặn khối ngoài cấp khi gán gói (186) tự đúng: đọc grade_from / grade_to theo mã cấp.
alter table edu_levels add column if not exists combined boolean not null default false;

insert into edu_levels (code, name, grade_from, grade_to, sort, combined, updated_by) values
  ('th_thcs', 'TH–THCS', 1, 9, 11, true, null),
  ('thcs_thpt', 'THCS–THPT', 6, 12, 12, true, null),
  ('th_thcs_thpt', 'TH–THCS–THPT', 1, 12, 13, true, null)
on conflict (code) do update set combined = true;

alter table organizations drop constraint if exists organizations_level_check;
create or replace function public.org_level_valid() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.level is not null and not exists (select 1 from edu_levels where code = new.level) then
    raise exception 'Cấp học % không có trong danh mục cấp học', new.level using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists organizations_level_valid on organizations;
create trigger organizations_level_valid before insert or update of level on organizations
  for each row execute function public.org_level_valid();

notify pgrst, 'reload schema';
