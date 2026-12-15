-- 217. E-learning kiểu Coursera, đợt 1 (chốt 15/12/2026)
--  • courses.sequential: giáo viên bật "Học theo thứ tự" cho từng khoá. Bật thì chủ đề sau chỉ mở khi học sinh đã học xong
--    mọi bài (kể cả đạt đề luyện) của các chủ đề trước. Tắt = học tự do (mặc định, như cũ).
--  • practice_exams.pass_pct: điểm cần đạt (% số câu đúng) của đề. 0 = không đặt: nộp bài là xong.
--    Bài đề luyện trong khoá học tính là đã học khi có lượt nộp đạt điểm cần đạt (học sinh không tự đánh dấu).
--  • Số lần làm vẫn dùng practice_exams.max_attempts (0 = không giới hạn), giáo viên đặt cho từng đề.
--  • Khoá theo thứ tự chỉ chặn trên giao diện học của học sinh (nội dung bài không phải dữ liệu bí mật).

alter table courses add column if not exists sequential boolean not null default false;
alter table practice_exams add column if not exists pass_pct int not null default 0;
alter table practice_exams drop constraint if exists practice_exams_pass_pct_check;
alter table practice_exams add constraint practice_exams_pass_pct_check check (pass_pct between 0 and 100);

comment on column courses.sequential is 'Học theo thứ tự: chủ đề sau mở khi xong chủ đề trước (217)';
comment on column practice_exams.pass_pct is 'Điểm cần đạt, % số câu đúng; 0 = không đặt (217)';
