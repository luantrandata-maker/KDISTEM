-- 267 (chốt 24/12): ngân hàng câu hỏi "bên nào hiển thị bên đó": người dùng không chọn / lọc Đối tượng nữa.
-- Câu tạo ở E-learning thuộc Học sinh, câu tạo ở Học liệu đào tạo thuộc Nhà giáo (giao diện ghi theo bên đang mở).
-- Câu "Cả hai" do 265 gán mà chưa dùng ở đề nào → Học sinh (ngân hàng vốn của E-learning). Câu đang dùng ở cả hai bên giữ "Cả hai" để đề không hỏng.
update public.question_bank q set audience = 'student'
 where q.audience = 'both'
   and not exists (select 1 from public.qbank_used_in(array[q.id]) u where u.student > 0 and u.teacher > 0);
