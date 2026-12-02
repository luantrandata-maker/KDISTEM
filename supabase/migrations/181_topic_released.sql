-- 181: Trạng thái chủ đề 3 mức: Đang xây dựng · Đã ban hành · Ngừng dùng.
-- active = false là Ngừng dùng (như cũ, bỏ khỏi gói). Với chủ đề đang dùng, released cho biết KDI đã ban hành nội dung chưa
-- (ban hành được cả khi chưa đủ 6 phần nội dung). Mặc định false = Đang xây dựng, gồm cả chủ đề chưa có nội dung.
alter table program_topics add column if not exists released boolean not null default false;
comment on column program_topics.released is 'Nội dung chủ đề đã ban hành (true) hay đang xây dựng (false); chỉ có nghĩa khi active = true';

notify pgrst, 'reload schema';
