import { STEM_LEVEL_NAME, defTrackColor, trackLabel, type StemTrack } from '../lib/stemTracks'
import { TechChip, techBg } from './TechCover'

// Thẻ loại chương trình (chốt 10/12): đầu thẻ cùng kiểu thẻ gói STEM (ảnh nền hoặc màu + hoa văn mạch + chip),
// mã và cấp học trên đầu thẻ; tên, mô tả 2 dòng, quy mô, số trường, trạng thái, gói ở thân thẻ.

const colorOf = (t: Pick<StemTrack, 'code' | 'color'>) => t.color || defTrackColor(t.code)

/** Đầu thẻ loại chương trình: cấp học ở hàng trên, tên to, mã ngay dưới tên (chốt 10/12, kiểu B);
 *  dùng ở thẻ và ở khung xem trước Hình nền trong form */
export function TrackCover({ t }: { t: StemTrack }) {
  const c = colorOf(t), lv = t.levels.map(l => STEM_LEVEL_NAME[l]).filter(Boolean).join(', ')
  return <div className="trkcover" style={{ '--c': c, backgroundColor: c, backgroundImage: techBg(c, t.bg_url) } as React.CSSProperties}>
    {!t.bg_url && <TechChip />}
    {lv ? <span className="trkcover-top"><span className="trkcover-lv">{lv}</span></span> : <span />}
    <span className="trkcover-nm"><b className="trkcover-name">{t.title || t.name || 'Tên loại chương trình'}</b>
      <span className="trkcover-code">{(t.code && trackLabel(t.code)) || t.label || t.code || 'Mã loại'}</span></span>
  </div>
}

export function TrackCard({ t, size, schools, pkgs, onOpen, extra }: {
  t: StemTrack; size: React.ReactNode; schools: number; pkgs: string; onOpen: () => void
  /** Dòng thêm dưới quy mô (KDI: tình hình học liệu đã ban hành) */
  extra?: React.ReactNode
}) {
  const on = t.active !== false
  return <button type="button" className={'trkcard' + (on ? '' : ' off')} style={{ '--c': colorOf(t) } as React.CSSProperties} onClick={onOpen}>
    <TrackCover t={t} />
    <i className="trkcard-line" aria-hidden="true" />
    <span className="trkcard-body">
      <span className="trkcard-desc" title={t.description}>{t.description || 'Chưa có mô tả.'}</span>
      <span className="trkcard-meta">{size}</span>
      {extra}
      <span className="trkcard-st"><span className={'pill ' + (on ? 'good' : 'inactive')}>{on ? 'Đang dùng' : 'Ngừng dùng'}</span>
        <small>{pkgs ? 'Trong ' + pkgs.replace(/^Cả /, 'cả ') : 'Chưa có gói nào'}</small><span className="trkcard-sch"><b>{schools}</b> trường</span></span>
    </span>
  </button>
}
