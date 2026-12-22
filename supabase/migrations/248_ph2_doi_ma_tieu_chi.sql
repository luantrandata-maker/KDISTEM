-- 248 (22/12/2026): Phân hệ 2 · Đổi mã tiêu chí năng lực (A1.1) cả khi mô-đun đã dùng (chốt 22/12).
--  • Mô-đun lưu tiêu chí theo mã (training_program_units.competency_codes, 210): đổi mã thì thay luôn ở mọi mô-đun
--    (kho mô-đun, chương trình, gói đào tạo, cả bản đã ban hành), trong cùng một giao dịch.
--  • Mã mới đã có tiêu chí khác dùng thì báo trùng. Chỉ KDI đổi được (như quyền sửa danh mục).
--  • Ô Nhóm (grp) bỏ khỏi giao diện; cột giữ lại trong bảng, không dùng nữa.
create or replace function public.training_competency_code_rename(p_old text, p_new text) returns int
language plpgsql security definer set search_path = public as $$
declare v_new text := upper(btrim(coalesce(p_new, ''))); n int;
begin
  if not public.is_platform_admin() then raise exception 'Chỉ KDI đổi được mã tiêu chí' using errcode = '42501'; end if;
  if v_new !~ '^[A-Z][0-9]+(\.[0-9]+)*$' or length(v_new) > 20 then
    raise exception 'Mã dạng chữ in hoa rồi số, ví dụ A1.1' using errcode = '22023';
  end if;
  if v_new = p_old then return 0; end if;
  if not exists (select 1 from training_competency_codes where code = p_old) then
    raise exception 'Không tìm thấy tiêu chí %', p_old using errcode = '22023';
  end if;
  if exists (select 1 from training_competency_codes where code = v_new) then
    raise exception 'Mã % đã có tiêu chí khác dùng', v_new using errcode = '23505';
  end if;
  update training_competency_codes set code = v_new, updated_at = now() where code = p_old;
  -- Đi qua khoá của chương trình đã ban hành / bản sao từ kho (training_units_guard, 220) như đồng bộ từ kho
  perform set_config('app.mod_sync', 'on', true);
  update training_program_units set competency_codes = array_replace(competency_codes, p_old, v_new)
   where p_old = any(competency_codes);
  get diagnostics n = row_count;
  perform set_config('app.mod_sync', '', true);
  return n;
end $$;
revoke all on function public.training_competency_code_rename(text, text) from public, anon;
grant execute on function public.training_competency_code_rename(text, text) to authenticated;
