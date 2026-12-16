import { useSyncExternalStore } from 'react'

// Màn hẹp (điện thoại, máy tính bảng dọc): menu trái thành ngăn trượt (chốt 16/12). Cùng ngưỡng với CSS `.app.narrow`.
const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width:800px)') : null
const sub = (f: () => void) => { mq?.addEventListener('change', f); return () => mq?.removeEventListener('change', f) }
export const useNarrow = () => useSyncExternalStore(sub, () => !!mq?.matches, () => false)
