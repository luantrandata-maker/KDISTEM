// Giao diện chuẩn (xem CLAUDE.md › Quy tắc giao diện): khung trang, bảng 13px / dòng 30px, nút, lọc… theo phân hệ 1.
// Trang nhận giao diện chuẩn khi thuộc phân hệ 1 HOẶC không có trong danh sách màn cũ dưới đây,
// nên mọi trang mới thêm vào menu tự đúng chuẩn mà không phải chỉnh CSS riêng.
// 22/12: bỏ các trang đào tạo cũ (Lịch, Đăng ký, Chứng chỉ, Bài giảng đào tạo, Đánh giá kết quả đào tạo): đều về tab của màn chuẩn qua *_TAB trong App.tsx
// LEGACY_PAGES: các màn ở phân hệ 2–5 và cổng khác có trước ngày 01/12/2026, giữ giao diện cũ tới khi soát lại.
// Muốn chuyển một màn cũ sang giao diện chuẩn: xoá tên màn đó khỏi danh sách (rồi soát lại màn đó).
export const LEGACY_PAGES = new Set<string>([
  // màn mở từ nút / liên kết, không có trong menu
  "Bài giảng đào tạo & lớp học ảo","Giám sát đào tạo nhà giáo","Theo dõi chương trình CT1–CT5 (Môn học)","Đánh giá năng lực giáo viên",
  // màn trong menu
  "Bài tập", "Bài tập & chấm bài", "Bài tập & điểm", "Báo cáo Bộ GD&ĐT", "Báo cáo cấp trên (Bộ GD&ĐT)", "Báo cáo vận hành",
  "Bảo hành & bảo trì thiết bị", "Bảo hành thiết bị", "Bảo mật tài khoản", "Bộ chỉ số", "Buổi dạy & điểm danh", "Cài đặt & đồng ý", "Cảnh báo & trường cần chú ý",
  "Cấp phát & bàn giao", "Cấu hình chung (kỳ học...)", "Cấu hình chung (năm học)", "Cấu hình tiết học", "Cây tổ chức", "Chấm thi", "Chỉ số STEM",
  "Chỉ số STEM (STEM Index)", "Chuyên cần", "Chuyên cần của con", "Chương trình giáo dục",
  "Công cụ người học & phụ huynh", "Cơ sở giáo dục", "Cơ sở triển khai", "Cuộc thi", "Cuộc thi STEM", "Danh sách Trường", "Dashboard điểm danh",
  "Dashboard toàn Sở", "Dashboard tổng hợp", "Dashboard Trường", "Duyệt đăng ký dạy STEM", "Dự án STEM", "Đánh giá năng lực người học", "Đặt phòng STEM", "Đề xuất mua vật tư", "Điểm danh", "Điều hành & Cấu hình",
  "Điều hành & cấu hình (Sở)", "Điều hành toàn tỉnh", "Điều khoản & dữ liệu cá nhân", "Định mức vật tư", "Đơn đặt gói STEM",
  "Giao chỉ tiêu", "Giao diện & thương hiệu", "Giáo dục STEM",
  "Gói dịch vụ & hợp đồng", "Hiệu quả Phòng STEM", "Hiệu quả sử dụng phòng STEM", "Học trước & tự học",
  "Hồ sơ Trường học", "Hỗ trợ từ KDI", "Hộp phê duyệt", "Kế hoạch GD toàn trường", "Kế hoạch giáo dục",
  "Kế hoạch giáo dục toàn trường", "Khảo sát", "Kho & tồn kho", "Kho hoạt động & Bài giảng", "Kiểm kê", "KPI & xếp hạng",
  "KPI & Xếp hạng Xã/Phường", "Lịch học", "Lộ trình triển khai", "Lời mời", "Lớp giảng dạy", "Mua hàng & đề xuất vật tư",
  "Năng lực của con", "Năng lực của em", "Năng lực học sinh", "Ngày nghỉ & lễ", "Ngân hàng câu hỏi", "Nghiệm thu & doanh thu",
  "Người dùng & vai trò", "Người học", "Nhà giáo & trợ giảng", "Nhật ký hệ thống", "Nhật ký hoạt động", "Phân công GV dạy STEM",
  "Phân hệ & mức sử dụng", "Phân phối chương trình", "Phòng STEM & lịch phòng", "Phụ huynh", "Quản lý Phòng STEM", "Quản lý Thiết bị", 
  "Sao lưu & xuất dữ liệu", "So sánh trường / địa bàn", "Soạn bài giảng", "Sơ đồ hệ thống", "Sự kiện", "Thiết bị & kho", "Thiết bị & vật tư",
  "Thiết lập chung", "Thông báo", "Thông tin khách hàng", "Thời khóa biểu", "Thời khóa biểu & xếp lịch", "Thuật ngữ chuẩn", "Thư viện STEM", "Tích hợp & dữ liệu",
  "Tòa nhà & Tầng", "Tòa nhà, tầng & tiết học", "Tổ chức & phân quyền", "Tổng quan", "Tổng quan hệ thống", "Triển khai khách hàng", "Trợ lý AI",
  "Ứng dụng di động", "Ứng dụng di động & ngoại tuyến", "Vai trò & quyền mặc định", "Vai trò và phân quyền", "Vận chuyển vật tư", "Vấn đề & phản hồi",
  "Vật tư tiêu hao",
])

// Màn đã soát riêng cho một cổng, trong khi cổng khác còn dùng màn cũ trùng tên (cổng Học sinh: chốt 17/12)
const STD_IN: Record<string, Set<string>> = { student: new Set(['Tổng quan', 'Bài tập', 'Giáo dục STEM']), teacher: new Set(['Bài tập', 'Giáo dục STEM']) }

/** true = trang dùng giao diện chuẩn (main có data-ui="std"). ph: '1' | '2' | undefined (phân hệ của trang). */
export const isStdPage = (page: string, ph?: string, role?: string) => ph === '1' || (!!role && !!STD_IN[role]?.has(page)) || (!!page && !LEGACY_PAGES.has(page))
