export interface ElProps {
  class?: string | undefined
  text?: string | undefined
  title?: string | undefined
  type?: string | undefined
  disabled?: boolean | undefined
  hidden?: boolean | undefined
  ariaLabel?: string | undefined
  attrs?: Record<string, string> | undefined
  on?: Record<string, (e: Event) => void> | undefined
}

export type DomChild = Node | string | null | undefined | false

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: ElProps,
  ...children: DomChild[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (props) {
    if (props.class) node.className = props.class
    if (props.text !== undefined) node.textContent = props.text
    if (props.title !== undefined) node.title = props.title
    if (props.type !== undefined) {
      node.setAttribute('type', props.type)
    }
    if (props.disabled !== undefined && 'disabled' in node) {
      ;(node as HTMLButtonElement).disabled = props.disabled
    }
    if (props.hidden !== undefined) node.hidden = props.hidden
    if (props.ariaLabel !== undefined) node.setAttribute('aria-label', props.ariaLabel)
    if (props.attrs) {
      for (const [k, v] of Object.entries(props.attrs)) node.setAttribute(k, v)
    }
    if (props.on) {
      for (const [evt, fn] of Object.entries(props.on)) node.addEventListener(evt, fn)
    }
  }
  for (const child of children) {
    if (child) node.append(typeof child === 'string' ? document.createTextNode(child) : child)
  }
  return node
}

/** Builds crisp 24x24 Lucide-style stroke SVG icons safely via createElementNS. */
export function iconSvg(paths: string | string[], size = 15): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  const list = Array.isArray(paths) ? paths : [paths]
  for (const d of list) {
    const p = document.createElementNS(ns, 'path')
    p.setAttribute('d', d)
    svg.appendChild(p)
  }
  return svg
}
