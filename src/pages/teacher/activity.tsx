// Hoạt động tương tác (migration 030): kiểu dữ liệu, 8 mẫu, trình soạn, trình chơi.
// Trình chơi (ActivityPlayer) dùng chung cho giáo viên (chơi thử / trình chiếu) và học sinh (Học trước & tự học).
// Học sinh nhận đề đã bỏ đáp án từ self_study_open(); chấm luôn nằm ở CSDL (activity_grade).
import { useState } from 'react'
import { SlideView, type Slide } from './Lessons'
import { SIMS, SIM_MODELS, SIM_DEFAULTS, SimView, type SimModel } from '../../lib/sims'
import { WheelGame, TeamsGame, TimerGame } from '../../lib/games'
import type { Block } from '../../lib/lessonBlocks'
import { PollPlay, PollEdit } from './poll'
import { MillionairePlay, MillionaireEdit, milEmpty } from './actKinds3'
import { MemoryPlay, MemoryEdit, CrosswordPlay, CrosswordEdit, WordSearchPlay, WordSearchEdit, HangmanPlay, HangmanEdit, hangStart } from './actKinds2'
import { actWord, actWordSp, layoutCrossword, layoutWordSearch } from './actLayout'
import { ShortPlay, ShortEdit, LabelImgPlay, LabelImgEdit, HotspotPlay, HotspotEdit } from './actKinds'

export type ActKind = 'quiz' | 'truefalse' | 'match' | 'order' | 'fill' | 'group' | 'flashcard' | 'worksheet' | 'race' | 'wheel' | 'teams' | 'timer' | 'sim' | 'short' | 'labelimg' | 'hotspot' | 'memory' | 'crossword' | 'wordsearch' | 'hangman' | 'millionaire' | 'poll'
export type Activity = {
  id: string; org_id: string; teacher_id: string | null; kind: ActKind; title: string; instructions: string | null
  subject: string | null; grades: string | null; program: string | null; content: any; is_template: boolean
  status: 'draft' | 'published'; source_id: string | null; updated_at: string; teachers?: { full_name: string } | null
  /** Ảnh bìa tải lên (260), không bắt buộc */
  cover_url?: string | null
}
export type Grade = { correct: number; total: number; results: boolean[]; by_item?: Record<string, boolean> }

export const ACT: Record<ActKind, { label: string; icon: string; desc: string; graded: boolean }> = {
  quiz: { label: 'Trắc nghiệm', icon: '◉', desc: 'Câu hỏi nhiều lựa chọn, một đáp án đúng', graded: true },
  truefalse: { label: 'Đúng / Sai', icon: '⇄', desc: 'Nhận định để học sinh chọn Đúng hoặc Sai', graded: true },
  match: { label: 'Ghép đôi', icon: '⟷', desc: 'Nối khái niệm với định nghĩa, linh kiện với chức năng', graded: true },
  order: { label: 'Sắp xếp thứ tự', icon: '↕', desc: 'Xếp các bước của quy trình về đúng thứ tự', graded: true },
  fill: { label: 'Điền khuyết', icon: '▢', desc: 'Đoạn văn có chỗ trống, chấp nhận nhiều cách viết', graded: true },
  group: { label: 'Phân loại', icon: '▦', desc: 'Xếp thẻ vào đúng nhóm', graded: true },
  flashcard: { label: 'Thẻ ghi nhớ', icon: '◧', desc: 'Lật thẻ để ôn thuật ngữ, công thức (không chấm)', graded: false },
  worksheet: { label: 'Phiếu học tập', icon: '☰', desc: 'Phiếu ghi kết quả thí nghiệm, câu trả lời mở — thầy cô nhận xét', graded: false },
  race: { label: 'Đường đua tri thức', icon: '🏆', desc: 'Trả lời nhanh và đúng để xe về đích trước các đội bạn (chấm như trắc nghiệm)', graded: true },
  wheel: { label: 'Vòng quay may mắn', icon: '🎡', desc: 'Quay chọn ngẫu nhiên học sinh / nhóm trả lời câu hỏi (không chấm)', graded: false },
  teams: { label: 'Chia đội thi đấu', icon: '⚑', desc: 'Chia lớp thành các đội ngẫu nhiên trong vài giây (không chấm)', graded: false },
  timer: { label: 'Đồng hồ thử thách', icon: '⏳', desc: 'Đếm ngược cho thử thách nhóm, hết giờ dừng bút (không chấm)', graded: false },
  short: { label: 'Trả lời số / ngắn', icon: '✎', desc: 'Học sinh gõ con số (có sai số, đơn vị) hoặc vài chữ; máy so với các cách viết chấp nhận', graded: true },
  labelimg: { label: 'Kéo thả lên hình', icon: '⌖', desc: 'Kéo nhãn đặt vào đúng vị trí trên hình: linh kiện, bộ phận cây, sơ đồ', graded: true },
  hotspot: { label: 'Chọn vùng trên hình', icon: '◎', desc: 'Bấm vào đúng vùng trên hình theo từng câu hỏi: “Công tắc nằm ở đâu?”', graded: true },
  memory: { label: 'Lật thẻ tìm cặp', icon: '▣', desc: 'Lật hai thẻ một lượt để tìm cặp giống nhau: thuật ngữ – định nghĩa, hình – tên', graded: true },
  crossword: { label: 'Ô chữ', icon: '▦', desc: 'Ô chữ ngang dọc tự xếp từ danh sách từ và gợi ý; học sinh điền từng chữ', graded: true },
  wordsearch: { label: 'Tìm từ', icon: '⌕', desc: 'Bảng chữ cái có giấu các từ ngang, dọc, chéo; kéo chuột để khoanh từ', graded: true },
  hangman: { label: 'Đoán chữ', icon: '_', desc: 'Đoán từng chữ cái của từ khoá theo gợi ý, sai quá số lần thì mất lượt', graded: true },
  millionaire: { label: 'Ai là triệu phú', icon: '★', desc: 'Trả lời lần lượt các câu từ dễ đến khó, có quyền trợ giúp 50:50 và Đổi câu hỏi', graded: true },
  poll: { label: 'Bình chọn / bảng ý tưởng', icon: '▥', desc: 'Cả lớp bình chọn hoặc gửi ý tưởng lên bảng chung; giáo viên chiếu kết quả ngay trong tiết (không chấm)', graded: false },
  sim: { label: 'Mô phỏng 2D / giáo cụ ảo', icon: '⚛', desc: 'Mạch điện, con lắc, đòn bẩy, thước, cân, nhiệt kế để học sinh tự thao tác (không chấm)', graded: false },
}

/** Nhóm trong kho: iGame · Nội dung tương tác · iWorksheet */
export type ActGroup = 'game' | 'interactive' | 'worksheet'
export const ACT_GROUP: Record<ActGroup, { label: string; tag: string; desc: string }> = {
  game: { label: 'iGame', tag: 'Game hoá', desc: 'Trò chơi ôn tập như đua xe, lật thẻ, vòng quay — chỉ cần thay câu hỏi theo bài mình dạy.' },
  interactive: { label: 'Nội dung tương tác', tag: 'Mô phỏng 2D', desc: 'Mô phỏng, giáo cụ ảo để học sinh tự thao tác, quan sát ngay trên màn hình.' },
  worksheet: { label: 'iWorksheet', tag: 'iWorksheet', desc: 'Phiếu học tập, câu hỏi kiểm tra nhanh.' },
}
export function actGroup(kind: ActKind): ActGroup {
  if (['sim', 'labelimg', 'hotspot', 'poll'].includes(kind)) return 'interactive'
  if (['worksheet', 'quiz', 'truefalse', 'fill', 'short'].includes(kind)) return 'worksheet'
  return 'game'
}
const uidA = () => Math.random().toString(36).slice(2, 9)
/** Chuyển hoạt động trong kho thành một khối của bài giảng tương tác */
export function activityToBlock(a: { kind: ActKind; title: string; content: any; instructions?: string | null }): Block {
  const c = a.content ?? {}
  switch (a.kind) {
    case 'race': return { id: uidA(), type: 'game', game: 'race', title: a.title, items: c.items ?? [], seconds: c.seconds ?? 20, note: a.instructions ?? '' }
    case 'wheel': return { id: uidA(), type: 'game', game: 'wheel', title: a.title, names: c.names ?? [], questions: c.questions ?? [], note: a.instructions ?? '' }
    case 'teams': return { id: uidA(), type: 'game', game: 'teams', title: a.title, names: c.names ?? [], teams: c.teams ?? 4, note: a.instructions ?? '' }
    case 'timer': return { id: uidA(), type: 'game', game: 'timer', title: a.title, seconds: c.seconds ?? 300, task: c.task ?? '', note: a.instructions ?? '' }
    case 'sim': return { id: uidA(), type: SIMS[c.model as SimModel]?.group === 'tool' ? 'tool' : 'sim', model: c.model ?? 'circuit_series', params: c.params, title: a.title, task: c.task ?? a.instructions ?? '' }
    default: return { id: uidA(), type: 'activity', kind: a.kind, title: a.title, content: c }
  }
}
export const ACT_KINDS = Object.keys(ACT) as ActKind[]

// Nội dung mở đầu cho từng mẫu — có sẵn ví dụ để giáo viên sửa
export const STARTER: Record<ActKind, any> = {
  quiz: { items: [{ q: 'Dụng cụ nào dùng để đo cường độ dòng điện?', options: ['Vôn kế', 'Ampe kế', 'Nhiệt kế', 'Lực kế'], answer: 1 }] },
  truefalse: { items: [{ q: 'Nước sôi ở 100 °C ở áp suất thường.', answer: true }, { q: 'Nhựa là vật dẫn điện tốt.', answer: false }] },
  match: { pairs: [{ left: 'Điện trở', right: 'Hạn chế dòng điện' }, { left: 'Tụ điện', right: 'Tích và phóng điện' }, { left: 'Công tắc', right: 'Đóng ngắt mạch' }] },
  order: { steps: ['Xác định vấn đề', 'Đề xuất giải pháp', 'Chế tạo mẫu thử', 'Thử nghiệm và cải tiến'] },
  fill: { text: 'Nước sôi ở [100|một trăm] °C và đóng băng ở [0|không] °C.' },
  group: { groups: [{ name: 'Dẫn điện', items: ['Đồng', 'Nhôm'] }, { name: 'Cách điện', items: ['Nhựa', 'Gỗ khô'] }] },
  flashcard: { cards: [{ front: 'Định luật Ôm', back: 'I = U / R' }, { front: 'Công suất điện', back: 'P = U × I' }] },
  worksheet: { intro: 'Ghi lại kết quả thí nghiệm của nhóm.', fields: [{ label: 'Kết quả đo lần 1', type: 'text' }, { label: 'Em rút ra kết luận gì?', type: 'long' }] },
  race: { seconds: 20, items: [
    { q: 'Vật nào sau đây dẫn điện?', options: ['Dây đồng', 'Nhựa', 'Gỗ khô', 'Thuỷ tinh'], answer: 0 },
    { q: 'Khi tay ướt có được cắm, rút phích điện không?', options: ['Được nếu nhanh tay', 'Không bao giờ', 'Được nếu điện yếu', 'Chỉ khi có người lớn'], answer: 1 },
    { q: 'Thiết bị nào tự ngắt điện khi mạch bị quá tải?', options: ['Aptomat', 'Bóng đèn', 'Quạt trần', 'Ổ cắm thường'], answer: 0 },
  ] },
  wheel: { names: ['Nhóm 1', 'Nhóm 2', 'Nhóm 3', 'Nhóm 4', 'Nhóm 5', 'Nhóm 6'], questions: ['Nêu một ví dụ vật dẫn điện trong nhà em.', 'Vì sao không dùng tay ướt chạm vào ổ điện?'] },
  teams: { names: ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khoa', 'Lan', 'Minh'], teams: 2 },
  timer: { seconds: 300, task: 'Trong 5 phút, mỗi nhóm lắp mạch có 2 bóng đèn sáng bằng nhau.' },
  short: { items: [
    { q: 'Điện trở 220 Ω mắc vào nguồn 5 V. Cường độ dòng điện là bao nhiêu?', type: 'number', answer: 22.7, tol: 0.5, unit: 'mA' },
    { q: 'Linh kiện chỉ cho dòng điện đi theo một chiều tên là gì?', type: 'text', alts: ['điốt', 'diode', 'đi-ốt'], fold: false },
  ] },
  labelimg: { image: '/act/mach-dien.svg', extra: ['Cầu chì', 'Tụ điện'], zones: [
    { x: 16.7, y: 45.6, w: 20, h: 8.8, label: 'Nguồn điện' }, { x: 39.2, y: 4.4, w: 20, h: 8.8, label: 'Công tắc' },
    { x: 63.3, y: 45.6, w: 18.3, h: 8.8, label: 'Bóng đèn' }, { x: 40, y: 85.3, w: 20, h: 8.8, label: 'Điện trở' },
  ] },
  hotspot: { image: '/act/mach-dien.svg', items: [
    { q: 'Bấm vào công tắc', regions: [{ shape: 'rect', x: 40.8, y: 11.8, w: 18.3, h: 16.2 }] },
    { q: 'Bấm vào bóng đèn', regions: [{ shape: 'ellipse', x: 80, y: 38.2, w: 13.3, h: 23.5 }] },
    { q: 'Bấm vào nguồn điện', regions: [{ shape: 'rect', x: 8.3, y: 37.6, w: 10, h: 25 }] },
  ] },
  memory: { seconds: 120, peek: 3, pairs: [
    { a: 'Điện trở', b: 'Hạn chế dòng điện' }, { a: 'Tụ điện', b: 'Tích và phóng điện' }, { a: 'Công tắc', b: 'Đóng, ngắt mạch' },
    { a: 'Điốt', b: 'Cho dòng đi một chiều' }, { a: 'Cầu chì', b: 'Ngắt khi quá tải' }, { a: 'Pin', b: 'Cung cấp điện' },
  ] },
  crossword: (() => { const words = [
    { word: 'Công tắc', clue: 'Bộ phận dùng để đóng, ngắt mạch điện' }, { word: 'Điện trở', clue: 'Linh kiện hạn chế dòng điện' },
    { word: 'Bóng đèn', clue: 'Biến điện năng thành quang năng' }, { word: 'Pin', clue: 'Nguồn điện nhỏ, dùng trong đồng hồ, điều khiển' },
  ]; return { words, layout: layoutCrossword(words.map(w => w.word)) } })(),
  wordsearch: (() => { const words = ['ROBOT', 'MOTOR', 'Cảm biến', 'LED', 'Pin', 'Điện']; const g = layoutWordSearch(words, 10, 'hvd', false)
    return { words, size: 10, dirs: 'hvd', seconds: 180, grid: g.grid, places: g.places } })(),
  hangman: { max: 6, first: true, items: [
    { word: 'Cầu dao', clue: 'Thiết bị đóng ngắt điện cho cả nhà' }, { word: 'Tiếp đất', clue: 'Nối vỏ thiết bị kim loại xuống đất để chống giật' },
    { word: 'Aptomat', clue: 'Tự ngắt khi quá tải hoặc chập mạch' },
  ] },
  millionaire: { seconds: 30, safe: [2, 4], lifelines: ['5050', 'swap'], items: [
    { q: 'Thiết bị nào dùng để đóng, ngắt mạch điện?', options: ['Bóng đèn', 'Công tắc', 'Pin', 'Dây dẫn'], answer: 1 },
    { q: 'Vật liệu nào dẫn điện tốt?', options: ['Nhựa', 'Gỗ khô', 'Đồng', 'Thuỷ tinh'], answer: 2 },
    { q: 'Đơn vị đo điện trở là gì?', options: ['Vôn (V)', 'Ôm (Ω)', 'Ampe (A)', 'Oát (W)'], answer: 1 },
    { q: 'Khi thấy người bị điện giật, việc đầu tiên cần làm là gì?', options: ['Kéo tay người đó ra', 'Ngắt nguồn điện', 'Tạt nước vào', 'Gọi to'], answer: 1 },
    { q: 'Mắc nối tiếp hai điện trở 10 Ω, điện trở tương đương là bao nhiêu?', options: ['5 Ω', '10 Ω', '20 Ω', '100 Ω'], answer: 2 },
  ], spare: { q: 'Dụng cụ nào dùng để đo cường độ dòng điện?', options: ['Vôn kế', 'Ampe kế', 'Nhiệt kế', 'Lực kế'], answer: 1 } },
  poll: { items: [
    { id: 'q1', type: 'one', q: 'Nguồn năng lượng nào sạch nhất?', options: ['Mặt trời', 'Gió', 'Than đá', 'Thuỷ điện'] },
    { id: 'q2', type: 'ideas', q: 'Ở nhà em có thể tiết kiệm điện bằng cách nào?', max: 3, anon: true },
    { id: 'q3', type: 'cloud', q: 'Một từ nói lên cảm nhận của em về bài hôm nay', max: 1, anon: true },
  ] },
  sim: { model: 'circuit_series', task: 'Tháo một bóng đèn và quan sát bóng còn lại. Giải thích vì sao.' },
}

export function countItems(kind: ActKind, c: any): number {
  if (!c) return 0
  switch (kind) {
    case 'quiz': case 'truefalse': return c.items?.length ?? 0
    case 'match': return c.pairs?.length ?? 0
    case 'order': return c.steps?.length ?? 0
    case 'fill': return (String(c.text ?? '').match(/\[[^\]]*\]/g) ?? []).length
    case 'group': return (c.groups ?? []).reduce((n: number, g: any) => n + (g.items?.length ?? 0), 0)
    case 'flashcard': return c.cards?.length ?? 0
    case 'worksheet': return c.fields?.length ?? 0
    case 'race': return c.items?.length ?? 0
    case 'wheel': case 'teams': return (c.names ?? []).filter(Boolean).length
    case 'timer': return Math.round((c.seconds ?? 0) / 60)
    case 'sim': return 1
    case 'short': case 'hotspot': return c.items?.length ?? 0
    case 'labelimg': return c.zones?.length ?? 0
    case 'memory': return c.pairs?.length ?? 0
    case 'crossword': case 'wordsearch': return c.words?.length ?? 0
    case 'hangman': case 'millionaire': case 'poll': return c.items?.length ?? 0
  }
}
export const unitOf = (k: ActKind) => ({ quiz: 'câu', truefalse: 'nhận định', match: 'cặp', order: 'bước', fill: 'chỗ trống', group: 'thẻ', flashcard: 'thẻ', worksheet: 'mục', race: 'câu', wheel: 'tên', teams: 'học sinh', timer: 'phút', sim: 'mô phỏng', short: 'câu', labelimg: 'ô', hotspot: 'câu', memory: 'cặp', crossword: 'từ', wordsearch: 'từ', hangman: 'từ', millionaire: 'câu', poll: 'câu' }[k])

// ---- Đề chơi thử cho giáo viên (học sinh nhận đề từ CSDL) ----
const shuffle = <T,>(arr: T[]): T[] => {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  if (a.length > 1 && a.every((x, i) => x === arr[i])) a.reverse()
  return a
}
export function toPlayable(kind: ActKind | 'lesson', c: any): any {
  switch (kind) {
    case 'quiz': case 'race': return { items: (c.items ?? []).map((x: any) => ({ q: x.q, options: x.options })) }
    case 'truefalse': return { items: (c.items ?? []).map((x: any) => ({ q: x.q })) }
    case 'match': return { left: (c.pairs ?? []).map((p: any) => p.left), right: shuffle((c.pairs ?? []).map((p: any) => p.right)) }
    case 'order': return { steps: shuffle(c.steps ?? []) }
    case 'fill': return { pieces: String(c.text ?? '').split(/\[[^\]]*\]/) }
    case 'group': return { groups: (c.groups ?? []).map((g: any) => g.name), items: shuffle((c.groups ?? []).flatMap((g: any) => g.items ?? [])) }
    case 'short': return { items: (c.items ?? []).map((x: any) => ({ q: x.q, type: x.type ?? 'text', unit: x.unit })) }
    case 'labelimg': return { image: c.image, zones: (c.zones ?? []).map(({ label: _l, ...b }: any) => b),
      labels: shuffle([...(c.zones ?? []).map((z: any) => z.label), ...(c.extra ?? []).map((t: string) => String(t).trim()).filter(Boolean)]) }
    case 'hotspot': return { image: c.image, items: (c.items ?? []).map((x: any) => ({ q: x.q })) }
    case 'memory': return { seconds: c.seconds, peek: c.peek, cards: shuffle((c.pairs ?? []).flatMap((x: any, p: number) => [{ p, t: x.a, img: x.a_img }, { p, t: x.b, img: x.b_img }])) }
    case 'crossword': return { rows: c.layout?.rows, cols: c.layout?.cols, slots: (c.layout?.place ?? []).map((p: any) => {
      const w = actWord(c.words?.[p.i]?.word ?? ''); return { r: p.r, c: p.c, d: p.d, n: p.n, len: w.length, clue: c.words?.[p.i]?.clue, first: c.first ? w[0] : undefined } }) }
    case 'wordsearch': return { grid: c.grid ?? [], seconds: c.seconds, hide: !!c.hide, words: (c.words ?? []).map((t: string) => ({ t, w: actWord(t) })) }
    case 'hangman': return { max: c.max ?? 6, first: !!c.first, items: (c.items ?? []).map((x: any) => {
      const w = actWordSp(x.word ?? ''); return { clue: x.clue, mask: w.replace(/[A-Z0-9]/g, '_'), w: btoa([...w].reverse().join('')) } }) }
    case 'poll': return { items: c.items ?? [] }
    case 'millionaire': { const it = (e: any, n: number) => ({ q: e.q, options: e.options, k: btoa('q' + (((e.answer ?? 0) + n * 3) % 4)) })
      return { seconds: c.seconds ?? 30, safe: c.safe ?? [], lifelines: c.lifelines ?? ['5050', 'swap'], items: (c.items ?? []).map(it), spare: c.spare ? it(c.spare, 99) : null } }
    case 'lesson': return { slides: (c.slides ?? []).map((s: any) => { const { answer: _a, ...rest } = s; return rest }) }
    default: return c
  }
}
export function emptyAnswers(kind: ActKind | 'lesson', p: any): any {
  switch (kind) {
    case 'quiz': case 'race': case 'truefalse': return (p.items ?? []).map(() => null)
    case 'match': return (p.left ?? []).map(() => null)
    case 'order': return [...(p.steps ?? [])]
    case 'fill': return (p.pieces ?? []).slice(1).map(() => '')
    case 'group': return {}
    case 'worksheet': return (p.fields ?? []).map(() => '')
    case 'short': return (p.items ?? []).map(() => '')
    case 'hotspot': return (p.items ?? []).map(() => null)
    case 'labelimg': return (p.zones ?? []).map(() => null)
    case 'memory': return []
    case 'crossword': return (p.slots ?? []).map(() => '')
    case 'wordsearch': return (p.words ?? []).map(() => null)
    case 'hangman': return hangStart(p)
    case 'millionaire': return milEmpty()
    case 'poll': return (p.items ?? []).map(() => null)
    default: return null
  }
}
export function answered(kind: ActKind | 'lesson', a: any, p: any): { done: number; total: number } {
  switch (kind) {
    case 'quiz': case 'race': case 'truefalse': case 'match': return { done: (a ?? []).filter((x: any) => x !== null && x !== '').length, total: (a ?? []).length }
    case 'poll': return { done: (a ?? []).filter((x: any) => x != null && !(Array.isArray(x) && !x.length)).length, total: (p.items ?? []).length }
    case 'millionaire': return { done: (a?.picks ?? []).length, total: (p.items ?? []).length }
    case 'memory': return { done: (a ?? []).length, total: (p.cards ?? []).length / 2 }
    case 'crossword': return { done: (a ?? []).filter((x: string) => x && !x.includes('?')).length, total: (p.slots ?? []).length }
    case 'wordsearch': return { done: (a ?? []).filter(Boolean).length, total: (p.words ?? []).length }
    case 'hangman': return { done: (a ?? []).filter((x: string, i: number) => (x ?? '').length > hangStart(p)[i].length).length, total: (p.items ?? []).length }
    case 'labelimg': case 'hotspot': return { done: (a ?? []).filter((x: any) => x != null).length, total: (a ?? []).length }
    case 'fill': case 'worksheet': case 'short': return { done: (a ?? []).filter((x: string) => String(x ?? '').trim()).length, total: (a ?? []).length }
    case 'group': return { done: Object.keys(a ?? {}).filter(k => a[k]).length, total: (p.items ?? []).length }
    default: return { done: 1, total: 1 }
  }
}
const firstAlt = (s: string) => s.split('|')[0].trim()
const blanksOf = (text: string) => [...String(text ?? '').matchAll(/\[([^\]]*)\]/g)].map(m => m[1])

export const Mark = ({ ok }: { ok: boolean | undefined }) => ok === undefined ? null
  : <span className={'actmark ' + (ok ? 'ok' : 'bad')} aria-label={ok ? 'Đúng' : 'Sai'}>{ok ? '✓' : '✗'}</span>

// ================= Trình chơi =================
export function ActivityPlayer({ kind, data, answers, onChange, grade, solution, disabled, big }: {
  kind: ActKind | 'lesson'; data: any; answers: any; onChange: (a: any) => void
  grade?: Grade | null; solution?: any | null; disabled?: boolean; big?: boolean
}) {
  const r = grade?.results
  const set = (i: number, v: any) => { const n = [...(answers ?? [])]; n[i] = v; onChange(n) }
  const cls = 'actplay' + (big ? ' big' : '')

  if (kind === 'wheel') return <WheelGame names={data.names ?? []} questions={data.questions ?? []} />
  if (kind === 'teams') return <TeamsGame names={data.names ?? []} teams={data.teams ?? 4} />
  if (kind === 'timer') return <TimerGame seconds={data.seconds ?? 300} task={data.task} />
  if (kind === 'sim') return (
    <div className={cls}>{data.task && <p style={{ margin: 0 }}>{data.task}</p>}
      {SIMS[data.model as SimModel] ? <SimView model={data.model} params={data.params} /> : <p className="sub">Chưa chọn mô phỏng.</p>}</div>
  )
  if (kind === 'quiz' || kind === 'race') return (
    <ol className={cls}>
      {(data.items ?? []).map((it: any, i: number) => (
        <li key={i} className="actq"><div className="actqhead"><b>{it.q}</b><Mark ok={r?.[i]} /></div>
          <div className="actopts">
            {(it.options ?? []).map((o: string, j: number) => {
              const right = solution && solution.items?.[i]?.answer === j
              return <button type="button" key={j} disabled={disabled} aria-pressed={answers?.[i] === j}
                className={'actopt' + (answers?.[i] === j ? ' on' : '') + (right ? ' right' : '')} onClick={() => set(i, j)}>
                <b>{String.fromCharCode(65 + j)}</b> {o}</button>
            })}
          </div></li>
      ))}
    </ol>
  )
  if (kind === 'truefalse') return (
    <ol className={cls}>
      {(data.items ?? []).map((it: any, i: number) => (
        <li key={i} className="actq"><div className="actqhead"><b>{it.q}</b><Mark ok={r?.[i]} /></div>
          <div className="actopts two">
            {[true, false].map(v => (
              <button type="button" key={String(v)} disabled={disabled} aria-pressed={answers?.[i] === v}
                className={'actopt' + (answers?.[i] === v ? ' on' : '') + (solution && solution.items?.[i]?.answer === v ? ' right' : '')}
                onClick={() => set(i, v)}>{v ? 'Đúng' : 'Sai'}</button>
            ))}
          </div></li>
      ))}
    </ol>
  )
  if (kind === 'match') return (
    <div className={cls}>
      {(data.left ?? []).map((l: string, i: number) => (
        <div className="actmatch" key={i}>
          <span className="actcard">{l}</span><span aria-hidden="true">⟶</span>
          <select value={answers?.[i] ?? ''} disabled={disabled} onChange={e => set(i, e.target.value || null)} aria-label={`Ghép với ${l}`}>
            <option value="">— Chọn —</option>
            {(data.right ?? []).map((x: string) => <option key={x} value={x}>{x}</option>)}
          </select>
          <Mark ok={r?.[i]} />
          {solution && <small className="actsol">Đáp án: {solution.pairs?.[i]?.right}</small>}
        </div>
      ))}
    </div>
  )
  if (kind === 'order') {
    const list: string[] = answers ?? []
    const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= list.length) return; const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; onChange(n) }
    return (
      <div className={cls}>
        <ol className="actorder">
          {list.map((s, i) => (
            <li key={s}><span className="actcard">{s}</span>
              <span className="tools">
                <button type="button" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label={`Đưa “${s}” lên`}>↑</button>
                <button type="button" disabled={disabled || i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Đưa “${s}” xuống`}>↓</button>
              </span><Mark ok={r?.[i]} /></li>
          ))}
        </ol>
        {solution && <p className="actsol">Thứ tự đúng: {(solution.steps ?? []).join(' → ')}</p>}
      </div>
    )
  }
  if (kind === 'fill') {
    const pieces: string[] = data.pieces ?? []
    const sol = solution ? blanksOf(solution.text) : null
    return (
      <div className={cls}><p className="actfill">
        {pieces.map((p, i) => (
          <span key={i}>{p}{i < pieces.length - 1 && <>
            <input value={answers?.[i] ?? ''} disabled={disabled} onChange={e => set(i, e.target.value)} aria-label={`Chỗ trống ${i + 1}`}
              className={r ? (r[i] ? 'ok' : 'bad') : ''} size={Math.max(6, (answers?.[i] ?? '').length + 2)} />
            {sol && !r?.[i] && <small className="actsol"> ({firstAlt(sol[i] ?? '')})</small>}</>}
          </span>
        ))}
      </p></div>
    )
  }
  if (kind === 'group') {
    const groups: string[] = data.groups ?? []
    const correctOf = (item: string) => solution?.groups?.find((g: any) => (g.items ?? []).includes(item))?.name
    return (
      <div className={cls}>
        <div className="actgroups">
          {(data.items ?? []).map((it: string) => (
            <div className="actgroupitem" key={it}>
              <span className="actcard">{it}</span>
              <span className="tools">{groups.map(g => (
                <button type="button" key={g} disabled={disabled} className={'chipbtn' + (answers?.[it] === g ? ' on' : '')} aria-pressed={answers?.[it] === g}
                  onClick={() => onChange({ ...(answers ?? {}), [it]: g })}>{g}</button>
              ))}</span>
              <Mark ok={grade?.by_item?.[it]} />
              {solution && grade?.by_item?.[it] === false && <small className="actsol">→ {correctOf(it)}</small>}
            </div>
          ))}
        </div>
      </div>
    )
  }
  if (kind === 'flashcard') return <Flashcards cards={data.cards ?? []} big={big} />
  if (kind === 'worksheet') return (
    <div className={cls}>
      {data.intro && <p className="sub">{data.intro}</p>}
      <div className="formgrid">
        {(data.fields ?? []).map((f: any, i: number) => (
          <label className="field" key={i} style={{ gridColumn: '1 / -1' }}><span>{f.label}</span>
            {f.type === 'long'
              ? <textarea rows={3} value={answers?.[i] ?? ''} disabled={disabled} onChange={e => set(i, e.target.value)} />
              : <input type={f.type === 'number' ? 'number' : 'text'} value={answers?.[i] ?? ''} disabled={disabled} onChange={e => set(i, e.target.value)} />}
          </label>
        ))}
      </div>
    </div>
  )
  if (kind === 'short') return <ShortPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'labelimg') return <LabelImgPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'hotspot') return <HotspotPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'memory') return <MemoryPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'crossword') return <CrosswordPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'wordsearch') return <WordSearchPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'hangman') return <HangmanPlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'poll') return <PollPlay cls={cls} data={data} answers={answers} onChange={onChange} disabled={disabled} />
  if (kind === 'millionaire') return <MillionairePlay cls={cls} data={data} answers={answers} onChange={onChange} grade={grade} solution={solution} disabled={disabled} />
  if (kind === 'lesson') return <SlidesPager slides={data.slides ?? []} reveal={!!solution} />
  return null
}

function Flashcards({ cards, big }: { cards: { front: string; back: string }[]; big?: boolean }) {
  const [i, setI] = useState(0)
  const [flip, setFlip] = useState(false)
  const c = cards[i]
  if (!c) return <p className="sub">Chưa có thẻ.</p>
  const go = (d: number) => { setFlip(false); setI(Math.min(cards.length - 1, Math.max(0, i + d))) }
  // Thẻ lật 3D: hai mặt chồng lên nhau, lớp sau là các thẻ còn lại trong chồng
  return (
    <div className={'actflash' + (big ? ' big' : '')}>
      <div className="fc-top"><b>Thẻ {i + 1}/{cards.length}</b>
        <span className="fc-dots">{cards.map((_, j) => <i key={j} className={j === i ? 'on' : j < i ? 'seen' : ''} />)}</span></div>
      <div className={'fc-stack' + (cards.length - i > 1 ? ' more' : '')}>
        <button type="button" className={'flashcard' + (flip ? ' back' : '')} onClick={() => setFlip(!flip)} aria-label={flip ? 'Lật về mặt trước' : 'Lật thẻ'}>
          <span className="fc-inner">
            <span className="fc-face fc-front" aria-hidden={flip}><small>Mặt trước</small><span className="fc-txt">{c.front}</span><em>Bấm để lật thẻ</em></span>
            <span className="fc-face fc-back" aria-hidden={!flip}><small>Mặt sau</small><span className="fc-txt">{c.back}</span><em>Bấm để lật lại</em></span>
          </span>
        </button>
      </div>
      <div className="fc-nav"><button type="button" onClick={() => go(-1)} disabled={i === 0} aria-label="Thẻ trước">‹</button>
        <button type="button" className="fc-flip" onClick={() => setFlip(!flip)}>↻ Lật thẻ</button>
        <button type="button" onClick={() => go(1)} disabled={i === cards.length - 1} aria-label="Thẻ sau">›</button></div>
    </div>
  )
}

function SlidesPager({ slides, reveal }: { slides: Slide[]; reveal: boolean }) {
  const [i, setI] = useState(0)
  return (
    <div className="presenter">
      <div className="tools"><button type="button" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>‹ Trước</button>
        <span>{i + 1}/{slides.length || 1}</span>
        <button type="button" onClick={() => setI(Math.min(slides.length - 1, i + 1))} disabled={i >= slides.length - 1}>Sau ›</button></div>
      <SlideView slide={slides[i]} reveal={reveal} />
    </div>
  )
}

// ================= Trình soạn nội dung theo loại =================
export function ContentEditor({ kind, value, onChange }: { kind: ActKind; value: any; onChange: (v: any) => void }) {
  const c = value ?? {}
  const list = (key: string): any[] => c[key] ?? []
  const setList = (key: string, arr: any[]) => onChange({ ...c, [key]: arr })
  const upd = (key: string, i: number, patch: any) => setList(key, list(key).map((x, j) => j === i ? (typeof x === 'object' ? { ...x, ...patch } : patch) : x))
  const del = (key: string, i: number) => setList(key, list(key).filter((_, j) => j !== i))
  const move = (key: string, i: number, d: number) => {
    const a = [...list(key)], j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setList(key, a)
  }
  const Rm = ({ k, i, min = 1 }: { k: string; i: number; min?: number }) =>
    <button type="button" className="x" onClick={() => del(k, i)} disabled={list(k).length <= min} aria-label="Xoá dòng">×</button>

  switch (kind) {
    case 'short': return <ShortEdit value={c} onChange={onChange} />
    case 'labelimg': return <LabelImgEdit value={c} onChange={onChange} />
    case 'hotspot': return <HotspotEdit value={c} onChange={onChange} />
    case 'memory': return <MemoryEdit value={c} onChange={onChange} />
    case 'crossword': return <CrosswordEdit value={c} onChange={onChange} />
    case 'wordsearch': return <WordSearchEdit value={c} onChange={onChange} />
    case 'hangman': return <HangmanEdit value={c} onChange={onChange} />
    case 'millionaire': return <MillionaireEdit value={c} onChange={onChange} />
    case 'poll': return <PollEdit value={c} onChange={onChange} />
    case 'race': return (
      <div className="acted">
        <label className="field"><span>Thời gian mỗi câu (giây)</span>
          <input type="number" min={5} max={120} value={c.seconds ?? 20} onChange={e => onChange({ ...c, seconds: Number(e.target.value) || 20 })} /></label>
        <ContentEditor kind="quiz" value={c} onChange={v => onChange({ ...v, seconds: c.seconds ?? 20 })} />
      </div>
    )
    case 'wheel': return (
      <div className="acted">
        <label className="field"><span>Tên học sinh / nhóm trên vòng quay (mỗi dòng một tên, ít nhất 2)</span>
          <textarea rows={5} value={(c.names ?? []).join('\n')} onChange={e => onChange({ ...c, names: e.target.value.split('\n') })} /></label>
        <label className="field"><span>Câu hỏi bốc ngẫu nhiên sau mỗi lượt quay (mỗi dòng một câu, có thể bỏ trống)</span>
          <textarea rows={4} value={(c.questions ?? []).join('\n')} onChange={e => onChange({ ...c, questions: e.target.value.split('\n') })} /></label>
      </div>
    )
    case 'teams': return (
      <div className="acted">
        <label className="field"><span>Danh sách học sinh (mỗi dòng một tên)</span>
          <textarea rows={6} value={(c.names ?? []).join('\n')} onChange={e => onChange({ ...c, names: e.target.value.split('\n') })} /></label>
        <label className="field"><span>Số đội (2–8)</span>
          <input type="number" min={2} max={8} value={c.teams ?? 4} onChange={e => onChange({ ...c, teams: Number(e.target.value) || 2 })} /></label>
      </div>
    )
    case 'timer': return (
      <div className="acted">
        <label className="field"><span>Thời gian (giây, 10–3600)</span>
          <input type="number" min={10} max={3600} value={c.seconds ?? 300} onChange={e => onChange({ ...c, seconds: Number(e.target.value) || 60 })} /></label>
        <label className="field"><span>Thử thách</span><textarea rows={2} value={c.task ?? ''} onChange={e => onChange({ ...c, task: e.target.value })} /></label>
      </div>
    )
    case 'sim': {
      const model = (c.model ?? 'circuit_series') as SimModel
      const def = SIM_DEFAULTS[model] ?? {}
      return (
        <div className="acted">
          <label className="field"><span>Mô phỏng / giáo cụ</span>
            <select value={model} onChange={e => onChange({ ...c, model: e.target.value, params: undefined })}>
              {SIM_MODELS.map(m => <option key={m} value={m}>{SIMS[m].group === 'tool' ? 'Giáo cụ ảo: ' : 'Mô phỏng: '}{SIMS[m].label}</option>)}</select></label>
          <small className="sub">{SIMS[model]?.desc}</small>
          <label className="field"><span>Nhiệm vụ cho học sinh</span><textarea rows={2} value={c.task ?? ''} onChange={e => onChange({ ...c, task: e.target.value })} /></label>
          {Object.keys(def).map(k => (
            <label className="field" key={k}><span>{({ V: 'Hiệu điện thế ban đầu (V)', R: 'Điện trở mỗi bóng (Ω)', L: 'Chiều dài dây (m)', target: 'Giá trị mục tiêu', left: 'Vật trái', right: 'Vật phải' } as Record<string, string>)[k] ?? k}</span>
              <input type="number" step="any" value={c.params?.[k] ?? def[k]} onChange={e => onChange({ ...c, params: { ...(c.params ?? {}), [k]: Number(e.target.value) } })} /></label>
          ))}
        </div>
      )
    }
    case 'quiz': return (
      <div className="acted">
        {list('items').map((it, i) => (
          <div className="panel" key={i}>
            <div className="bar"><b>Câu {i + 1}</b><Rm k="items" i={i} /></div>
            <label className="field"><span>Câu hỏi</span><textarea rows={2} value={it.q ?? ''} onChange={e => upd('items', i, { q: e.target.value })} /></label>
            <div className="field"><span>Phương án — chọn đáp án đúng</span>
              {(it.options ?? []).map((o: string, j: number) => (
                <div className="addrow" key={j}>
                  <input type="radio" name={'ans' + i} checked={it.answer === j} onChange={() => upd('items', i, { answer: j })} aria-label={`Đáp án ${String.fromCharCode(65 + j)} đúng`} />
                  <input value={o} placeholder={`Phương án ${String.fromCharCode(65 + j)}`}
                    onChange={e => upd('items', i, { options: it.options.map((x: string, k: number) => k === j ? e.target.value : x) })} />
                  <button type="button" className="x" disabled={(it.options ?? []).length <= 2} aria-label="Xoá phương án"
                    onClick={() => upd('items', i, { options: it.options.filter((_: string, k: number) => k !== j), answer: it.answer === j ? 0 : it.answer > j ? it.answer - 1 : it.answer })}>×</button>
                </div>
              ))}
              {(it.options ?? []).length < 6 && <button type="button" onClick={() => upd('items', i, { options: [...(it.options ?? []), ''] })}>+ Phương án</button>}
            </div>
          </div>
        ))}
        <button type="button" onClick={() => setList('items', [...list('items'), { q: '', options: ['', ''], answer: 0 }])}>+ Thêm câu hỏi</button>
      </div>
    )
    case 'truefalse': return (
      <div className="acted">
        {list('items').map((it, i) => (
          <div className="addrow" key={i}>
            <input value={it.q ?? ''} placeholder={`Nhận định ${i + 1}`} onChange={e => upd('items', i, { q: e.target.value })} />
            <select value={it.answer === false ? 'f' : it.answer === true ? 't' : ''} onChange={e => upd('items', i, { answer: e.target.value === 't' })} aria-label="Đáp án">
              <option value="" disabled>Đáp án…</option><option value="t">Đúng</option><option value="f">Sai</option></select>
            <Rm k="items" i={i} />
          </div>
        ))}
        <button type="button" onClick={() => setList('items', [...list('items'), { q: '', answer: true }])}>+ Thêm nhận định</button>
      </div>
    )
    case 'match': return (
      <div className="acted">
        <small className="sub">Vế trái hiện theo thứ tự; vế phải được xáo trộn cho học sinh ghép.</small>
        {list('pairs').map((p, i) => (
          <div className="addrow" key={i}>
            <input value={p.left ?? ''} placeholder="Vế trái" onChange={e => upd('pairs', i, { left: e.target.value })} />
            <span aria-hidden="true">⟷</span>
            <input value={p.right ?? ''} placeholder="Vế phải" onChange={e => upd('pairs', i, { right: e.target.value })} />
            <Rm k="pairs" i={i} min={2} />
          </div>
        ))}
        {list('pairs').length < 20 && <button type="button" onClick={() => setList('pairs', [...list('pairs'), { left: '', right: '' }])}>+ Thêm cặp</button>}
      </div>
    )
    case 'order': return (
      <div className="acted">
        <small className="sub">Nhập các bước theo <b>đúng thứ tự</b>; học sinh sẽ thấy thứ tự bị xáo trộn.</small>
        {list('steps').map((s, i) => (
          <div className="addrow" key={i}>
            <b>{i + 1}.</b>
            <input value={s ?? ''} placeholder={`Bước ${i + 1}`} onChange={e => upd('steps', i, e.target.value)} />
            <button type="button" onClick={() => move('steps', i, -1)} disabled={i === 0} aria-label="Đưa lên">↑</button>
            <button type="button" onClick={() => move('steps', i, 1)} disabled={i === list('steps').length - 1} aria-label="Đưa xuống">↓</button>
            <Rm k="steps" i={i} min={2} />
          </div>
        ))}
        {list('steps').length < 20 && <button type="button" onClick={() => setList('steps', [...list('steps'), ''])}>+ Thêm bước</button>}
      </div>
    )
    case 'fill': {
      const blanks = blanksOf(c.text)
      return (
        <div className="acted">
          <label className="field"><span>Đoạn văn — đặt đáp án trong ngoặc vuông, nhiều cách viết cách nhau bằng dấu |</span>
            <textarea rows={5} value={c.text ?? ''} onChange={e => onChange({ ...c, text: e.target.value })} placeholder="Nước sôi ở [100|một trăm] °C" /></label>
          <small>{blanks.length ? `${blanks.length} chỗ trống: ${blanks.map(firstAlt).join(' · ')}` : 'Chưa có chỗ trống nào.'}</small>
        </div>
      )
    }
    case 'group': return (
      <div className="acted twocol">
        {list('groups').map((g, i) => (
          <div className="panel" key={i}>
            <div className="addrow"><input value={g.name ?? ''} placeholder={`Tên nhóm ${i + 1}`} onChange={e => upd('groups', i, { name: e.target.value })} /><Rm k="groups" i={i} min={2} /></div>
            <label className="field"><span>Các thẻ thuộc nhóm (mỗi dòng một thẻ)</span>
              <textarea rows={4} value={(g.items ?? []).join('\n')} onChange={e => upd('groups', i, { items: e.target.value.split('\n') })}
                onBlur={e => upd('groups', i, { items: e.target.value.split('\n').map(x => x.trim()).filter(Boolean) })} /></label>
          </div>
        ))}
        {list('groups').length < 6 && <button type="button" onClick={() => setList('groups', [...list('groups'), { name: '', items: [] }])}>+ Thêm nhóm</button>}
      </div>
    )
    case 'flashcard': return (
      <div className="acted">
        {list('cards').map((x, i) => (
          <div className="addrow" key={i}>
            <input value={x.front ?? ''} placeholder="Mặt trước" onChange={e => upd('cards', i, { front: e.target.value })} />
            <input value={x.back ?? ''} placeholder="Mặt sau" onChange={e => upd('cards', i, { back: e.target.value })} />
            <Rm k="cards" i={i} />
          </div>
        ))}
        <button type="button" onClick={() => setList('cards', [...list('cards'), { front: '', back: '' }])}>+ Thêm thẻ</button>
      </div>
    )
    case 'worksheet': return (
      <div className="acted">
        <label className="field"><span>Hướng dẫn / bối cảnh</span><textarea rows={2} value={c.intro ?? ''} onChange={e => onChange({ ...c, intro: e.target.value })} /></label>
        {list('fields').map((f, i) => (
          <div className="addrow" key={i}>
            <input value={f.label ?? ''} placeholder={`Mục ${i + 1}`} onChange={e => upd('fields', i, { label: e.target.value })} />
            <select value={f.type ?? 'text'} onChange={e => upd('fields', i, { type: e.target.value })} aria-label="Kiểu trả lời">
              <option value="text">Một dòng</option><option value="long">Đoạn văn</option><option value="number">Số</option></select>
            <Rm k="fields" i={i} />
          </div>
        ))}
        <button type="button" onClick={() => setList('fields', [...list('fields'), { label: '', type: 'text' }])}>+ Thêm mục</button>
      </div>
    )
  }
}

// Câu trả lời của học sinh dạng đọc được (giáo viên xem trong Học trước & tự học)
export function AnswerText({ kind, content, answers }: { kind: string; content: any; answers: any }) {
  if (answers == null) return <small>—</small>
  if (kind === 'worksheet') return (
    <div className="answer">{(content?.fields ?? []).map((f: any, i: number) => <p key={i}><b>{f.label}:</b> {answers?.[i] || <i>(bỏ trống)</i>}</p>)}</div>
  )
  if (kind === 'quiz' || kind === 'race') return <small>{(answers as any[]).map((a, i) => `${i + 1}${a == null ? '—' : String.fromCharCode(65 + a)}`).join(' · ')}</small>
  if (kind === 'truefalse') return <small>{(answers as any[]).map((a, i) => `${i + 1}${a == null ? '—' : a ? 'Đ' : 'S'}`).join(' · ')}</small>
  if (kind === 'millionaire') return <small>Trả lời {(answers as any)?.picks?.length ?? 0} câu{(answers as any)?.stop ? ' · dừng chơi' : ''}</small>
  if (kind === 'memory') return <small>Tìm được {(answers as any[]).length} cặp</small>
  if (kind === 'wordsearch') return <small>Tìm được {(answers as any[]).filter(Boolean).length} từ</small>
  if (kind === 'hotspot') return <small>{(answers as any[]).map((a, i) => `${i + 1}${a ? '•' : '—'}`).join(' · ')}</small>
  if (kind === 'group') return <small>{Object.entries(answers).map(([k, v]) => `${k} → ${v}`).join(' · ')}</small>
  if (Array.isArray(answers)) return <small>{answers.map(a => a ?? '—').join(' · ')}</small>
  return <small>{JSON.stringify(answers)}</small>
}
