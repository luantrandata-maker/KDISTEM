-- 180: Lịch năm học của trường mở từ Phân phối chương trình (nút "Lịch năm học").
-- KDI (quản trị nền tảng) soạn phân phối cho trường nên cần đọc / sửa lịch năm học và ngày nghỉ của trường đó.
-- Trường vẫn sửa lịch của mình như trước (chính sách 030, 095 giữ nguyên).

drop policy if exists academic_years_platform_any on academic_years;
create policy academic_years_platform_any on academic_years for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

drop policy if exists school_holidays_platform_any on school_holidays;
create policy school_holidays_platform_any on school_holidays for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

-- Bỏ ngày nghỉ chuẩn chung cho một trường: chỉ ngày nghỉ của lịch chuẩn chung
drop policy if exists holiday_skips_platform_any on holiday_skips;
create policy holiday_skips_platform_any on holiday_skips for all to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin() and exists (select 1 from school_holidays h where h.id = holiday_id and public.is_platform_org(h.org_id)));
