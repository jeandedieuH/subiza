export interface CustomerServiceWindowInput {
  lastInboundAt: Date | null
  now?: Date | undefined
  windowHours?: number | undefined
}

export function getCustomerServiceWindowState({
  lastInboundAt,
  now = new Date(),
  windowHours = 24
}: CustomerServiceWindowInput) {
  if (!lastInboundAt) {
    return { open: false, expiresAt: null, remainingMs: 0 } as const
  }
  const expiresAt = new Date(lastInboundAt.getTime() + windowHours * 60 * 60 * 1000)
  const remainingMs = Math.max(0, expiresAt.getTime() - now.getTime())
  return { open: remainingMs > 0, expiresAt, remainingMs } as const
}

export function resolveWhatsappSendMode(
  input: CustomerServiceWindowInput
): 'freeform' | 'template_required' {
  return getCustomerServiceWindowState(input).open ? 'freeform' : 'template_required'
}
