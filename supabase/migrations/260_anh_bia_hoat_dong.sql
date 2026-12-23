-- 260 (chốt 23/12): ảnh bìa tải lên cho hoạt động (không bắt buộc) và bài giảng.
-- Ảnh lưu ở kho công khai "slide-images" (146, cùng quy tắc ghi theo đơn vị), cột chỉ giữ đường dẫn.
-- Bài giảng giáo viên dùng cột lesson_plans.cover_url có sẵn; bài KDI giữ đường dẫn trong content.lesson.cover_url (chép theo khi trường "dùng").
alter table public.activities add column if not exists cover_url text
  check (cover_url is null or (length(cover_url) <= 1000 and cover_url ~* '^https?://'));
comment on column public.activities.cover_url is 'Ảnh bìa tải lên (không bắt buộc); trống thì thẻ hiện biểu tượng của loại hoạt động';
