/** Trạng thái dạy một chủ đề ở một lớp (chốt 11/12), dùng chung Lịch dạy STEM của tôi, cổng Giáo viên, Tổng quan giáo viên.
 *  Một lần bấm "Đã dạy" cho cả chủ đề; chủ đề nhiều tuần hiện "Đang dạy · tuần k/n"; qua tuần cuối chưa bấm là "Trễ kế hoạch". */
export function teachState(done: boolean, from: number, to: number, now: number): [string, string] {
  if (done) return ['Đã dạy', 'ok']
  if (to < now) return ['Trễ kế hoạch', 'bad']
  if (from > now) return ['Sắp tới', 'muted']
  const n = to - from + 1
  return n > 1 ? [`Đang dạy · tuần ${now - from + 1}/${n}`, 'info'] : ['Tuần này', 'info']
}
