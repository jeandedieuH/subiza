const injectedSheets = new WeakMap<ShadowRoot, Set<string>>()

/** Injects a Constructable Stylesheet once per shadowRoot and id (zero inline <style> tags). */
export function appendSheet(shadowRoot: ShadowRoot, cssText: string, id?: string): void {
  if (id) {
    let set = injectedSheets.get(shadowRoot)
    if (!set) {
      set = new Set<string>()
      injectedSheets.set(shadowRoot, set)
    }
    if (set.has(id)) return
    set.add(id)
  }

  if ('adoptedStyleSheets' in shadowRoot && typeof CSSStyleSheet !== 'undefined') {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(cssText)
    shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet]
    return
  }
  const style = document.createElement('style')
  style.textContent = cssText
  shadowRoot.appendChild(style)
}
