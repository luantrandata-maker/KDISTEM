// Thẻ nội dung dùng chung (chốt 16/12): khoá học e-learning, bài giảng, hoạt động. Ảnh bìa + nhãn góc trái (đơn vị / người soạn, loại chương trình) + nhãn khối;
// thân thẻ: tên, một dòng thông tin, chân thẻ là trạng thái + nút ⋮.
import type { CSSProperties, ReactNode } from 'react'
import { techBg } from './TechCover'
import { Icon } from './Icon'

/** Nền ảnh bìa theo màu + hoa văn mạch (có ảnh thì dùng ảnh) */
export const cardBg = (color: string, url?: string | null): CSSProperties => ({ backgroundImage: techBg(color, url), backgroundColor: color })

export function ContentCard({ title, bg, icon, big, chip, label, labelTitle, mine, grades, meta, foot, menu, onOpen }: {
  title: string; bg: CSSProperties
  /** Biểu tượng góc phải ảnh bìa; bỏ trống khi có ảnh thật */
  icon?: string | null
  /** Biểu tượng to giữa ảnh bìa, như ô chọn loại hoạt động (hoạt động chưa có ảnh) */
  big?: boolean
  /** Có ảnh bìa: biểu tượng nhỏ trong ô trắng ở góc phải */
  chip?: boolean
  /** Nhãn góc trái ảnh bìa; mine = của chính mình / đơn vị mình (nền trắng) */
  label?: ReactNode; labelTitle?: string; mine?: boolean
  grades: (number | string)[]; meta: string; foot: ReactNode; menu?: ReactNode; onOpen: () => void
}) {
  return <section className="ecard clickrow" role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() }}>
    <div className={'ecov' + (big ? ' ecbig' : '')} style={bg}>
      {label && <span className={'ecunit' + (mine ? ' mine' : '')} title={labelTitle}>{label}</span>}
      <span className="ecks">{grades.map(g => <i key={g} title={'Khối ' + g}>K{g}</i>)}</span>
      {icon && (big ? <span className="ecbigic"><Icon n={icon} size={40} /></span> : chip ? <span className="ecchip"><Icon n={icon} size={18} /></span> : <Icon n={icon} size={32} />)}
    </div>
    <div className="ecbody"><b title={title}>{title}</b><small title={meta}>{meta}</small>
      <div className="ecfoot">{foot}{menu && <span className="ecmenu" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>{menu}</span>}</div></div>
  </section>
}

// Khoá học: màu trong bảng màu hình nền có sẵn (BgPicker); môn không khớp dòng nào thì dùng màu chủ đạo + hình quyển sách
const COVER: [RegExp, string, string][] = [
  [/robot|iot|lập trình|tin học/i, '#13428a', 'monitor'],
  [/^toán/i, '#b91c1c', 'ruler'],
  [/khoa học|vật l[íý]|^l[íý]|hoá|hóa|sinh|tự nhiên/i, '#0f766e', 'flask'],
  [/công nghệ|sản phẩm/i, '#9333ea', 'wrench'],
  [/trải nghiệm|mĩ thuật|mỹ thuật|ngoại khoá|ngoại khóa|câu lạc bộ|clb/i, '#c2410c', 'bulb'],
]
/** Bìa mặc định của khoá học theo môn đầu tiên: [màu, biểu tượng] */
export const courseLook = (subject?: string | null): [string, string] => { const [, c, i] = COVER.find(([re]) => re.test(subject ?? '')) ?? [null, '#13428a', 'book']; return [c, i] }

export function CourseCard({ title, cover, subjects, grades, lessons, unit, mine, foot, onOpen }: {
  title: string; cover?: string | null; subjects: string[]; grades: number[]; lessons: number; unit: string; mine: boolean; foot: ReactNode; onOpen: () => void
}) {
  const [color, icon] = courseLook(subjects[0])
  return <ContentCard title={title} bg={cardBg(color, cover)} icon={cover ? null : icon} label={unit} labelTitle={'Đơn vị soạn: ' + unit} mine={mine} grades={grades}
    meta={[subjects.join(', '), `${lessons} bài`].filter(Boolean).join(' · ')} foot={foot} onOpen={onOpen} />
}
