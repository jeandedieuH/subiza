import {
  evaluateWidgetLocation,
  type WidgetVisibilityConfig
} from '@subiza/shared/widget-visibility'

export interface VisibilityWatcher {
  update: (config: WidgetVisibilityConfig) => void
  destroy: () => void
}

/**
 * Lazy-loaded only when a workspace configures `exclude` or `include` page
 * visibility rules. Keeps `loader.js` strictly under its 3.5 KB gzip budget
 * for default workspaces while tracking SPA route transitions cleanly.
 */
export function watchWidgetVisibility(
  initialConfig: WidgetVisibilityConfig,
  onChange: (visible: boolean) => void
): VisibilityWatcher {
  let config = initialConfig
  let disposed = false

  const evaluate = () => {
    if (disposed) return
    onChange(evaluateWidgetLocation(config, window.location).visible)
  }

  window.addEventListener('popstate', evaluate)
  window.addEventListener('hashchange', evaluate)

  let restoreHistory: (() => void) | undefined
  try {
    const origPush = history.pushState
    const origReplace = history.replaceState
    const wrap = (fn: History['pushState']): History['pushState'] =>
      function (this: History, ...args) {
        const result = fn.apply(this, args)
        evaluate()
        return result
      }
    const nextPush = wrap(origPush)
    const nextReplace = wrap(origReplace)
    history.pushState = nextPush
    history.replaceState = nextReplace
    restoreHistory = () => {
      if (history.pushState === nextPush) history.pushState = origPush
      if (history.replaceState === nextReplace) history.replaceState = origReplace
    }
  } catch {
    // Sandboxed frames may disallow overriding History methods.
  }

  evaluate()

  return {
    update(next) {
      config = next
      evaluate()
    },
    destroy() {
      if (disposed) return
      disposed = true
      window.removeEventListener('popstate', evaluate)
      window.removeEventListener('hashchange', evaluate)
      restoreHistory?.()
    }
  }
}
