-- 205: Hình nền thẻ gói STEM và thẻ loại chương trình (chốt 10/12/2026).
-- • Hình nền = màu (gói đã có cột color từ 169; loại chương trình thêm cột color) + ảnh tải lên (bg_url, tuỳ chọn).
-- • Có ảnh thì đầu thẻ dùng ảnh; không có thì dùng màu kèm hoa văn mạch điện.
-- • Ảnh lưu ở kho ảnh công khai "slide-images" (146), dưới thư mục đơn vị KDI; chỉ lưu đường dẫn https.

alter table program_packages add column if not exists bg_url text;
alter table program_packages drop constraint if exists program_packages_bg_url_chk;
alter table program_packages add constraint program_packages_bg_url_chk check (bg_url is null or (bg_url ~ '^https://' and length(bg_url) <= 1000));
comment on column program_packages.bg_url is '205: ảnh nền đầu thẻ gói (đường dẫn công khai); null = dùng màu + hoa văn';

alter table stem_tracks add column if not exists color text;
alter table stem_tracks drop constraint if exists stem_tracks_color_chk;
alter table stem_tracks add constraint stem_tracks_color_chk check (color is null or color ~ '^#[0-9a-fA-F]{6}$');
comment on column stem_tracks.color is '205: màu loại chương trình (đầu thẻ, chấm màu); null = màu mặc định theo mã';

alter table stem_tracks add column if not exists bg_url text;
alter table stem_tracks drop constraint if exists stem_tracks_bg_url_chk;
alter table stem_tracks add constraint stem_tracks_bg_url_chk check (bg_url is null or (bg_url ~ '^https://' and length(bg_url) <= 1000));
comment on column stem_tracks.bg_url is '205: ảnh nền đầu thẻ loại chương trình (đường dẫn công khai); null = dùng màu + hoa văn';
