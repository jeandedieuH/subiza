import { AlertTriangle } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

export interface ConfirmReasonDialogProps {
  open: boolean
  onClose: () => void
  onConfirm: (reason: string) => void
  title: string
  description: string
  confirmLabel?: string
  placeholder?: string
  tone?: 'primary' | 'destructive'
  requireReason?: boolean
  isPending?: boolean
}

export function ConfirmReasonDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm Action',
  placeholder = 'Provide an audit reason for this administrative change...',
  tone = 'destructive',
  requireReason = true,
  isPending = false
}: ConfirmReasonDialogProps) {
  const [reason, setReason] = useState('')

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (requireReason && reason.trim().length < 2) return
    onConfirm(reason.trim())
    setReason('')
    onClose()
  }

  return (
    <Dialog open={open} onClose={onClose} title={title} maxWidth="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-start gap-3 rounded-xl border border-border/80 bg-muted/50 p-3">
          <AlertTriangle
            className={cn(
              'mt-0.5 h-4 w-4 shrink-0',
              tone === 'destructive' ? 'text-destructive' : 'text-warning'
            )}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
        </div>

        <div>
          <Label htmlFor="admin-audit-reason">
            Audit reason {requireReason ? '(required)' : '(optional)'}
          </Label>
          <Textarea
            id="admin-audit-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={placeholder}
            className="min-h-20"
            required={requireReason}
          />
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant={tone === 'destructive' ? 'destructive' : 'primary'}
            size="sm"
            disabled={isPending || (requireReason && reason.trim().length < 2)}
          >
            {isPending ? 'Applying...' : confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
