// Năm học theo ngày (tháng 8 trở đi là năm học mới). Tách khỏi department/Governance.tsx cho gói tải đầu nhẹ (Đợt 5, 24/12).
export const schoolYear = (d = new Date()) => { const y = d.getFullYear(); return d.getMonth() >= 7 ? `${y}-${y + 1}` : `${y - 1}-${y}` }
