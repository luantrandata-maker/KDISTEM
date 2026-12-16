// Mở thẳng một đợt đào tạo hoặc màn Đáp ứng chương trình từ phân hệ 1 (227). Ghi trước khi chuyển trang, đọc một lần rồi xoá.
const PLAN_OPEN = 'train.plan', READY_OPEN = 'train.ready'
const put = (k: string, v: unknown) => { try { sessionStorage.setItem(k, JSON.stringify(v)) } catch { /* bỏ qua */ } }
const take = <T,>(k: string): T | null => { try { const v = JSON.parse(sessionStorage.getItem(k) ?? 'null'); sessionStorage.removeItem(k); return v } catch { return null } }

export type PlanTarget = { plan: string; org: string }
export const askPlanOpen = (t: PlanTarget) => put(PLAN_OPEN, t)
export const takePlanOpen = () => take<PlanTarget>(PLAN_OPEN)

/** orgs: các trường cần xem; plan: mở sẵn ngăn lập đợt với gói, trường, chỉ tiêu điền sẵn */
export type ReadyTarget = { orgs: string[]; year: string; plan: boolean }
export const askReadyOpen = (t: ReadyTarget) => put(READY_OPEN, t)
export const takeReadyOpen = () => take<ReadyTarget>(READY_OPEN)
