// Bộ trang chiếu của một tiết học (230): gộp hai kiểu bài giảng về cùng một danh sách trang để màn dạy và màn học sinh dùng chung.
//  • Bài giảng tương tác (theo khối): mỗi giai đoạn một trang đầu, mỗi khối một trang; câu hỏi trắc nghiệm thành slide câu hỏi để học sinh trả lời.
//  • Bài giảng slide: giữ nguyên từng slide.
import { SlideView, type Slide } from '../pages/teacher/Lessons'
import { BLOCKS, BlockView, asLesson, lessonStats, type Block } from './lessonBlocks'
import { Icon } from '../components/Icon'
import { pollLabel, type PollItem } from '../pages/teacher/poll'

/** poll: một câu bình chọn (270), id trang = '<khối>:<câu>' */
export type DeckPage = { id: string; slide?: Slide; phase?: string; block?: Block; poll?: PollItem }
export type SessionContent = { kind: 'plan' | 'library' | 'item' | 'activity' | 'none'; title: string; activity?: { id: string; kind: string; title: string; content: any }; program?: string | null; slides?: Slide[]; lesson?: unknown; item?: Record<string, any> }

/** Bỏ các phương án trống ở cuối (không bỏ ở giữa, để không lệch đáp án) */
const trimEnd = (o: string[]) => o.slice(0, o.reduce((n, x, i) => x?.trim() ? i + 1 : n, 0))

export function deckOf(c: SessionContent | null): DeckPage[] {
  if (!c || c.kind === 'item' || c.kind === 'none') return []
  if (c.kind === 'activity') return c.activity?.kind === 'poll' ? pollPages(c.activity.id, c.activity.content) : []
  const l = asLesson(c.lesson)
  if (l && lessonStats(l).blocks > 0) return [
    { id: 'cover', slide: { id: 'cover', kind: 'title', title: c.title } as Slide },
    ...l.phases.filter(p => p.blocks.length).flatMap((p, k) => [{ id: 'p' + k, phase: p.title } as DeckPage,
      ...p.blocks.filter(b => b.type !== 'heading' || b.text).flatMap((b): DeckPage[] => b.type === 'activity' && b.kind === 'poll' ? pollPages(b.id, b.content) : [b.type === 'quiz'
        ? { id: b.id, slide: { id: b.id, kind: 'question', title: b.q, options: trimEnd(b.options ?? []), answer: b.answer } as Slide }
        : { id: b.id, block: b, phase: p.title }])]),
  ]
  return (c.slides ?? []).map(s => ({ id: s.id, slide: s }))
}

const pollPages = (id: string, c: any): DeckPage[] => ((c?.items ?? []) as PollItem[]).filter(it => it.q?.trim()).map((it, k) => ({ id: `${id}:${it.id ?? k}`, poll: it }))

export function DeckView({ page, reveal, hideOptions, n, total }: { page: DeckPage | undefined; reveal?: boolean; hideOptions?: boolean; n: number; total: number }) {
  if (page?.poll) return <div className="slide title dkphase"><span className="slidekind">{pollLabel(page.poll.type)}</span><h2>{page.poll.q}</h2></div>
  if (!page || page.slide) return <SlideView slide={page?.slide} reveal={reveal} hideOptions={hideOptions} n={n} total={total} />
  const b = page.block
  if (!b) return <div className="slide title dkphase"><span className="slidekind">Giai đoạn</span><h2>{page.phase}</h2></div>
  if (b.type === 'heading') return <div className="slide title dkphase"><span className="slidekind">{page.phase}</span><h2>{b.text}</h2></div>
  return <div className="slide dkblock"><span className="slidekind"><Icon n={BLOCKS[b.type]?.icon ?? ''} size={14} /> {BLOCKS[b.type]?.label}</span><div className="dkbody"><BlockView b={b} slide /></div></div>
}
