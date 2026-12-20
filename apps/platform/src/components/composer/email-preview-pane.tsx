import { Trans, useLingui } from '@lingui/react/macro'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { previewEmailReply } from '@/lib/api'
import { cn } from '@/lib/utils'

interface EmailPreviewPaneProps {
  workspaceId: string
  subject: string
  bodyMarkdown: string
}

export function EmailPreviewPane({ workspaceId, subject, bodyMarkdown }: EmailPreviewPaneProps) {
  const { t } = useLingui()
  const [format, setFormat] = useState<'html' | 'text'>('html')

  const previewQuery = useQuery({
    queryKey: ['email-preview', workspaceId, subject, bodyMarkdown],
    queryFn: () =>
      previewEmailReply({
        workspaceId,
        data: { subject: subject || 'Support Reply', bodyMarkdown }
      }),
    enabled: Boolean(workspaceId && bodyMarkdown.trim().length > 0)
  })

  if (!bodyMarkdown.trim()) {
    return (
      <div className="flex h-44 items-center justify-center px-3 text-xs text-subtle-foreground">
        <Trans>Write a message to preview the React Email layout.</Trans>
      </div>
    )
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-border/70 bg-muted/50 px-3.5 py-1.5">
        <span className="type-micro font-medium text-subtle-foreground">
          <Trans>React Email Render Preview</Trans>
        </span>
        <div className="flex items-center gap-1 rounded-md border border-border/70 bg-background p-0.5">
          <button
            type="button"
            onClick={() => setFormat('html')}
            className={cn(
              'cursor-pointer rounded px-2 py-0.5 type-micro font-medium',
              format === 'html' ? 'bg-accent text-foreground' : 'text-subtle-foreground'
            )}
          >
            HTML
          </button>
          <button
            type="button"
            onClick={() => setFormat('text')}
            className={cn(
              'cursor-pointer rounded px-2 py-0.5 type-micro font-medium',
              format === 'text' ? 'bg-accent text-foreground' : 'text-subtle-foreground'
            )}
          >
            <Trans>Markdown / Text</Trans>
          </button>
        </div>
      </div>

      {previewQuery.isLoading ? (
        <div className="flex h-44 items-center justify-center text-xs text-subtle-foreground">
          <Trans>Rendering React Email preview...</Trans>
        </div>
      ) : previewQuery.error ? (
        <div className="p-3 text-xs text-destructive">
          {previewQuery.error instanceof Error
            ? previewQuery.error.message
            : t`Preview failed to render`}
        </div>
      ) : format === 'html' ? (
        <iframe
          title={t`React Email HTML Preview`}
          srcDoc={previewQuery.data?.html ?? ''}
          sandbox=""
          className="h-52 w-full border-0 bg-white"
        />
      ) : (
        <pre className="h-52 overflow-y-auto whitespace-pre-wrap p-3 font-mono type-caption text-muted-foreground">
          {previewQuery.data?.text ?? bodyMarkdown}
        </pre>
      )}
    </div>
  )
}
