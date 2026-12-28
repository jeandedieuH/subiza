import type { SubizaIdentifyInput } from '@subiza/core/embed'
import { getContext, setContext } from 'svelte'

export interface SubizaContextValue {
  open: () => void
  close: () => void
  toggle: () => void
  hide: () => void
  show: () => void
  identify: (payload: SubizaIdentifyInput) => void
}

const subizaContextKey = Symbol('subiza-widget')

export function setSubizaContext(value: SubizaContextValue): void {
  setContext(subizaContextKey, value)
}

export function getSubiza(): SubizaContextValue {
  const context = getContext<SubizaContextValue | null>(subizaContextKey)
  if (!context) throw new Error('getSubiza must be called within a SubizaWidget')
  return context
}
