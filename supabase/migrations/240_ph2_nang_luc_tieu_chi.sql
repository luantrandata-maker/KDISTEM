-- 240 (19/12/2026): gộp hai danh mục năng lực thành Năng lực › Tiêu chí (chốt 19/12).
--  • training_competency_codes.comp_key: tiêu chí (mã A1.1 của mô-đun, 210) thuộc MỘT năng lực của khung nhà giáo (competencies, 042/088).
--    Trống = chưa ghép. Không ghi mức 1–4 ở tiêu chí: mức cần đạt vẫn đặt ở gói đào tạo (training_programs.competency_levels).
--  • Khung đánh giá (competencies) không đổi nên kết quả tự đánh giá / nhà trường đánh giá cũ giữ nguyên.
--  • Quyền sửa như cũ (chính sách của training_competency_codes: KDI); mọi người đăng nhập đọc được.
alter table training_competency_codes add column if not exists comp_key text references competencies(key) on update cascade on delete set null;
create index if not exists training_competency_codes_comp on training_competency_codes(comp_key);

create or replace function public.training_code_comp_check() returns trigger language plpgsql as $$
begin
  if new.comp_key is not null and not exists (select 1 from competencies c where c.key = new.comp_key and c.audience = 'teacher') then
    raise exception 'Tiêu chí chỉ ghép được vào năng lực của khung nhà giáo' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists training_code_comp_check on training_competency_codes;
create trigger training_code_comp_check before insert or update of comp_key on training_competency_codes
  for each row execute function public.training_code_comp_check();
notify pgrst, 'reload schema';
