import { createContext, useContext } from 'react'

/** Mở màn Dạy trên lớp (230) từ bất kỳ đâu ở cổng Giáo viên: chủ đề, một bài giảng cụ thể, hoặc tiết đang mở.
 *  Ngoài cổng Giáo viên là null: nơi gọi ẩn nút. */
export type TeachStart = { classId?: string; topicId?: string; topicTitle?: string; planId?: string; libraryId?: string; itemId?: string; sessionId?: string; activityId?: string }
export const TeachCtx = createContext<((s: TeachStart) => void) | null>(null)
export const useTeach = () => useContext(TeachCtx)
/** Mở một màn khác của cổng đang xem (vd. Chấm bài) từ thành phần nằm sâu; ngoài khung ứng dụng là null */
export const GoCtx = createContext<((page: string) => void) | null>(null)
export const useGo = () => useContext(GoCtx)
/** Màn dạy vừa ghi nhận Đã dạy: màn Phân phối đang mở bên dưới tải lại */
export const TAUGHT_EVENT = 'kdi-taught'
