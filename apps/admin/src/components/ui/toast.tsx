import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { type ToastTone, useToastStore } from '@/stores/toast-store'

const TONE_ICON_MAP: Record<ToastTone, typeof Info> = {
  default: Info,
  success: CheckCircle2,
  error: AlertCircle,
  warning: AlertTriangle
}

const TONE_STYLE_MAP: Record<ToastTone, string> = {
  default: 'border-border/90 text-foreground',
  success: 'border-success/35 text-success',
  error: 'border-destructive/40 text-destructive',
  warning: 'border-warning/40 text-warning'
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts)
  const dismissToast = useToastStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
    >
      {toasts.map((item) => {
        const Icon = TONE_ICON_MAP[item.tone]
        return (
          <div
            key={item.id}
            role="status"
            className={cn(
              'toast-enter pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-popover/95 px-3.5 py-3 shadow-lg backdrop-blur-md',
              TONE_STYLE_MAP[item.tone]
            )}
          >
            <Icon className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-foreground">{item.title}</p>
              {item.description ? (
                <p className="mt-0.5 text-xs text-muted-foreground">{item.description}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
