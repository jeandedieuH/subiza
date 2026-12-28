import { el } from './lib/dom'
import { appendSheet } from './lib/sheet'
import type { PrechatConfig, SubizaWidgetSettings, WidgetStrings } from './types'

export interface PrechatValues {
  name?: string
  email?: string
  phone?: string
  attributes: Record<string, unknown>
}

export const PRECHAT_CSS = `
.sbz-prechat{display:grid;gap:10px}
.sbz-prechat-head{display:grid;gap:3px}
.sbz-prechat-title{margin:0;font-size:14.5px;font-weight:600;color:var(--sbz-text)}
.sbz-prechat-intro{margin:0;font-size:12.5px;color:var(--sbz-text-muted);line-height:1.45}
.sbz-prechat-badge{display:inline-flex;align-items:center;gap:5px;width:fit-content;padding:2px 8px;border-radius:var(--sbz-radius-pill);font-size:11px;font-weight:500;background:var(--sbz-muted-wash);color:var(--sbz-text-muted)}
.sbz-prechat-field{display:grid;gap:4px}
.sbz-prechat-label{font-size:12px;font-weight:500;color:var(--sbz-text)}
.sbz-prechat-req{color:var(--sbz-danger);margin-inline-start:2px}
.sbz-prechat-input{appearance:none;width:100%;box-sizing:border-box;border:1px solid var(--sbz-input-border);border-radius:var(--sbz-radius-md);background:var(--sbz-surface);color:var(--sbz-text);font:inherit;font-size:13px;padding:7px 10px;transition:border-color var(--sbz-duration-base) var(--sbz-ease-out),box-shadow var(--sbz-duration-base) var(--sbz-ease-out)}
.sbz-prechat-input:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:1px;border-color:var(--sbz-brand-text)}
.sbz-prechat-input::placeholder{color:var(--sbz-text-faint)}
textarea.sbz-prechat-input{min-height:66px;resize:vertical}
.sbz-prechat-help{margin:0;font-size:11px;color:var(--sbz-text-muted)}
.sbz-prechat-privacy{margin:0;font-size:11px;color:var(--sbz-text-muted);line-height:1.4}
.sbz-prechat-privacy a{color:var(--sbz-brand-text);text-decoration:underline;margin-inline-start:4px}
.sbz-prechat-actions{display:grid;gap:6px;padding-top:2px}
.sbz-prechat-submit{width:100%;min-height:36px;border:0;border-radius:var(--sbz-radius-md);background:var(--sbz-brand);color:var(--sbz-brand-fg);font:inherit;font-size:13px;font-weight:600;cursor:pointer;padding:8px 12px;transition:opacity .15s}
.sbz-prechat-submit:hover{opacity:.92}
.sbz-prechat-submit:focus-visible{outline:2px solid var(--sbz-brand-text);outline-offset:2px}
.sbz-prechat-skip{width:100%;border:1px solid transparent;border-radius:var(--sbz-radius-md);background:transparent;color:var(--sbz-text-muted);font:inherit;font-size:12px;font-weight:500;cursor:pointer;padding:6px 10px}
.sbz-prechat-skip:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-followup{display:grid;gap:7px;background:var(--sbz-canvas);border:1px solid var(--sbz-border);border-radius:var(--sbz-radius-lg);padding:10px 12px;margin-top:4px}
.sbz-followup-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.sbz-followup-title{margin:0;font-size:12px;font-weight:500;color:var(--sbz-text)}
.sbz-followup-close{border:0;background:transparent;color:var(--sbz-text-muted);cursor:pointer;font-size:15px;line-height:1;padding:2px 5px;border-radius:var(--sbz-radius-md)}
.sbz-followup-close:hover{background:var(--sbz-muted-wash);color:var(--sbz-text)}
.sbz-followup-row{display:flex;gap:6px;align-items:center}
.sbz-followup-row .sbz-prechat-input{flex:1;min-width:0}
.sbz-followup-btn{border:0;border-radius:var(--sbz-radius-md);background:var(--sbz-brand);color:var(--sbz-brand-fg);font:inherit;font-size:12px;font-weight:600;padding:7px 12px;cursor:pointer;flex-shrink:0}
`

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** Determines whether the pre-chat form should be shown before the first message. */
export function shouldShowPrechat({
  config,
  supportOnline,
  hasIdentity,
  dismissed
}: {
  config?: PrechatConfig | undefined
  supportOnline: boolean
  hasIdentity: boolean
  dismissed: boolean
}): boolean {
  if (!config?.enabled || dismissed || hasIdentity) return false
  if (config.displayMode === 'offline') return !supportOnline
  return true
}

/** Renders the workspace-configured pre-chat form with an always-available anonymous skip option. */
export function createPrechatForm({
  config,
  supportOnline = true,
  shadowRoot,
  initialValues,
  strings,
  onSubmit,
  onSkip
}: {
  config: PrechatConfig
  supportOnline?: boolean
  shadowRoot?: ShadowRoot
  initialValues?: { name?: string | undefined; email?: string | undefined }
  strings?: Partial<WidgetStrings> | undefined
  onSubmit: (values: PrechatValues) => void
  onSkip?: () => void
}): HTMLElement {
  const s = strings ?? {}
  if (shadowRoot) appendSheet(shadowRoot, PRECHAT_CSS, 'prechat')

  const values: PrechatValues = { attributes: {} }
  const form = el('form', { class: 'sbz-prechat' })
  const titleText = !supportOnline
    ? config.offlineTitle?.trim() || s.prechatOfflineTitle || "We're currently offline"
    : config.title?.trim() || s.prechatTitle || 'Before we start'
  const introText = !supportOnline
    ? config.offlineIntro?.trim() ||
      s.prechatOfflineIntro ||
      "Leave your details and we'll follow up by email."
    : config.introMarkdown?.trim() || ''

  const head = el(
    'div',
    { class: 'sbz-prechat-head' },
    !supportOnline
      ? el('span', { class: 'sbz-prechat-badge', text: s.offline ?? 'Offline' })
      : null,
    el('h3', { class: 'sbz-prechat-title', text: titleText }),
    introText ? el('p', { class: 'sbz-prechat-intro', text: introText }) : null
  )
  form.append(head)

  const addField = (label: string, input: HTMLElement, required = false, helpText?: string) => {
    const labelEl = el(
      'span',
      { class: 'sbz-prechat-label' },
      label,
      required ? el('span', { class: 'sbz-prechat-req', text: '*' }) : null
    )
    form.append(
      el(
        'label',
        { class: 'sbz-prechat-field' },
        labelEl,
        input,
        helpText ? el('p', { class: 'sbz-prechat-help', text: helpText }) : null
      )
    )
  }

  let nameInput: HTMLInputElement | null = null
  if (config.collectName !== false) {
    nameInput = el('input', {
      class: 'sbz-prechat-input',
      attrs: {
        type: 'text',
        autocomplete: 'name',
        placeholder: s.prechatNamePlaceholder ?? 'Your name',
        ...(initialValues?.name ? { value: initialValues.name } : {}),
        ...(config.requireName ? { required: 'required' } : {})
      }
    }) as HTMLInputElement
    addField(s.prechatNameLabel ?? 'Name', nameInput, Boolean(config.requireName))
  }

  const emailInput = el('input', {
    class: 'sbz-prechat-input',
    attrs: {
      type: 'email',
      autocomplete: 'email',
      placeholder: 'you@example.com',
      ...(initialValues?.email ? { value: initialValues.email } : {}),
      ...(config.collectEmail ? { required: 'required' } : {})
    }
  }) as HTMLInputElement
  addField(s.prechatEmailLabel ?? 'Email', emailInput, Boolean(config.collectEmail))

  for (const field of config.fields ?? []) {
    let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    if (field.type === 'textarea') {
      input = el('textarea', {
        class: 'sbz-prechat-input',
        attrs: field.placeholder ? { placeholder: field.placeholder } : undefined
      }) as HTMLTextAreaElement
    } else if (field.type === 'select') {
      input = el(
        'select',
        { class: 'sbz-prechat-input' },
        el('option', {
          text: s.prechatSelectPlaceholder ?? 'Select…',
          attrs: { value: '' }
        }),
        ...(field.options ?? []).map((option) =>
          el('option', { text: option, attrs: { value: option } })
        )
      ) as HTMLSelectElement
    } else {
      // HTML has no `type="phone"`; map phone fields to `tel` with tel autocomplete.
      const inputType = field.type === 'phone' ? 'tel' : field.type
      input = el('input', {
        class: 'sbz-prechat-input',
        attrs: {
          type: inputType,
          ...(field.type === 'phone' ? { autocomplete: 'tel' } : {}),
          ...(field.placeholder ? { placeholder: field.placeholder } : {})
        }
      }) as HTMLInputElement
    }
    if (field.required) input.setAttribute('required', 'required')
    input.dataset.prechatKey = field.key
    input.dataset.attributeKey = field.attributeKey ?? field.key
    addField(field.label, input, Boolean(field.required), field.helpText)
  }

  const noticeText = config.privacyNotice?.trim()
  const safePrivacyUrl =
    config.privacyUrl && isSafeHttpUrl(config.privacyUrl) ? config.privacyUrl : null
  if (noticeText || safePrivacyUrl) {
    form.append(
      el(
        'p',
        { class: 'sbz-prechat-privacy' },
        noticeText || s.prechatPrivacyFallback || 'Your details stay private.',
        safePrivacyUrl
          ? el('a', {
              text: s.prechatPrivacyLink ?? 'Privacy policy',
              attrs: {
                href: safePrivacyUrl,
                target: '_blank',
                rel: 'noopener noreferrer'
              }
            })
          : null
      )
    )
  }

  form.append(
    el(
      'div',
      { class: 'sbz-prechat-actions' },
      el('button', {
        class: 'sbz-prechat-submit',
        text: config.submitLabel?.trim() || s.prechatSubmitLabel || 'Start chat',
        attrs: { type: 'submit' }
      }),
      onSkip
        ? el('button', {
            type: 'button',
            class: 'sbz-prechat-skip',
            text: s.prechatSkipLabel ?? 'Skip & chat anonymously',
            on: { click: () => onSkip() }
          })
        : null
    )
  )

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!form.reportValidity()) return
    const name = nameInput?.value.trim() ?? ''
    const email = emailInput.value.trim()
    if (name) values.name = name
    if (email) values.email = email
    for (const input of Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        '[data-prechat-key]'
      )
    )) {
      const val = input.value.trim()
      if (!val) continue
      const key = input.dataset.attributeKey ?? input.dataset.prechatKey
      if (key) values.attributes[key] = val
      if (!values.phone && input instanceof HTMLInputElement && input.type === 'tel') {
        values.phone = val
      }
    }
    onSubmit(values)
  })
  return form
}

/**
 * Compact inline nudge shown during offline conversations when the visitor
 * skipped the pre-chat form and hasn't provided an email yet.
 */
export function createFollowUpEmailCard({
  shadowRoot,
  initialName,
  strings,
  onSubmit,
  onDismiss
}: {
  shadowRoot?: ShadowRoot
  initialName?: string | undefined
  strings?: Partial<WidgetStrings> | undefined
  onSubmit: (values: { name?: string; email: string }) => void
  onDismiss: () => void
}): HTMLElement {
  const s = strings ?? {}
  if (shadowRoot) appendSheet(shadowRoot, PRECHAT_CSS, 'prechat')

  const nameInput = el('input', {
    class: 'sbz-prechat-input',
    attrs: {
      type: 'text',
      autocomplete: 'name',
      placeholder: s.followUpNamePlaceholder ?? 'Your name (optional)',
      'aria-label': s.followUpNameLabel ?? 'Your name',
      ...(initialName ? { value: initialName } : {})
    }
  }) as HTMLInputElement

  const input = el('input', {
    class: 'sbz-prechat-input',
    attrs: {
      type: 'email',
      required: 'required',
      autocomplete: 'email',
      placeholder: 'you@example.com',
      'aria-label': s.followUpEmailLabel ?? 'Email for offline reply'
    }
  }) as HTMLInputElement

  const card = el(
    'form',
    { class: 'sbz-followup' },
    el(
      'div',
      { class: 'sbz-followup-head' },
      el('p', {
        class: 'sbz-followup-title',
        text: s.followUpTitle ?? "We're offline — leave your details for a reply"
      }),
      el('button', {
        type: 'button',
        class: 'sbz-followup-close',
        text: '×',
        ariaLabel: s.followUpDismiss ?? 'Dismiss contact prompt',
        on: { click: () => onDismiss() }
      })
    ),
    !initialName ? nameInput : null,
    el(
      'div',
      { class: 'sbz-followup-row' },
      input,
      el('button', {
        class: 'sbz-followup-btn',
        text: s.followUpSave ?? 'Save',
        attrs: { type: 'submit' }
      })
    )
  )

  card.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!card.reportValidity()) return
    const name = nameInput.value.trim()
    const email = input.value.trim()
    if (email) onSubmit({ ...(name ? { name } : {}), email })
  })

  return card
}

const prechatStateByWorkspace = new Map<
  string,
  { prechat: boolean; followUp: boolean; key?: string | undefined }
>()

function getWorkspacePrechatState(workspaceId: string) {
  let entry = prechatStateByWorkspace.get(workspaceId)
  if (!entry) {
    let dismissed = false
    let followUp = false
    try {
      dismissed = sessionStorage.getItem(`subiza_prechat_${workspaceId}`) === '1'
      followUp = sessionStorage.getItem(`subiza_followup_${workspaceId}`) === '1'
    } catch {}
    entry = { prechat: dismissed, followUp }
    prechatStateByWorkspace.set(workspaceId, entry)
  }
  return entry
}

function persistPrechatDismissed(
  workspaceId: string,
  state: { prechat: boolean; key?: string | undefined }
) {
  state.prechat = true
  state.key = undefined
  try {
    sessionStorage.setItem(`subiza_prechat_${workspaceId}`, '1')
  } catch {}
}

function persistFollowUpDismissed(workspaceId: string, state: { followUp: boolean }) {
  state.followUp = true
  try {
    sessionStorage.setItem(`subiza_followup_${workspaceId}`, '1')
  } catch {}
}

/**
 * Coordinates pre-chat form & offline follow-up email card inside the lazy chunk
 * so the core chat bundle stays minimal.
 */
export function syncPrechatSlots({
  settings,
  config,
  supportOnline,
  hasMessages,
  shadowRoot,
  prechatHost,
  followUpHost,
  strings,
  onUpdateSettings,
  onRerender
}: {
  settings: SubizaWidgetSettings
  config?: PrechatConfig | undefined
  supportOnline: boolean
  hasMessages: boolean
  shadowRoot: ShadowRoot
  prechatHost: HTMLElement
  followUpHost: HTMLElement
  strings?: Partial<WidgetStrings> | undefined
  onUpdateSettings: (next: SubizaWidgetSettings) => void
  onRerender: () => void
}): void {
  const workspaceId = settings.workspaceId
  const initialValues = { name: settings.name, email: settings.email }
  const hasIdentity = Boolean(
    settings.userId || settings.email || (settings.name && !config?.collectEmail)
  )
  const state = getWorkspacePrechatState(workspaceId)

  const mergeDetails = (values: Partial<PrechatValues>) => {
    onUpdateSettings({
      ...settings,
      ...(values.name ? { name: values.name } : {}),
      ...(values.email ? { email: values.email } : {}),
      ...(values.phone ? { phone: values.phone } : {}),
      attributes: { ...(settings.attributes ?? {}), ...(values.attributes ?? {}) }
    })
  }

  if (!hasMessages) {
    followUpHost.hidden = true
    followUpHost.replaceChildren()
    if (
      !shouldShowPrechat({ config, supportOnline, hasIdentity, dismissed: state.prechat }) ||
      !config
    ) {
      prechatHost.hidden = true
      prechatHost.replaceChildren()
      state.key = undefined
      return
    }
    const renderKey = `${supportOnline}:${strings?.prechatTitle ?? ''}:${JSON.stringify(config)}`
    if (state.key !== renderKey || !prechatHost.firstChild) {
      state.key = renderKey
      prechatHost.hidden = false
      prechatHost.replaceChildren(
        createPrechatForm({
          config,
          supportOnline,
          shadowRoot,
          initialValues,
          strings,
          onSubmit: (values) => {
            persistPrechatDismissed(workspaceId, state)
            if (values.email) persistFollowUpDismissed(workspaceId, state)
            prechatHost.hidden = true
            mergeDetails(values)
          },
          onSkip: () => {
            persistPrechatDismissed(workspaceId, state)
            prechatHost.hidden = true
            prechatHost.replaceChildren()
            onRerender()
          }
        })
      )
    }
    return
  }

  if (!state.prechat) persistPrechatDismissed(workspaceId, state)
  prechatHost.hidden = true
  prechatHost.replaceChildren()

  const showFollowUp =
    !supportOnline &&
    !initialValues?.email &&
    !state.followUp &&
    Boolean(config?.enabled) &&
    config?.followUpEmail !== false

  if (!showFollowUp) {
    followUpHost.hidden = true
    followUpHost.replaceChildren()
    return
  }

  if (!followUpHost.firstChild) {
    followUpHost.hidden = false
    followUpHost.replaceChildren(
      createFollowUpEmailCard({
        shadowRoot,
        initialName: settings.name,
        strings,
        onSubmit: (values) => {
          persistFollowUpDismissed(workspaceId, state)
          followUpHost.hidden = true
          followUpHost.replaceChildren()
          mergeDetails(values)
        },
        onDismiss: () => {
          persistFollowUpDismissed(workspaceId, state)
          followUpHost.hidden = true
          followUpHost.replaceChildren()
        }
      })
    )
  }
}
