# Việc để sau

Ghi lại các việc đã bàn nhưng chưa làm, để sau này làm tiếp.

## Phân hệ 1 · Gán gói cho trường và hợp đồng (ghi ngày 04/12/2026)

**Hiện trạng**
- Gán gói (`school_packages`) theo từng năm học, không chép sang năm sau. Sang năm mới trường không có gói, KDI gán lại từ đầu.
- Phân phối (`ppct_org_plans`) cũng theo năm học, năm mới trường tạo lại.
- Gán gói **chưa nối với hợp đồng** (mục "Gói dịch vụ & hợp đồng" ở Vận hành KDI là phần riêng), nên hệ thống không biết gói còn hạn hay hết hạn.

**Đã thống nhất**
- Gói bán theo hợp đồng 1 năm hoặc nhiều năm.
- Nối gán gói với hợp đồng: **để sau**.

**Việc cần làm khi nối với hợp đồng**
- [ ] Mỗi bản gán gói trỏ tới hợp đồng (số hợp đồng, từ năm học, tới năm học).
- [ ] Thời hạn gán gói lấy theo hợp đồng thay vì nhập tay trên bản gán.
- [ ] Hợp đồng hết hạn / chưa gia hạn → báo ở Tổng quan KDI ("Sắp hết hạn") và khoá tạo phân phối năm sau cho tới khi gia hạn.
- [ ] Nâng cấp gói giữa năm (`school_package_upgrade`) ghi kèm phụ lục hợp đồng.
- [ ] Báo cáo doanh thu theo gói / trường (Nghiệm thu & doanh thu) đọc từ cùng dữ liệu.
- [ ] Gia hạn gói: hiện nhập tay "Số hợp đồng / phụ lục" + ghi chú (lưu ở nhật ký thay đổi gói). Khi có phần hợp đồng: đổi thành **chọn hợp đồng**, tự nối các số đã nhập tay với hợp đồng tương ứng, thời hạn lấy theo hợp đồng.

**Liên quan (đang bàn, chưa chốt)**
- Gia hạn sang năm học mới: trong thời hạn hợp đồng thì tự chép gói, khối, phần áp dụng sang năm sau; hết hạn thì KDI xác nhận gia hạn (chọn nhiều trường).
- "Tạo từ phân phối năm trước" cho trường.

## Phương án B cho thời hạn gói (ghi ngày 04/12/2026, chưa làm)

Đã chọn **phương án A**: thêm lớp "Đăng ký gói" (trường, gói, khối, ngày gán, ngày kích hoạt, thời hạn tới năm học X); hệ thống sinh bản gán theo từng năm trong thời hạn.

Phương án B (để xem lại khi làm phần hợp đồng):
- Không thêm lớp đăng ký; thêm cột "tới năm học X" (và ngày kích hoạt) thẳng vào bản gán theo năm `school_packages`.
- Sang năm mới, chép bản gán năm trước sang năm sau nếu năm sau còn trong thời hạn.
- Ưu: ít thay đổi, làm nhanh. Nhược: thời hạn lặp ở nhiều dòng (mỗi năm một dòng) dễ lệch; nối với hợp đồng khó hơn vì không có một bản ghi đại diện cho cả kỳ hợp đồng.
- Khi làm phần hợp đồng: so lại A và B — nếu hợp đồng đã có bảng riêng giữ thời hạn thì có thể chỉ cần B + khoá ngoại tới hợp đồng.

## Phễu khách hàng (để làm ở màn Khách hàng, chốt 04/12)

- Không đặt ở Tổng quan phân hệ 1. Khi làm màn Khách hàng: Trường trong hệ thống → Trường mục tiêu → Đàm phán → Đang dùng gói, lọc theo tỉnh / cấp.
- Trường mục tiêu = có trạng thái khách hàng (của trường, không có thì theo Sở), trừ Tạm dừng / Đã kết thúc; tổng tính trên số trường đã nhập.
- Đã có sẵn (186): gán gói thì trường tự thành "Đang dùng".

## Bài giảng (ghi ngày 05/12/2026, sau PR gắn bài giảng theo chủ đề)

- [x] Trang xem bài, đầu trang trình soạn, form tạo bài (vòng 2).
- [ ] Trình soạn kho học liệu của KDI (`LibraryManage`): soát theo quy tắc giao diện.
- [ ] Bài cũ "Chưa gắn chủ đề": KDI gắn tay (lọc cột Chủ đề = Chưa gắn chủ đề).

## Vật tư (ghi ngày 05/12/2026)

- [ ] Phân hệ 3: **Dự trù vật tư** theo chủ đề sắp dạy (số lớp, sĩ số, nhóm) so với tồn kho → số thiếu, thành tiền; định mức lấy từ Học liệu › Vật tư.
- [ ] Phân hệ 3: chuyển **danh mục vật tư có mã, đơn giá** (`material_catalog`) sang; nối vật tư của chủ đề với danh mục.
- [ ] Màn định mức cũ (`materialNorms.tsx`, bảng `material_norms*`) đã bỏ khỏi menu phân hệ 1; xoá hẳn khi phân hệ 3 xong.
