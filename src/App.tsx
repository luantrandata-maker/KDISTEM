import { Icon } from './components/Icon'
import { useNarrow } from './lib/narrow'
import { useEffect, useRef, useState, lazy, Suspense, type ComponentType } from 'react'
import { FramedTabs, HeadAction, PageFrame } from './components/PageFrame'
import { MoreMenu } from './components/MoreMenu'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { useSettings, menuOf, orderItems } from './lib/settings'
import { applyLevelLabels } from './lib/levels'
import { peekCtgdOpen } from './pages/ppct/openTarget'
import { CatalogLists, PageButtons, PageCtx } from './components/PageButtons'
import { isStdPage } from './lib/uiStd'
import { NAV, ROLE_LABEL, MODULE_OF, ENT_MODULE_OF, RoleKey, UPSELL_PORTALS, PHASE_OF, labelOf, renamedPage, ONLY_PH1 } from './lib/nav'
import { LockedModule } from './components/LockedModule'
import { useAccess, switchOrg, usePlatformHome } from './lib/auth'
import { useYears, yearMode } from './lib/year'
import FontSize from './components/FontSize'
import { TermChip } from './components/TermChip'
import Bell from './components/Bell'
import { navigatePage, onHistoryPage } from './lib/history'
import { mayLeave } from './lib/leaveGuard'
import MfaGate from './components/MfaGate'
import logo from './assets/kdi-logo.png'
import logoWhite from './assets/kdi-logo-white.png'
import { NavIcon } from './components/NavIcon'
import { MenuSearch, UserMenu } from './components/TopBar'
import Login, { SetPassword } from './pages/Login'
import { mustChangePassword } from './lib/login'
import { useBranding, DEFAULT_TITLE, PLATFORM_TITLE } from './lib/branding'
import LegalGate from './components/LegalGate'
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Teachers = lazy(() => import('./pages/Teachers'))
const MobileAppPage = lazy(() => import('./pages/MobileApp'))
import OfflineBar from './components/OfflineBar'
const HelpWidget = lazy(() => import('./components/HelpWidget'))
const TerminologyPage = lazy(() => import('./pages/platform/Terminology'))
const AssistantPage = lazy(() => import('./pages/ai'))
const PlatformAI = lazy(() => import('./pages/ai').then(m => ({ default: m.PlatformAI })))
const ElearningManage = lazy(() => import('./pages/elearning/Manage'))
const ElearningPage = lazy(() => import('./pages/elearning/Manage').then(m => ({ default: (p: any) => <FramedTabs {...p} tabs={m.ELEARNING_TABS} /> })))
const QuestionBank = lazy(() => import('./pages/elearning/Bank'))
const StudentElearning = lazy(() => import('./pages/elearning/Student'))
import { saveQuizToBank, QAudCtx } from './pages/elearning/common'
import { AllOrgs } from './components/OrgScope'
const SysWarranty = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysWarranty })))
const SysBuildings = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysBuildings })))
const SysTeachers = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysTeachers })))
const SysTeaching = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysTeaching })))
const SysStudents = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysStudents })))
const SysGuardians = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysGuardians })))
const SysEduPlan = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysEduPlan })))
const SysRegistrations = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysRegistrations })))
const SysHomework = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysHomework })))
const SysCurriculum = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysCurriculum })))
const SysLessonTemplates = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysLessonTemplates })))
const SysLessons = lazy(() => import('./pages/platform/SystemViews').then(m => ({ default: m.SysLessons })))
const Classes = lazy(() => import('./pages/Classes'))
const Rooms = lazy(() => import('./pages/Rooms'))
const Equipment = lazy(() => import('./pages/Equipment'))
const Warranty = lazy(() => import('./pages/Warranty'))
const Assignments = lazy(() => import('./pages/Assignments'))
const Timetable = lazy(() => import('./pages/Timetable'))
const Registrations = lazy(() => import('./pages/Registrations'))
const Students = lazy(() => import('./pages/Students'))
const Buildings = lazy(() => import('./pages/Buildings'))
const Periods = lazy(() => import('./pages/Periods'))
const Roles = lazy(() => import('./pages/Roles'))
const Accounts = lazy(() => import('./pages/Accounts'))
const Packages = lazy(() => import('./pages/Packages'))
const EduPlan = lazy(() => import('./pages/EduPlan'))
const StemAssign = lazy(() => import('./pages/StemAssign'))
const SchoolProfile = lazy(() => import('./pages/School').then(m => ({ default: m.SchoolProfile })))
const TrainingLessons = lazy(() => import('./pages/Training').then(m => ({ default: m.TrainingLessons })))
const TeacherHome = lazy(() => import('./pages/TeacherPortal').then(m => ({ default: m.TeacherHome })))
const TeacherSchedule = lazy(() => import('./pages/TeacherPortal').then(m => ({ default: m.TeacherSchedule })))
const TeacherClasses = lazy(() => import('./pages/TeacherPortal').then(m => ({ default: m.TeacherClasses })))
const TeacherBooking = lazy(() => import('./pages/TeacherPortal').then(m => ({ default: m.TeacherBooking })))
const TeacherAssignments = lazy(() => import('./pages/teacher/Assignments').then(m => ({ default: m.TeacherAssignments })))
const TeacherGrading = lazy(() => import('./pages/teacher/Assignments').then(m => ({ default: m.TeacherGrading })))
const TeacherClassroom = lazy(() => import('./pages/teacher/Classroom').then(m => ({ default: m.TeacherClassroom })))
const TeachPage = lazy(() => import('./pages/teacher/Classroom').then(m => ({ default: m.TeachPage })))
import { GoCtx, TeachCtx, type TeachStart } from './lib/teach'
const TeacherTrainingSchedule = lazy(() => import('./pages/teacher/Training').then(m => ({ default: m.TeacherTrainingSchedule })))
const TeacherTrainingLessons = lazy(() => import('./pages/teacher/Training').then(m => ({ default: m.TeacherTrainingLessons })))
const TeacherActivities = lazy(() => import('./pages/teacher/Activities').then(m => ({ default: m.TeacherActivities })))
import { PLAN_MODE } from './lib/planMode'
const TeacherSelfStudy = lazy(() => import('./pages/teacher/SelfStudy').then(m => ({ default: m.TeacherSelfStudy })))
const TeacherAttendance = lazy(() => import('./pages/attendance/Sessions').then(m => ({ default: m.TeacherAttendance })))
const SchoolSessions = lazy(() => import('./pages/attendance/Sessions').then(m => ({ default: m.SchoolSessions })))
// Dashboard điểm danh & TKB toàn hệ thống (027): tải riêng khi mở
const AttendanceDashboard = lazy(() => import('./pages/attendance/Dashboard').then(m => ({ default: m.AttendanceDashboard })))
const TimetableOverview = lazy(() => import('./pages/attendance/Dashboard').then(m => ({ default: m.TimetableOverview })))
const StudentHome = lazy(() => import('./pages/student/Home').then(m => ({ default: m.StudentHome })))
const StudentAssignments = lazy(() => import('./pages/student/Assignments').then(m => ({ default: m.StudentAssignments })))
const StudentSchedule = lazy(() => import('./pages/student/Schedule').then(m => ({ default: m.StudentSchedule })))
const StudentClassroom = lazy(() => import('./pages/student/Classroom').then(m => ({ default: m.StudentClassroom })))
const StudentTopics = lazy(() => import('./pages/student/Topics').then(m => ({ default: m.StudentTopics })))
const StudentSelfStudy = lazy(() => import('./pages/student/SelfStudy').then(m => ({ default: m.StudentSelfStudy })))
const StudentAttendance = lazy(() => import('./pages/student/Attendance').then(m => ({ default: m.StudentAttendance })))
const Holidays = lazy(() => import('./pages/Holidays').then(m => ({ default: m.Holidays })))
import { TabbedPages } from './components/TabbedPages'
const DeptDashboard = lazy(() => import('./pages/department/Overview').then(m => ({ default: m.DeptDashboard })))
const DeptWardKpi = lazy(() => import('./pages/department/Overview').then(m => ({ default: m.DeptWardKpi })))
const DeptSchools = lazy(() => import('./pages/department/Overview').then(m => ({ default: m.DeptSchools })))
const DeptPrograms = lazy(() => import('./pages/department/Overview').then(m => ({ default: m.DeptPrograms })))
const DeptSubjects = lazy(() => import('./pages/department/Overview').then(m => ({ default: m.DeptSubjects })))
const DeptRoomEffect = lazy(() => import('./pages/department/Overview').then(m => ({ default: m.DeptRoomEffect })))
const ExternalCertsPage = lazy(() => import('./pages/training/ExternalCerts').then(m => ({ default: m.ExternalCertsPage })))
const ObservationsPage = lazy(() => import('./pages/training/Observations').then(m => ({ default: m.ObservationsPage })))
const DeptAlerts = lazy(() => import('./pages/department/Governance').then(m => ({ default: m.DeptAlerts })))
const DeptTargets = lazy(() => import('./pages/department/Governance').then(m => ({ default: m.DeptTargets })))
const DeptReports = lazy(() => import('./pages/department/Reports').then(m => ({ default: m.DeptReports })))
const DeptAdmin = lazy(() => import('./pages/department/Admin').then(m => ({ default: m.DeptAdmin })))
import { ProDefault } from './components/ProTools'
import { getPersona, patchPersona } from './lib/persona'
// Kho học liệu dùng chung (023)
const LibraryBrowse = lazy(() => import('./pages/library/Browse').then(m => ({ default: m.LibraryBrowse })))
const LibraryPrograms = lazy(() => import('./pages/library/Programs').then(m => ({ default: m.LibraryPrograms })))
// Học liệu theo video demo 23/10: quy trình 3 bước, chương trình → môn → bài học 5 thẻ
const LibraryPage = lazy(() => import('./pages/library/Page').then(m => ({ default: m.LibraryPage })))
const LibraryManage = lazy(() => import('./pages/library/Manage').then(m => ({ default: m.LibraryManage })))
// Phê duyệt (022): tải riêng khi mở
const ApprovalInbox = lazy(() => import('./pages/approvals/Inbox').then(m => ({ default: m.ApprovalInbox })))
const ApprovalWorkflows = lazy(() => import('./pages/approvals/Workflows').then(m => ({ default: m.ApprovalWorkflows })))
const PackageOrders = lazy(() => import('./pages/approvals/PackageOrders').then(m => ({ default: m.PackageOrders })))
// Cổng quản trị nền tảng: tải riêng khi mở (không làm nặng bản tải chung của trường/giáo viên/học sinh)
const PlatformOverview = lazy(() => import('./pages/platform/Overview').then(m => ({ default: m.PlatformOverview })))
const PlatformOrgs = lazy(() => import('./pages/platform/Orgs').then(m => ({ default: m.PlatformOrgs })))
const PlatformUsers = lazy(() => import('./pages/platform/Users').then(m => ({ default: m.PlatformUsers })))
const PlatformInvites = lazy(() => import('./pages/platform/Users').then(m => ({ default: m.PlatformInvites })))
const PlatformAudit = lazy(() => import('./pages/platform/Audit').then(m => ({ default: m.PlatformAudit })))
// Khung giao diện cho phân hệ chưa build + Sơ đồ hệ thống
const PlannedPage = lazy(() => import('./pages/platform/Planned').then(m => ({ default: m.PlannedPage })))
const SystemMap = lazy(() => import('./pages/platform/Planned').then(m => ({ default: m.SystemMap })))
// Đợt 1 (024): khách hàng, gói & hợp đồng, bảo mật, hỗ trợ
const PlatformCustomers = lazy(() => import('./pages/platform/Commerce').then(m => ({ default: m.PlatformCustomers })))
const PlatformContracts = lazy(() => import('./pages/platform/Commerce').then(m => ({ default: m.PlatformContracts })))
const PlatformSecurity = lazy(() => import('./pages/platform/Security').then(m => ({ default: m.PlatformSecurity })))
const PlatformLegal = lazy(() => import('./pages/platform/Legal').then(m => ({ default: m.PlatformLegal })))
const ClassCompetencies = lazy(() => import('./pages/competency').then(m => ({ default: m.ClassCompetencies })))
const SurveyManager = lazy(() => import('./pages/surveys').then(m => ({ default: m.SurveyManager })))
const MySurveys = lazy(() => import('./pages/surveys').then(m => ({ default: m.MySurveys })))
const StudentMyCompetencies = lazy(() => import('./pages/competency').then(m => ({ default: m.StudentMyCompetencies })))
const TeacherCompetencyProfile = lazy(() => import('./pages/competency').then(m => ({ default: m.TeacherCompetencyProfile })))
const TrainingPkgPage = lazy(() => import('./pages/training/Goi').then(m => ({ default: m.TrainingPkgPage })))
const TrainingSchoolsPage = lazy(() => import('./pages/training/TruongApDung').then(m => ({ default: m.TrainingSchoolsPage })))
const TrainingKhoPage = lazy(() => import('./pages/training/Kho').then(m => ({ default: m.TrainingLibraryPage })))
const TrainingModulesPage = lazy(() => import('./pages/training/Kho').then(m => ({ default: m.TrainingModulesPage })))
const CompetencyCodesPage = lazy(() => import('./pages/training/Modules').then(m => ({ default: m.CompetencyCodes })))
const TrainingParticipantsPage = lazy(() => import('./pages/training/Participants').then(m => ({ default: m.TrainingParticipantsPage })))
const TrainingCompetencyReport = lazy(() => import('./pages/training/ReportCompetency').then(m => ({ default: m.TrainingCompetencyReport })))
const TrainingOverview = lazy(() => import('./pages/training/Overview').then(m => ({ default: m.TrainingOverview })))
const ph2Overview = (scope: 'kdi' | 'dept' | 'school') => (p: any) => <FramedTabs {...p} tabs={[['Tổng quan', (q: any) => <TrainingOverview {...q} scope={scope} />]]} />
const SchoolParticipantsPage = lazy(() => import('./pages/training/Participants').then(m => ({ default: m.SchoolParticipantsPage })))
const TrainingPlansPage = lazy(() => import('./pages/training/Plans').then(m => ({ default: m.TrainingPlansPage })))
const TrainingCalendarPage = lazy(() => import('./pages/training/Schedule').then(m => ({ default: m.TrainingCalendarPage })))
// Trường (13/12, PR E): Lịch đào tạo / Lớp học ảo dùng màn lịch chuẩn (bảng, chi tiết buổi, điểm danh), thay màn cũ (026)
const TrainingResultsPage = lazy(() => import('./pages/training/Results').then(m => ({ default: m.TrainingResultsPage })))
const TrainingCertificatesPage = lazy(() => import('./pages/training/Certificates').then(m => ({ default: m.TrainingCertificatesPage })))
const CertTemplatesPage = lazy(() => import('./pages/training/Certificates').then(m => ({ default: m.CertTemplatesPage })))
const TeacherCertificates = lazy(() => import('./pages/training/Certificates').then(m => ({ default: m.TeacherCertificates })))
const CertVerify = lazy(() => import('./pages/training/Certificates').then(m => ({ default: m.CertVerify })))
const CheckInLanding = lazy(() => import('./pages/training/CheckIn').then(m => ({ default: m.CheckInLanding })))
const TeacherTrainingMine = lazy(() => import('./pages/teacher/TrainingMine').then(m => ({ default: m.TeacherTrainingMine })))
const TeacherTrainingRegister = lazy(() => import('./pages/teacher/TrainingRegister').then(m => ({ default: m.TeacherTrainingRegister })))
const TrainersPage = lazy(() => import('./pages/training/Trainers').then(m => ({ default: m.TrainersPage })))
const TeacherTrainingLearn = lazy(() => import('./pages/teacher/TrainingLearn').then(m => ({ default: m.TeacherTrainingLearn })))
const TeacherTrainingPractice = lazy(() => import('./pages/teacher/TrainingLearn').then(m => ({ default: m.TeacherTrainingPractice })))
// Kiểm tra & luyện tập (110)
const TrainingExamList = lazy(() => import('./pages/training/Exams').then(m => ({ default: m.TrainingExamList })))
const TrainingExamStats = lazy(() => import('./pages/training/Exams').then(m => ({ default: m.TrainingExamStats })))
const SchoolTrainingLessons = lazy(() => import('./pages/training/Goi').then(m => ({ default: m.SchoolTrainingLessons })))
const SchoolTrainingAssigned = lazy(() => import('./pages/training/Plans').then(m => ({ default: m.SchoolTrainingAssigned })))
// Trường: chỉ đợt KDI giao (242, chốt 21/12: chỉ KDI mở đợt; trường chọn giáo viên rồi Chốt danh sách là ghi danh)
const SchoolTrainingPlans = (p: any) => <TabbedPages {...p} tabs={[['Được giao', SchoolTrainingAssigned]]} />
const SchoolTeacherAssessments = lazy(() => import('./pages/competency').then(m => ({ default: m.SchoolTeacherAssessments })))
// Đợt 6 (088): đợt đánh giá, khoảng thiếu hụt, khung năng lực, giám sát đào tạo
const AssessmentRoundsPage = lazy(() => import('./pages/training/Competency').then(m => ({ default: m.AssessmentRoundsPage })))
const CompetencyGapsPage = lazy(() => import('./pages/training/Competency').then(m => ({ default: m.CompetencyGapsPage })))
const CompetencyFrameworkPage = lazy(() => import('./pages/training/Competency').then(m => ({ default: m.CompetencyFrameworkPage })))
const TeacherFramework = (p: any) => <CompetencyFrameworkPage {...p} audience="teacher" />
/** Khung năng lực nhà giáo một màn (chốt 21/12): Năng lực (5 năng lực × 4 mức) · Tiêu chí (A1.1… ghép vào năng lực, gắn mô-đun) */
const TeacherFrameworkOne = (p: any) => <TabbedPages {...p} actsInRow start={p.subStart} tabs={[['Năng lực', TeacherFramework], ['Tiêu chí', (q: any) => <CompetencyCodesPage {...q} embedded />]]} />
const StudentFramework = (p: any) => <CompetencyFrameworkPage {...p} audience="student" />
const TrainingMonitorHub = lazy(() => import('./pages/training/Monitor').then(m => ({ default: m.TrainingMonitorHub })))
const TrainingReportPage = lazy(() => import('./pages/training/Report').then(m => ({ default: m.TrainingReportPage })))
const SchoolTeacherProfiles = (p: any) => <SchoolTeacherAssessments {...p} profile />
const AllTeacherProfiles = (p: any) => <SchoolTeacherAssessments {...p} orgId={null} profile readOnly />
const SchoolCompetencyTabs = (p: any) => <FramedTabs {...p} tabs={[['Hồ sơ năng lực', SchoolTeacherProfiles], ['Đợt đánh giá', AssessmentRoundsPage], ['Khoảng thiếu hụt', CompetencyGapsPage],
  // 22/12: Chứng chỉ (chứng nhận KDI + chứng chỉ ngoài) chuyển từ Tổ chức đào tạo về đây
  ['Dự giờ', (q: any) => <ObservationsPage {...q} mode="school" />], ['Chứng nhận', (q: any) => <ExternalCertsPage {...q} mode="school" />]]} />
const AuthorityCompetencyTabs = (p: any) => <FramedTabs {...p} tabs={[['Hồ sơ năng lực', AllTeacherProfiles], ['Đợt đánh giá', AssessmentRoundsPage], ['Khoảng thiếu hụt', CompetencyGapsPage]]} />
// Quản trị hệ thống thao tác như người dùng (26/10): màn bọc AllOrgs hiện dữ liệu tất cả đơn vị trong một danh sách, sửa thẳng;
// thêm mới thì chọn đơn vị ngay trong form
const allOrgs = (C: ComponentType<any>, extra: Record<string, unknown> = {}) => (p: any) => <AllOrgs><C {...p} {...extra} /></AllOrgs>
// Trang trong khung (tiêu đề trên khung, nội dung trong khung trắng) như Chương trình giáo dục
const framed = (C: ComponentType<any>) => (p: any) => <PageFrame><C {...p} /></PageFrame>
const PH1_TABS = {
  profiles: allOrgs(SchoolTeacherAssessments, { orgId: null, profile: true }), rounds: allOrgs(AssessmentRoundsPage),
  plans: allOrgs(TrainingPlansPage), cal: allOrgs(TrainingCalendarPage), trainers: allOrgs(TrainersPage),
  lessons: allOrgs(TrainingLessons), virtual: allOrgs(TrainingCalendarPage, { online: true }),
}
// Giám sát đào tạo: một màn duy nhất (lọc, số tổng quan, cảnh báo, bảng theo trường / phòng / tỉnh / kế hoạch); KDI chọn GV và duyệt DS ngay trong chi tiết trường
const ProgramReadinessPage = lazy(() => import('./pages/training/Readiness').then(m => ({ default: m.ProgramReadinessPage })))
const PlatformReadiness = allOrgs(ProgramReadinessPage)
// Đáp ứng chương trình (18/12): bỏ tab "Theo chương trình giáo dục" (edu_program_readiness, 124: chương trình giáo dục kiểu cũ, còn tính đạt qua mức năng lực).
// Chỉ còn cách tính theo loại chương trình của gói STEM (program_readiness, 227), cùng cách với màn Phân phối; là tab của Tổng hợp báo cáo.
/** Menu đào tạo KDI (chốt 18/12): màn phụ (danh mục, thiết lập) mở bằng nút chữ cạnh nút thêm (HeadAction) của tab chính, hoặc trong ⋮ khi `menu`
 *  (chỉ Danh mục năng lực ở tab Mô-đun); màn phụ có nút "← tên tab" để quay lại. */
function WithSide({ main: Main, side, menu, ...p }: { main: ComponentType<any>; side: [string, ComponentType<any>, 'self'?][]; menu?: boolean } & Record<string, any>) {
  const [x, setX] = useState<number | null>(null)
  const m = x !== null ? side[x] : undefined
  if (m) { const C = m[1]; return m[2] === 'self' ? <C {...p} onBack={() => setX(null)} />
    : <><HeadAction><button type="button" onClick={() => setX(null)}>← {p.name ?? 'Quay lại'}</button></HeadAction><C {...p} /></> }
  const btns = side.map(([n], i) => <button key={n} type="button" onClick={() => setX(i)}>{n}</button>)
  return <><Main {...p} /><HeadAction>{menu ? <MoreMenu label="⋮">{btns}</MoreMenu> : btns}</HeadAction></>
}
const side = (main: ComponentType<any>, s: [string, ComponentType<any>, 'self'?][], menu?: boolean) => (p: any) => <WithSide {...p} main={main} side={s} menu={menu} />
const SchoolTrainingMonitor = (p: any) => <TrainingMonitorHub {...p} work />
const PlatformCompetencyTabs = (p: any) => <FramedTabs {...p} tabs={[['Hồ sơ năng lực', PH1_TABS.profiles],
  ['Đợt đánh giá', PH1_TABS.rounds], ['Khoảng thiếu hụt', CompetencyGapsPage],
  ['Dự giờ', (q: any) => <ObservationsPage {...q} mode="kdi" />], ['Chứng nhận', (q: any) => <ExternalCertsPage {...q} mode="kdi" />]]} />
const PlatformSupport = lazy(() => import('./pages/support/Support').then(m => ({ default: m.PlatformSupport })))
// Đợt 2 (025): triển khai khách hàng, danh mục gói, đơn đặt gói, thông báo hàng loạt, tích hợp
const PlatformRollout = lazy(() => import('./pages/platform/Rollout').then(m => ({ default: m.PlatformRollout })))
const CurriculumBooks = lazy(() => import('./pages/curriculum').then(m => ({ default: m.CurriculumBooks })))
const CurriculumProgress = lazy(() => import('./pages/curriculum').then(m => ({ default: m.CurriculumProgress })))
const YearPlan = lazy(() => import('./pages/curriculumPlan').then(m => ({ default: m.YearPlan })))
const Allocation = lazy(() => import('./pages/curriculumPlan').then(m => ({ default: m.Allocation })))
const Schedule = lazy(() => import('./pages/curriculumPlan').then(m => ({ default: m.Schedule })))
const AssignPrograms = lazy(() => import('./pages/curriculumPlan').then(m => ({ default: m.AssignPrograms })))
const ClassCoverage = lazy(() => import('./pages/curriculumPlan').then(m => ({ default: m.ClassCoverage })))
const DistTiersCatalog = lazy(() => import('./pages/dist/Tiers').then(m => ({ default: m.DistTiersCatalog })))
const DistPage = lazy(() => import('./pages/dist/Plans').then(m => ({ default: m.DistPage })))
const PlanVsActual = lazy(() => import('./pages/curriculumPlan').then(m => ({ default: m.PlanVsActual })))
// Chương trình giáo dục chuẩn: phiên bản, cấu trúc, yêu cầu cần đạt, duyệt / ban hành, gán cho trường (058)
const EduPrograms = lazy(() => import('./pages/eduPrograms').then(m => ({ default: m.EduPrograms })))
const eduPrograms = (mode: 'school' | 'authority' | 'platform') => (p: any) => <EduPrograms {...p} mode={mode} />
const EduProgramsPlatform = eduPrograms('platform')
// Danh mục môn học, gắn môn cho học phần (064)
const SubjectsCatalog = lazy(() => import('./pages/subjects').then(m => ({ default: m.SubjectsCatalog })))
const subjectsTab = (mode: 'school' | 'authority' | 'platform') => (p: any) => <SubjectsCatalog {...p} mode={mode} />
const SubjectsPlatform = subjectsTab('platform')
const eduProgramTabs = (mode: 'school' | 'authority') => {
  const tabs: [string, any][] = [['Chương trình', eduPrograms(mode)], ['Môn học', subjectsTab(mode)]]
  return (p: any) => <FramedTabs {...p} tabs={tabs} />
}
// Danh mục loại chương trình (CT1–CT4 và loại thêm sau): tên, mô tả, môn học, cấp học, thiết lập cho trường (062, 064, 147)
const EduLevelsCatalog = lazy(() => import('./pages/eduLevels').then(m => ({ default: m.EduLevelsCatalog })))
// Khung chương trình mới: loại → học phần → chủ đề theo khối; danh mục nhóm vật tư (147)
const MaterialGroupsCatalog = lazy(() => import('./pages/programFrame').then(m => ({ default: m.MaterialGroupsCatalog })))
const ModulesCatalog = lazy(() => import('./pages/programFrame').then(m => ({ default: m.ModulesCatalog })))
// Gói STEM theo khung chương trình: gói gồm chương trình, học phần nào theo khối; so sánh các gói (148)
const ProgramPackages = lazy(() => import('./pages/programPackages').then(m => ({ default: m.ProgramPackages })))
const SchoolPackages = lazy(() => import('./pages/schoolPackages').then(m => ({ default: m.SchoolPackages })))
// Tab PPCT chuẩn tạm ẩn (20/11): làm lại theo số tiết/tuần, phân phối cộng dồn theo số tiết các chủ đề thay vì chia đều 35 tuần
// const PpctStandard = lazy(() => import('./pages/ppctStandard').then(m => ({ default: m.PpctStandard })))
// Môn học (danh sách chung các đơn vị) nằm trong Danh mục; PH2_TABS khai báo bên dưới, chỉ đọc khi hiển thị
const SubjectsAllOrgs = (q: any) => { const S = PH2_TABS.subjects; return <S {...q} /> }
// Danh mục mở từ nút ⋯ của tab Loại chương trình. Mức độ phân phối tạm ẩn (03/12): chỉ màn phân phối cũ (đã bỏ khỏi menu) dùng; thêm lại vào CATALOG_TABS khi cần
const CATALOG_TABS: [string, ComponentType<any>][] = [['Môn học', SubjectsAllOrgs], ['Học phần', ModulesCatalog], ['Nhóm vật tư', MaterialGroupsCatalog], ['Cấp học & khối', EduLevelsCatalog], ['Khung năng lực', StudentFramework]]
void DistTiersCatalog
// Tab Loại chương trình (03/12): bảng các loại CT → chi tiết loại (thông tin + học phần, chủ đề theo khối); nút ⋯: Tất cả chủ đề, Danh mục
const ProgramTypes = lazy(() => import('./pages/programTypes').then(m => ({ default: m.ProgramTypes })))
const ProgramTypesTab = (p: any) => <ProgramTypes {...p} catalogs={CATALOG_TABS} />
const ProgressPlatform = (q: any) => <CurriculumProgress {...q} mode="platform" />
// Định mức vật tư theo bài / chủ đề, danh mục vật tư, dự trù, đề xuất điều chỉnh (059)
const MaterialNorms = lazy(() => import('./pages/materialNorms').then(m => ({ default: m.MaterialNorms })))
// Soạn giáo án theo mẫu, tiến trình dạy học, duyệt / xuất bản / phiên bản (060)
const TeacherLessonStudio = lazy(() => import('./pages/lessons/Studio').then(m => ({ default: m.TeacherLessonStudio })))
const SchoolLessons = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.SchoolLessons })))
const DeptLessons = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.DeptLessons })))
const DeptActivities = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.DeptActivities })))
const PlatformActivities = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.PlatformActivities })))
const SchoolLessonList = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.SchoolLessonList })))
const SchoolActsTab = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.SchoolActsTab })))
// Bài giảng theo chủ đề (191): trường 2 tab, giáo viên 2 tab Bài giảng · Hoạt động, của mình và kho chung cùng một danh sách
const SchoolLessonsPage = (p: any) => <FramedTabs {...p} tabs={[['Bài giảng của giáo viên', SchoolLessonList], ['Kho hoạt động', SchoolActsTab]]} />
const TeacherLessonsPage = (p: any) => <FramedTabs {...p} tabs={[['Bài giảng', TeacherLessonStudio], ['Hoạt động', (q: any) => <TeacherActivities {...q} only="mine" />]]} />
const PlatformLessonTemplates = lazy(() => import('./pages/lessons/Admin').then(m => ({ default: m.PlatformLessonTemplates })))
// Theo video demo Phân hệ 2 (23/10): Phân phối chương trình là một trang riêng (hướng dẫn 3 bước, số liệu, 3 tab).
// Theo dõi thực hiện và các màn PPCT cũ chuyển sang menu "Theo dõi Chương trình/Môn học".
// Phân phối chương trình theo tiết + tiến độ (057): cùng một màn cho trường / GV, Sở (soạn mẫu ban hành), KDI (mẫu dùng chung)
// 172: trường có tab "Bản phân phối của trường" (theo khối, dời tuần), giáo viên có "Lịch dạy STEM của tôi" (Đã dạy) đứng đầu
const TeacherPpct = lazy(() => import('./pages/ppct/TeacherPpct').then(m => ({ default: m.TeacherPpct })))
const SchoolProgress = lazy(() => import('./pages/ppct/ClassProgress').then(m => ({ default: m.SchoolProgress })))
const ppctTabs = (mode: 'school' | 'authority' | 'platform', extra: [string, ComponentType<any>][] = [], first: [string, ComponentType<any>][] = [], books?: ComponentType<any>) => {
  const tabs: [string, ComponentType<any>][] = [
    ...first,
    [mode === 'school' ? 'Kế hoạch năm' : 'Tổng quan theo khối', (q: any) => <YearPlan {...q} mode={mode} />],
    [mode === 'platform' ? 'Mẫu PPCT của KDI' : mode === 'authority' ? 'PPCT & mẫu ban hành' : 'Phân phối chương trình', books ?? ((q: any) => <CurriculumBooks {...q} mode={mode} />)],
    ['Phân bổ tiết', (q: any) => <Allocation {...q} mode={mode} />],
    ['Lịch dự kiến', (q: any) => <Schedule {...q} mode={mode} />],
    mode === 'school' ? ['Lớp × môn', (q: any) => <ClassCoverage {...q} />] : ['Gán cho trường', (q: any) => <AssignPrograms {...q} mode={mode} />],
    [mode === 'school' ? 'Tiến độ dạy' : 'Tiến độ các trường', (q: any) => <><PlanVsActual {...q} mode={mode} /><CurriculumProgress {...q} mode={mode} /></>],
    ...extra,
  ]
  return (p: any) => <TabbedPages {...p} tabs={tabs} />
}
// Theo dõi Chương trình/Môn học (cổng KDI)
const TRACK_TABS: [string, ComponentType<any>][] = [['Chương trình CT1–CT4', DeptPrograms], ['Môn học STEM', DeptSubjects],
  ['Tiến độ & yêu cầu cần đạt', ProgressPlatform], ['Kế hoạch so với thực tế', (q: any) => <PlanVsActual {...q} mode="platform" />], ['PPCT các trường', SysCurriculum]]
const PlatformProgramTrack = (p: any) => <TabbedPages {...p} tabs={TRACK_TABS} />
// Phân hệ 2 (100): cùng cách làm — danh sách chung tất cả đơn vị, sửa thẳng
const PH2_TABS = {
  edu: allOrgs(EduProgramsPlatform), subjects: allOrgs(SubjectsPlatform),
  lessons: allOrgs(SchoolLessons), elearning: allOrgs(ElearningManage),
}
// PPCT các đơn vị gộp vào danh sách bản phân phối (Nguồn: PPCT các đơn vị)
// Phân phối chương trình (170): Phân phối theo gói (Gói × Khối, phiên bản, phát hành); màn phân phối cũ giữ ở tab cuối
const PpctStdGrid = lazy(() => import('./pages/ppct/StdGrid').then(m => ({ default: m.StdGrid })))
const KdiAdjustments = lazy(() => import('./pages/ppct/KdiSchools').then(m => ({ default: m.KdiAdjustments })))
const KdiProgress = lazy(() => import('./pages/ppct/KdiSchools').then(m => ({ default: m.KdiProgress })))
// Phân phối theo trường (176, thay màn phân phối cũ): phân phối theo trường, trường tự tạo từ gói (KDI tạo giúp), KDI duyệt thì ban hành
const OrgPpctKdi = lazy(() => import('./pages/ppct/OrgPpct').then(m => ({ default: m.OrgPpctKdi })))
const OrgPpctSchool = lazy(() => import('./pages/ppct/OrgPpct').then(m => ({ default: m.OrgPpctSchool })))
const LeadPpct = (p: any) => <OrgPpctSchool {...p} author />
// FramedTabs: tab nằm trong khung trang, hàng tab và nút của màn cũ (Danh sách / Gán & áp dụng, + Tạo bản phân phối) không bị đẩy lên trên
// Tạm ẩn 3 tab (Phân phối theo gói, Phân phối của trường, Tiến độ các trường): bỏ tên khỏi DIST_HIDDEN để hiện lại
const DIST_HIDDEN = ['Phân phối theo gói', 'Phân phối của trường', 'Tiến độ các trường']
const DIST_TABS: [string, ComponentType<any>][] = [['Phân phối theo gói', PpctStdGrid], ['Phân phối của trường', KdiAdjustments], ['Tiến độ các trường', KdiProgress], ['Phân phối theo trường', OrgPpctKdi]]
const PlatformDistPage = (p: any) => <FramedTabs {...p} tabs={DIST_TABS.filter(t => !DIST_HIDDEN.includes(t[0]))} />
// Học liệu các đơn vị gộp vào Danh mục học liệu (Nguồn: Tất cả đơn vị)
const PlatformLibraryPage = framed(LibraryPage)
// Tổng quan phân hệ 1 (183): mục đầu menu Chương trình & học liệu của KDI
const Ph1OverviewKdi = lazy(() => import('./pages/ph1/Overview').then(m => ({ default: m.Ph1OverviewKdi })))
const Ph1OverviewDept = lazy(() => import('./pages/ph1/Overview').then(m => ({ default: m.Ph1OverviewDept })))
const PlatformPh1Overview = (p: any) => <FramedTabs {...p} tabs={[['Tổng quan', Ph1OverviewKdi]]} />
// Tổng quan chương trình của trường (188, chốt 04/12): khối, số tiết theo loại CT, việc cần làm, tiến độ theo tuần / lớp, sắp dạy
const Ph1OverviewSchool = lazy(() => import('./pages/ph1/OverviewSchool').then(m => ({ default: m.Ph1OverviewSchool })))
const SchoolPh1Overview = (p: any) => <FramedTabs {...p} tabs={[['Tổng quan', Ph1OverviewSchool]]} />
const DeptPh1Overview = (p: any) => <FramedTabs {...p} tabs={[['Tổng quan', Ph1OverviewDept]]} />
// Tổng quan chương trình của giáo viên (chốt 11/12): lớp mình dạy, tuần này dạy gì, việc cần làm, tiến độ theo lớp / tuần. Tổ trưởng chuyên môn dùng chung
const Ph1OverviewTeacher = lazy(() => import('./pages/ph1/OverviewTeacher').then(m => ({ default: m.Ph1OverviewTeacher })))
const TeacherPh1Overview = (p: any) => <FramedTabs {...p} tabs={[['Tổng quan', Ph1OverviewTeacher]]} />
const SchoolTopics = lazy(() => import('./pages/ph1/SchoolTopics').then(m => ({ default: m.SchoolTopics })))
// Trường › Chương trình giáo dục (15/12): "Đề xuất mua gói" là tab ngay cạnh Các gói STEM, không còn là mục menu riêng (PAGE_TAB giữ link cũ / thông báo)
const SchoolEduProgram = (p: any) => <FramedTabs {...p} tabs={[['Gói của trường', (q: any) => <SchoolPackages {...q} own />], ['Chủ đề theo khối', SchoolTopics], ['Các gói STEM', ProgramPackages], ['Đề xuất mua gói', PackageOrders]]} />
/** Trang cũ đã thành tab: tên trang cũ → [trang, tab, tab con] (link cũ, thông báo, nút "Đề xuất mua gói ›" trên thẻ gói) */
const PAGE_TAB: Record<string, [string, string, string?]> = { 'Đáp ứng chương trình': ['Báo cáo đào tạo', 'Đáp ứng chương trình'],
  'Đề xuất mua gói': ['Chương trình giáo dục', 'Đề xuất mua gói'] }
/** Riêng cổng KDI (menu đào tạo 18/12): trang cũ nay là tab (cổng trường, Sở còn trang cùng tên nên không đặt ở PAGE_TAB) */
const PLATFORM_TAB: Record<string, [string, string, string?]> = {
  'Trường áp dụng đào tạo': ['Chương trình đào tạo', 'Trường áp dụng'],
  'Mô-đun đào tạo': ['Chương trình đào tạo', 'Mô-đun'], 'Kiểm tra & luyện tập': ['Học liệu đào tạo', 'Đề kiểm tra'],
  'Giáo viên tham gia đào tạo': ['Kế hoạch & lịch đào tạo', 'Giáo viên tham gia'], 'Giám sát & kết quả đào tạo': ['Kế hoạch & lịch đào tạo', 'Đánh giá và kết quả'],
  'Giám sát đào tạo': ['Báo cáo đào tạo', 'Tổng hợp'], 'Lịch đào tạo': ['Kế hoạch & lịch đào tạo', 'Lịch đào tạo'],
  // 22/12: trang cũ về chứng nhận / kết quả thành tab, để bỏ khỏi LEGACY_PAGES
  'Chứng chỉ ngoài': ['Đánh giá năng lực nhà giáo', 'Chứng nhận'], 'Chứng chỉ': ['Kế hoạch & lịch đào tạo', 'Chứng nhận'], 'Chứng chỉ đào tạo': ['Kế hoạch & lịch đào tạo', 'Chứng nhận'], 'Đánh giá kết quả đào tạo': ['Kế hoạch & lịch đào tạo', 'Đánh giá và kết quả'],
  // 22/12: Khung năng lực nhà giáo chuyển sang Chương trình đào tạo (KDI soạn gói cạnh khung)
  'Danh mục năng lực': ['Chương trình đào tạo', 'Khung năng lực', 'Tiêu chí'], 'Khung năng lực nhà giáo': ['Chương trình đào tạo', 'Khung năng lực'],
}
/** Cổng Trường, Sở (menu đào tạo 18/12, cùng khuôn KDI): trang cũ nay là tab */
const ORG_TAB: Record<string, [string, string, string?]> = {
  'Kết quả & chứng chỉ': ['Kế hoạch đào tạo', 'Đánh giá và kết quả'], 'Giám sát đào tạo': ['Báo cáo đào tạo', 'Giám sát'],
  'Giám sát Đào tạo GV': ['Báo cáo đào tạo', 'Giám sát'], 'Lịch đào tạo': ['Kế hoạch đào tạo', 'Lịch đào tạo'],
  'Giáo viên tham gia đào tạo': ['Kế hoạch đào tạo', 'Giáo viên tham gia'],
  'Trường áp dụng đào tạo': ['Chương trình đào tạo', 'Trường áp dụng'],
  'Chứng chỉ': ['Kế hoạch đào tạo', 'Chứng nhận'], 'Chứng chỉ đào tạo': ['Kế hoạch đào tạo', 'Chứng nhận'], 'Đánh giá kết quả đào tạo': ['Kế hoạch đào tạo', 'Đánh giá và kết quả'],
}
/** Cổng Giáo viên (19/12): trang đào tạo cũ nay là tab của Đào tạo của tôi */
const TEACHER_TAB: Record<string, [string, string, string?]> = {
  'Lịch đào tạo': ['Đào tạo của tôi', 'Lịch đào tạo'], 'Đăng ký đào tạo': ['Đào tạo của tôi', 'Đăng ký'], 'Chứng chỉ đào tạo': ['Đào tạo của tôi', 'Chứng nhận'],
  'Bài giảng đào tạo': ['Đào tạo của tôi', 'Khoá đào tạo'],
}
/** Cổng Sở (242, chốt 21/12): Sở chỉ theo dõi, không còn mục Tổ chức đào tạo; link cũ về Báo cáo đào tạo › Giám sát */
const DEPT_TAB: Record<string, [string, string, string?]> = {
  'Kế hoạch đào tạo': ['Báo cáo đào tạo', 'Giám sát'], 'Kết quả & chứng chỉ': ['Báo cáo đào tạo', 'Giám sát'], 'Lịch đào tạo': ['Báo cáo đào tạo', 'Giám sát'],
  'Giáo viên tham gia đào tạo': ['Báo cáo đào tạo', 'Giám sát'], 'Đánh giá kết quả đào tạo': ['Báo cáo đào tạo', 'Giám sát'], 'Chứng chỉ đào tạo': ['Báo cáo đào tạo', 'Giám sát'],
}
const tabOf = (r: RoleKey, p: string) => (r === 'platform' ? PLATFORM_TAB[p] : r === 'department' ? DEPT_TAB[p] ?? ORG_TAB[p] : r === 'school_admin' ? ORG_TAB[p] : r === 'teacher' ? TEACHER_TAB[p] : undefined) ?? PAGE_TAB[p]
const PlatformElearningPage = framed(PH2_TABS.elearning)
function PlatformEduProgramsPage(p: any) {
  const [track, setTrack] = useState(false)
  void setTrack
  const back = <button type="button" onClick={() => setTrack(false)}>← Chương trình giáo dục</button>
  return track
    // Nút quay lại nằm ở góc hàng tab (như nút Theo dõi thực hiện), không chiếm một hàng riêng
    ? <FramedTabs {...p} tabs={TRACK_TABS} actions={back} />
    // Quay lại từ Phân phối chương trình (nút ở thẻ gói của trường): mở sẵn tab Trường áp dụng
    : <FramedTabs {...p} start={peekCtgdOpen() ? 'Trường áp dụng' : undefined} tabs={[['Loại chương trình', ProgramTypesTab], ['Gói STEM', ProgramPackages], ['Trường áp dụng', SchoolPackages]]}
      // Nút "Theo dõi thực hiện" tạm ẩn (màn theo dõi vẫn giữ, bật lại bằng actions khi cần)
      />
}
const PLATFORM_LESSON_TABS: [string, ComponentType<any>][] = [
  // Bài giảng KDI soạn và bài giảng giáo viên các trường soạn chung một danh sách, như Kho hoạt động (lọc Sở / tỉnh, đơn vị)
  ['Bài giảng', SysLessons], ['Kho hoạt động', PlatformActivities],
  // Giáo án tạm ẩn (PLAN_MODE): chỉ còn bài giảng, kho hoạt động và mẫu bài giảng
  ...(PLAN_MODE ? [['Giáo án các trường', PH2_TABS.lessons], ['Mẫu giáo án', allOrgs(PlatformLessonTemplates)]] as [string, ComponentType<any>][]
    : [['Mẫu bài giảng', SysLessonTemplates]] as [string, ComponentType<any>][])]
const PlatformLessonsPage = (p: any) => <FramedTabs {...p} tabs={PLATFORM_LESSON_TABS} />
const PlatformCatalog = lazy(() => import('./pages/platform/Catalog').then(m => ({ default: m.PlatformCatalog })))
const PlatformOrders = lazy(() => import('./pages/platform/Catalog').then(m => ({ default: m.PlatformOrders })))
const PlatformBroadcast = lazy(() => import('./pages/platform/Broadcast').then(m => ({ default: m.PlatformBroadcast })))
const PlatformIntegrations = lazy(() => import('./pages/platform/Integrations').then(m => ({ default: m.PlatformIntegrations })))
// S3 (029): phòng STEM & lịch phòng, thiết bị toàn hệ thống
const RoomsOverview = lazy(() => import('./pages/platform/Resources').then(m => ({ default: m.RoomsOverview })))
const ModuleUsage = lazy(() => import('./pages/platform/Modules').then(m => ({ default: m.ModuleUsage })))
const DefaultPermissions = lazy(() => import('./pages/platform/Modules').then(m => ({ default: m.DefaultPermissions })))
const PlatformSchools = lazy(() => import('./pages/platform/Schools').then(m => ({ default: m.PlatformSchools })))
const BrandingPage = lazy(() => import('./pages/branding').then(m => ({ default: m.BrandingPage })))
const ParentP = (n: string) => lazy(() => import('./pages/parent').then(m => ({ default: (m as any)[n] })))
const GuardiansPage = lazy(() => import('./pages/Guardians'))
const PARENT: PageMap = {
  'Ứng dụng di động': MobileAppPage,
  'Tổng quan': ParentP('ParentHome'), 'Lịch học': ParentP('ParentSchedule'), 'Chuyên cần của con': ParentP('ParentAttendance'),
  'Bài tập & điểm': ParentP('ParentAssignments'), 'Năng lực của con': ParentP('ParentCompetency'), 'Cài đặt & đồng ý': ParentP('ParentSettings'),
  'Khảo sát': lazy(() => import('./pages/surveys').then(m => ({ default: m.MySurveys }))),
  'Sự kiện': lazy(() => import('./pages/events').then(m => ({ default: m.MyEvents }))),
  'Dự án STEM': lazy(() => import('./pages/contest/Projects').then(m => ({ default: m.ParentProjects }))),
}
const StemIndexPage = lazy(() => import('./pages/department/StemIndex').then(m => ({ default: m.StemIndexPage })))
const IndexConfigPage = lazy(() => import('./pages/department/StemIndex').then(m => ({ default: m.IndexConfigPage })))
const ComparePage = lazy(() => import('./pages/department/StemIndex').then(m => ({ default: m.ComparePage })))
const EventManager = lazy(() => import('./pages/events').then(m => ({ default: m.EventManager })))
const MyEvents = lazy(() => import('./pages/events').then(m => ({ default: m.MyEvents })))
const ProjectsPage = lazy(() => import('./pages/contest/Projects').then(m => ({ default: m.ProjectsPage })))
const CompetitionsPage = lazy(() => import('./pages/contest/Competitions').then(m => ({ default: m.CompetitionsPage })))
const JudgingPage = lazy(() => import('./pages/contest/Judging').then(m => ({ default: m.JudgingPage })))
const JUDGE: PageMap = { 'Chấm thi': JudgingPage }
const DataExportPage = lazy(() => import('./pages/dataexport').then(m => ({ default: m.DataExportPage })))
const PlatformRevenue = lazy(() => import('./pages/platform/Revenue').then(m => ({ default: m.PlatformRevenue })))
const SupplyRequestsPage = lazy(() => import('./pages/stockflow').then(m => ({ default: m.SupplyRequestsPage })))
const TransfersPage = lazy(() => import('./pages/stockflow').then(m => ({ default: m.TransfersPage })))
const SuppliesPage = lazy(() => import('./pages/inventory').then(m => ({ default: m.SuppliesPage })))
const StocktakePage = lazy(() => import('./pages/inventory').then(m => ({ default: m.StocktakePage })))
const EquipmentOverview = lazy(() => import('./pages/platform/Resources').then(m => ({ default: m.EquipmentOverview })))
const CustomerSupport = lazy(() => import('./pages/support/Support').then(m => ({ default: m.CustomerSupport })))

const SchoolYears = lazy(() => import('./pages/settings/SchoolYears').then(m => ({ default: m.SchoolYears })))
const GeneralSettings = lazy(() => import('./pages/settings/General').then(m => ({ default: m.GeneralSettings })))
type PageMap = Record<string, ComponentType<any>>
const SCHOOL: PageMap = {
  'Dự án STEM': ProjectsPage,
  'Cuộc thi': CompetitionsPage,
  'Sự kiện': EventManager,
  'Đánh giá năng lực GV': SchoolCompetencyTabs,
  'Tổng quan đào tạo': ph2Overview('school'),
  // Menu đào tạo trường (chốt 18/12, cùng khuôn KDI): Giám sát, Đáp ứng chương trình là tab của Báo cáo đào tạo (ORG_TAB giữ link cũ)
  'Báo cáo đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Tổng hợp', TrainingReportPage], ['Giám sát', SchoolTrainingMonitor], ['Đáp ứng chương trình', ProgramReadinessPage], ['Theo năng lực', TrainingCompetencyReport]]} />,
  'Khảo sát': SurveyManager,
  'Năng lực học sinh': ClassCompetencies,
  'Dashboard Trường': Dashboard,
  'Giáo viên': framed(Teachers),
  'Lớp học': framed(Classes),
  'Quản lý Phòng STEM': Rooms,
  'Quản lý Thiết bị': Equipment,
  'Vật tư tiêu hao': SuppliesPage,
  'Đề xuất mua vật tư': SupplyRequestsPage,
  'Vận chuyển vật tư': TransfersPage,
  'Kiểm kê': StocktakePage,
  'Bảo hành thiết bị': Warranty,
  'Phân công giảng dạy': framed(Assignments),
  'Thời khóa biểu': Timetable,
  'Duyệt đăng ký dạy STEM': Registrations,
  'Học sinh': framed(Students),
  'Phụ huynh': GuardiansPage,
  'Tòa nhà & Tầng': Buildings,
  'Cấu hình tiết học': Periods,
  'Vai trò và phân quyền': Roles,
  'Tài khoản': Accounts,
  'Gói STEM': Packages,
  'Kế hoạch GD toàn trường': EduPlan,
  'Phân công GV dạy STEM': StemAssign,
  'Tổng quan chương trình': SchoolPh1Overview,
  // Mô hình mới (chốt 04/12): chỉ còn phân phối theo khối; 6 tab cũ (Bản phân phối cũ, Kế hoạch năm, Phân bổ tiết, Lịch dự kiến, Lớp × môn, Tiến độ dạy) ẩn khỏi menu trường
  'Phân phối chương trình': (p: any) => <FramedTabs {...p} tabs={[['Phân phối theo khối', OrgPpctSchool], ['Tiến độ dạy', SchoolProgress]]} />,   // Tiến độ dạy theo lớp (chốt 16/12)
  // Mô hình mới (chốt 04/12): gói của trường (chỉ xem) · chủ đề theo khối · danh mục gói KDI; gộp mục Gói STEM cũ
  'Chương trình giáo dục': SchoolEduProgram,
  'Hồ sơ Trường học': SchoolProfile,
  // PH2 · G4 mục 4: gói đào tạo của KDI, chỉ xem (thay màn chương trình cũ)
  'Chương trình đào tạo': (p: any) => <FramedTabs {...p} view="school" tabs={[['Gói đào tạo', TrainingPkgPage], ['Trường áp dụng', TrainingSchoolsPage]]} />,
  // Tổ chức đào tạo (chốt 18/12, khoá cũ "Kế hoạch đào tạo"): Đợt · Lịch · Giáo viên tham gia · Đánh giá và kết quả · Chứng nhận (tab riêng, chốt 22/12); bỏ Lớp học ảo (buổi trực tuyến có ở Lịch)
  'Kế hoạch đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Đợt đào tạo', SchoolTrainingPlans], ['Lịch đào tạo', TrainingCalendarPage], ['Giáo viên tham gia', SchoolParticipantsPage],
    ['Đánh giá và kết quả', TrainingResultsPage], ['Chứng nhận', TrainingCertificatesPage]]} />,
  'Lịch đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Lịch đào tạo', TrainingCalendarPage]]} />,
  // Học liệu đào tạo của trường (chốt 18/12): một tab Bài học, chỉ xem bài của gói đào tạo trường đang dùng
  'Học liệu đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Nội dung', SchoolTrainingLessons]]} />,
  'Chứng chỉ': TrainingCertificatesPage,
  'Đánh giá kết quả đào tạo': TrainingResultsPage,
  'Năm học & học kỳ': SchoolYears,   // chốt 08/12: gồm cả Ngày nghỉ & lễ của trường
  'Thiết lập chung': GeneralSettings,
  'Hộp phê duyệt': ApprovalInbox,
  'Quy trình phê duyệt': ApprovalWorkflows,
  'Đề xuất mua gói': PackageOrders,
  // Mô hình mới (chốt 04/12): học liệu theo gói của trường (chỉ xem); thay Kho học liệu dùng chung
  'Học liệu': (p: any) => <FramedTabs {...p} tabs={[['Học liệu', LibraryPage]]} />,
  'Phát hành học liệu': LibraryManage,
  'Định mức vật tư': MaterialNorms,
  'Bài giảng': SchoolLessonsPage,
  'Hỗ trợ từ KDI': CustomerSupport,
  'Ứng dụng di động': MobileAppPage,
  'Trợ lý AI': (p: any) => <AssistantPage {...p} onSaveQuiz={(i: any, m: any) => saveQuizToBank(p.orgId, i, m)} />,
  'E-learning & luyện thi': ElearningPage,
  'Ngân hàng câu hỏi': QuestionBank,
  'Buổi dạy & điểm danh': SchoolSessions,
  'Dashboard điểm danh': AttendanceDashboard,
  'Sao lưu & xuất dữ liệu': DataExportPage,
  'Giao diện & thương hiệu': BrandingPage,
}
const TEACHER: PageMap = {
  // Mô hình mới (chốt 05/12): lịch dạy STEM của tôi (ghi nhận đã dạy, mở học liệu); Chương trình giáo dục cũ → Học liệu (dạng thẻ, khối mình dạy, tuần này)
  // 207: Tổ trưởng chuyên môn có thêm tab soạn phân phối theo khối (gửi Ban giám hiệu duyệt)
  'Phân phối chương trình': (p: any) => <FramedTabs {...p} tabs={p.ppctLead ? [['Lịch dạy STEM của tôi', TeacherPpct], ['Phân phối theo khối', LeadPpct], ['Tiến độ dạy', SchoolProgress]] : [['Lịch dạy STEM của tôi', TeacherPpct]]} />,
  'Học liệu': (p: any) => <FramedTabs {...p} tabs={[['Học liệu', LibraryPage]]} />,
  'Ứng dụng di động': MobileAppPage,
  'Trợ lý AI': (p: any) => <AssistantPage {...p} onSaveQuiz={(i: any, m: any) => saveQuizToBank(p.orgId, i, m)} />,
  'E-learning & luyện thi': ElearningPage,
  'Ngân hàng câu hỏi': QuestionBank,
  'Dự án STEM': ProjectsPage,
  'Cuộc thi': CompetitionsPage,
  'Chấm thi': JudgingPage,
  'Sự kiện': MyEvents,
  'Tổng quan': TeacherHome,
  'Tổng quan chương trình': TeacherPh1Overview,
  'Kế hoạch giáo dục': TeacherSchedule,
  'Lớp giảng dạy': TeacherClasses,
  'Điểm danh': TeacherAttendance,
  'Đặt phòng STEM': TeacherBooking,
  'Bài tập': TeacherAssignments,
  'Chấm bài': framed(TeacherGrading),
  'Năng lực học sinh': ClassCompetencies,
  'Hồ sơ năng lực': TeacherCompetencyProfile,
  'Khảo sát': MySurveys,
  'Giáo dục STEM': TeacherClassroom,
  'Bài giảng': TeacherLessonsPage,
  'Soạn bài giảng': TeacherLessonsPage,
  'Hộp phê duyệt': ApprovalInbox,
  'Thư viện STEM': (p: any) => <TabbedPages {...p} tabs={[['Theo chương trình', LibraryPrograms], ['Kho học liệu', LibraryBrowse]]} />,
  'Định mức vật tư': MaterialNorms,
  // PH2 · PR D (13/12): một mục "Đào tạo của tôi"; các trang cũ giữ cho liên kết cũ (?dk= mở thẳng Đăng ký đào tạo)
  // 19/12: 7 tab → 5; Luyện tập, Bài giảng của trường mở bằng nút ở tab Khoá đào tạo (22/12, trước là Khoá học). Trang cũ (Lịch / Đăng ký / Chứng chỉ / Bài giảng đào tạo) về tab: TEACHER_TAB
  'Đào tạo của tôi': (p: any) => <FramedTabs {...p} tabs={[['Đợt của tôi', TeacherTrainingMine], ['Khoá đào tạo', side(TeacherTrainingLearn, [['Luyện tập', TeacherTrainingPractice], ['Bài giảng của trường', TeacherTrainingLessons]])],
    ['Lịch đào tạo', TeacherTrainingSchedule], ['Đăng ký', TeacherTrainingRegister],
    // 22/12: một tab Chứng chỉ gộp chứng nhận KDI + chứng chỉ ngoài
    ['Chứng nhận', (q: any) => <ExternalCertsPage {...q} mode="teacher" />]]} />,
  'Lịch đào tạo': TeacherTrainingSchedule,
  'Đăng ký đào tạo': TeacherTrainingRegister,
  'Chứng chỉ đào tạo': TeacherCertificates,
  'Bài giảng đào tạo': (p: any) => <TabbedPages {...p} tabs={[['Khoá đào tạo của tôi', TeacherTrainingLearn], ['Luyện tập', TeacherTrainingPractice], ['Bài giảng của trường', TeacherTrainingLessons]]} />,
  'Hỗ trợ từ KDI': CustomerSupport,
  'Kho hoạt động & Bài giảng': TeacherLessonsPage,
  'Học trước & tự học': TeacherSelfStudy,
}
const STUDENT: PageMap = {
  'E-learning & luyện thi': StudentElearning,
  'Dự án STEM': ProjectsPage,
  'Sự kiện': MyEvents,
  'Tổng quan': StudentHome,
  'Năng lực của em': StudentMyCompetencies,
  'Khảo sát': MySurveys,
  'Bài tập': StudentAssignments,
  'Lịch học': StudentSchedule,
  'Giáo dục STEM': StudentClassroom,
  'Chủ đề': StudentTopics,
  'Học trước & tự học': StudentSelfStudy,
  'Chuyên cần': StudentAttendance,
}
const DEPARTMENT: PageMap = {
  // Tổng quan chương trình của Sở / Phòng (chốt 05/12): như Tổng quan KDI, chỉ trường thuộc đơn vị, không gia hạn; bấm trường xem nhanh
  'Tổng quan chương trình': DeptPh1Overview,
  // Mô hình mới (chốt 05/12): Sở xem trường áp dụng, phân phối theo trường, học liệu theo gói đang dùng — chỉ xem
  'Phân phối chương trình': (p: any) => <FramedTabs {...p} tabs={[['Phân phối theo trường', OrgPpctKdi]]} />,
  'Chương trình giáo dục': (p: any) => <FramedTabs {...p} tabs={[['Trường áp dụng', SchoolPackages], ['Các gói STEM', ProgramPackages]]} />,
  'Học liệu': (p: any) => <FramedTabs {...p} tabs={[['Học liệu', LibraryPage]]} />,
  'Trợ lý AI': (p: any) => <AssistantPage {...p} onSaveQuiz={(i: any, m: any) => saveQuizToBank(p.orgId, i, m)} />,
  'E-learning & luyện thi': ElearningPage,
  'Ngân hàng câu hỏi': QuestionBank,
  'Dự án STEM': (p: any) => <ProjectsPage {...p} readOnly />,
  'Cuộc thi': CompetitionsPage,
  'Chấm thi': JudgingPage,
  'Sự kiện': EventManager,
  'Chỉ số STEM': StemIndexPage,
  'So sánh trường / địa bàn': ComparePage,
  'Bộ chỉ số': IndexConfigPage,
  'Dashboard toàn Sở': DeptDashboard,
  'KPI & Xếp hạng Xã/Phường': DeptWardKpi,
  'Cảnh báo & trường cần chú ý': DeptAlerts,
  'Giao chỉ tiêu': DeptTargets,
  'Khảo sát': SurveyManager,
  'Danh sách Trường': DeptSchools,
  'Dashboard điểm danh': AttendanceDashboard,
  'Chương trình CT1–CT5': DeptPrograms,
  'Theo dõi Môn học STEM': DeptSubjects,
  'Tổng quan đào tạo': ph2Overview('dept'),
  // Menu đào tạo Sở (chốt 18/12): 4 mục; Giám sát, Đáp ứng chương trình là tab của Báo cáo đào tạo
  'Báo cáo đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Tổng hợp', TrainingReportPage], ['Giám sát', TrainingMonitorHub], ['Đáp ứng chương trình', ProgramReadinessPage], ['Theo năng lực', TrainingCompetencyReport]]} />,
  'Đánh giá năng lực nhà giáo': AuthorityCompetencyTabs,
  'Chương trình đào tạo': (p: any) => <FramedTabs {...p} view="dept" tabs={[['Gói đào tạo', TrainingPkgPage], ['Trường áp dụng', TrainingSchoolsPage]]} />,   // G4 mục 4: như trường; số trường chỉ tính trường thuộc Sở
  // 242 (chốt 21/12): Sở chỉ theo dõi, bỏ mục Tổ chức đào tạo (Đợt, Lịch, Giảng viên, Kết quả); link cũ về Báo cáo › Giám sát (DEPT_TAB)
  'Hiệu quả Phòng STEM': DeptRoomEffect,
  'Phòng STEM & lịch phòng': RoomsOverview,
  'Thiết bị & kho': EquipmentOverview,
  'Sao lưu & xuất dữ liệu': DataExportPage,
  'Giao diện & thương hiệu': BrandingPage,
  'Ngày nghỉ & lễ': Holidays,
  'Báo cáo Bộ GD&ĐT': DeptReports,
  'Điều hành & Cấu hình': DeptAdmin,
  'Hộp phê duyệt': ApprovalInbox,
  'Quy trình phê duyệt': ApprovalWorkflows,
  'Phát hành học liệu': LibraryManage,
  'Kho học liệu dùng chung': LibraryBrowse,
  'Định mức vật tư': MaterialNorms,
  'Bài giảng': (p: any) => <FramedTabs {...p} tabs={[['Bài giảng', DeptLessons], ['Kho hoạt động', DeptActivities]]} />,
  'Hỗ trợ từ KDI': CustomerSupport,
}
// Cổng Quản trị nền tảng: chỉ nối các trang đọc được dữ liệu toàn hệ thống (trang nền tảng, trang cấp Sở, học liệu, phê duyệt, đào tạo).
// Mục menu không có ở đây hiện khung giao diện (PlannedPage); build xong phân hệ nào thì thêm trang vào đây.
const PLATFORM: PageMap = {
  'Dự án STEM': (p: any) => <ProjectsPage {...p} readOnly />,
  'Cuộc thi STEM': (p: any) => <CompetitionsPage {...p} platform />,
  'Chấm thi': JudgingPage,
  'Sự kiện': EventManager,
  'Chỉ số STEM (STEM Index)': (p: any) => <StemIndexPage {...p} platform />,
  'Điều hành toàn tỉnh': (p: any) => <StemIndexPage {...p} platform groupBy="department" />,
  'So sánh trường / địa bàn': ComparePage,
  'Bộ chỉ số': (p: any) => <IndexConfigPage {...p} platform />,
  'Dashboard tổng hợp': DeptDashboard,
  'Nghiệm thu & doanh thu': PlatformRevenue,
  'Sao lưu & xuất dữ liệu': (p: any) => <DataExportPage {...p} platform />,
  'Giao diện & thương hiệu': (p: any) => <BrandingPage {...p} platform />,
  'Tổng quan hệ thống': PlatformOverview,
  'Thiết lập chung': (p: any) => <GeneralSettings {...p} platform />,
  'Nhật ký hệ thống': PlatformAudit,
  'Cấu hình chung (năm học)': DeptAdmin,
  'Cây tổ chức': PlatformOrgs,
  'Người dùng & vai trò': PlatformUsers,
  'Lời mời': PlatformInvites,
  'Hộp phê duyệt': ApprovalInbox,
  'Quy trình phê duyệt': ApprovalWorkflows,
  'Thông báo': PlatformBroadcast,
  'Cơ sở giáo dục': DeptSchools,
  'Cơ sở triển khai': PlatformSchools,
  'Vai trò & quyền mặc định': DefaultPermissions,
  'Bảo mật tài khoản': PlatformSecurity,
  'Điều khoản & dữ liệu cá nhân': PlatformLegal,
  'Đánh giá năng lực nhà giáo': PlatformCompetencyTabs,
  'Đánh giá năng lực người học': ClassCompetencies,
  'Khảo sát': SurveyManager,
  'Vấn đề & phản hồi': PlatformSupport,
  'Thông tin khách hàng': PlatformCustomers,
  'Gói dịch vụ & hợp đồng': PlatformContracts,
  'Triển khai khách hàng': PlatformRollout,
  'Đơn đặt gói STEM': (p: any) => <TabbedPages {...p} tabs={[['Đơn đặt gói', PlatformOrders], ['Gói STEM của KDI', PlatformCatalog]]} />,
  'Tích hợp & dữ liệu': PlatformIntegrations,
  // 1. Đào tạo & đánh giá năng lực nhà giáo — làm lại theo khuôn Phân hệ 2 (kế hoạch: Chương trình → Kế hoạch & lịch → … → Giám sát)
  // Menu đào tạo KDI (chốt 18/12, bản gọn, theo khuôn PH1, không ⋮): một nhóm, 5 mục — Chương trình đào tạo (như Chương trình giáo dục) · Học liệu đào tạo (như Học liệu)
  //   · Tổ chức đào tạo · Báo cáo đào tạo · Đánh giá năng lực nhà giáo.
  //   Mỗi mục một hàng tab; màn phụ mở bằng nút chữ (side). Trang cũ thành tab: PLATFORM_TAB (link cũ, thông báo vẫn mở đúng tab).
  // Như Chương trình giáo dục PH1 (Loại chương trình → Gói STEM → Trường áp dụng), chốt 18/12: Mô-đun → Gói đào tạo → Trường áp dụng, mở vào Mô-đun.
  // Khung năng lực nhà giáo (Năng lực · Tiêu chí) là tab của Chương trình đào tạo (chốt 22/12, trước ở Đánh giá năng lực nhà giáo; Goi.tsx noMore)
  'Chương trình đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Mô-đun', TrainingModulesPage],
    ['Gói đào tạo', (q: any) => <TrainingPkgPage {...q} noMore />], ['Trường áp dụng', TrainingSchoolsPage], ['Khung năng lực', TeacherFrameworkOne]]} />,
  // Như Học liệu PH1 (chốt 18/12): Bài học (danh sách bài, cây Gói › Mô-đun, 5 phần) · Đề kiểm tra · Ngân hàng câu hỏi. Đề luyện cho GV, khuôn học liệu 27/10: bỏ khỏi giao diện
  'Học liệu đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Nội dung', TrainingKhoPage], ['Đề kiểm tra', TrainingExamList], ['Ngân hàng câu hỏi', QuestionBank]]} />,
  // Khoá cũ "Kế hoạch & lịch đào tạo", hiện tên Tổ chức đào tạo. Giảng viên: nút cạnh "+ Lập đợt". 22/12: Chứng nhận là tab riêng, Mẫu chứng nhận là nút ở tab đó
  'Kế hoạch & lịch đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Đợt đào tạo', side(PH1_TABS.plans, [['Giảng viên', PH1_TABS.trainers]])], ['Lịch đào tạo', PH1_TABS.cal],
    ['Giáo viên tham gia', TrainingParticipantsPage], ['Đánh giá và kết quả', TrainingResultsPage],
    ['Chứng nhận', side(TrainingCertificatesPage, [['Mẫu chứng nhận', CertTemplatesPage]])]]} />,
  // Giám sát (trùng Tổng hợp + Giáo viên tham gia) và Dự tính GV (137, chương trình giáo dục kiểu cũ): bỏ khỏi giao diện 18/12
  'Tổng quan đào tạo': ph2Overview('kdi'),
  'Báo cáo đào tạo': (p: any) => <FramedTabs {...p} tabs={[['Tổng hợp', allOrgs(TrainingReportPage)], ['Đáp ứng chương trình', PlatformReadiness], ['Kết quả bài kiểm tra', TrainingExamStats], ['Theo năng lực', TrainingCompetencyReport]]} />,
  // 2. Chương trình & học liệu
  // Theo file thiết kế Phân hệ 2: 2 tab chính; danh mục nhóm chương trình, cấp học gom vào tab "Danh mục"
  // Tạm thời: "Theo dõi Chương trình/Môn học" mở bằng nút góc trên phải của trang này (không còn là mục menu riêng)
  'Tổng quan chương trình': PlatformPh1Overview,
  'Chương trình giáo dục': PlatformEduProgramsPage,
  'Học liệu': PlatformLibraryPage,
  'Theo dõi chương trình CT1–CT5 (Môn học)': PlatformProgramTrack,
  // 3. Vật tư, thiết bị dạy & học
  'Thiết bị & vật tư': EquipmentOverview,
  'Kho & tồn kho': SuppliesPage,
  'Mua hàng & đề xuất vật tư': SupplyRequestsPage,
  'Vận chuyển vật tư': TransfersPage,
  'Cấp phát & bàn giao': (p: any) => <SuppliesPage {...p} initialTab="moves" />,
  'Kiểm kê': StocktakePage,
  'Phòng STEM & lịch phòng': RoomsOverview,
  'Hiệu quả sử dụng phòng STEM': DeptRoomEffect,
  // 4. Vận hành giảng dạy & đánh giá người học
  'Thời khóa biểu & xếp lịch': TimetableOverview,
  'Buổi dạy & điểm danh': AttendanceDashboard,
  // 5. Hệ thống quản lý vận hành
  'Báo cáo vận hành': DeptDashboard,
  'KPI & xếp hạng': DeptWardKpi,
  'Báo cáo cấp trên (Bộ GD&ĐT)': DeptReports,
  'Cảnh báo & trường cần chú ý': DeptAlerts,
  'Giao chỉ tiêu': DeptTargets,
  'Điều hành & cấu hình (Sở)': DeptAdmin,
  // 5.5–5.6: tên theo file rà soát, dùng lại màn chung
  'Tổ chức & phân quyền': (p: any) => <TabbedPages {...p} tabs={[['Cây tổ chức', PlatformOrgs], ['Người dùng & vai trò', PlatformUsers], ['Lời mời', PlatformInvites]]} />,
  'Nhật ký hoạt động': PlatformAudit,
  'Lộ trình triển khai': PlatformRollout,
  'Cấu hình chung (kỳ học...)': DeptAdmin,
  'Thuật ngữ chuẩn': TerminologyPage,
  'Ứng dụng di động & ngoại tuyến': MobileAppPage,
  'Trợ lý AI': PlatformAI,
  'E-learning & luyện thi': PlatformElearningPage,
  // Màn xem toàn hệ thống (gom dữ liệu tất cả trường, lọc theo Sở / trường) — pages/platform/SystemViews.tsx
  'Bảo hành & bảo trì thiết bị': SysWarranty,
  'Tòa nhà, tầng & tiết học': SysBuildings,
  'Nhà giáo & trợ giảng': SysTeachers,
  'Phân công giảng dạy': SysTeaching,
  'Người học': SysStudents,
  'Công cụ người học & phụ huynh': SysGuardians,
  'Kế hoạch giáo dục toàn trường': SysEduPlan,
  'Duyệt đăng ký dạy STEM': SysRegistrations,
  'Bài tập & chấm bài': SysHomework,
  'Phân phối chương trình': PlatformDistPage,
  // Menu KDI đổi tên thành 'Bài giảng' (05/12) cho khớp các vai trò; giữ tên cũ cho liên kết cũ
  'Bài giảng': PlatformLessonsPage,
  'Soạn bài giảng & kho hoạt động': PlatformLessonsPage,
  'Chứng chỉ đào tạo': (p: any) => <TabbedPages {...p} tabs={[['Chứng nhận', TrainingCertificatesPage], ['Mẫu chứng nhận', CertTemplatesPage]]} />,
}
const PLATFORM_LIVE = new Set(Object.keys(PLATFORM))
PLATFORM['Sơ đồ hệ thống'] = (p: any) => <SystemMap {...p} live={PLATFORM_LIVE} />
PLATFORM['Phân hệ & mức sử dụng'] = (p: any) => <ModuleUsage {...p} live={PLATFORM_LIVE} />
PLATFORM_LIVE.add('Phân hệ & mức sử dụng')
// Tên trang cũ (liên kết nội bộ của trang Sở) → tên trong menu Quản trị nền tảng
const PLATFORM_ALIAS: Record<string, string> = {
  'KPI & Xếp hạng Xã/Phường': 'KPI & xếp hạng', 'Thiết bị & kho': 'Thiết bị & vật tư', 'Hiệu quả Phòng STEM': 'Hiệu quả sử dụng phòng STEM',
  'Dashboard điểm danh': 'Buổi dạy & điểm danh', 'Thời khoá biểu & xếp lịch': 'Thời khóa biểu & xếp lịch',
  'Đánh giá năng lực giáo viên': 'Đánh giá năng lực nhà giáo', 'Kế hoạch đào tạo': 'Kế hoạch & lịch đào tạo',
  'Bài giảng đào tạo & lớp học ảo': 'Học liệu đào tạo',
  'Giám sát đào tạo nhà giáo': 'Giám sát đào tạo', 'Đánh giá kết quả đào tạo': 'Giám sát & kết quả đào tạo', 'Giám sát Đào tạo GV': 'Giám sát đào tạo', 'Lớp học ảo': 'Kế hoạch & lịch đào tạo',
}
export const PAGES: Partial<Record<RoleKey, PageMap>> = { school_admin: SCHOOL, teacher: TEACHER, student: STUDENT, department: DEPARTMENT, platform: PLATFORM, parent: PARENT, judge: JUDGE }
// Khi dev: mục menu không có trang (thường do sửa chuỗi mã trong NAV thay vì thêm LABEL — xem lib/nav.ts)
if (import.meta.env.DEV) (Object.keys(PAGES) as RoleKey[]).filter(r => r !== 'platform').forEach(r =>
  NAV[r].flatMap(g => g.items).filter(i => !PAGES[r]![i]).forEach(i => console.warn(`[menu] ${r}: "${i}" không có trang`)))

// Trang tra cứu chứng chỉ công khai (QR trên chứng chỉ): /?cc=<mã>, không cần đăng nhập
export default function App() {
  const cc = new URLSearchParams(location.search).get('cc')
  if (cc) return <Suspense fallback={null}><CertVerify token={cc} /></Suspense>
  return <AppMain />
}

function AppMain() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [recovery, setRecovery] = useState(false)
  const [checkin, setCheckin] = useState(() => new URLSearchParams(location.search).get('dd'))
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      setSession(s)
      if (e === 'PASSWORD_RECOVERY') setRecovery(true)   // mở từ liên kết "Quên mật khẩu"
    })
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return null
  if (!session) return <Login />
  // Quên mật khẩu; hoặc tài khoản mã lần đầu đăng nhập / vừa được trường đặt lại mật khẩu (bắt buộc đổi)
  if (recovery || mustChangePassword(session.user.user_metadata)) return <SetPassword forced={!recovery} onDone={() => setRecovery(false)} />
  // Quét QR điểm danh đào tạo: /?dd=<mã> (chưa đăng nhập thì đăng nhập xong mới điểm danh)
  const dd = /^\d{6}$/.test(checkin ?? '') ? checkin : null
  return <MfaGate key={session.user.id}><LegalGate>{dd
    ? <Suspense fallback={null}><CheckInLanding code={dd} onDone={() => { history.replaceState(null, '', location.pathname); setCheckin(null) }} /></Suspense>
    : <Shell session={session} />}</LegalGate></MfaGate>
}

function Shell({ session }: { session: Session }) {
  const access = useAccess(session)
  const home = usePlatformHome(session?.user.id)   // quản trị KDI: chọn vai trò xem (193); dải "Đang xem như" đã bỏ 11/12, về KDI qua menu tài khoản
  const [role, setRole] = useState<RoleKey | null>(null)
  const [page, setPage] = useState('')
  const [again, setAgain] = useState(0)   // bấm lại mục menu đang mở
  const [tabReq, setTabReq] = useState<{ tab: string; sub?: string; n: number } | null>(null)
  // Thu gọn menu thành dải biểu tượng; rê chuột vào dải thì menu bung ra đè lên nội dung (nhớ theo trình duyệt)
  // Màn hẹp: menu ẩn sẵn, nút ☰ mở ngăn trượt từ trái (menuOpen, không nhớ); dải biểu tượng chỉ dùng ở màn rộng
  const narrow = useNarrow()
  const [menuOpen, setMenuOpen] = useState(false)
  // Tên tab đang mở khi trang đang ở chi tiết (có nút ← .pdclose), để thanh trên ghi "Tên màn › Tên tab" (chốt 17/12)
  const [detailTab, setDetailTab] = useState('')
  useEffect(() => {
    const main = document.querySelector('main.main'); if (!main) return
    const read = () => {
      const tab = main.querySelector(':scope > .pframe > .pfhead [role="tab"][aria-selected="true"]')
      setDetailTab(main.querySelector('.pdclose') && tab ? (tab.firstChild?.textContent ?? tab.textContent ?? '').trim() : '')
    }
    read()
    const ob = new MutationObserver(read)
    ob.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected'] })
    return () => ob.disconnect()
  }, [page])
  const toggleRef = useRef<HTMLButtonElement>(null), closeRef = useRef<HTMLButtonElement>(null)
  const closeMenu = () => { setMenuOpen(false); setTimeout(() => toggleRef.current?.focus(), 0) }
  useEffect(() => { if (!narrow) setMenuOpen(false) }, [narrow])
  useEffect(() => {
    if (!menuOpen) return
    closeRef.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu() } }
    document.addEventListener('keydown', esc, true)   // đóng menu trước, không để Esc đóng luôn trang chi tiết bên dưới
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', esc, true); document.body.style.overflow = '' }
  }, [menuOpen])
  const [rail, setCollapsedS] = useState(() => { try { return localStorage.getItem('menu.rail') === '1' } catch { return false } })
  const collapsed = rail && !narrow
  const setCollapsed = (v: boolean) => { setCollapsedS(v); setFly(null); try { localStorage.setItem('menu.rail', v ? '1' : '0') } catch { /* bỏ qua */ } }
  // Menu thu gọn: rê chuột vào biểu tượng phân hệ thì hiện khung nổi liệt kê các mục con, bấm được như menu thường
  const [fly, setFly] = useState<{ key: string; top: number } | null>(null)
  const flyT = useRef(0)
  const flyOpen = (key: string, el: HTMLElement) => { clearTimeout(flyT.current); setFly({ key, top: el.getBoundingClientRect().top }) }
  const flyClose = (ms = 180) => { clearTimeout(flyT.current); flyT.current = window.setTimeout(() => setFly(null), ms) }
  // Menu mở từng mục (accordion): mặc định chỉ mở phân hệ / nhóm chứa trang đang xem, các mục khác thu gọn;
  // bấm một mục thì mục đó mở và các mục cùng cấp đóng lại. Không nhớ qua lần tải trang; chuyển trang thì về mặc định theo trang mới.
  const [acc, setAcc] = useState<{ page: string; top: string | null; sub: string | null } | null>(null)
  const [teachers, setTeachers] = useState<{ id: string; full_name: string; profile_id: string | null }[]>([])
  const [actingTeacher, setActingTeacher] = useState<string | null>(null)
  const [students, setStudents] = useState<{ id: string; full_name: string; profile_id: string | null; classes: { name: string } | null }[]>([])
  const [actingStudent, setActingStudent] = useState<string | null>(null)
  const [changingPw, setChangingPw] = useState(false)
  const [teaching, setTeaching] = useState<TeachStart | null>(null)   // màn Dạy trên lớp phủ lên trang đang mở (230)
  const yrs = useYears(access.profile?.org_id)
  // 208: soạn phân phối theo quyền Chỉnh sửa "Phân phối chương trình" của vai trò (Tổ trưởng chuyên môn mặc định có);
  // quản trị trường xem thử cổng Giáo viên thì không tính (dùng Xem như Tổ trưởng chuyên môn)
  const [ppctCan, setPpctCan] = useState(false)
  useEffect(() => {
    const org = access.profile?.org_id
    if (!org || access.isAdmin) { setPpctCan(false); return }
    supabase.rpc('ppct_org_can', { p_org: org }).then(({ data }) => setPpctCan(data === true))
  }, [access.profile?.org_id, access.isAdmin])
  const settings = useSettings(access.profile?.org_id ?? null)
  applyLevelLabels(settings)

  const views: RoleKey[] = access.portals

  useEffect(() => {
    if (!access.loading && !role && views.length) {
      // Tải lại trang: mở lại đúng trang đang xem (lưu trong lịch sử trình duyệt) nếu vẫn còn quyền
      const st0 = (history.state ?? {}) as { role?: RoleKey; page?: string }, st = { ...st0, page: st0.page && renamedPage(st0.page) }
      const keep = st.role && views.includes(st.role) && NAV[st.role].some(g => g.items.includes(st.page ?? ''))
      // Link mời đăng ký đào tạo (?dk=<kế hoạch>): mở thẳng mục Đăng ký đào tạo của giáo viên
      const dk = new URLSearchParams(location.search).get('dk') && views.includes('teacher') && NAV.teacher.some(g => g.items.includes('Đào tạo của tôi'))
      // Quét QR vào lớp (?pin=…, 230): mở thẳng Giáo dục STEM của học sinh; màn đó tự vào lớp
      const pin = new URLSearchParams(location.search).get('pin') && views.includes('student')
      // Vừa chọn "Xem với vai trò" (193): history.state chỉ có vai trò → mở trang đầu của giao diện đó
      const r0: RoleKey = st.role && views.includes(st.role) ? st.role : views[0]
      const r = pin ? 'student' : dk ? 'teacher' : keep ? st.role! : r0, p = pin ? 'Giáo dục STEM' : dk ? 'Đào tạo của tôi' : keep ? st.page! : NAV[r0][0].items[0]
      if (dk) setTabReq({ tab: 'Đăng ký', n: 1 })   // 19/12: Đăng ký là tab của Đào tạo của tôi
      navigatePage(r, p, true); setRole(r); setPage(p)
    }
  }, [access.loading, views.length])

  // Nút Back/Forward của trình duyệt: chuyển giữa các trang đã mở trong ứng dụng
  useEffect(() => {
    onHistoryPage(s => {
      const r = s.role as RoleKey | undefined
      s = { ...s, page: s.page && renamedPage(s.page) }
      if (r && s.page && views.includes(r) && NAV[r].some(g => g.items.includes(s.page!))) { setRole(r); setPage(s.page) }
    })
    return () => onHistoryPage(null)
  }, [views.join(',')])

  useEffect(() => {
    if (access.profile?.org_id) supabase.from('teachers').select('id, full_name, profile_id').order('full_name').then(({ data }) => setTeachers(data ?? []))
    // Học sinh: hồ sơ của chính mình; quản trị: danh sách để xem thử giao diện học sinh
    if (access.profile?.org_id && access.portals.includes('student'))
      supabase.from('students').select('id, full_name, profile_id, classes(name)').order('student_code').then(({ data }) => setStudents((data as any) ?? []))
  }, [access.profile?.org_id, access.portals.length, role])   // role: đổi sang Giáo viên / Học sinh thì lấy lại danh sách vừa thêm
  // Xem như (10/12): giáo viên / học sinh đã chọn ở menu tài khoản, nhớ qua lần tải lại trang
  useEffect(() => {
    const p = getPersona(), org = access.profile?.org_id
    if (!org || p.org !== org) return
    if (p.teacher && teachers.some(t => t.id === p.teacher)) setActingTeacher(p.teacher)
    if (p.student && students.some(x => x.id === p.student)) setActingStudent(p.student)
  }, [teachers, students, access.profile?.org_id])
  const pickTeacher = (id: string) => { setActingTeacher(id); patchPersona({ org: access.profile?.org_id ?? undefined, teacher: id }) }
  const pickStudent = (id: string) => { setActingStudent(id); patchPersona({ org: access.profile?.org_id ?? undefined, student: id }) }

  // Tự đăng xuất khi không thao tác (cài đặt ở Bảo mật tài khoản)
  useEffect(() => {
    if (!access.idleMinutes) return
    let last = Date.now()
    const touch = () => { last = Date.now() }
    const ev = ['mousemove', 'keydown', 'click', 'touchstart', 'scroll']
    ev.forEach(e => window.addEventListener(e, touch, { passive: true }))
    const t = setInterval(() => { if (Date.now() - last > access.idleMinutes * 60000) supabase.auth.signOut() }, 30000)
    return () => { ev.forEach(e => window.removeEventListener(e, touch)); clearInterval(t) }
  }, [access.idleMinutes])

  const brand = useBranding(access.profile?.org_id, !!role && role !== 'platform')

  // Trang con mở trang khác (vd. PlanDetail → Thiết lập chung) qua sự kiện 'go-page'
  const goRef = useRef<(p: string) => void>(() => {})
  useEffect(() => { const f = (e: Event) => goRef.current((e as CustomEvent<string>).detail); window.addEventListener('go-page', f); return () => window.removeEventListener('go-page', f) }, [])
  if (access.loading) return null
  if (changingPw) return <SetPassword onDone={() => setChangingPw(false)} />
  if (access.profile?.locked_at) {
    return (
      <div className="login"><form onSubmit={e => e.preventDefault()}>
        <img src={logo} alt="KDI education" /><h1>Tài khoản đã bị khoá</h1>
        <p>Tài khoản <b>{(session.user.user_metadata?.login as string | undefined) ?? session.user.email}</b> đã bị khoá{access.profile.locked_reason ? `: ${access.profile.locked_reason}` : ''}. Liên hệ KDI Education để được hỗ trợ.</p>
        <button type="button" onClick={() => supabase.auth.signOut()}>Đăng xuất</button>
      </form></div>
    )
  }
  if (!access.profile?.org_id || views.length === 0) {
    return (
      <div className="login"><form onSubmit={e => e.preventDefault()}>
        <img src={logo} alt="KDI education" /><h1>Đang chờ cấp quyền</h1>
        <p>Tài khoản <b>{(session.user.user_metadata?.login as string | undefined) ?? session.user.email}</b> chưa được gán vào trường hoặc chưa có vai trò. Hãy nhờ quản trị trường gán trong mục Tài khoản.</p>
        {access.orgs.filter(o => !o.active).length > 0 && <>
          <p>Bạn có vai trò ở các đơn vị sau, chọn để vào làm việc:</p>
          {access.orgs.filter(o => !o.active).map(o => (
            <button type="button" key={o.org_id} className="primary" onClick={() => switchOrg(o.org_id)}>{o.name}</button>
          ))}
        </>}
        <button type="button" onClick={() => supabase.auth.signOut()}>Đăng xuất</button>
      </form></div>
    )
  }
  if (!role) return null

  // Tất cả lần đổi trang đi qua show() để ghi vào lịch sử trình duyệt
  // Đang có thay đổi chưa lưu thì hỏi trước; bấm lại mục đang mở thì về màn đầu của mục đó (đóng trang chi tiết)
  const show = (r: RoleKey, p0: string) => { if (!mayLeave()) return
    setMenuOpen(false)
    let p = renamedPage(p0); const al = tabOf(r, p); if (r === role && p === page) setAgain(n => n + 1)
    if (al && NAV[r].some(g => g.items.includes(al[0]))) { p = al[0]; setTabReq(t => ({ tab: al[1], sub: al[2], n: (t?.n ?? 0) + 1 })) } else setTabReq(null)
    navigatePage(r, p); setRole(r); setPage(p) }
  const changeRole = (r: RoleKey) => show(r, NAV[r][0].items[0])
  // Mở một trang từ thông báo (có thể ở giao diện khác)
  const openFrom = (portal: RoleKey | null, target: string) => {
    const p = portal && views.includes(portal) ? portal : role
    if (!NAV[p].some(g => g.items.includes(tabOf(p, target)?.[0] ?? target))) return
    show(p, target)
  }
  const myTeacher = teachers.find(t => t.profile_id === session.user.id)?.id ?? null
  const teacherId = role === 'teacher' ? (access.isAdmin ? actingTeacher ?? teachers[0]?.id ?? null : myTeacher) : null
  const myStudent = students.find(s => s.profile_id === session.user.id)?.id ?? null
  const studentId = role === 'student' ? (access.isAdmin ? actingStudent ?? students.find(s => s.classes?.name === 'Lớp 9A')?.id ?? students[0]?.id ?? null : myStudent) : null

  // Mục được vai trò xem (không xét gói) và mục có trong gói. Cổng Trường/Sở: mục chưa có trong gói hiện mờ;
  // cổng khác: ẩn hẳn như trước.
  // 207: Tổ trưởng chuyên môn (vai trò thật, hoặc quản trị đang Xem như) soạn phân phối ở cổng Giáo viên
  const asLead = access.isAdmin && role === 'teacher' && getPersona().school === 'ttcm'
  const ppctLead = role === 'teacher' && (ppctCan || asLead)
  const roleOk = (i: string) => role !== 'school_admin' || !MODULE_OF[i] || access.permitted(MODULE_OF[i])
  const inPlan = (i: string) => role === 'platform' || !ENT_MODULE_OF[i] || access.entitled(ENT_MODULE_OF[i])
  const locked = new Set(NAV[role].flatMap(g => g.items).filter(i => UPSELL_PORTALS.has(role) && roleOk(i) && !inPlan(i)))
  // Thiết lập chung › Tên & menu: tên, thứ tự, ẩn/hiện (KDI mặc định, trường tự chỉnh); "Thiết lập chung" không ẩn được
  const menu = menuOf(settings, role)
  // Tên hệ thống: đặt ở Thiết lập chung › Menu (từng cổng); cổng khách hàng ưu tiên tên trong thương hiệu
  const appTitle = role === 'platform' ? menu.title || PLATFORM_TITLE : brand?.display_name ?? (menu.title || DEFAULT_TITLE)
  if (document.title !== appTitle) document.title = appTitle
  const lab = (i: string) => menu.labels[i] || labelOf(role, i)
  // Phân hệ 1 (Chương trình & học liệu) và 2 (Đào tạo nhà giáo / Đào tạo GV): tên bấm được không gạch dưới (index.css, .main[data-ph])
  const inGroup = (t: (title: string) => boolean) => NAV[role].some(g => t(g.title) && g.items.includes(page))
  const ph = inGroup(t => t.includes('Chương trình & học liệu')) ? '1'
    : inGroup(t => t.includes('Đào tạo & đánh giá năng lực nhà giáo') || t === 'Đào tạo giáo viên') ? '2' : undefined
  // Giao diện chuẩn (CLAUDE.md): phân hệ 1 và mọi trang mới; màn cũ phân hệ 2–5 giữ nguyên (lib/uiStd.ts)
  const std = isStdPage(page, ph, role)
  const groups = NAV[role]
    .map(g => ({ ...g, label: menu.groups[g.title] || g.title,
      items: orderItems(g.items, menu.order[g.title]).filter(i => roleOk(i) && (inPlan(i) || locked.has(i)) && (i === 'Thiết lập chung' || !menu.hidden.includes(i))) }))
    .filter(g => g.items.length)
  // Gom các nhóm cùng phân hệ (section) thành một khối cây: phân hệ → nhóm con → mục
  const blocks: { section?: string; groups: typeof groups }[] = []
  groups.forEach(g => {
    const last = blocks[blocks.length - 1]
    if (g.section && last?.section === g.section) last.groups.push(g)
    else blocks.push({ section: g.section, groups: [g] })
  })
  const blockKey = (b: typeof blocks[number]) => b.section ? role + '§' + b.section : role + ':' + b.groups[0].title
  const homeB = blocks.find(b => b.groups.some(g => g.items.includes(page)))
  const homeG = homeB?.section ? homeB.groups.find(g => g.items.includes(page)) : undefined
  const cur = acc && acc.page === page ? acc : { page, top: homeB ? blockKey(homeB) : null, sub: homeG ? role + ':' + homeG.title : null }
  const isShut = (key: string, sub: boolean) => (sub ? cur.sub : cur.top) !== key
  const toggleGroup = (key: string, sub: boolean) => setAcc({ ...cur, ...(sub ? { sub: isShut(key, true) ? key : null } : { top: isShut(key, false) ? key : null }) })
  const Page: ComponentType<any> | undefined = PAGES[role]?.[page] ?? (role === 'platform' ? PlannedPage : undefined)
  const goPage = (p: string) => show(role, role === 'platform' ? PLATFORM_ALIAS[p] ?? p : p)
  goRef.current = goPage
  // Vai trò đang xem, ghi kèm góp ý trên trang (203): "Ban giám hiệu · Trường X", "Giáo viên · Nguyễn A"
  const actingLabel = (() => {
    const at = access.orgs.find(o => o.active)
    const who = role === 'teacher' && access.isAdmin ? teachers.find(t => t.id === teacherId)?.full_name : role === 'student' && access.isAdmin ? students.find(s => s.id === studentId)?.full_name : null
    return [ROLE_LABEL[role], home && at && at.org_id !== home ? at.name : role !== 'platform' ? at?.name : null, who].filter(Boolean).join(' · ')
  })()
  // Tài khoản mã: hiện tên đăng nhập thay cho email nội bộ
  const email = (session.user.user_metadata?.login as string | undefined) ?? session.user.email ?? ''

  return (
    <div className={'app' + (collapsed ? ' collapsed' : '') + (narrow ? ' narrow' : '') + (menuOpen ? ' menuopen' : '')}>
      {menuOpen && <div className="sideback" onClick={closeMenu} aria-hidden="true" />}
      <nav className="side" id="sidemenu" aria-label="Menu chính">
        {/* Logo, tên hệ thống và ô tìm chức năng đứng yên khi cuộn menu */}
        <div className="sidetop"><div className="sidebrand">
          {brand?.logo_dark ? <img src={brand.logo_dark} alt={brand.display_name ?? 'Logo'} /> : brand?.logo ? <img src={brand.logo} alt={brand.display_name ?? 'Logo'} className="onchip" /> : <img src={logoWhite} alt="KDI education" className="kdilogo" />}
          <b>{role === 'platform' ? appTitle : ROLE_LABEL[role]}</b>
          {narrow && <button type="button" className="sideclose" ref={closeRef} aria-label="Đóng menu" onClick={closeMenu}><Icon n="x" size={20} /></button>}
        </div>
        <div className="sidesearch">
          <MenuSearch entries={groups.flatMap(g => g.items.map(item => ({ item, label: lab(item), group: g.section ? `${g.section} › ${g.label}` : g.label })))} onGo={i => show(role, i)}
            beforeFocus={() => { if (narrow) setMenuOpen(true); else if (collapsed) setCollapsed(false) }} />
          <button type="button" className="sidesearchmini" aria-label="Tìm chức năng (Ctrl K)" title="Tìm chức năng (Ctrl K)"
            onClick={() => { setCollapsed(false); setTimeout(() => (document.querySelector('.sidesearch input') as HTMLInputElement | null)?.focus(), 60) }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg></button>
        </div></div>
        {blocks.map(b => {
          // Một nhóm thường, hoặc một phân hệ (cấp 1) chứa các nhóm con (cấp 2)
          const head = (key: string, title: string, items: string[], sub = false, label = title) => {
            const shut = isShut(key, sub)
            return (
              <button className={'grouphead' + (sub ? ' subhead' : '') + (shut ? ' shut' : '') + (!sub && fly?.key === key ? ' flyon' : '')} aria-expanded={!shut}
                onClick={e => { if (collapsed && !sub) { fly?.key === key ? setFly(null) : flyOpen(key, e.currentTarget) } else toggleGroup(key, sub) }}
                onMouseEnter={e => { if (collapsed && !sub) flyOpen(key, e.currentTarget) }} onMouseLeave={() => { if (collapsed && !sub) flyClose() }}
                onFocus={e => { if (collapsed && !sub && e.currentTarget.matches(':focus-visible')) flyOpen(key, e.currentTarget) }}
                aria-controls={'grp-' + key.replace(/[^\p{L}\p{N}]+/gu, '-')}>
                {!sub && <NavIcon title={title} />}<span>{label}
                  {items.length > 0 && items.every(i => locked.has(i)) && <small className="locknote">Chưa có trong gói</small>}</span>
                {shut && items.includes(page) && <i className="dot" aria-label="Đang mở trang trong nhóm này" />}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )
          }
          const list = (key: string, items: string[], sub = false) => (
            <div id={'grp-' + key.replace(/[^\p{L}\p{N}]+/gu, '-')} hidden={isShut(key, sub)}>
              {items.map(i => <button key={i} className={(i === page ? 'on' : '') + (locked.has(i) ? ' locked' : '')} onClick={() => show(role, i)}
                title={locked.has(i) ? 'Chưa có trong gói dịch vụ của đơn vị' : undefined}>
                {lab(i)}{role === 'platform' && !PLATFORM_LIVE.has(i) && i !== 'Sơ đồ hệ thống' && <small className="navtag">Khung</small>}
                {locked.has(i) && <svg className="navlock" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Chưa có trong gói"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>}
              </button>)}
            </div>
          )
          if (!b.section) {
            const key = role + ':' + b.groups[0].title
            return <div key={key} className="navgroup">{head(key, b.groups[0].title, b.groups[0].items, false, b.groups[0].label)}{list(key, b.groups[0].items)}</div>
          }
          const key = role + '§' + b.section
          const all = b.groups.flatMap(g => g.items)
          return (
            <div key={key} className="navgroup">
              {head(key, b.section, all)}
              <div id={'grp-' + key.replace(/[^\p{L}\p{N}]+/gu, '-')} hidden={isShut(key, false)} className="navsub">
                {b.groups.map(g => {
                  const k = role + ':' + g.title
                  return <div key={k}>{head(k, g.title, g.items, true, g.label)}{list(k, g.items, true)}</div>
                })}
              </div>
            </div>
          )
        })}
        <div className="sidefoot">
          <button type="button" className="sidecollapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'} title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />{collapsed ? <path d="m13 10 2 2-2 2" /> : <path d="m15 10-2 2 2 2" />}</svg>
            <span>{collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}</span></button>
        </div>
      </nav>
      {collapsed && fly && (() => {
        const b = blocks.find(x => (x.section ? role + '§' + x.section : role + ':' + x.groups[0].title) === fly.key)
        if (!b) return null
        const item = (i: string) => <button key={i} type="button" className={(i === page ? 'on' : '') + (locked.has(i) ? ' locked' : '')} onClick={() => { setFly(null); show(role, i) }}>{lab(i)}</button>
        return <div className="sidefly" role="menu" aria-label={b.section ?? b.groups[0].label} style={{ top: Math.max(8, Math.min(fly.top, window.innerHeight - 80)) }}
          onMouseEnter={() => clearTimeout(flyT.current)} onMouseLeave={() => flyClose()}
          ref={el => { if (el) { const r = el.getBoundingClientRect(); if (r.bottom > window.innerHeight - 8) el.style.top = Math.max(8, window.innerHeight - 8 - r.height) + 'px' } }}>
          <div className="sideflyh">{b.section ?? b.groups[0].label}</div>
          {b.section ? b.groups.map(g => <div key={g.title} className="sideflyg"><small>{g.label}</small>{g.items.map(item)}</div>) : b.groups[0].items.map(item)}
        </div>
      })()}
      <div className="content">
        <header className="top">
          <button className="toggle" ref={toggleRef} onClick={() => setMenuOpen(true)} aria-label="Mở menu" title="Mở menu" aria-expanded={menuOpen} aria-controls="sidemenu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          {/* Thanh trên (chốt 17/12): chỉ tên màn, không nút nhà, không tên phân hệ (đã có ở menu trái); rê chuột thấy phân hệ.
              Đang mở chi tiết từ một tab thì ghi thêm "› tên tab" (chốt 17/12, cách B); bấm tên màn hoặc tên tab để quay về danh sách. */}
          {(() => {
            const g = groups.find(x => x.items.includes(page))
            const back = () => (document.querySelector('main .pdclose') as HTMLElement | null)?.click()
            return <nav className="crumb" aria-label="Vị trí" title={g ? (g.section ?? g.label) + ' › ' + lab(page) : undefined}>
              <b className="crumbcur" onClick={back}>{lab(page)}</b>
              {detailTab && <><span className="crumbsep" aria-hidden="true">›</span><span className="crumbtab" onClick={back}>{detailTab}</span></>}
            </nav>
          })()}
          <span className="topgap" />
          {/* Năm học / học kỳ (chốt 10/12): lên thanh trên cùng, chỉ hiện ở màn dùng; màn theo năm học chỉ chọn năm */}
          {(() => { const m = yearMode(role, page); return m && <TermChip mode={m} years={yrs.years} year={yrs.year} onSelect={yrs.select}
            onManage={role === 'school_admin' && access.canView('periods') ? () => show(role, 'Năm học & học kỳ') : undefined} /> })()}
          <div className="user">
            {!narrow && <FontSize />}
            <Bell open={openFrom} portals={views} orgId={access.profile.org_id} />
            <UserMenu extra={narrow && <FontSize inline />} name={access.profile.full_name} email={email}
              roleLabel={access.roles.map(r => r.name).join(', ') || ROLE_LABEL[role]}
              orgs={access.orgs} views={views.map(v => ({ key: v, label: ROLE_LABEL[v] }))} view={role} onView={k => changeRole(k as RoleKey)} home={home}
              cast={home ? { teachers: teachers.map(t => ({ id: t.id, label: t.full_name })), students: students.map(x => ({ id: x.id, label: `${x.full_name}${x.classes?.name ? ` · ${x.classes.name}` : ''}` })),
                teacher: actingTeacher ?? teachers[0]?.id ?? null, student: actingStudent ?? students[0]?.id ?? null, onTeacher: pickTeacher, onStudent: pickStudent } : null}
              acting={access.isAdmin && role === 'teacher' ? { label: 'Xem với tư cách giáo viên', value: teacherId ?? '', options: teachers.map(t => ({ id: t.id, label: t.full_name })), onChange: pickTeacher }
                : access.isAdmin && role === 'student' ? { label: 'Xem với tư cách học sinh', value: studentId ?? '', options: students.map(s => ({ id: s.id, label: `${s.classes?.name ?? ''} · ${s.full_name}` })), onChange: pickStudent }
                : null}
              onPassword={() => setChangingPw(true)} onSignOut={() => supabase.auth.signOut()} />
          </div>
        </header>
        <main className="main" data-ph={ph} data-ui={std ? 'std' : undefined}><ProDefault.Provider value={!!ph || std}><PageCtx.Provider value={page}><CatalogLists />
          <div className="pagehead" data-group={groups.find(g => g.items.includes(page))?.label}><h1>{lab(page)}</h1><PageButtons page={page} title={lab(page)} go={goPage} /></div>
          {locked.has(page) ? <LockedModule name={lab(page)} phase={PHASE_OF[ENT_MODULE_OF[page]] ?? null} entitlement={access.entitlement} go={goPage} />
            : Page ? <GoCtx.Provider value={goPage}><QAudCtx.Provider value={ph === '2' ? 'teacher' : 'student'}><TeachCtx.Provider value={role === 'teacher' ? setTeaching : null}><Suspense fallback={<p className="sub">Đang tải…</p>}><Page key={page + (again ? '~' + again : '') + (yrs.year?.id ?? '') + (studentId ?? '') + (tabReq ? '#' + tabReq.n : '')} {...(tabReq ? { start: tabReq.tab, subStart: tabReq.sub } : {})} ppctLead={ppctLead} teacherId={teacherId} studentId={studentId} orgId={access.profile.org_id} userName={access.profile.full_name} go={goPage} name={page}
            year={yrs.year} years={yrs.years} reloadYears={yrs.reload} selectYear={yrs.select} /></Suspense></TeachCtx.Provider></QAudCtx.Provider></GoCtx.Provider> : <p className="sub">Màn hình này sẽ được xây dựng ở bước tiếp theo.</p>}
          {teaching && role === 'teacher' && <Suspense fallback={null}><TeachPage key={JSON.stringify(teaching)} start={teaching} teacherId={teacherId} orgId={access.profile.org_id} onClose={() => setTeaching(null)} /></Suspense>}
        </PageCtx.Provider></ProDefault.Provider></main>
        <OfflineBar go={() => show(role, role === 'platform' ? 'Ứng dụng di động & ngoại tuyến' : 'Ứng dụng di động')} />
        <Suspense fallback={null}><HelpWidget role={role} page={lab(page)} brand={{ name: brand?.display_name ?? null, support: brand?.support_text ?? null }} go={groups.some(g => g.items.includes('Hỗ trợ từ KDI')) ? (p: string) => show(role, p) : undefined}
          menu={groups.flatMap(g => g.items.map(i => `${g.section ? g.section + ' › ' : ''}${g.label} › ${lab(i)}`))}
          // Góp ý trên trang (203–204): chỉ có ở site xem thử (VITE_ONLY_PH1); site chính vẫn xem danh sách ở Vấn đề & phản hồi
          fb={ONLY_PH1 ? { page, acting: actingLabel, open: (portal, p) => { const r = portal as RoleKey
            if (!views.includes(r) || !NAV[r].some(g => g.items.includes(p))) return false
            if (r !== role || p !== page) show(r, p); return true } } : undefined} /></Suspense>
      </div>
    </div>
  )
}

