import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, FileUp, Loader2, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Select } from '@/components/ui/select'
import { fetchContactImportStatus, importContactsCsv } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface CsvImportDialogProps {
  workspaceId: string
  onClose: () => void
  onFinished?: () => void
}

type WizardStep = 'upload' | 'mapping' | 'progress'

// Fields the importer understands — keys match csvColumnMappingSchema on the server.
const MAPPING_TARGETS: ReadonlyArray<{ key: string; label: MessageDescriptor }> = [
  {
    key: 'name',
    label: msg({ message: 'Name', comment: 'CSV import target field for contact name' })
  },
  { key: 'email', label: msg({ message: 'Email', comment: 'CSV import target field for email' }) },
  { key: 'phone', label: msg({ message: 'Phone', comment: 'CSV import target field for phone' }) },
  {
    key: 'externalId',
    label: msg({ message: 'External ID', comment: 'CSV import target field for external ID' })
  },
  { key: 'companyName', label: msg`Company name` },
  { key: 'companyDomain', label: msg`Company domain` },
  {
    key: 'locale',
    label: msg({ message: 'Locale', comment: 'CSV import target field for preferred locale' })
  },
  {
    key: 'timezone',
    label: msg({ message: 'Timezone', comment: 'CSV import target field for timezone' })
  },
  {
    key: 'location',
    label: msg({ message: 'Location', comment: 'CSV import target field for location' })
  }
]

/**
 * Three-step CSV import wizard: upload → map columns → background progress.
 * The file is uploaded once and processed asynchronously by the pg-boss worker;
 * this dialog polls the import status endpoint until completion.
 */
export function CsvImportDialog({ workspaceId, onClose, onFinished }: CsvImportDialogProps) {
  const { t, i18n } = useLingui()
  const [step, setStep] = useState<WizardStep>('upload')
  const [file, setFile] = useState<File | null>(null)
  const [headers, setHeaders] = useState<string[]>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [jobId, setJobId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  async function handleFileChosen(chosen: File) {
    setFile(chosen)
    // Parse just the header row locally for the mapping step — the full parse
    // happens server-side in the import worker.
    const text = await chosen.slice(0, 64 * 1024).text()
    const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
    const parsedHeaders = parseCsvHeaderLine(firstLine)
    setHeaders(parsedHeaders)
    // Guess a default mapping by header-name similarity so most imports are one click.
    const guessed: Record<string, string> = {}
    for (const target of MAPPING_TARGETS) {
      const match = parsedHeaders.find((header) => {
        const normalized = header
          .trim()
          .toLowerCase()
          .replace(/[\s_-]+/g, '')
        const wanted = target.key.toLowerCase()
        return normalized === wanted || normalized === `${wanted}s` || normalized.includes(wanted)
      })
      if (match) guessed[target.key] = match
    }
    setMapping(guessed)
    setStep('mapping')
  }

  const importMutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error(t`No file selected`)
      // Columns headed `attributes.<key>` map into custom attributes server-side.
      const attributeMapping: Record<string, string> = {}
      for (const header of headers) {
        const match = /^attributes\.([a-zA-Z][a-zA-Z0-9_]*)$/.exec(header.trim())
        if (match?.[1]) attributeMapping[match[1]] = header
      }
      const payload: Record<string, unknown> = { ...mapping }
      if (Object.keys(attributeMapping).length > 0) payload.attributes = attributeMapping
      return importContactsCsv({ workspaceId, file, mapping: payload as Record<string, string> })
    },
    onSuccess: (result) => {
      setJobId(result.jobId)
      setStep('progress')
    },
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t`Failed to start import`)
  })

  return (
    <Dialog open onClose={onClose} title={t`Import contacts from CSV`} maxWidth="lg">
      {step === 'upload' ? (
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-card/40 px-6 py-10 text-center transition-colors hover:bg-muted/50"
          >
            <FileUp className="h-6 w-6 text-subtle-foreground" />
            <span className="text-xs font-medium text-foreground">
              {file ? file.name : t`Choose a CSV file`}
            </span>
            <span className="type-micro text-subtle-foreground">
              <Trans>Up to 20MB. The first row must be a header row.</Trans>
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const chosen = e.target.files?.[0]
              if (chosen) void handleFileChosen(chosen)
            }}
          />
        </div>
      ) : null}

      {step === 'mapping' ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            importMutation.mutate()
          }}
        >
          <p className="type-micro text-subtle-foreground">
            <Trans>
              Map your CSV columns to contact fields. Unmapped columns are ignored — use columns
              headed <code>attributes.&lt;key&gt;</code> (e.g. attributes.plan) import into custom
              attributes automatically.
            </Trans>
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {MAPPING_TARGETS.map((target) => {
              const targetLabel = i18n._(target.label)
              return (
                <div key={target.key} className="flex items-center gap-2">
                  <span className="w-32 shrink-0 text-xs text-foreground">{targetLabel}</span>
                  <Select
                    value={mapping[target.key] ?? ''}
                    onChange={(e) =>
                      setMapping((current) => {
                        const next = { ...current }
                        if (e.target.value) next[target.key] = e.target.value
                        else delete next[target.key]
                        return next
                      })
                    }
                    aria-label={t({
                      message: `Column for ${targetLabel}`,
                      comment: 'Accessible label for CSV column mapping dropdown'
                    })}
                  >
                    <option value="">
                      {t({
                        message: '— skip —',
                        comment: 'Dropdown option to skip importing a CSV column'
                      })}
                    </option>
                    {headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </Select>
                </div>
              )
            })}
          </div>
          <div className="flex justify-between">
            <Button type="button" variant="ghost" onClick={() => setStep('upload')}>
              <Trans comment="Button returning to the previous step in the CSV import wizard">
                Back
              </Trans>
            </Button>
            <Button type="submit" disabled={importMutation.isPending}>
              {importMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <Trans>Start import</Trans>
            </Button>
          </div>
        </form>
      ) : null}

      {step === 'progress' && jobId ? (
        <ImportProgress
          workspaceId={workspaceId}
          jobId={jobId}
          onDone={() => {
            onFinished?.()
            onClose()
          }}
        />
      ) : null}
    </Dialog>
  )
}

function ImportProgress({
  workspaceId,
  jobId,
  onDone
}: {
  workspaceId: string
  jobId: string
  onDone: () => void
}) {
  const { t } = useLingui()
  const statusQuery = useQuery({
    queryKey: ['contact-import-status', workspaceId, jobId],
    queryFn: () => fetchContactImportStatus({ workspaceId, jobId }),
    refetchInterval: (query) => {
      const status = query.state.data?.job.status
      return status === 'completed' || status === 'failed' ? false : 1500
    }
  })

  const job = statusQuery.data?.job
  const finished = job?.status === 'completed' || job?.status === 'failed'
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone

  // Auto-close a couple of seconds after success so the agent sees the outcome.
  useEffect(() => {
    if (!finished || job?.status !== 'completed') return
    const timer = window.setTimeout(() => onDoneRef.current(), 2500)
    return () => window.clearTimeout(timer)
  }, [finished, job?.status])

  if (!job) {
    return (
      <div className="flex items-center gap-2 py-6 type-micro text-subtle-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> <Trans>Starting import…</Trans>
      </div>
    )
  }

  const progress = job.totalRows > 0 ? Math.round((job.processedRows / job.totalRows) * 100) : 0

  return (
    <div className="space-y-4 py-2">
      <div className="flex items-center gap-2">
        {job.status === 'completed' ? (
          <CheckCircle2 className="h-4 w-4 text-success" />
        ) : job.status === 'failed' ? (
          <XCircle className="h-4 w-4 text-destructive" />
        ) : (
          <Loader2 className="h-4 w-4 animate-spin text-subtle-foreground" />
        )}
        <span className="text-xs font-medium capitalize text-foreground">{job.status}</span>
        <span className="type-micro text-subtle-foreground">
          <Trans comment="CSV import progress showing processed rows out of total rows">
            {job.processedRows}/{job.totalRows || '…'} rows
          </Trans>
        </span>
      </div>

      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${progress}%` }}
        />
      </div>

      <div className="grid grid-cols-4 gap-2 text-center">
        <ProgressStat
          label={t({ message: 'Created', comment: 'CSV import stat for newly created contacts' })}
          value={job.createdCount}
        />
        <ProgressStat
          label={t({ message: 'Updated', comment: 'CSV import stat for updated contacts' })}
          value={job.updatedCount}
        />
        <ProgressStat
          label={t({ message: 'Skipped', comment: 'CSV import stat for skipped CSV rows' })}
          value={job.skippedCount}
        />
        <ProgressStat
          label={t({ message: 'Errors', comment: 'CSV import stat for failed CSV rows' })}
          value={job.errorCount}
          destructive={job.errorCount > 0}
        />
      </div>

      {job.errors.length > 0 ? (
        <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-border/70 bg-muted/40 p-2">
          {job.errors.slice(0, 20).map((error) => (
            <p key={`row-${error.row}`} className="type-micro text-destructive">
              <Trans comment="CSV import error line with 1-based row number">
                Row {error.row}: {error.message}
              </Trans>
            </p>
          ))}
          {job.errors.length > 20 ? (
            <p className="type-micro text-subtle-foreground">
              <Trans comment="Indicator that additional CSV import errors are hidden">
                …and {job.errors.length - 20} more
              </Trans>
            </p>
          ) : null}
        </div>
      ) : null}

      {finished ? (
        <div className="flex justify-end">
          <Button type="button" onClick={onDone}>
            <Trans comment="Button closing the finished CSV import dialog">Done</Trans>
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function ProgressStat({
  label,
  value,
  destructive
}: {
  label: string
  value: number
  destructive?: boolean
}) {
  return (
    <div className="rounded-lg border border-border/70 bg-card/60 px-2 py-1.5">
      <p
        className={`text-sm font-semibold ${destructive ? 'text-destructive' : 'text-foreground'}`}
      >
        {value}
      </p>
      <p className="type-micro text-subtle-foreground">{label}</p>
    </div>
  )
}

/** Minimal header-line parser — handles quoted headers with commas inside. */
function parseCsvHeaderLine(line: string): string[] {
  const headers: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (inQuotes) {
      if (char === '"') {
        if (line[i + 1] === '"') {
          current += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        current += char
      }
    } else if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      headers.push(current.trim())
      current = ''
    } else {
      current += char
    }
  }
  headers.push(current.trim())
  return headers.filter((header) => header.length > 0)
}
