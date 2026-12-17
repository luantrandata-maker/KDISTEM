// Tệp bài nộp của học sinh (231): kho riêng tư "submission-files", đường dẫn <đơn vị>/<bài tập>/<học sinh hoặc nhóm>/<tệp>.
// Chỉ học sinh đó (hoặc nhóm), giáo viên của lớp và Ban giám hiệu mở được (submission_file_readable).
import { supabase } from './supabase'

export type WorkFile = { path: string; name: string; size: number; mime: string }
export const WORK_BUCKET = 'submission-files'
export const MAX_WORK_FILES = 10
const MAX_MB = 20
export const WORK_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf'
export const isPdf = (f: { mime: string; name: string }) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name)

/** Ảnh chụp: xoay đúng chiều, thu cạnh dài còn 2000px, đổi sang JPG để nộp nhanh; PDF giữ nguyên */
export async function prepWorkFile(file: File): Promise<File> {
  if (isPdf({ mime: file.type, name: file.name })) {
    if (file.size > MAX_MB * 1048576) throw new Error(`"${file.name}" lớn hơn ${MAX_MB} MB.`)
    return file.type === 'application/pdf' ? file : new File([file], file.name, { type: 'application/pdf' })
  }
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error(`"${file.name}" không phải ảnh hoặc PDF.`)
  try {
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.()
    const out = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.85))
    if (!out) throw new Error('toBlob')
    return new File([out], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch { throw new Error(`Không đọc được ảnh "${file.name}". Em chụp lại hoặc chọn ảnh JPG, PNG.`) }
}

export async function uploadWorkFile(folder: string, f: File): Promise<WorkFile> {
  const ext = isPdf({ mime: f.type, name: f.name }) ? 'pdf' : 'jpg'
  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from(WORK_BUCKET).upload(path, f, { contentType: f.type, upsert: false })
  if (error) throw new Error(/row-level|policy|unauthorized/i.test(error.message) ? 'Chưa nộp được: chỉ học sinh của lớp nộp được, và bài phải đang mở, chưa chấm.' : 'Chưa tải được tệp lên. Em kiểm tra mạng rồi bấm Nộp bài lại.')
  return { path, name: f.name, size: f.size, mime: f.type }
}

/** Gỡ tệp; không báo lỗi vì tệp đã gỡ khỏi bài nộp thì không ai mở được nữa */
export const removeWorkFiles = async (paths: string[]) => { if (paths.length) await supabase.storage.from(WORK_BUCKET).remove(paths) }

export async function workFileUrls(files: WorkFile[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  await Promise.all(files.map(async f => { const { data } = await supabase.storage.from(WORK_BUCKET).createSignedUrl(f.path, 3600); if (data?.signedUrl) out[f.path] = data.signedUrl }))
  return out
}

export const fmtScore = (n: number | string) => String(Number(n)).replace('.', ',')
/** Nộp sau hạn (lần nộp đầu; nộp lại do thầy cô trả bài không tính là trễ) */
export const isLate = (submittedAt: string, due: string | null | undefined) => !!due && new Date(submittedAt) > new Date(due)
