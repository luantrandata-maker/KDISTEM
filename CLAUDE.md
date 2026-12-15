# KDISTEM: hướng dẫn cho Claude

Trả lời người dùng bằng tiếng Việt, ngắn gọn. Chữ trên giao diện viết tiếng Việt có dấu, chính tả **Xoá, Huỷ**.
Thay đổi lớn: gửi bản tóm tắt / hình xem trước, chờ người dùng nhắn "chốt" rồi mới làm. Chỉ merge PR khi người dùng nhắn "merge".

# Quy tắc giao diện

Áp dụng cho **mọi view mới** và mọi màn ở phân hệ 1 (Chương trình & học liệu). Rút từ các lần chỉnh phân hệ 1 (PR #477–#576).
Làm view mới phải theo đúng các quy tắc dưới đây ngay từ đầu, không đợi người dùng nhắc từng chỗ.

## 0. Giao diện chuẩn được bật thế nào
- `App.tsx` đặt `data-ui="std"` trên `<main>` khi trang thuộc phân hệ 1 hoặc **không** có trong `LEGACY_PAGES` (`src/lib/uiStd.ts`). Trang mới thêm vào menu tự có giao diện chuẩn.
- `LEGACY_PAGES` là các màn cũ ở phân hệ 2–5 và cổng khác, giữ giao diện cũ tới khi soát lại. Khi làm lại một màn cũ: xoá tên màn khỏi danh sách rồi soát theo quy tắc. Không thêm màn mới vào danh sách này.
- CSS chuẩn viết dưới `.main[data-ui="std"]` (trong `src/index.css`); JS kiểm tra `getAttribute('data-ui') === 'std'`. Không viết quy tắc mới theo `[data-ph="1"]`.
- Một quy tắc giao diện mới người dùng chốt cho một màn: sửa ở thành phần chung hoặc CSS `[data-ui="std"]` để mọi màn cùng đổi, rồi cập nhật file này.

## 1. Khung trang
- Mỗi trang dùng `PageFrame` / `FramedTabs`: đường dẫn nhỏ phía trên, một khung trắng chứa hàng tab + nội dung. Không tự vẽ tiêu đề trang, không thêm dòng mô tả / hướng dẫn dưới tiêu đề.
- Nhiều màn con trong một mục → tab (`FramedTabs`, hoặc `TabbedPages actsInRow` cho tab con). Tab con thẳng hàng tab cha. Hàng tab con (`subtabsrow`) cao cố định bằng hàng có nút, nên đổi tab có / không có nút bên phải thì nội dung không nhảy.
- Bảng / thẻ trong khung trang cách mép khung 12px, bảng có viền bo riêng (chốt 15/12, CSS chung `.pfbody>.ttpro>.ttfill`).
- Khoảng cách gọn: lề trang đều 6px (trên, trái, phải, dưới; chốt 11/12), khoảng giữa các khối 8px, thanh công cụ cao 32px. Không thêm `style={{ margin… }}` riêng lẻ, dùng class có sẵn.
- **Năm học / học kỳ chung** (chốt 10/12): nút `TermChip` trên thanh trên cùng, không ở menu trái. `yearMode(role, page)` (`lib/year.ts`) quyết định: màn theo cả năm học (Lớp học, Học sinh, Phân công) chỉ chọn năm; màn theo học kỳ (Thời khoá biểu, Lịch dạy, Lịch học) chọn năm · học kỳ; màn khác (phân hệ 1…) ẩn nút, dùng bộ lọc riêng. Màn mới dùng năm học / học kỳ chung thì thêm tên màn vào `yearMode`.
- **Vai trò đang xem** (chốt 11/12): thanh trên cùng hiện khung cạnh chữ cái tên (`UserMenu`, `TopBar.tsx`): dòng trên là vai trò của cổng đang mở (KDI ghi "Quản trị KDI"), dòng dưới tên · đơn vị. Tài khoản KDI mở cổng khác (Xem như) thì khung vàng "Xem như · <vai trò>" + tên đơn vị. Màn hẹp chỉ còn chữ cái.
- Không có dòng chú thích dưới bảng (`tablenote`), không có câu "Bấm một dòng để…". Giải thích nếu cần thì đặt vào nút ⓘ (`InfoTip`).

## 2. Nút
- **Nút thêm mới** "+ Thêm …" (nút xanh `primary ttadd`) luôn bọc trong `HeadAction`: tự nằm ở góc phải hàng tab (hoặc cuối hàng tab con). Không đặt nút thêm trong thanh công cụ bảng hay cuối trang.
- **Sửa / Xoá**: nút biểu tượng bút chì / thùng rác (`ActionBar` với `icon: 'pencil'`, `icon: 'trash'`), luôn nằm cuối bên phải, bút trước thùng rác. Không dùng chữ "Sửa" / "Xoá" đứng riêng, không nền đỏ đặc. Trong menu ⋮ thì giữ chữ.
- **Thanh nút đầu trang chi tiết**: dùng `ActionBar`, hiện hết ra ngoài (không gom vào ⋯ trừ khi rất nhiều nút). Nút chính bên trái, biểu tượng bên phải.
- **Chuyển trạng thái**: một nút bấm một lần cho bước tiếp theo (vd Đang xây dựng → **Ban hành**, Đang dùng → **Ngừng dùng**, Ngừng → **Dùng lại**), đặt ngay trước ✎, dùng `StatusSwitch` (`onOffSteps` cho hai trạng thái). Nút lên trạng thái tốt hơn màu xanh; ngừng / ẩn chữ đỏ, hỏi xác nhận. Không bắt người dùng mở form sửa chỉ để đổi trạng thái. Bảng không có trang chi tiết thì đặt trong menu ⋮ của dòng.
- **Đang sửa**: chỉ còn `Huỷ · Lưu` trên đầu trang (`HeadSave`), không có nút ở cuối form.
- **Phiên bản**: ghi gọn **v1, v2, v3** (chốt 11/12, không ghi chữ "Phiên bản" trước số, không hiện 1.1). Sửa nhỏ = "Cập nhật vn" (số không đổi, nằm trong Lịch sử sửa); đổi nội dung = "Tạo vn+1" / "Ban hành vn+1". Không có thay đổi thì khoá nút ban hành.
- **Một chữ "Ban hành"** (chốt 14/12): mọi thao tác đưa một bản vào dùng (chủ đề, phân phối, gói STEM, đề luyện / khoá học e-learning) ghi **Ban hành** / **Đã ban hành**, không dùng "Phát hành" hay "Công bố". Màn cũ ở phân hệ 2–5 (`LEGACY_PAGES`) đổi khi soát lại. Riêng Điều khoản sử dụng, Sự kiện vẫn "Công bố" (thông báo ra ngoài, không phải phiên bản).
- **Đề luyện / khoá học e-learning** (chốt 15/12, theo cách của chủ đề): mỗi bản là một dòng dữ liệu riêng nối bằng `replaces_id` (kết quả / tiến độ giữ ở từng bản), nhưng người dùng chỉ thấy một đề / khoá: danh sách một dòng (`latestOnly`, cột Phiên bản có nhãn "Đang soạn vn+1"). Đầu trang: `VerSwitch` (Nháp → Ban hành; Đang soạn thay đổi → Ban hành vn; Đã ban hành → Ngừng dùng ⇄ Dùng lại) + ✎ (bản đã ban hành: hỏi rồi mở bản đang soạn vn+1) + 🗑 (Xoá nháp / Huỷ thay đổi), ⋮ › Lịch sử phiên bản; dải `VerBanner` báo bản đang soạn / bản cũ. Không có "Cập nhật vn" (sửa nội dung luôn lên vn+1). Câu hỏi ngân hàng chưa có phiên bản. **Đối tượng** (216, chốt 15/12): khối của đề / khoá chỉ lấy khối của trường (`GradeChecks` / `GradeMulti` có `org`); ô Đối tượng chỉ hiện lớp, nhóm, học sinh của khối đã chọn; "Tất cả học sinh khối …" = học sinh có lớp thuộc các khối đó (`content_for_me_g`, `content_audience_g`), không ghi khối = cả trường.
- **E-learning phía học sinh kiểu Coursera** (chốt 15/12, 217; `elearning/CourseViewer.tsx`, `Student.tsx`): giữ bố cục học (trang khoá học có đầu trang màu chủ đạo + danh sách chủ đề mở ra được; trang học bài: cột bài bên trái, Bài trước / Bài tiếp theo; làm đề từng câu + bảng số câu), còn màu, chữ, nút, `Icon` theo quy tắc chung. Khoá **Học theo thứ tự** (`courses.sequential`, giáo viên bật ở form khoá học) thì **từng bài** mở khi xong mọi bài trước (218; nút Bài tiếp theo khoá kèm lý do; máy chủ kiểm tra bằng `course_lesson_unlocked` khi ghi tiến độ / mở đề qua khoá). **Không cho tua video** (`courses.no_seek`) + **Tốc độ phát tối đa** (`courses.max_rate`): chỉ chặn được video YouTube. Bài xong: video YouTube xem đủ 90% (tự), đề luyện đạt **Điểm cần đạt** (`practice_exams.pass_pct`, 0 = nộp là xong), bài khác bấm "Đánh dấu đã học". Tiến độ học sinh (giáo viên): hai tab Danh sách % · Chi tiết từng bài (`DataTable`). **Xem tệp trong app** (chốt 15/12, `components/FileViewer.tsx`): PDF (pdf.js, xem tới trang cuối = xong bài), ảnh, video mp4 mở ngay trong trang; Word / PowerPoint chưa xem được trong app. Ô **Cho học sinh tải về** ở từng bài (`course_lessons.allow_download`, 219, mặc định bật): tắt thì ẩn nút Tải về (chỉ chặn trên giao diện).
- **Trạng thái học liệu (chủ đề)**: Chưa xây dựng (tự tính, chưa có nội dung) · Đang xây dựng · Chờ duyệt (khi bật duyệt, chỉ KDI thấy) · Đã ban hành; hiện bằng `StatusPill`, tính bằng `topicStage`. Bật / tắt duyệt và **chức vụ** được duyệt ở Quy trình phê duyệt của KDI (`useTopicReview`, migration 198–199); chức vụ gán ở Người dùng & vai trò › KDI. Phân quyền duyệt theo chức vụ, không theo tên tài khoản. Thiết lập ít dùng không đặt nút ở màn làm việc hằng ngày.
- **Trạng thái gói STEM** (202): Đang tạo (`draft`, nhãn vàng, thẻ viền đứt nét; chỉ KDI thấy, không gán / nâng cấp / gia hạn đổi sang) → **Đưa vào dùng** → Đang dùng → Ngừng dùng ⇄ Dùng lại. Gói mới và gói sao chép mặc định Đang tạo; không quay về Đang tạo. Danh sách gói cho trường / Sở / gán gói luôn bỏ gói `draft`.
- **Học liệu theo trạng thái, không theo số phần** (chủ đề đã ban hành có thể chỉ có 2–4 phần): trường, Sở, giáo viên chỉ thấy `PubPill` (Đã ban hành / KDI đang soạn) và `PartChips` (các phần đang có), không hiện x/6, không có chữ "thiếu". Cảnh báo "Cần hỗ trợ" là chủ đề 4 tuần tới **chưa ban hành**. Chỉ KDI thấy x/6 (`PartsCell`), `StatusPill` và lọc **Học liệu** (chốt 11/12, không có nút "Còn thiếu"): Chưa đủ 6 phần · Đủ 6 phần · Chưa có từng phần; ở Bảng là lọc theo cột, ở Thẻ là ô lọc cạnh ô tìm. Thứ tự giá trị lọc cố định dùng `vfirst` của cột `DataTable`.
- **Thẻ gói STEM và thẻ loại chương trình** (kiểu công nghệ, chốt 10/12): đầu thẻ dùng `techBg` + `TechChip` (`components/TechCover.tsx`): có ảnh nền tải lên (`bg_url`, 205) thì dùng ảnh, không thì màu + hoa văn mạch. Form có ô **Hình nền** (`BgPicker`: chọn màu + tải ảnh, không chọn hoa văn), đặt ở đầu cột phải của form gói, cuối cột trái của form loại chương trình. Dấu tick một màu xanh, bóng thẻ xám nhạt (không bóng màu). Số trường ghi "x/tổng" + % (tổng = trường đang dùng gói STEM), không có thanh. KDI có hàng tab trạng thái gói (Tất cả · Đang dùng · Đang tạo · Ngừng dùng, kèm số; tab trống tự ẩn), mặc định Đang dùng, nhớ theo máy. Loại chương trình có Thẻ | Danh sách (`TrackCard`), mặc định Thẻ; đầu thẻ: cấp học ở trên, tên to, mã ngay dưới tên (chữ theo màu loại CT); thân thẻ ghi đủ "học phần", "chủ đề" (không viết tắt), KDI có dòng "Học liệu x/y chủ đề đã ban hành" (chỉ màu chữ; chưa đủ thì bấm mở Học liệu lọc sẵn, `askLibFilter`), số trường ở cuối hàng trạng thái.
- **So sánh gói** (chốt 11/12): KDI so sánh theo tab trạng thái gói đang chọn (Tất cả gồm cả gói Ngừng dùng / Đang tạo, tên ghi kèm trạng thái, vd "Gói 5 (Ngừng dùng)"); Sở, trường chỉ so sánh gói đang dùng (`cmpPkgs` trong `programPackages.tsx`).
- **Ảnh sản phẩm của chủ đề** (206): tối đa 6 ảnh (`program_topics.product_images`, kho riêng tư learning-files), ảnh đầu là đại diện; sửa ở form chủ đề (`ProductImagesEdit`, lưu ngay, không cần ban hành lại), xem ở Thông tin chung (`ProductGallery`, bấm xem lớn). Quyền xem như nội dung chủ đề (201).
- **Phiên bản gói STEM** (209, chốt 11/12): sửa cấu trúc gói (loại CT, khối, học phần, chủ đề) rồi Lưu là **thay đổi chưa ban hành** (nhãn vàng + dòng tóm tắt); bấm **Ban hành vn+1** (ghi chú tuỳ chọn) hoặc **Huỷ thay đổi**. Sửa tên, mô tả, hình nền… chỉ Lưu, không đổi phiên bản. Gói Đang tạo chưa có phiên bản, Đưa vào dùng tự thành v1. Trường gán / thêm khối / cập nhật nhận **bản đã ban hành mới nhất** (`package_items_pub`), giữ nội dung chốt (`school_packages.content_id`, `version_id`); ban hành mà các khối của trường không đổi thì trường tự lên bản mới. Trường áp dụng có cột Phiên bản, nhãn "Có vn ›" mở phần so sánh + **Chuyển lên vn**. ⋮ › **Lịch sử phiên bản**: các bản đã ban hành (số trường đang dùng) + các lần lưu. Đọc chủ đề của trường qua `orgTopics` / `school_package_topic_list`, không đọc thẳng gói.
- **Quy trình phê duyệt** (chốt 11/12): thẻ gọn 3 cột, nhóm theo phân hệ (`GROUPS` trong `approvals/Workflows.tsx`; nhóm không có thẻ tự ẩn). Đầu thẻ dùng `WfHead` (tên, nguồn thiết lập, nhãn Cần duyệt / Không duyệt, nút ✎ `WfEdit`), một dòng `WfFacts`; thẻ đang sửa trải cả hàng. Loại hồ sơ mới thì thêm vào đúng nhóm.
- Không lặp nút: một thao tác chỉ có một chỗ bấm trên màn.
- Menu ⋮ có nhiều nhóm mục: đặt `group` cho mục (`RowAction`), menu tự kẻ vạch + tiêu đề nhóm nhỏ; không lặp tiền tố kiểu "Danh mục › …" ở từng mục.
- Chính tả: **Xoá, Huỷ** (không viết Xóa, Hủy).

## 3. Bảng danh sách
- Mọi danh sách dùng `DataTable` (không tự viết `<table>`), có `fit` để bảng vừa một màn hình, cuộn bên trong, tiêu đề cột đứng yên, chỉ một thanh kéo.
- Mật độ: chữ 13px, dòng 30px, một dòng mỗi ô (dài thì cắt "…", rê chuột xem đủ), tiêu đề nền `#e9eef5` (trừ bảng `report`, xem mục 6); hàng tiêu đề có vạch dọc mảnh cao hết ô giữa các cột, dòng dữ liệu chỉ kẻ ngang.
- Cột rộng vừa nội dung, phần dư dồn cho cột tên. Bảng ít cột mà phần dư quá lớn (vd Phân phối theo trường) thì chia theo tỉ lệ bằng `w: 'N%'` ở từng cột của `DataTable`, không để một cột ăn hết chỗ trống. Có "Thu gọn cột", kéo mép đổi độ rộng, ẩn/hiện + kéo đổi thứ tự cột; cột tên `fixed`.
- **Dạng Thẻ** của một danh sách: dùng `DataTable` với `cards={shown => …}` (chốt 11/12), không tự vẽ thẻ ngoài bảng, để Thẻ và Danh sách dùng chung ô tìm, Tìm theo, Sắp xếp; ở dạng Thẻ các ô lọc theo cột nằm luôn cạnh ô tìm, không có nút Lọc theo cột. Danh sách ít thẻ (vd Loại chương trình) thì tắt ô lọc ở dạng Thẻ bằng `cardFilters={[]}` (hoặc chỉ giữ vài cột: `cardFilters={['key']}`).
- Bảng ít dòng (vd Loại chương trình): `DataTable fitCols className="ttwrap"` — luôn vừa khít chiều ngang (không có nút Thu gọn cột), không kéo qua lại, chữ dài xuống dòng (tối đa 3 dòng).
- **Bấm cả dòng để mở chi tiết** (`onRow`); bấm vào tên trong dòng cũng mở. Không có cột nút Sửa / Xoá / Xem trong bảng.
- Cột trạng thái dùng `pill` (good / warn / inactive); có / không dùng ✓ / —; ô trống ghi "—".
- Tên dài không kèm mã (mã chỉ hiện khi rê chuột); số đếm ghi gọn "x/y", "N CĐ".
- Bảng nhỏ `simple` không ghi "N dòng" trên thanh công cụ (chỉ hiện "x/y dòng" khi đang lọc). Bảng nhỏ có số liệu cộng được (vd khối của trường ở Phân phối) thì thêm **dòng Tổng** bằng `foot` (`<tfoot><tr className="tttot">`), chốt 14/12.
- Bảng nằm thẳng trong trang chi tiết (`ElView` không có thẻ bọc) tự có khung trắng + lề (CSS `.elview>.tt`), không nằm sát nền xám.
- Ô thông tin dạng thẻ nhỏ (`.tccards`, vd Thông tin loại chương trình) xuống dòng cho hết nội dung, không cắt "…".

## 4. Lọc và tìm
- Lọc bằng **Lọc theo cột** của `DataTable` (mỗi cột tick chọn **nhiều** giá trị, cột số / ngày lọc Từ – Đến). Cột nào cần lọc thì khai báo `text` (và `values` nếu một dòng có nhiều giá trị).
- Bộ lọc riêng trên thanh công cụ (khi bắt buộc): luôn chọn được nhiều giá trị (`ColFilter pin`, `MultiSelect`, `LevelTicks` cho Cấp › Khối). Không dùng `<select>` một giá trị cho bộ lọc. Không tick gì = tất cả.
- Thanh lọc một hàng, ô tìm bên trái, bộ lọc kế bên, nằm cùng hàng công cụ bảng.
- Cây nhóm bên trái (`GroupTree`, `GradeTree`): tiêu đề cây ngang hàng, cao bằng hàng tiêu đề cột của bảng, nền trắng (không tô màu như tiêu đề cột), kẻ mảnh bên dưới, chữ 13px đậm, không in hoa, dài thì cắt "…". Không có nút ⓘ chú thích, chỉ có nút « ẩn cây. Tiêu đề nhiều cấp nối bằng " › " (vd "Năm học › Tỉnh, thành phố"); cây khối chỉ ghi "Khối".
- Cây **chạy theo bộ lọc của bảng**: đưa cây vào `tree` của `DataTable` (không dùng `aside`) và truyền `rows` là toàn bộ dòng chưa lọc theo cây. Bảng lọc theo cột / ô tìm trước, dựng cây từ kết quả đó (số đếm, số tiết đổi theo), rồi mới lọc theo mục chọn trên cây. Nhánh 0 dòng thì ẩn, mục đang chọn vẫn giữ (số 0). Dùng `gradeTree(...).table` (`useGradeTree`) hoặc `groupTable(...)` (`GroupTree`); cây tự dựng thì viết hàm `(shown, all) => ({ aside, keep })`.
- Cây khối (`useGradeTree` / `gradeTree`) **luôn chỉ Khối, không có tầng Cấp** (chốt 14/12, mọi vai trò): Tất cả · Khối … theo thứ tự; dòng nhiều khối vào "Liên khối". Tham số `flat` cũ không còn tác dụng.

## 5. Chi tiết, thêm, sửa
- Bấm dòng → **trang chi tiết tại chỗ** (`DetailHead` / `ElView`): nút ← nhỏ cạnh tiêu đề, Esc để quay lại, thanh nút cùng hàng tiêu đề, nội dung dạng `pdgrid` (cột chính + cột phụ là các thẻ `panel pdcard`).
- Thanh tiêu đề trang chi tiết / form (tên, trạng thái, nút thao tác, Huỷ · Lưu) **đứng yên khi cuộn**, dính dưới thanh đường dẫn (CSS chung, không làm riêng từng trang). Trang tự vẽ đầu trang thì dùng `DetailHead` hoặc `.pp-head` + nút `.pp-back` để được dính.
- **Khung chia đôi** (chốt 15/12): danh mục và màn ít nội dung (Danh mục: Môn học, Học phần, Nhóm vật tư, Cấp học; Nhân sự & lớp học: Giáo viên, Phân công, Lớp học, Học sinh) mở chi tiết và form ở khung phải của bảng: `DataTable pane={…} paneCols={[…]} selKey={…}` + `SplitPane` / `SplitForm` / `SpInfo` / `SpSection` (`components/SplitPane.tsx`). Bảng thu về các cột `paneCols` bên trái, dòng đang mở tô nền; đầu khung: tên + nhãn trạng thái, `StatusSwitch`, ✎ 🗑 (hoặc Huỷ · Lưu khi sửa), ✕ / Esc để đóng. Màn nhiều nội dung (gói, chủ đề, phân phối, chương trình…) vẫn mở trang chi tiết riêng.
- Nhân sự & lớp học (chốt 15/12): menu Giáo viên · Phân công giảng dạy · Lớp học · Học sinh. Giáo viên, Lớp học mặc định **Thẻ** (`useViewMode(key, 'cards', true)`, thẻ `.pcard`; lớp nhóm theo khối), nhãn vàng "Chưa phân công ›" mở form gán. Phân công là **ma trận** (`DataTable report`): Theo lớp (lớp × loại chương trình, ô trống "+ Gán giáo viên", loại không có trong gói ghi mờ) · Theo giáo viên (lớp theo từng loại, Số lớp, Tiết/tuần theo phân phối đang dùng `weekPeriods`, chưa phân công nền vàng). Thêm phân công được ở khung phải của giáo viên, lớp và ma trận.
- Khung trượt phải (`Drawer`) chỉ dùng cho xem nhanh trong một màn phức tạp; mở ở cỡ thu gọn, có nút ⤢ toàn màn hình, không phủ menu trái.
- Thêm / sửa mở **trang riêng** (`ElView` + `HeadSave`), hoặc ở khung phải với màn dùng khung chia đôi; không mở form ngay dưới bảng, không hộp thoại cho form dài.
- Mặc định **chỉ xem**; muốn sửa bấm ✎ rồi mới thành form.
- Thông tin chung ở đầu trang chi tiết: nhãn + giá trị xếp lưới, không đóng khung từng ô.
- Form dạng lưới **tối đa 3 cột** (`formgrid g3`; ô rộng dùng `s2` = 2 cột, `wide` = cả hàng). Mỗi hàng một nhóm thông tin, ô quan trọng (tên) lên đầu. Không chia form thành nhiều khung con; form dài có cột phụ thì dùng `pdgrid` (một khối chính + một thẻ phụ).

## 6. Kiểu chữ và màu
- **Một màu chủ đạo** (chốt 14/12): `#13428a` cho menu trái (`--navy`), nút chính, chữ link (`--primary`) và tiêu đề bảng có màu; không đặt thêm màu xanh khác. Tiêu đề bảng có màu ở màn chi tiết / tổng quan (`DataTable report`, bảng trong `.dash`, bảng học phần × khối, bảng tuần của phân phối, dòng học kỳ nền nhạt); bảng danh sách (có tìm, lọc, cây) giữ tiêu đề nhạt `#e9eef5`. Cột số dùng `num: true` (canh phải). Bảng kiểu báo cáo (`DataTable report`) đã chốt 14/12, dùng cho bảng ở màn chi tiết / tổng quan.
- Dùng biến có sẵn (`--primary`, `--muted`, `--soft`, `--fz` cho nút Aa). Mọi cỡ chữ / chiều cao viết `calc(Npx * var(--fz,1))` để co theo nút Aa.
- Màu gói / loại chương trình lấy theo màu đã cài (`program_packages.color`, `PROGRAM_COLOR`), không đặt màu cứng.
- Loại chương trình hiện **tên** kèm chấm màu, không hiện mã: trong bảng dùng `TrackName`, trong form dùng `TrackSelect` (`components/TrackName.tsx`).
- Biểu tượng dùng `Icon` (nét mảnh), không dùng emoji trên nút.

## 6b. Màn Tổng quan
- Dùng thành phần chung `components/Dash.tsx`: `StatTiles` (ô số), `DashCard` (thẻ, chú thích trong ⓘ), `BarRows` (phân bố, thanh thẳng hàng), `StepList` (các bước nối tiếp, ✓ khi đủ), `Progress` (thanh tiến độ có vạch kế hoạch), `WeekChart` (đường theo tuần). Không vẽ riêng cho từng vai trò.
- Biểu đồ tương tác: bấm một thanh (`BarRows` có `onClick` + `on`) bật / tắt bộ lọc tương ứng, cả màn (ô số, biểu đồ, bảng) cùng đổi; mục đang chọn đậm, mục khác mờ; bộ lọc đó cũng hiện ở hàng lọc đầu khung để bỏ được. `StepList onPick` lọc các trường chưa qua bước.
- Cảnh báo phải bấm được để xem chi tiết hoặc tới đúng màn xử lý, nhãn có dấu "›": nhãn "Cần hỗ trợ" của trường dùng `IssuePills` + `NeedDrawer` (`ph1/SchoolNeeds.tsx`). Ô số có việc chưa xong thì bấm mở danh sách trường chưa xong, hoặc cuộn tới bảng của nó.
- Thứ tự: ô số → phân bố (gói, tỉnh, cấp) → tiến độ (triển khai, dạy theo tuần) → tình hình học liệu (KDI) → việc cần xử lý (cần hỗ trợ, sắp hết hạn).
- **Việc cần làm của KDI** (chốt 14/12, `ph1/Overview.tsx`): thẻ sau Tình hình học liệu, mỗi loại việc một dòng (Loại việc · Việc + tóm tắt · Hạn · nút ›), gom từ số liệu của màn theo bộ lọc: soạn học liệu chủ đề 4 tuần tới chưa ban hành, duyệt chủ đề chờ duyệt, các loại cần hỗ trợ của trường (gán chủ đề, lịch năm học, tạo / duyệt phân phối, dạy chậm), gia hạn gói. Việc gấp lên đầu; bấm dòng mở đúng chỗ xử lý (một trường thì mở thẳng, nhiều trường thì ngăn danh sách trường).
- Tổng quan trường (`ph1/OverviewSchool.tsx`): cùng thành phần và cách lọc; lọc theo Khối, Lớp; việc cần làm có nút mở đúng màn. Bấm dòng khối / chủ đề sắp dạy mở ngăn xem chi tiết (`GradeTopics`), không lọc.
- Tổng quan giáo viên (`ph1/OverviewTeacher.tsx`, chốt 11/12; Tổ trưởng chuyên môn dùng chung): ô số → Tuần này dạy gì (bấm dòng / nút mở học liệu) + Việc cần làm, Tiến độ theo lớp → Tiến độ dạy theo tuần; lọc Năm học, Lớp, Khối; chỉ các lớp được phân công. Số liệu như Lịch dạy STEM của tôi.
- Bộ lọc của màn (năm học, cấp, tỉnh) nằm một hàng đầu khung; bảng trong màn dùng `DataTable` (bảng ít dòng `fitCols ttwrap simple`), bấm dòng mở trường.

Quy tắc riêng của một màn (độ rộng cột, vị trí thẻ…) ghi bằng comment trong code / CSS của màn đó, không ghi vào file này (chốt 14/12). Vd Phân phối theo khối dạng Danh sách: comment ở `src/styles/ppct.css` (`.pp-body-side`).

## 7. Khi làm view mới
1. Copy trang mẫu `src/pages/_mau/MauDanhSach.tsx` (danh sách → chi tiết → thêm / sửa đã đúng quy tắc trên).
2. Chỉ dùng thành phần chung ở mục 1–5; thiếu thì thêm vào `src/components` cho mọi trang cùng dùng, không vá CSS riêng cho một trang.
3. Trước khi tạo PR: soát lại danh sách kiểm tra:
   - [ ] Nút thêm trong `HeadAction`, sửa / xoá là biểu tượng bên phải
   - [ ] Bảng `DataTable fit`, bấm dòng mở chi tiết, không cột nút
   - [ ] Bộ lọc chọn được nhiều giá trị
   - [ ] Không có dòng mô tả / chú thích thừa
   - [ ] Sửa: Huỷ · Lưu trên đầu trang
   - [ ] Một màu chủ đạo `#13428a`, không thêm màu xanh khác; cột số `num: true`
   - [ ] Bảng nhỏ có số cộng được thì có dòng Tổng; thao tác đưa bản vào dùng ghi "Ban hành"
   - [ ] Chụp hình, đặt vào `/mnt/project-files/…` kèm PR

# Nghiệp vụ phân hệ 1 (đọc trước khi viết tài liệu hoặc sửa code)

- Mô hình hiện tại và các bước: README, mục **Phân hệ 1 hiện tại**. Các mục README theo migration 057–059 là mô hình cũ, đừng dựa vào.
- **Lớp áp dụng của phân phối khối** (215, chốt 14/12): form sửa có ô Lớp áp dụng (`ClassPick`, `MultiSelect compact`) cùng hàng Tên · Lớp áp dụng · Ghi chú (form chỉ có ô điền được; Tiết/tuần, Tuần học tự tính nằm ở dải số liệu, dải luôn hiện cả khi sửa): để trống = Tất cả lớp của khối (lớp thêm sau tự vào, `class_ids` null), chọn lớp = chỉ các lớp đó. Lưu trong phiên bản (`meta.classes`): đổi lớp ở bản đã ban hành = phiên bản mới, duyệt lại. Bảng khối có cột Lớp áp dụng + dòng Tổng; chi tiết có ô Lớp áp dụng và dòng Kiểm tra. Lịch dạy, tổng quan giáo viên, tiến độ (`ph1_progress*`), ghi nhận Đã dạy chỉ tính lớp áp dụng của phiên bản đang dùng: SQL dùng `ppct_org_classes(bản)`, giao diện dùng `liveHas`.
- Gói của trường dùng theo **thời hạn** (`school_packages.school_year` … `to_year`, 184): không gán lại, không chép gói mỗi năm. Phân phối (`ppct_org_plans`) mới làm theo từng năm học.
- "Đã dạy" hiện chỉ từ nút bấm (`ppct_org_taught`), chưa nối điểm danh phân hệ 4; hướng đã chốt: điểm danh tự ghi, giữ nút dự phòng; **chưa làm** (10/12: hiện chỉ cần nút "Đã dạy").
- **Trạng thái dạy chủ đề** (chốt 11/12, `lib/teachState.ts`, dùng chung Lịch dạy STEM của tôi, cổng Giáo viên, Tổng quan giáo viên): Đã dạy · Tuần này (chủ đề 1 tuần) · Đang dạy · tuần k/n (chủ đề nhiều tuần) · Sắp tới · **Trễ kế hoạch** (qua tuần cuối chưa bấm Đã dạy, nhãn đỏ). Một lần bấm "Đã dạy" cho cả chủ đề.
- **Tổ trưởng chuyên môn** (`subject_lead`, 207, chốt 11/12): vai trò của trường, cổng Giáo viên; soạn phân phối cả trường rồi Gửi duyệt, không duyệt được. Ban giám hiệu duyệt & ban hành. Quyền theo ma trận Vai trò và phân quyền (208): dòng "Phân phối chương trình" (`curriculum`), Chỉnh sửa = soạn (`ppct_org_can`), cột **Duyệt** (`can_approve`) = duyệt & ban hành (`ppct_org_can_approve`); trường chỉnh lại được. Ở cổng Giáo viên có thêm tab "Phân phối theo khối"; KDI thử bằng thẻ Xem như "Tổ trưởng chuyên môn" (`persona.school = 'ttcm'`).
- Việc để sau: `docs/viec-de-sau.md`. Ghi chú trong đó có ngày; khi code đổi thì sửa luôn ghi chú cho khớp, đừng để mô tả cũ.
