import { Trans, useLingui } from '@lingui/react/macro'
import { prechatWorkspaceConfigSchema, type WorkspaceDetail } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, ClipboardList } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { fetchCustomAttributes, updateWorkspace } from '@/lib/api'
import { toast } from '@/stores/toast-store'
import {
  fromFieldDraft,
  type PrechatFieldDraft,
  PrechatFieldEditor,
  toFieldDraft
} from './prechat/prechat-field-editor'
import { PrechatPreview } from './prechat/prechat-preview'

export interface WorkspacePrechatCardProps {
  workspace: WorkspaceDetail
  isAdmin: boolean
}

/**
 * Configures the widget's optional pre-chat & offline contact form.
 * Visitors can always skip the form to chat anonymously.
 */
export function WorkspacePrechatCard({ workspace, isAdmin }: WorkspacePrechatCardProps) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const initial = workspace.prechatConfig

  const [enabled, setEnabled] = useState(Boolean(initial?.enabled))
  const [displayMode, setDisplayMode] = useState<'always' | 'offline'>(
    initial?.displayMode ?? 'always'
  )
  const [collectName, setCollectName] = useState(initial?.collectName ?? true)
  const [requireName, setRequireName] = useState(Boolean(initial?.requireName))
  const [collectEmail, setCollectEmail] = useState(Boolean(initial?.collectEmail))
  const [followUpEmail, setFollowUpEmail] = useState(initial?.followUpEmail ?? true)
  const [title, setTitle] = useState(initial?.title ?? '')
  const [introMarkdown, setIntroMarkdown] = useState(initial?.introMarkdown ?? '')
  const [offlineTitle, setOfflineTitle] = useState(initial?.offlineTitle ?? '')
  const [offlineIntro, setOfflineIntro] = useState(initial?.offlineIntro ?? '')
  const [submitLabel, setSubmitLabel] = useState(initial?.submitLabel ?? '')
  const [privacyNotice, setPrivacyNotice] = useState(initial?.privacyNotice ?? '')
  const [privacyUrl, setPrivacyUrl] = useState(initial?.privacyUrl ?? '')
  const [fields, setFields] = useState<PrechatFieldDraft[]>(() =>
    (initial?.fields ?? []).map(toFieldDraft)
  )
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      initial?.offlineTitle ||
        initial?.offlineIntro ||
        initial?.privacyNotice ||
        initial?.privacyUrl
    )
  )
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    const cfg = workspace.prechatConfig
    setEnabled(Boolean(cfg?.enabled))
    setDisplayMode(cfg?.displayMode ?? 'always')
    setCollectName(cfg?.collectName ?? true)
    setRequireName(Boolean(cfg?.requireName))
    setCollectEmail(Boolean(cfg?.collectEmail))
    setFollowUpEmail(cfg?.followUpEmail ?? true)
    setTitle(cfg?.title ?? '')
    setIntroMarkdown(cfg?.introMarkdown ?? '')
    setOfflineTitle(cfg?.offlineTitle ?? '')
    setOfflineIntro(cfg?.offlineIntro ?? '')
    setSubmitLabel(cfg?.submitLabel ?? '')
    setPrivacyNotice(cfg?.privacyNotice ?? '')
    setPrivacyUrl(cfg?.privacyUrl ?? '')
    setFields((cfg?.fields ?? []).map(toFieldDraft))
    setValidationError(null)
  }, [workspace.prechatConfig])

  const attributesQuery = useQuery({
    queryKey: ['custom-attributes', workspace.id],
    queryFn: () => fetchCustomAttributes(workspace.id),
    enabled: Boolean(workspace.id)
  })
  const contactAttributes = (attributesQuery.data?.attributes ?? []).filter(
    (attr) => attr.scope === 'contact'
  )

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        enabled,
        displayMode,
        collectName,
        requireName: collectName ? requireName : false,
        collectEmail,
        followUpEmail,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(introMarkdown.trim() ? { introMarkdown: introMarkdown.trim() } : {}),
        ...(offlineTitle.trim() ? { offlineTitle: offlineTitle.trim() } : {}),
        ...(offlineIntro.trim() ? { offlineIntro: offlineIntro.trim() } : {}),
        ...(submitLabel.trim() ? { submitLabel: submitLabel.trim() } : {}),
        ...(privacyNotice.trim() ? { privacyNotice: privacyNotice.trim() } : {}),
        ...(privacyUrl.trim() ? { privacyUrl: privacyUrl.trim() } : {}),
        fields: fields.map(fromFieldDraft)
      }
      const parsed = prechatWorkspaceConfigSchema.safeParse(payload)
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0]
        throw new Error(firstIssue?.message ?? t`Invalid pre-chat configuration`)
      }
      return updateWorkspace({
        workspaceId: workspace.id,
        data: { prechatConfig: parsed.data }
      })
    },
    onSuccess: async () => {
      setValidationError(null)
      toast.success(t`Pre-chat form settings saved`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspace.id] })
    },
    onError: (err) => {
      setValidationError(err.message)
      toast.error(t`Failed to save pre-chat form`, err.message)
    }
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setValidationError(null)
    saveMutation.mutate()
  }

  const disabled = !isAdmin || saveMutation.isPending

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-primary-text" />
              <Trans>Pre-chat &amp; Contact Form</Trans>
            </CardTitle>
            <CardDescription>
              <Trans>
                Collect visitor contact details before or during offline chats. Visitors can always
                skip the form to chat anonymously.
              </Trans>
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="ws-prechat-enabled" className="mb-0 cursor-pointer text-xs">
              {enabled ? (
                <Trans comment="Pre-chat form toggle state label">Enabled</Trans>
              ) : (
                <Trans comment="Pre-chat form toggle state label">Disabled</Trans>
              )}
            </Label>
            <Switch
              id="ws-prechat-enabled"
              checked={enabled}
              disabled={disabled}
              onCheckedChange={setEnabled}
            />
          </div>
        </div>
      </CardHeader>

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ws-prechat-mode">
                <Trans>When to show</Trans>
              </Label>
              <Select
                id="ws-prechat-mode"
                disabled={disabled}
                value={displayMode}
                onChange={(e) => setDisplayMode(e.target.value as 'always' | 'offline')}
              >
                <option value="always">{t`Always (before first message)`}</option>
                <option value="offline">{t`Only when team is offline`}</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ws-prechat-submit">
                <Trans>Submit button label</Trans>
              </Label>
              <Input
                id="ws-prechat-submit"
                disabled={disabled}
                maxLength={40}
                placeholder={t({
                  message: 'Start chat',
                  comment: 'Placeholder for pre-chat form submit button label'
                })}
                value={submitLabel}
                onChange={(e) => setSubmitLabel(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 rounded-xl border border-border/80 bg-background/40 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start">
              <div>
                <Label htmlFor="ws-prechat-name" className="mb-0">
                  <Trans>Ask for name</Trans>
                </Label>
                <p className="text-[11px] text-subtle-foreground">
                  <Trans>Shows a name field</Trans>
                </p>
              </div>
              <Switch
                id="ws-prechat-name"
                checked={collectName}
                disabled={disabled}
                onCheckedChange={(checked) => {
                  setCollectName(checked)
                  if (!checked) setRequireName(false)
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start">
              <div>
                <Label htmlFor="ws-prechat-require-name" className="mb-0">
                  <Trans>Require name on submit</Trans>
                </Label>
                <p className="text-[11px] text-subtle-foreground">
                  <Trans>Applies if visitor submits form</Trans>
                </p>
              </div>
              <Switch
                id="ws-prechat-require-name"
                checked={collectName && requireName}
                disabled={disabled || !collectName}
                onCheckedChange={setRequireName}
              />
            </div>

            <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start">
              <div>
                <Label htmlFor="ws-prechat-email" className="mb-0">
                  <Trans>Require email on submit</Trans>
                </Label>
                <p className="text-[11px] text-subtle-foreground">
                  <Trans>Applies if visitor submits form</Trans>
                </p>
              </div>
              <Switch
                id="ws-prechat-email"
                checked={collectEmail}
                disabled={disabled}
                onCheckedChange={setCollectEmail}
              />
            </div>

            <div className="flex items-center justify-between gap-2 sm:flex-col sm:items-start">
              <div>
                <Label htmlFor="ws-prechat-followup" className="mb-0">
                  <Trans>Offline email nudge</Trans>
                </Label>
                <p className="text-[11px] text-subtle-foreground">
                  <Trans>Prompt skipped visitors when offline</Trans>
                </p>
              </div>
              <Switch
                id="ws-prechat-followup"
                checked={followUpEmail}
                disabled={disabled}
                onCheckedChange={setFollowUpEmail}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ws-prechat-title">
                <Trans>Form title</Trans>
              </Label>
              <Input
                id="ws-prechat-title"
                disabled={disabled}
                maxLength={120}
                placeholder={t({
                  message: 'Before we start',
                  comment: 'Placeholder for pre-chat form title'
                })}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ws-prechat-intro">
                <Trans>Intro message</Trans>
              </Label>
              <Input
                id="ws-prechat-intro"
                disabled={disabled}
                maxLength={1000}
                placeholder={t`Share a few details so we can help faster.`}
                value={introMarkdown}
                onChange={(e) => setIntroMarkdown(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="px-1.5 text-xs text-muted-foreground"
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              {showAdvanced ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <Trans>Offline copy &amp; privacy notice</Trans>
            </Button>

            {showAdvanced ? (
              <div className="mt-3 space-y-4 rounded-xl border border-border/80 bg-background/40 p-3.5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ws-prechat-offline-title">
                      <Trans>Offline title</Trans>
                    </Label>
                    <Input
                      id="ws-prechat-offline-title"
                      disabled={disabled}
                      maxLength={120}
                      placeholder={t`We're currently offline`}
                      value={offlineTitle}
                      onChange={(e) => setOfflineTitle(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ws-prechat-privacy-url">
                      <Trans>Privacy policy URL (optional)</Trans>
                    </Label>
                    <Input
                      id="ws-prechat-privacy-url"
                      type="url"
                      disabled={disabled}
                      maxLength={500}
                      placeholder="https://example.com/privacy"
                      value={privacyUrl}
                      onChange={(e) => setPrivacyUrl(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="ws-prechat-offline-intro">
                      <Trans>Offline intro</Trans>
                    </Label>
                    <Textarea
                      id="ws-prechat-offline-intro"
                      disabled={disabled}
                      maxLength={1000}
                      className="min-h-16"
                      placeholder={t`Leave your details and we'll follow up by email.`}
                      value={offlineIntro}
                      onChange={(e) => setOfflineIntro(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ws-prechat-privacy-notice">
                      <Trans>Privacy notice</Trans>
                    </Label>
                    <Textarea
                      id="ws-prechat-privacy-notice"
                      disabled={disabled}
                      maxLength={300}
                      className="min-h-16"
                      placeholder={t`We only use your email to reply to this conversation.`}
                      value={privacyNotice}
                      onChange={(e) => setPrivacyNotice(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <PrechatFieldEditor
            fields={fields}
            contactAttributes={contactAttributes}
            disabled={disabled}
            onChange={setFields}
          />

          <PrechatPreview
            brandColor={workspace.settings.brandColor}
            workspaceName={workspace.name}
            enabled={enabled}
            displayMode={displayMode}
            collectName={collectName}
            requireName={requireName}
            collectEmail={collectEmail}
            title={title}
            introMarkdown={introMarkdown}
            offlineTitle={offlineTitle}
            offlineIntro={offlineIntro}
            submitLabel={submitLabel}
            privacyNotice={privacyNotice}
            fields={fields}
          />

          {validationError ? <p className="text-xs text-destructive">{validationError}</p> : null}

          {isAdmin ? (
            <div className="flex justify-end">
              <Button type="submit" size="md" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? (
                  <Trans comment="Submit button loading state while saving pre-chat settings">
                    Saving...
                  </Trans>
                ) : (
                  <Trans>Save Pre-chat Form</Trans>
                )}
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}
