<script lang="ts">
import { mountSubizaWidget, type SubizaEmbedController } from '@subiza/core/embed'
import { type Snippet, untrack } from 'svelte'
import { setSubizaContext } from './context.js'
import {
  buildEmbedOptions,
  buildEmbedUpdate,
  identifyKey,
  type SubizaWidgetSettingsProps
} from './settings.js'

interface Props extends SubizaWidgetSettingsProps {
  children?: Snippet | undefined
}

let {
  workspaceId,
  apiUrl,
  brandColor,
  locale,
  userId,
  userHash,
  name,
  email,
  attributes,
  theme,
  position,
  greeting,
  subtitle,
  quickPrompts,
  voiceNotes,
  sound,
  launcherText,
  hideLauncher,
  // biome-ignore lint/correctness/noUnusedVariables: rendered by the Svelte template
  children
}: Props = $props()

// The controller is an external lifecycle object, not reactive UI state;
// raw state prevents Svelte from deeply proxying its methods and internals.
let controller = $state.raw<SubizaEmbedController | null>(null)
let lastIdentifyKey: string | null = null
let skipNextUpdate = false

function readUpdatableProps() {
  return {
    brandColor,
    locale,
    userId,
    userHash,
    name,
    email,
    attributes,
    theme,
    position,
    greeting,
    subtitle,
    quickPrompts,
    voiceNotes,
    sound,
    launcherText,
    hideLauncher
  }
}

// $effect is client-only in Svelte, which keeps server rendering free of
// browser globals. Only workspaceId/apiUrl are tracked here; all other
// settings belong to the patch effect below instead of remounting the widget.
$effect(() => {
  const sessionWorkspaceId = workspaceId
  const sessionApiUrl = apiUrl
  if (!sessionWorkspaceId || !sessionApiUrl) return

  const active = mountSubizaWidget(
    untrack(() =>
      buildEmbedOptions({
        ...readUpdatableProps(),
        workspaceId: sessionWorkspaceId,
        apiUrl: sessionApiUrl
      })
    )
  )
  skipNextUpdate = true
  controller = active
  lastIdentifyKey = null

  return () => {
    if (controller === active) controller = null
    active.destroy()
  }
})

$effect(() => {
  const active = controller
  const update = buildEmbedUpdate(readUpdatableProps())
  if (!active) return
  if (skipNextUpdate) {
    skipNextUpdate = false
    return
  }
  active.update(update)
})

$effect(() => {
  const active = controller
  if (!active) return
  if (!userId || !userHash) {
    lastIdentifyKey = null
    return
  }
  const key = identifyKey({ workspaceId, userId, userHash, name, email, attributes })
  if (lastIdentifyKey === key) return
  lastIdentifyKey = key
  active.identify({ userId, userHash, name, email, attributes })
})

setSubizaContext({
  open: () => controller?.open(),
  close: () => controller?.close(),
  toggle: () => controller?.toggle(),
  hide: () => controller?.hide(),
  show: () => controller?.show(),
  identify: (payload) => controller?.identify(payload)
})
</script>

{@render children?.()}
