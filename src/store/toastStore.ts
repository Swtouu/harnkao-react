import { create } from 'zustand'

export interface ToastAction {
  label: string
  onClick: () => void
}

interface ToastStore {
  message: string
  visible: boolean
  action: ToastAction | null
  show: (msg: string, action?: ToastAction) => void
  hide: () => void
}

let timer: ReturnType<typeof setTimeout> | null = null

export const useToastStore = create<ToastStore>((set) => ({
  message: '',
  visible: false,
  action: null,

  show(msg, action) {
    if (timer) clearTimeout(timer)
    set({ message: msg, visible: true, action: action ?? null })
    // an action needs time to be noticed and clicked
    timer = setTimeout(() => set({ visible: false }), action ? 5000 : 2800)
  },

  hide() {
    if (timer) clearTimeout(timer)
    set({ visible: false })
  },
}))
