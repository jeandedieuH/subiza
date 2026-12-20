import { Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { fetchWorkspaceHmacSecret, rotateWorkspaceHmacSecret } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface WorkspaceSecurityCardProps {
  workspaceId: string
}

const MASKED_SECRET = '••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••'

export function WorkspaceSecurityCard({ workspaceId }: WorkspaceSecurityCardProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [rotateConfirmOpen, setRotateConfirmOpen] = useState(false)

  const revealMutation = useMutation({
    mutationFn: () => fetchWorkspaceHmacSecret(workspaceId),
    onSuccess: (data) => setRevealedSecret(data.secret),
    onError: (err) => toast.error(t`Failed to load HMAC secret`, err.message)
  })

  const copyMutation = useMutation({
    mutationFn: async () => {
      const secret = revealedSecret ?? (await fetchWorkspaceHmacSecret(workspaceId)).secret
      await navigator.clipboard.writeText(secret)
      return secret
    },
    onSuccess: () => {
      setCopied(true)
      toast.success(t`HMAC secret copied`)
      window.setTimeout(() => setCopied(false), 1600)
    },
    onError: (err) => toast.error(t`Failed to copy HMAC secret`, err.message)
  })

  const rotateMutation = useMutation({
    mutationFn: () => rotateWorkspaceHmacSecret(workspaceId),
    onSuccess: async (data) => {
      setRevealedSecret(data.secret)
      toast.success(t`HMAC secret rotated`, t`Update your backend signing key immediately.`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-audit-logs', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to rotate HMAC secret`, err.message)
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-primary-text" />
          <Trans>Widget Identity Security (HMAC)</Trans>
        </CardTitle>
        <CardDescription>
          <Trans>
            Sign authenticated widget <code className="font-mono">userId</code> payloads on your
            backend using HMAC-SHA256 to prevent user impersonation.
          </Trans>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/80 bg-background/70 px-3 py-2">
          <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
            {revealedSecret ?? MASKED_SECRET}
          </code>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={revealMutation.isPending}
            onClick={() => {
              if (revealedSecret) {
                setRevealedSecret(null)
              } else {
                revealMutation.mutate()
              }
            }}
          >
            {revealedSecret ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {revealedSecret ? (
              <Trans comment="Button that hides the revealed HMAC secret">Hide</Trans>
            ) : revealMutation.isPending ? (
              <Trans comment="Button loading state while fetching the HMAC secret">
                Loading...
              </Trans>
            ) : (
              <Trans comment="Button that reveals the masked HMAC secret">Reveal</Trans>
            )}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={copyMutation.isPending}
            onClick={() => copyMutation.mutate()}
          >
            {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
            {copied ? (
              <Trans comment="Label shown after copying the HMAC secret">Copied</Trans>
            ) : (
              <Trans comment="Button that copies the HMAC secret">Copy</Trans>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={rotateMutation.isPending}
            onClick={() => setRotateConfirmOpen(true)}
          >
            <RefreshCw className="h-3 w-3" />
            <Trans comment="Button that rotates (regenerates) the HMAC secret">Rotate</Trans>
          </Button>
        </div>

        <pre className="overflow-x-auto rounded-xl border border-border/70 bg-background/50 p-3 font-mono type-caption text-muted-foreground">
          {`const userHash = crypto.createHmac('sha256', process.env.SUBIZA_HMAC_SECRET)\n  .update(user.id)\n  .digest('hex')`}
        </pre>

        <ConfirmDialog
          open={rotateConfirmOpen}
          onClose={() => setRotateConfirmOpen(false)}
          onConfirm={() => rotateMutation.mutate()}
          title={t`Rotate widget HMAC secret?`}
          description={t`Generating a new secret immediately invalidates all existing widget userHash signatures until your backend deploys the new secret.`}
          confirmLabel={t`Rotate secret`}
          tone="destructive"
          isPending={rotateMutation.isPending}
        />
      </CardContent>
    </Card>
  )
}
