import { el } from './lib/dom'
import type { PrechatConfig } from './types'

export interface PrechatValues {
  name?: string
  email?: string
  attributes: Record<string, unknown>
}

/** Renders the workspace-configured pre-chat form. Values are mapped back into CRM custom attributes. */
export function createPrechatForm({
  config,
  onSubmit
}: {
  config: PrechatConfig
  onSubmit: (values: PrechatValues) => void
}): HTMLElement {
  const values: PrechatValues = { attributes: {} }
  const form = el('form', { class: 'sbz-prechat' })
  form.append(
    el('h3', { text: config.title ?? 'Before we start' }),
    config.introMarkdown
      ? el('p', { class: 'sbz-prechat-intro', text: config.introMarkdown })
      : el('span')
  )

  const addField = (label: string, input: HTMLElement, required = false) => {
    form.append(
      el(
        'label',
        { class: 'sbz-prechat-field' },
        el('span', { text: required ? `${label} *` : label }),
        input
      )
    )
  }

  const nameInput = el('input', {
    attrs: { type: 'text', autocomplete: 'name' }
  }) as HTMLInputElement
  addField('Name', nameInput)
  const emailInput = el('input', {
    attrs: {
      type: 'email',
      autocomplete: 'email',
      ...(config.collectEmail ? { required: 'required' } : {})
    }
  }) as HTMLInputElement
  addField('Email', emailInput, Boolean(config.collectEmail))

  for (const field of config.fields ?? []) {
    let input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    if (field.type === 'textarea') input = el('textarea') as HTMLTextAreaElement
    else if (field.type === 'select') {
      input = el(
        'select',
        {},
        ...(field.options ?? []).map((option) =>
          el('option', { text: option, attrs: { value: option } })
        )
      ) as HTMLSelectElement
    } else
      input = el('input', {
        attrs: { type: field.type === 'text' ? 'text' : field.type }
      }) as HTMLInputElement
    if (field.required) input.setAttribute('required', 'required')
    input.dataset.prechatKey = field.key
    input.dataset.attributeKey = field.attributeKey ?? field.key
    addField(field.label, input, Boolean(field.required))
  }

  form.append(
    el('button', { class: 'sbz-prechat-submit', text: 'Start chat', attrs: { type: 'submit' } })
  )
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!form.reportValidity()) return
    const name = nameInput.value.trim()
    const email = emailInput.value.trim()
    if (name) values.name = name
    if (email) values.email = email
    for (const input of Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        '[data-prechat-key]'
      )
    )) {
      const key = input.dataset.attributeKey ?? input.dataset.prechatKey
      if (key && input.value.trim()) values.attributes[key] = input.value.trim()
    }
    onSubmit(values)
  })
  return form
}
