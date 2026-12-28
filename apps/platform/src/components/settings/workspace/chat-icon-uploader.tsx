import { Trans, useLingui } from '@lingui/react/macro'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Loader2, Trash2 } from 'lucide-react'
import { type ChangeEvent, type DragEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { updateWorkspace, uploadWorkspaceLogo } from '@/lib/api'
import { toast } from '@/stores/toast-store'

const MAX_ICON_BYTES = 2 * 1024 * 1024
const ACCEPTED_ICON_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export interface ChatIconUploaderProps {
  workspaceId: string
  workspaceName: string
  logoUrl: string
  brandColor: string
  foregroundColor: string
  isAdmin: boolean
  disabled?: boolean
  onLogoUrlChange: (nextUrl: string) => void
}

/**
 * Lets workspace admins upload an icon for the live chat widget header (replacing
 * the default initial-letter placeholder), remove it, or paste an external image URL.
 */
export function ChatIconUploader({
  workspaceId,
  workspaceName,
  logoUrl,
  brandColor,
  foregroundColor,
  isAdmin,
  disabled = false,
  onLogoUrlChange
}: ChatIconUploaderProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const trimmedUrl = logoUrl.trim()
  const hasValidPreviewUrl = /^https?:\/\//i.test(trimmedUrl) && failedUrl !== trimmedUrl
  const fallbackInitial = (workspaceName.trim()[0] ?? 'S').toUpperCase()

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadWorkspaceLogo({ workspaceId, file }),
    onSuccess: async ({ workspace }) => {
      onLogoUrlChange(workspace.logoUrl ?? '')
      toast.success(t`Live chat icon uploaded`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to upload icon`, err.message)
  })

  const removeMutation = useMutation({
    mutationFn: () => updateWorkspace({ workspaceId, data: { logoUrl: null } }),
    onSuccess: async () => {
      onLogoUrlChange('')
      toast.success(t`Live chat icon removed`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to remove icon`, err.message)
  })

  const isBusy = disabled || uploadMutation.isPending || removeMutation.isPending

  function processSelectedFile(file: File | undefined) {
    if (!file || !isAdmin || isBusy) return
    if (!ACCEPTED_ICON_TYPES.has(file.type)) {
      toast.error(t`Unsupported image format`, t`Please upload a PNG, JPEG, WebP, or GIF image.`)
      return
    }
    if (file.size > MAX_ICON_BYTES) {
      toast.error(t`Image is too large`, t`Live chat icons must be 2 MB or smaller.`)
      return
    }
    uploadMutation.mutate(file)
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    processSelectedFile(file)
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setIsDragging(false)
    if (!isAdmin || isBusy) return
    processSelectedFile(event.dataTransfer.files?.[0])
  }

  return (
    <div className="space-y-3">
      <div className="space-y-0.5">
        <p className="text-xs font-medium text-foreground">
          <Trans>Live Chat Icon</Trans>
        </p>
        <p className="text-xs text-subtle-foreground">
          <Trans>
            Replaces the initial-letter placeholder in the live chat header. Recommended: square
            PNG, JPEG, WebP, or GIF up to 2 MB.
          </Trans>
        </p>
      </div>

      {/* Preview & upload dropzone */}
      <section
        aria-label={t`Live chat icon preview and upload`}
        onDragOver={(e) => {
          if (!isAdmin || isBusy) return
          e.preventDefault()
          setIsDragging(true)
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border px-4 py-3 transition-colors ${
          isDragging ? 'border-primary bg-primary/5' : 'border-border/80 bg-background/60'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div
            style={
              hasValidPreviewUrl
                ? undefined
                : { backgroundColor: brandColor, color: foregroundColor }
            }
            className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl text-base font-bold ${
              hasValidPreviewUrl ? 'border border-border bg-surface' : 'shadow-sm'
            }`}
          >
            {hasValidPreviewUrl ? (
              <img
                src={trimmedUrl}
                alt={t`Live chat icon preview`}
                className="h-full w-full object-cover"
                onError={() => setFailedUrl(trimmedUrl)}
              />
            ) : (
              <span aria-hidden="true">{fallbackInitial}</span>
            )}
          </div>

          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">{workspaceName}</p>
            <p className="text-xs text-subtle-foreground">
              {hasValidPreviewUrl ? (
                <Trans>Custom icon active</Trans>
              ) : (
                <Trans>Using initial placeholder</Trans>
              )}
            </p>
          </div>
        </div>

        {isAdmin ? (
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              aria-label={t`Upload live chat icon`}
              disabled={isBusy}
              onChange={handleFileChange}
            />
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={isBusy}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <Trans comment="Loading state while uploading a live chat icon">
                    Uploading...
                  </Trans>
                </>
              ) : (
                <>
                  <ImagePlus className="h-3.5 w-3.5" />
                  <Trans comment="Button to upload a custom icon for the live chat header">
                    Upload Icon
                  </Trans>
                </>
              )}
            </Button>

            {trimmedUrl ? (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={isBusy}
                onClick={() => removeMutation.mutate()}
              >
                {removeMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <Trans comment="Button to remove the uploaded live chat icon and restore placeholder">
                  Remove
                </Trans>
              </Button>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Optional external URL input for CDN-hosted icons */}
      <div className="space-y-1.5">
        <Label htmlFor="ws-logo-url" className="text-xs text-subtle-foreground">
          <Trans>Or paste an image URL</Trans>
        </Label>
        <Input
          id="ws-logo-url"
          type="url"
          disabled={!isAdmin || isBusy}
          placeholder="https://cdn.example.com/logo.png"
          value={logoUrl}
          onChange={(e) => onLogoUrlChange(e.target.value)}
        />
      </div>
    </div>
  )
}
