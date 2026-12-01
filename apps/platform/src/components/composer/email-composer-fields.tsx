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
    <div className="flex flex-wrap items-center gap-1 border-b border-border-hairline px-3 py-1">
      <span className="w-8 shrink-0 text-[11px] font-medium text-text-muted">{label}</span>
      {values.map((email) => (
        <span
          key={email}
          className="inline-flex items-center gap-1 rounded bg-bg-elevated px-1.5 py-0.5 text-[11px] text-text-secondary"
        >
          {email}
          <button
            type="button"
            onClick={() => onChange(values.filter((item) => item !== email))}
            aria-label={`Remove ${email}`}
            className="text-text-muted hover:text-text-primary"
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
        placeholder={`Add ${label} email...`}
        className="min-w-[140px] flex-1 bg-transparent py-0.5 text-xs text-text-primary placeholder:text-text-muted focus:outline-none"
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
  const [showCcBcc, setShowCcBcc] = useState(cc.length > 0 || bcc.length > 0)

  return (
    <div className="border-b border-border-hairline bg-bg-surface/60">
      <div className="flex items-center gap-2 border-b border-border-hairline px-3 py-1.5">
        <span className="w-12 shrink-0 text-[11px] font-medium text-text-muted">Subject</span>
        <input
          type="text"
          value={subject}
          onChange={(e) => onSubjectChange(e.target.value)}
          placeholder="Email subject..."
          className="flex-1 bg-transparent text-xs font-medium text-text-primary placeholder:text-text-muted focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setShowCcBcc((prev) => !prev)}
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-text-muted hover:bg-bg-elevated hover:text-text-primary"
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
