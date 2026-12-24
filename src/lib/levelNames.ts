// Tên mức năng lực (nhà giáo / học sinh). Tách khỏi pages/competency.tsx để lib/levels.ts không kéo cả màn Năng lực vào gói tải đầu (Đợt 5, 24/12).
// lib/levels.ts sửa tại chỗ các mảng này khi thiết lập tải xong; competency.tsx dùng lại đúng các mảng này.
export const LV_NAME = ['Chưa đạt', 'Đạt', 'Khá', 'Tốt']
export const SLV_NAME = ['Mức 1', 'Mức 2', 'Mức 3', 'Mức 4']
