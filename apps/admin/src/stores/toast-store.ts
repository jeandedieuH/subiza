import { create } from 'zustand'

export type ToastTone = 'default' | 'success' | 'error' | 'warning'

export interface ToastItem {
  id: string
  tone: ToastTone
  title: string
  description?: string | undefined
  durationMs: number
}

interface ToastState {
  toasts: ToastItem[]
  addToast: (input: {
    tone: ToastTone
    title: string
    description?: string | undefined
    durationMs?: number | undefined
  }) => string
  dismissToast: (id: string) => void
}

let toastCounter = 0

export const useToastStore = create<ToastState>((set) => ({
  toasts: [],
  addToast: ({ tone, title, description, durationMs = 4000 }) => {
    toastCounter += 1
    const id = `admin-toast-${Date.now()}-${toastCounter}`
    const nextToast: ToastItem = {
      id,
      tone,
      title,
      ...(description !== undefined ? { description } : {}),
      durationMs
    }
    set((state) => ({
      toasts: [...state.toasts.slice(-4), nextToast]
    }))
    if (durationMs > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => {
        set((state) => ({
          toasts: state.toasts.filter((item) => item.id !== id)
        }))
      }, durationMs)
    }
    return id
  },
  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((item) => item.id !== id)
    }))
}))

export const toast = {
  success: (title: string, description?: string) =>
    useToastStore.getState().addToast({ tone: 'success', title, description }),
  error: (title: string, description?: string) =>
    useToastStore.getState().addToast({ tone: 'error', title, description, durationMs: 5500 }),
  warning: (title: string, description?: string) =>
    useToastStore.getState().addToast({ tone: 'warning', title, description }),
  info: (title: string, description?: string) =>
    useToastStore.getState().addToast({ tone: 'default', title, description })
}
