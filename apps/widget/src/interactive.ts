import { el } from './lib/dom'

interface InteractiveAction {
  id?: string
  label?: string
  value?: string
  url?: string
}

/** Renders structured AI/automation payloads as compact buttons/cards without adding core-bundle weight. */
export function renderInteractivePayload({
  payload,
  onAction,
  onFormSubmit
}: {
  payload: Record<string, unknown>
  onAction: (value: string) => void
  onFormSubmit?: ((formId: string, values: Record<string, string>) => void) | undefined
}): HTMLElement | null {
  const root = el('div', { class: 'sbz-interactive' })
  const renderAction = (action: InteractiveAction) => {
    if (!action.label) return null
    if (action.url) {
      return el('a', {
        class: 'sbz-option',
        text: action.label,
        attrs: { href: action.url, target: '_blank', rel: 'noopener noreferrer' }
      })
    }
    return el('button', {
      type: 'button',
      class: 'sbz-option',
      text: action.label,
      on: { click: () => onAction(action.value ?? action.label ?? '') }
    })
  }

  const options = Array.isArray(payload.options) ? (payload.options as InteractiveAction[]) : []
  for (const option of options) {
    const node = renderAction(option)
    if (node) root.appendChild(node)
  }

  const cards = Array.isArray(payload.cards)
    ? (payload.cards as Array<{
        title?: string
        description?: string
        imageUrl?: string
        actions?: InteractiveAction[]
      }>)
    : []
  for (const card of cards) {
    root.appendChild(
      el(
        'div',
        { class: 'sbz-card' },
        card.imageUrl
          ? el('img', { attrs: { src: card.imageUrl, alt: card.title ?? '', loading: 'lazy' } })
          : null,
        card.title ? el('strong', { text: card.title }) : null,
        card.description ? el('p', { text: card.description }) : null,
        ...(card.actions ?? [])
          .map((action) => renderAction(action))
          .filter((node) => Boolean(node))
      )
    )
  }

  const articles = Array.isArray(payload.articles)
    ? (payload.articles as Array<{ title?: string; url?: string; excerpt?: string }>)
    : []
  for (const article of articles) {
    if (!article.title || !article.url) continue
    root.appendChild(
      el(
        'a',
        {
          class: 'sbz-help-result',
          attrs: { href: article.url, target: '_blank', rel: 'noopener noreferrer' }
        },
        el('strong', { text: article.title }),
        article.excerpt ? el('span', { text: article.excerpt }) : null
      )
    )
  }

  const form = payload.form as
    | {
        id?: string
        title?: string
        fields?: Array<{
          key?: string
          label?: string
          type?: 'text' | 'email' | 'phone' | 'textarea' | 'select'
          required?: boolean
          options?: string[]
        }>
      }
    | undefined
  if (form?.id && Array.isArray(form.fields) && form.fields.length > 0 && onFormSubmit) {
    const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>()
    const formEl = el(
      'form',
      { class: 'sbz-interactive-form' },
      form.title ? el('strong', { text: form.title }) : null,
      ...form.fields.map((field) => {
        const key = field.key ?? ''
        const input =
          field.type === 'textarea'
            ? el('textarea', {
                attrs: { name: key, rows: '3', required: field.required ? 'true' : '' }
              })
            : field.type === 'select'
              ? el(
                  'select',
                  { attrs: { name: key, required: field.required ? 'true' : '' } },
                  ...(field.options ?? []).map((option) =>
                    el('option', { text: option, attrs: { value: option } })
                  )
                )
              : el('input', {
                  attrs: {
                    name: key,
                    type:
                      field.type === 'email' ? 'email' : field.type === 'phone' ? 'tel' : 'text',
                    required: field.required ? 'true' : ''
                  }
                })
        inputs.set(key, input)
        return el(
          'label',
          { class: 'sbz-interactive-field' },
          el('span', { text: field.label ?? key }),
          input
        )
      }),
      el('button', { class: 'sbz-interactive-submit', type: 'submit', text: 'Submit' })
    )
    formEl.addEventListener('submit', (event) => {
      event.preventDefault()
      const values: Record<string, string> = {}
      for (const [key, input] of inputs) values[key] = input.value.trim()
      onFormSubmit(form.id ?? 'form', values)
    })
    root.appendChild(formEl)
  }

  return root.childElementCount > 0 ? root : null
}
