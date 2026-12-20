import { Trans, useLingui } from '@lingui/react/macro'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { type KeyboardEvent, useState } from 'react'

interface EmailComposerFieldsProps {
  subject: string
  cc: string[]
  bcc: string[]
  onSubjectChange: (subject: string) => void
  onCcChange: (cc: string[]) => void
  onBccChange: (bcc: string[]) => void
}

function isValidEmailAddress(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function EmailChipInput({
  label,
  values,
  onChange
}: {
  label: string
  values: string[]
  onChange: (next: string[]) => void
}) {
  const { t } = useLingui()
  const [draft, setDraft] = useState('')

  function commitDraft() {
    const cleaned = draft.trim().replace(/,+$/, '').toLowerCase()
    if (!cleaned) return
    if (isValidEmailAddress(cleaned) && !values.includes(cleaned)) {
      onChange([...values, cleaned])
    }
    setDraft('')
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',' || e.key === 'Tab') {
      if (draft.trim()) {
        e.preventDefault()
        commitDraft()
      }
    } else if (e.key === 'Backspace' && !draft && values.length > 0) {
      onChange(values.slice(0, -1))
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 px-3.5 py-1.5">
      <span className="w-9 shrink-0 type-caption font-medium text-subtle-foreground">{label}</span>
      {values.map((email) => (
        <span
          key={email}
          className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted px-2 py-0.5 type-caption text-foreground/90"
        >
          {email}
          <button
            type="button"
            onClick={() => onChange(values.filter((item) => item !== email))}
            aria-label={t({
              message: `Remove ${email}`,
              comment: 'ARIA label for button removing an email recipient chip'
            })}
            className="cursor-pointer text-subtle-foreground hover:text-foreground"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </span>
      ))}
      <input
        type="email"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={commitDraft}
        placeholder={t({
          message: `Add ${label} email...`,
          comment: 'Placeholder for CC/BCC email input; label is CC or BCC'
        })}
        className="min-w-[140px] flex-1 bg-transparent py-0.5 text-xs text-foreground placeholder:text-subtle-foreground focus:outline-none"
      />
    </div>
  )
}

export function EmailComposerFields({
  subject,
  cc,
  bcc,
  onSubjectChange,
  onCcChange,
  onBccChange
}: EmailComposerFieldsProps) {
  const { t } = useLingui()
  const [showCcBcc, setShowCcBcc] = useState(cc.length > 0 || bcc.length > 0)

  return (
    <div className="border-b border-border/70 bg-background/40">
      <div className="flex items-center gap-2 border-b border-border/70 px-3.5 py-2">
        <span className="w-12 shrink-0 type-caption font-medium text-subtle-foreground">
          <Trans comment="Label for email subject input in composer">Subject</Trans>
        </span>
        <input
          type="text"
          value={subject}
          onChange={(e) => onSubjectChange(e.target.value)}
          placeholder={t`Email subject...`}
          className="flex-1 bg-transparent text-xs font-medium text-foreground placeholder:text-subtle-foreground focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setShowCcBcc((prev) => !prev)}
          className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1.5 py-0.5 type-micro font-medium text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {showCcBcc ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          CC/BCC
        </button>
      </div>

      {showCcBcc ? (
        <div>
          <EmailChipInput label="CC" values={cc} onChange={onCcChange} />
          <EmailChipInput label="BCC" values={bcc} onChange={onBccChange} />
        </div>
      ) : null}
    </div>
  )
}
