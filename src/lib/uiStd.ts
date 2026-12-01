// Giao diện chuẩn (xem CLAUDE.md › Quy tắc giao diện): khung trang, bảng 13px / dòng 30px, nút, lọc… theo phân hệ 1.
// Trang nhận giao diện chuẩn khi thuộc phân hệ 1 HOẶC không có trong danh sách màn cũ dưới đây,
// nên mọi trang mới thêm vào menu tự đúng chuẩn mà không phải chỉnh CSS riêng.
// LEGACY_PAGES: các màn ở phân hệ 2–5 và cổng khác có trước ngày 01/12/2026, giữ giao diện cũ tới khi soát lại.
// Muốn chuyển một màn cũ sang giao diện chuẩn: xoá tên màn đó khỏi danh sách (rồi soát lại màn đó).
export const LEGACY_PAGES = new Set<string>([
  // màn mở từ nút / liên kết, không có trong menu
  "Bài giảng đào tạo & lớp học ảo","Giám sát đào tạo nhà giáo","Theo dõi chương trình CT1–CT5 (Môn học)","Đánh giá năng lực giáo viên",
  // màn trong menu
  "Bài giảng đào tạo", "Bài tập", "Bài tập & chấm bài", "Bài tập & điểm", "Báo cáo Bộ GD&ĐT", "Báo cáo cấp trên (Bộ GD&ĐT)", "Báo cáo đào tạo", "Báo cáo vận hành",
  "Bảo hành & bảo trì thiết bị", "Bảo hành thiết bị", "Bảo mật tài khoản", "Bộ chỉ số", "Buổi dạy & điểm danh", "Cài đặt & đồng ý", "Cảnh báo & trường cần chú ý",
  "Cấp phát & bàn giao", "Cấu hình chung (kỳ học...)", "Cấu hình chung (năm học)", "Cấu hình tiết học", "Cây tổ chức", "Chấm bài", "Chấm thi", "Chỉ số STEM",
  "Chỉ số STEM (STEM Index)", "Chủ đề", "Chuyên cần", "Chuyên cần của con", "Chứng chỉ", "Chứng chỉ đào tạo", "Chương trình đào tạo", "Chương trình giáo dục",
  "Công cụ người học & phụ huynh", "Cơ sở giáo dục", "Cơ sở triển khai", "Cuộc thi", "Cuộc thi STEM", "Danh sách Trường", "Dashboard điểm danh",
  "Dashboard toàn Sở", "Dashboard tổng hợp", "Dashboard Trường", "Duyệt đăng ký dạy STEM", "Dự án STEM", "Đánh giá kết quả đào tạo", "Đánh giá năng lực GV",
  "Đánh giá năng lực người học", "Đánh giá năng lực nhà giáo", "Đăng ký đào tạo", "Đặt phòng STEM", "Đề xuất mua vật tư", "Điểm danh", "Điều hành & Cấu hình",
  "Điều hành & cấu hình (Sở)", "Điều hành toàn tỉnh", "Điều khoản & dữ liệu cá nhân", "Định mức vật tư", "Đơn đặt gói STEM", "E-learning & luyện thi",
  "Giám sát & kết quả đào tạo", "Giám sát đào tạo", "Giám sát Đào tạo GV", "Giao chỉ tiêu", "Giao diện & thương hiệu", "Giáo dục STEM", "Giáo viên",
  "Gói dịch vụ & hợp đồng", "Hiệu quả Phòng STEM", "Hiệu quả sử dụng phòng STEM", "Học liệu đào tạo", "Học sinh", "Học trước & tự học", "Hồ sơ năng lực",
  "Hồ sơ Trường học", "Hỗ trợ từ KDI", "Hộp phê duyệt", "Kế hoạch & lịch đào tạo", "Kế hoạch đào tạo", "Kế hoạch GD toàn trường", "Kế hoạch giáo dục",
  "Kế hoạch giáo dục toàn trường", "Khảo sát", "Kho & tồn kho", "Kho hoạt động & Bài giảng", "Kiểm kê", "Kiểm tra & luyện tập", "KPI & xếp hạng",
  "KPI & Xếp hạng Xã/Phường", "Lịch đào tạo", "Lịch học", "Lộ trình triển khai", "Lời mời", "Lớp giảng dạy", "Lớp học", "Mua hàng & đề xuất vật tư",
  "Năm học & học kỳ", "Năng lực của con", "Năng lực của em", "Năng lực học sinh", "Ngày nghỉ & lễ", "Ngân hàng câu hỏi", "Nghiệm thu & doanh thu",
  "Người dùng & vai trò", "Người học", "Nhà giáo & trợ giảng", "Nhật ký hệ thống", "Nhật ký hoạt động", "Phân công giảng dạy", "Phân công GV dạy STEM",
  "Phân hệ & mức sử dụng", "Phân phối chương trình", "Phòng STEM & lịch phòng", "Phụ huynh", "Quản lý Phòng STEM", "Quản lý Thiết bị", "Quy trình phê duyệt",
  "Sao lưu & xuất dữ liệu", "So sánh trường / địa bàn", "Soạn bài giảng", "Sơ đồ hệ thống", "Sự kiện", "Tài khoản", "Thiết bị & kho", "Thiết bị & vật tư",
  "Thiết lập chung", "Thông báo", "Thông tin khách hàng", "Thời khóa biểu", "Thời khóa biểu & xếp lịch", "Thuật ngữ chuẩn", "Thư viện STEM", "Tích hợp & dữ liệu",
  "Tòa nhà & Tầng", "Tòa nhà, tầng & tiết học", "Tổ chức & phân quyền", "Tổng quan", "Tổng quan hệ thống", "Triển khai khách hàng", "Trợ lý AI",
  "Ứng dụng di động", "Ứng dụng di động & ngoại tuyến", "Vai trò & quyền mặc định", "Vai trò và phân quyền", "Vận chuyển vật tư", "Vấn đề & phản hồi",
  "Vật tư tiêu hao",
])

/** true = trang dùng giao diện chuẩn (main có data-ui="std"). ph: '1' | '2' | undefined (phân hệ của trang). */
export const isStdPage = (page: string, ph?: string) => ph === '1' || (!!page && !LEGACY_PAGES.has(page))
