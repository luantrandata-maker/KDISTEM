# Việc để sau

Ghi lại các việc đã bàn nhưng chưa làm, để sau này làm tiếp.

## Phân hệ 1 · Gán gói cho trường và hợp đồng (ghi ngày 04/12/2026, sửa lại 09/12/2026)

**Hiện trạng (đúng theo code, migration 184, 189, 197)**
- Gói của trường **dùng theo thời hạn**, không gán lại mỗi năm: một bản gán `school_packages` có hiệu lực từ năm học `school_year` tới hết năm học `to_year` (hợp đồng 1 hoặc nhiều năm). "Gói còn hiệu lực năm X" = X nằm trong `[school_year, to_year]`, chưa ngừng. Không sinh bản gán riêng cho từng năm, không cần chép gói sang năm sau.
- Gia hạn (`school_package_renew`) kéo dài `to_year` trên chính bản gán; đổi gói thì bản cũ dừng ở năm hiện tại, bản mới bắt đầu từ năm học sau. Số hợp đồng / phụ lục hiện nhập tay, lưu ở nhật ký thay đổi gói.
- Nội dung gói chốt lúc gán (`school_packages.content_id`, 197).
- Phân phối (`ppct_org_plans`) vẫn **theo từng năm học**: sang năm mới trường tạo phân phối mới.
- Gán gói **chưa nối với hợp đồng** (mục "Gói dịch vụ & hợp đồng" ở Vận hành KDI là phần riêng), nên thời hạn vẫn nhập tay trên bản gán.

**Đã thống nhất**
- Gói bán theo hợp đồng 1 năm hoặc nhiều năm.
- Nối gán gói với hợp đồng: **để sau**.

**Việc cần làm khi nối với hợp đồng**
- [ ] Mỗi bản gán gói trỏ tới hợp đồng (số hợp đồng, từ năm học, tới năm học).
- [ ] Thời hạn gán gói (`school_year` … `to_year`) lấy theo hợp đồng thay vì nhập tay.
- [ ] Hợp đồng hết hạn / chưa gia hạn → báo ở Tổng quan KDI ("Sắp hết hạn") và khoá tạo phân phối năm sau cho tới khi gia hạn.
- [ ] Nâng cấp gói giữa năm (`school_package_upgrade`) ghi kèm phụ lục hợp đồng.
- [ ] Báo cáo doanh thu theo gói / trường (Nghiệm thu & doanh thu) đọc từ cùng dữ liệu.
- [ ] Gia hạn: đổi ô nhập tay "Số hợp đồng / phụ lục" thành **chọn hợp đồng**, tự nối các số đã nhập tay với hợp đồng tương ứng.

**Phân phối sang năm mới**
- [x] "Chép từ năm trước" (09/12/2026): ở màn tạo phân phối khối, nút **Chép từ năm …** chép thứ tự chủ đề và cách xếp của khối năm trước (bản đã ban hành, chưa có thì bản đang soạn), tuần xếp lại theo lịch năm nay, chủ đề theo phiên bản đang dùng. Thẻ **Cần xếp lại** liệt kê chủ đề ngừng dùng / không còn trong gói (đã bỏ), chủ đề mới (thêm vào cuối) và chủ đề có phiên bản mới. Bấm **Tạo phân phối** mới lưu thành bản nháp. Gói không cần chép vì đã dùng theo thời hạn.
- Danh sách khối giữ nguyên "Chưa tạo", không thêm link chép (chốt 09/12/2026).

## Phân hệ 2 · Đợt đào tạo (ghi ngày 12/12/2026)

**Đã làm**
- [x] Dữ liệu đợt đào tạo, ghi nhận danh sách / số lượng, kết quả nhập tay, danh mục năng lực (migration 210).

**Việc tiếp theo (mỗi phần một PR, tóm tắt trước, chốt rồi làm)**
- [x] Tab **Giáo viên tham gia** của đợt (211, 12/12/2026): cây trường + bảng giáo viên, đổi Danh sách ↔ Số lượng từng trường, trường ghi số lượng nhập số GV rồi gửi duyệt như danh sách; KDI thêm giáo viên (chọn hoặc tải Excel khớp họ tên) thì danh sách thành Chờ duyệt (bỏ ô Duyệt luôn).
- [x] Tab **Kết quả** nhập tay / Excel (212, 12/12/2026): đổi Tự tính ⇄ Nhập tay ở đầu thẻ; trường danh sách nhập giờ từng mô-đun, điểm, Đạt (gợi ý theo ngưỡng của gói); trường số lượng nhập theo mô-đun + số chứng nhận; tải Excel có xem trước và báo lỗi, ghi một lần; chốt = Kết thúc kế hoạch; chứng nhận cấp theo mẫu.
- [x] (12/12, PR4) Gói đào tạo theo thẻ (tab Gói đào tạo của Chương trình đào tạo, KDI), mô-đun (mã năng lực, yêu cầu tối thiểu, bộ kit PH3, bài PH1), Danh mục năng lực ở ⋮. Chưa có: ảnh nền riêng cho gói đào tạo (dùng màu xoay vòng).
- [x] (12/12, PR5) Báo cáo đào tạo theo `Dash.tsx`, gộp danh sách và số lượng (213). Chưa có: gom theo Phường / xã; trường ghi số lượng tính Đạt = số chứng nhận; giờ bồi dưỡng = giờ của đợt × số GV (chưa theo giờ thực tế từng mô-đun).
- [x] (15/12, G4 mục 4) Trường và Sở xem gói đào tạo chỉ xem, thay màn chương trình cũ; phép thử quyền đọc `G4.4`.
- [x] (15/12, G4 mục 1–3, 222) Gói đào tạo của trường: đi kèm gói STEM (chọn ở form gói STEM) + gán riêng, giữ bản / chuyển lên, tab Trường áp dụng, nhãn "Gói của trường", Sở đếm trường đang dùng gói.
- [ ] Thời hạn gán riêng gói đào tạo nhập tay như gói STEM; khi nối hợp đồng thì lấy theo hợp đồng.
- [x] (15/12, 222) Trường chưa có gói đào tạo chỉ xem tên mô-đun và bài; nội dung bài, tệp của bài khoá ở CSDL. Trường, Sở không còn chỗ tự soạn chương trình đào tạo, chỉ dùng gói KDI.
- [x] (16/12, 224) Sau chạy thử PH1 → PH2: học liệu chủ đề chưa ban hành khoá ở CSDL với trường / Sở, học sinh không đọc học liệu giáo viên, "Đã dạy" chỉ lớp được phân công, thông báo khi trường gửi / bị trả lại danh sách đào tạo, thông báo lỗi SQL của đào tạo dùng chữ "ban hành".
- [x] (16/12, 227) Nối đào tạo với giảng dạy: trạng thái đạt chuẩn của giáo viên đang dạy ở Phân phối, Tổng quan, Đáp ứng chương trình; ô "Dạy được loại chương trình" ở form gói.
- [x] (19/12, 239) Chốt bắt buộc ghi theo **danh sách**: đợt / trường không chuyển sang số lượng nữa (trigger + `training_plan_org_update`); bản đang ghi số lượng giữ nguyên, chỉ còn nút đổi về danh sách.
- [x] (18/12) Bỏ tab Đáp ứng chương trình giáo dục (`edu_program_readiness`, 124: chương trình giáo dục kiểu cũ, còn tính đạt qua mức năng lực) ở KDI, trường, Sở; chỉ giữ tab theo loại chương trình (`program_readiness`, 227). Hàm SQL cũ để lại, không còn màn nào gọi.
- [x] (18/12) Bỏ màn Dự tính GV cho một trường (`Staffing.tsx`, 137, chương trình giáo dục kiểu cũ).
- [x] (19/12, 241) Đề xuất mua gói chọn được Gói STEM | Gói đào tạo (danh mục `training_package_catalog`, số lượng = số giáo viên); KDI xử lý đơn chung như gói STEM. (22/12, 252) KDI bấm **Đã giao (gán gói đào tạo cho trường)** ở đơn gói đào tạo: chọn từ năm học, thời hạn, số GV theo hợp đồng (mặc định số lượng của đơn), số hợp đồng, ngày kích hoạt → gói tự gán cho trường (`platform_deliver_training_order`); trường đã có gói thì giữ thời hạn dài hơn, cộng thêm số GV.
- [x] (18/12) Menu KDI phân hệ 2 theo khuôn PH1, chỉ một nút ⋮ (Danh mục năng lực ở tab Mô-đun): một nhóm, 5 mục — **Chương trình đào tạo** (Mô-đun · Gói đào tạo · Trường áp dụng; ⋮ Danh mục năng lực ở tab Mô-đun) · **Học liệu đào tạo** (Bài học · Đề kiểm tra · Ngân hàng câu hỏi) · **Tổ chức đào tạo** (Đợt đào tạo, nút "Giảng viên" · Lịch đào tạo · Giáo viên tham gia · Đánh giá và kết quả, nút "Chứng nhận", "Mẫu chứng nhận") · **Báo cáo đào tạo** (Tổng hợp · Đáp ứng chương trình · Kết quả bài kiểm tra) · **Đánh giá năng lực nhà giáo** (giữ nguyên). Màn phụ mở bằng nút chữ (`side` / `WithSide` trong App.tsx). Bỏ khỏi giao diện KDI: Đề luyện cho GV, khuôn học liệu 27/10, Giám sát (trùng Tổng hợp + Giáo viên tham gia; còn ở cổng trường, Sở), Dự tính GV. Trang cũ thành tab qua `PLATFORM_TAB`. Cổng giáo viên "Đào tạo của tôi" đã có (13/12).
- [x] (19/12, 238) Tổng hợp báo cáo đào tạo xem theo Tỉnh · Đơn vị quản lý (Sở / Phòng trực tiếp của trường) · Xã / phường, có lọc và mức hài lòng.
- [x] (18/12) Menu đào tạo của trường (5 mục) và Sở (4 mục) theo khung KDI: Kết quả & chứng chỉ thành tab Đánh giá và kết quả (22/12: Chứng nhận thành tab riêng cuối hàng, KDI có nút Mẫu chứng nhận ở tab đó), Giám sát + Đáp ứng chương trình thành tab của Báo cáo đào tạo, bỏ Lớp học ảo; Học liệu đào tạo của trường chỉ còn Bài học (chỉ xem, bài của gói trường đang dùng). Link cũ: `ORG_TAB` trong App.tsx.
- [x] (18/12) Trường có tab Giáo viên tham gia (Tổ chức đào tạo): mỗi dòng giáo viên × đợt, kết quả, chứng nhận; đợt được giao đọc qua `training_monitor_teachers` (ghi danh nằm ở đơn vị mở đợt). Chọn GV vẫn ở Đợt đào tạo › Được giao.
- [x] (21/12, 242) **Chỉ KDI mở đợt đào tạo**, trường chọn giáo viên là ghi danh: xoá hết đợt cũ (dữ liệu thử, kèm ghi danh, kết quả, chứng nhận); chỉ đơn vị KDI tạo / sửa đợt (`training_can_open`, policy `training_plans_manage`); trường bỏ tab "Kế hoạch của trường"; Sở bỏ mục Tổ chức đào tạo, link cũ về Báo cáo › Giám sát (`DEPT_TAB`). "Gửi danh sách duyệt" đổi thành **Chốt danh sách**: máy chủ đổi 'submitted' thành 'approved' (trigger `training_plan_orgs_final`), không còn Chờ duyệt / nút Duyệt; KDI vẫn Trả lại được. Còn lại theo thứ tự: Kế hoạch đào tạo (bảng số lớp tối đa / GV, cần · đạt · thiếu) → Đợt đánh giá gọn lại → Khung năng lực một màn → Chứng chỉ ngoài → đổi chữ (Nội dung, bồi dưỡng) → Dự giờ.
- [x] (21/12) **Khung năng lực nhà giáo một màn**: (22/12 chuyển sang Chương trình đào tạo) Khung năng lực có 2 tab con Năng lực · Tiêu chí; Danh mục năng lực (tiêu chí A1.1…) chuyển từ Chương trình đào tạo › Mô-đun ⋮ về đây (link cũ qua `PLATFORM_TAB`). Bảng năng lực có cột Tiêu chí, trang năng lực liệt kê các tiêu chí đã ghép.
- [x] (21/12, 243) **Số lớp tối đa một giáo viên dạy** theo loại chương trình × cấp học (`training_class_load`): KDI đặt mặc định, trường sửa cho trường mình, không có thì 6 (`pages/training/ClassLoad.tsx`, nút "Số lớp tối đa / GV" ở Đáp ứng chương trình, thay ô nhập lưu theo máy). Bảng có thêm cột Cần GV, Thiếu. Còn thiếu cho tới khi có Chứng chỉ ngoài: giáo viên đã học STEM nơi khác vẫn tính Chưa đào tạo.
- [x] (21/12) **Khung năng lực nhà giáo một màn**: Đánh giá năng lực nhà giáo › Khung năng lực có 2 tab con Năng lực · Tiêu chí; Danh mục năng lực (tiêu chí A1.1…) chuyển từ Chương trình đào tạo › Mô-đun ⋮ về đây (link cũ qua `PLATFORM_TAB`). Bảng năng lực có cột Tiêu chí, trang năng lực liệt kê các tiêu chí đã ghép.
- [x] (21/12, 246) **Số lớp tối đa một giáo viên dạy** theo loại chương trình × cấp học (`training_class_load`): KDI đặt mặc định, trường sửa cho trường mình, không có thì 6 (`pages/training/ClassLoad.tsx`, nút "Số lớp tối đa / GV" ở Đáp ứng chương trình, thay ô nhập lưu theo máy). Bảng có thêm cột Cần GV, Thiếu. Còn thiếu cho tới khi có Chứng chỉ ngoài: giáo viên đã học STEM nơi khác vẫn tính Chưa đào tạo.
- [x] (21/12, 244) **Đợt đánh giá gọn lại, chỉ để tham khảo**: xoá kết quả cũ (dữ liệu thử); mỗi bản gắn một đợt (`teacher_assessments.round_id`, vẫn một bản / giáo viên / năm học); đợt đóng, chưa mở, quá hạn thì khoá (trigger `guard_teacher_assessment`); giáo viên tự đánh giá, trường **Xác nhận** (giữ mức là xác nhận, sửa là điều chỉnh), mỗi lần lưu ghi `teacher_assessment_log` (bảng Lịch sử thay đổi ở trang nhà giáo). Đợt của KDI đọc được ở mọi trường.
- [x] (19/12) Cổng giáo viên PH2 theo giao diện chuẩn: Đào tạo của tôi 5 tab (Đợt của tôi · Khoá học [nút Luyện tập, Bài giảng của trường] · Lịch học · Đăng ký · Chứng chỉ), bảng tự viết sang DataTable, ô số StatCards; Hồ sơ năng lực 3 tab (Tự đánh giá · Đánh giá của nhà trường · Minh chứng), bỏ khỏi LEGACY_PAGES. Trang cũ về tab: `TEACHER_TAB`.
- [x] (20/12) Tổng quan đào tạo cùng khuôn Tổng quan PH1 (lọc Năm học · Cấp · Tỉnh · Trường · Gói; phân bố gói / tỉnh › xã / phường / cấp × gói; tiến độ triển khai 5 bước; kết quả theo đợt; học liệu; việc cần làm; trường cần hỗ trợ). Báo cáo › Tổng hợp: một hàng lọc, số tổng, một bảng Xem theo Trường / Đợt / Gói / Tỉnh / Đơn vị quản lý / Xã / phường / Cấp + dòng Tổng, Xuất Excel; năm học mặc định như Tổng quan.
- [x] (18/12) Tổng quan đào tạo (mục đầu nhóm PH2 ở KDI, Sở, trường; `training/Overview.tsx`): ô số, đợt đang triển khai, giáo viên đạt chuẩn, việc cần làm.
- [x] (18/12, 238) Báo cáo › Tổng hợp: xem theo Xã / phường (`organizations.ward`), lọc Xã / phường, mức hài lòng (phiếu đánh giá sau khoá 114) ở ô số, theo đợt, theo trường, Excel.
- [x] (19/12, 240) Năng lực › Tiêu chí: `training_competency_codes.comp_key` (một năng lực / tiêu chí, không ghi mức); Danh mục năng lực có cây 5 năng lực + Chưa ghép, nhập Excel có cột Năng lực; mô-đun có cột Năng lực; gói đào tạo gợi ý năng lực đích từ tiêu chí của mô-đun (người soạn vẫn chọn).
- [x] (19/12) Báo cáo đào tạo › Theo năng lực (KDI, Sở, trường): gói, mức cần đạt, đợt, lượt GV, Đạt, tiêu chí, mô-đun theo từng năng lực.
- [x] (21/12) Gói đào tạo của trường trong Tổng quan đào tạo và Báo cáo › Tổng hợp (`training/schoolPacks.ts`, từ `school_training_list`): ô Trường có gói, GV theo hợp đồng (đã tham gia · còn), Gói sắp hết hạn; thẻ "Gói đào tạo của trường"; việc Gia hạn / Sắp đủ GV / Chưa có gói / Duyệt đề xuất / Phiên bản mới; Báo cáo lọc Trạng thái gói, cột gói ở xem theo Trường / Gói (trường có gói chưa có đợt vẫn hiện). Không dùng chữ "suất", "mua" trên các màn này. "Đã tham gia" chỉ đếm đợt ghi theo danh sách (239).
- [x] (22/12) Ghép tiêu chí "Chưa ghép": Chương trình đào tạo › Khung năng lực › Tiêu chí, tick nhiều dòng → chọn năng lực → Ghép. Còn việc dữ liệu: KDI ghép nốt các mã trên hệ thống thật.
- Đã chốt 18/12: Đánh giá năng lực nhà giáo giữ như hiện tại; không xuất dữ liệu đào tạo theo QĐ 2768/QĐ-BGDĐT (từ điển dữ liệu ngành).

**Để bản 30/09/2027**
- Gắn gói đào tạo với gói STEM / hợp đồng (bán trọn gói); học trực tuyến trên hệ thống; đánh giá đầu vào; nộp video thực hành; chứng nhận theo mẫu có duyệt; hồ sơ năng lực đầy đủ.

## Phễu khách hàng (để làm ở màn Khách hàng, chốt 04/12)

- Không đặt ở Tổng quan phân hệ 1. Khi làm màn Khách hàng: Trường trong hệ thống → Trường mục tiêu → Đàm phán → Đang dùng gói, lọc theo tỉnh / cấp.
- Trường mục tiêu = có trạng thái khách hàng (của trường, không có thì theo Sở), trừ Tạm dừng / Đã kết thúc; tổng tính trên số trường đã nhập.
- Đã có sẵn (186): gán gói thì trường tự thành "Đang dùng".

## Bài giảng (ghi ngày 05/12/2026, sau PR gắn bài giảng theo chủ đề)

- [x] Trang xem bài, đầu trang trình soạn, form tạo bài (vòng 2).
- [ ] Trình soạn kho học liệu của KDI (`LibraryManage`): soát theo quy tắc giao diện.
- [x] Bài cũ "Chưa gắn chủ đề": đã xoá (10/12/2026). Bài chép từ bài gốc đã có chủ đề được giữ, gắn theo bài gốc.

## Vật tư (ghi ngày 05/12/2026)

- [ ] Phân hệ 3: **Dự trù vật tư** theo chủ đề sắp dạy (số lớp, sĩ số, nhóm) so với tồn kho → số thiếu, thành tiền; định mức lấy từ Học liệu › Vật tư.
- [ ] Phân hệ 3: chuyển **danh mục vật tư có mã, đơn giá** (`material_catalog`) sang; nối vật tư của chủ đề với danh mục.
- [ ] 18/12/2026: màn Học liệu chỉ KDI còn tab **Theo loại học liệu** (6 tab con, có Vật tư · Định mức). Trường, Sở, giáo viên chỉ xem vật tư trong từng chủ đề; **tổng hợp vật tư cần chuẩn bị** của trường làm ở Dự trù vật tư (phân hệ 3, theo lịch dạy).
- [ ] Màn định mức cũ (`materialNorms.tsx`, bảng `material_norms*`) đã bỏ khỏi menu phân hệ 1; xoá hẳn khi phân hệ 3 xong.

## "Đã dạy" và điểm danh (chốt 09/12/2026, xác nhận 10/12/2026)

10/12: vẫn giữ hướng nối điểm danh, nhưng **chưa làm**; hiện tại chỉ cần nút "Đã dạy".

**Hiện trạng**
- Tiến độ dạy phân hệ 1 tính từ `ppct_org_taught` (183): giáo viên / BGH bấm "Ghi nhận đã dạy" ở *Lịch dạy STEM của tôi*.
- *Buổi dạy & điểm danh* (phân hệ 4, `teaching_sessions`) chỉ nối với PPCT kiểu cũ (`curriculum_lessons`, 057, đã ẩn), **chưa nối** với phân phối theo trường (`ppct_org_plans`). Điểm danh không cập nhật tiến độ phân hệ 1.

**Đã chốt**
- [ ] Điểm danh tiết STEM ở phân hệ 4 tự ghi "Đã dạy" cho chủ đề theo phân phối đã ban hành của lớp. Chỉ ghi cho lớp nằm trong **lớp áp dụng** của phiên bản đang dùng (`ppct_org_classes`, 215; ghi 14/12/2026).
- [ ] Giữ nút "Đã dạy" để bấm tay, dùng khi trường chưa có thời khoá biểu / chưa điểm danh. Hai nguồn ghi vào cùng một chỗ, không đếm trùng.

## Trợ lý AI của giáo viên (ghi 11/12/2026)

11/12: menu giáo viên bỏ nhóm "Soạn giảng"; Bài giảng nằm sau Học liệu, Trợ lý AI dưới Tổng quan (nhóm Giảng dạy).

- [ ] Soạn kế hoạch bài dạy bằng AI cho chọn **chủ đề đã ban hành** để AI soạn theo học liệu KDI (hiện giáo viên tự gõ chủ đề, không dựa vào học liệu).
- [ ] Soát màn Trợ lý AI (`pages/ai.tsx`) theo quy tắc giao diện chuẩn: bỏ dòng chú thích, tab theo khung chuẩn, bộ lọc / ô chọn nhiều giá trị.

## Phân hệ 1 sau đợt rà soát full mạch (ghi 16/12/2026)

- [x] (16/12, 225) Học sinh chỉ đọc Phiếu học tập, Bài giảng của chủ đề lớp mình.
- [x] (16/12, 228) Màn học sinh hiện Phiếu học tập, Bài giảng của chủ đề đang học, mở từ tuần bắt đầu.
- [x] (17/12, 231) Giáo viên giao phiếu học tập của chủ đề cho lớp; học sinh chụp ảnh / PDF nộp ngay ở chủ đề; chấm, trả lại để làm lại.
- [ ] Phiếu học tập điền trực tiếp trên màn hình (hiện chụp ảnh / PDF); trả lời bằng cách vẽ, ghi lên ảnh bài nộp khi chấm.
- Xen slide riêng của giáo viên vào học liệu KDI (hình P1-1, P1-2 ngày 16/12): **không làm** (chốt 17/12). Giáo viên cần điều chỉnh thì lấy bài đó về soạn thêm: Bài giảng › Kho chung › bấm bài KDI, chép thành bài của mình rồi sửa.
- [ ] Khi giáo viên cần: lấy về soạn thêm cả bài giảng KDI dạng tệp PowerPoint / PDF, link (hiện chỉ chép được bài giảng tương tác).
- [x] (17/12, 232) Bài giảng tương tác KDI gắn chủ đề (`library_items`, 191) hiện ở màn Chủ đề của học sinh.
- [x] (22/12, 247) Phân phối: lưu nháp được khi còn chủ đề vượt số tuần học; chặn khi Gửi duyệt / Ban hành (trigger `ppct_org_weeks_guard`).
- [x] (17/12, 234) Giáo viên giao Bài kiểm tra của chủ đề cho lớp: đề có sẵn làm trên máy, máy chấm; đề dạng tệp nộp ảnh / PDF.
- [x] Ngân hàng câu hỏi có câu tự luận để đề làm trên máy có phần tự luận giáo viên chấm (25/12: 272 E-learning, bài kiểm tra chủ đề; 273–274 bài kiểm tra, đề cuối khoá đào tạo, chấm ở Đánh giá và kết quả › Điểm bài kiểm tra).
- [x] (16/12) Điện thoại (390px): mọi mục menu của 6 vai trò không còn tràn ngang cả trang; Lịch học của học sinh xem theo ngày.
- [ ] Gói của trường, Tổng quan trường: màn 1024 còn tràn ngang.
- [ ] Gói JS tải đầu khoảng 2 MB (630 kB nén), tách nhỏ để mở nhanh hơn.

## Điện thoại (ghi ngày 16/12/2026, sau menu ngăn trượt)

- [ ] Các màn còn tràn ngang ở 390px (có từ trước): trường: Chương trình giáo dục, Tài khoản, Tổng quan chương trình, Kế hoạch GD toàn trường; giáo viên: Bài tập, Đặt phòng STEM; (19/12 đã đo lại ở 390px, không tràn: Báo cáo đào tạo, Tổng quan đào tạo, Tổ chức đào tạo của trường, Đào tạo của tôi); học sinh: Giáo dục STEM; KDI: một số màn Vận hành.
- [ ] Lịch học của học sinh trên điện thoại: cột ngày quá hẹp, nên có dạng xem theo ngày.

## Tài khoản: đặt lại mật khẩu (ghi ngày 17/12/2026)

**Hiện trạng**
- Tài khoản **mã** (không email): chỉ người có quyền quản lý tài khoản của trường (quản trị trường, hoặc vai trò được chỉnh sửa Tài khoản) bấm **Đặt lại mật khẩu** ở *Tài khoản*, bấm vào tên người đó (`Accounts.tsx` → hàm máy chủ `school-accounts`, `account_reset_target`). Mật khẩu mới hiện một lần, lần đăng nhập sau phải đổi.
- Tài khoản **email**: người dùng tự làm bằng "Quên mật khẩu?" ở màn đăng nhập. Trường không đặt lại được, `account_reset_target` chặn để trường không chiếm được tài khoản gắn với email riêng.

**Việc cần làm (đã đề nghị, chưa chốt)**
- [x] (24/12, 271) Nút **Gửi thư đặt lại mật khẩu** ở dòng tài khoản email: thư gửi tới email của người đó (`resetPasswordForEmail`), trường không thấy mật khẩu. Giữ nguyên chặn ở `account_reset_target`.
- [x] (24/12, 271, cổng Giáo viên › Lớp giảng dạy) **Giáo viên chủ nhiệm** đặt lại mật khẩu tài khoản mã của học sinh **lớp mình** (`classes.homeroom_teacher_id`): thêm điều kiện ở `account_reset_target` (chỉ `student`, chỉ lớp mình), vẫn ghi nhật ký, thêm phép thử quyền, thêm chỗ bấm ở cổng Giáo viên.
- [ ] Người dùng mất luôn hộp thư: chưa có cách xử lý trên giao diện, KDI phải làm trong trang quản trị Supabase.

**Trước khi nhiều trường dùng thật**
- [ ] Kiểm tra đã cài máy chủ thư riêng (SMTP) ở Supabase chưa: máy chủ thư mặc định chỉ gửi vài thư mỗi giờ (README, *Cấu hình Supabase cho đăng nhập và lời mời*).

- **Dự giờ** (251, 22/12): tab Dự giờ ở Đánh giá năng lực nhà giáo (trường, KDI, khung chia đôi `training/Observations.tsx`): giáo viên, ngày dự, lớp, chủ đề / bài dạy, gói đào tạo đã học, người dự, kết quả Đạt / Chưa đạt (trống = đã lên lịch / chưa ghi), mức theo tiêu chí năng lực (tuỳ chọn), nhận xét, phiếu dự giờ (kho `cert-files`). Trường (người làm đào tạo) và KDI ghi. Tạm chốt: kết quả **chỉ để tham khảo**, chưa tính vào Đạt chuẩn; giáo viên chưa có màn xem riêng.
- **Chứng chỉ ngoài** (245, 21/12): giáo viên đã học STEM ở đơn vị khác thêm chứng chỉ (tab Chứng chỉ ngoài ở Đào tạo của tôi / Kế hoạch đào tạo của trường / Tổ chức đào tạo của KDI). Trường xác nhận, chọn loại chương trình + cấp học được dạy; hạn trống = không thời hạn. KDI xác nhận thêm nếu bật ở Quy trình phê duyệt › Chứng chỉ ngoài (mặc định tắt). Đã chấp nhận, còn hạn thì `teacher_training_state` tính Đạt chuẩn. (22/12, 250) Tải tệp minh chứng (ảnh / PDF, tối đa 5 tệp, kho riêng `cert-files`), vẫn nhận link. Chỗ đặt (22/12): tab **Chứng nhận** của Đánh giá năng lực nhà giáo (tên chốt 22/12) (trường, KDI) và Đào tạo của tôi (giáo viên, tab Chứng nhận), một bảng gộp chứng nhận KDI cấp (chỉ xem) + chứng chỉ ngoài, cột Nguồn; Tổ chức đào tạo bỏ tab Chứng chỉ ngoài.
- **Đổi chữ PH2** (21/12): cấp 3 của gói đào tạo (Gói › Mô-đun › …) ghi **Nội dung**, không ghi "Bài học" (bảng, cột, tab Học liệu đào tạo › Nội dung). Chữ cho giáo viên dùng **đào tạo** thay cho "học" (22/12, không dùng "bồi dưỡng" ở mọi màn PH2: Giờ đào tạo, Kế hoạch đào tạo trong đánh giá năng lực, cần đào tạo): tab Đào tạo của tôi › Khoá đào tạo, Lịch đào tạo; Đang đào tạo, Tiếp tục / Bắt đầu. Mã trong code (`lessons`, `units`) giữ nguyên.

- [x] (22/12) **Khung năng lực nhà giáo chuyển sang Chương trình đào tạo** (KDI): tab Mô-đun · Gói đào tạo · Trường áp dụng · Khung năng lực (Năng lực · Tiêu chí); Đánh giá năng lực nhà giáo còn Hồ sơ năng lực · Đợt đánh giá · Khoảng thiếu hụt. Link cũ (Danh mục năng lực, Khung năng lực nhà giáo) qua `PLATFORM_TAB`. Tên 4 mức không còn khối mở sẵn trên bảng: nút **Tên các mức** mở khung nhỏ (`LevelNames`, Huỷ · Lưu, Esc đóng).

## Đính kèm của câu hỏi (264, 24/12)
- Mỗi câu trong ngân hàng có tối đa 3 đính kèm (tệp ≤ 20 MB ở kho riêng tư `question-files`, hoặc link). Chỉ cho đề bài, chưa cho từng lựa chọn.
- Chưa làm: đính kèm cho lựa chọn; đính kèm trong câu hỏi của bài giảng tương tác / hoạt động; thống kê lượt mở đính kèm.

## Hoạt động mới đợt 1 (266, 24/12)
- Đã có: Trả lời số / ngắn (`short`), Kéo thả lên hình (`labelimg`), Chọn vùng trên hình (`hotspot`); chấm ở `activity_grade`, hình ở kho `activity-images` (người đã đăng nhập xem được).
- Đợt 2 (268, 24/12) đã có: Lật thẻ tìm cặp (`memory`), Ô chữ (`crossword`, trình soạn tự xếp `layoutCrossword`), Tìm từ (`wordsearch`, `layoutWordSearch`), Đoán chữ (`hangman`); chữ không dấu, viết hoa (`act_word`). Lật thẻ và Đoán chữ gửi sẵn cặp / từ khoá (đã mã hoá nhẹ) xuống máy học sinh để phản hồi ngay, CSDL vẫn chấm lại.
- Đợt 3 (269, 24/12): Ai là triệu phú (`millionaire`: 5–15 câu 4 lựa chọn, mốc an toàn, 50:50, Đổi câu hỏi bằng câu dự phòng; chọn câu từ ngân hàng).
- Bình chọn / bảng ý tưởng (270, 24/12): hoạt động `poll` (không chấm), 5 kiểu câu; Dạy trên lớp mở từ chính hoạt động (nút Dạy trên lớp, `class_sessions.activity_id`) hoặc khối Hoạt động trong bài giảng; câu trả lời ở `session_poll_answers` (`poll_submit`, `poll_results`, `poll_like`), khoá / ẩn theo trang ở `class_sessions.poll_state`. Chưa có: tổng hợp kết quả bình chọn khi giao làm ở Tự học (chỉ ghi nhận đã làm). Học sinh vào Dạy trên lớp bằng mã mà chưa đăng nhập thì chưa xem được hình kho riêng tư.
