-- 219 (chốt 15/12): bài học e-learning loại Tệp / Học liệu có ô "Cho học sinh tải về".
-- Tắt thì giao diện chỉ cho xem tệp trong app (PDF, ảnh, video), không có nút Tải về. Chỉ làm khó việc sao chép, không chặn tuyệt đối.
alter table course_lessons add column if not exists allow_download boolean not null default true;
