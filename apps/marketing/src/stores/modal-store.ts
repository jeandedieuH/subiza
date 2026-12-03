import { create } from 'zustand'

export type EnterpriseInterest =
  | 'Subiza Cloud Enterprise'
  | 'Self-Hosted /ee License'
  | 'Migration from Intercom/Zendesk'

interface ModalState {
  isOpen: boolean
  defaultInterest: EnterpriseInterest
  sourceContext: string | undefined
  openContactModal: (options?: {
    interest?: EnterpriseInterest | undefined
    source?: string | undefined
  }) => void
  closeContactModal: () => void
}

export const useModalStore = create<ModalState>((set) => ({
  isOpen: false,
  defaultInterest: 'Subiza Cloud Enterprise',
  sourceContext: undefined,
  openContactModal: (options) =>
    set({
      isOpen: true,
      defaultInterest: options?.interest ?? 'Subiza Cloud Enterprise',
      sourceContext: options?.source
    }),
  closeContactModal: () => set({ isOpen: false })
}))
