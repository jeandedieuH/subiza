<script lang="ts">
import { mountSubizaWidget, type SubizaEmbedController } from '@subiza/core/embed'
import { type Snippet, untrack } from 'svelte'
import { setSubizaContext } from './context'
import {
  buildEmbedOptions,
  buildEmbedUpdate,
  identifyKey,
  type SubizaWidgetSettingsProps
} from './settings'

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
  // biome-ignore lint/correctness/noUnusedVariables: rendered by the Svelte template
  children
}: Props = $props()

// The controller is an external lifecycle object, not reactive UI state;
// raw state prevents Svelte from deeply proxying its methods and internals.
let controller = $state.raw<SubizaEmbedController | null>(null)
let lastIdentifyKey = $state<string | null>(null)

function currentProps(): SubizaWidgetSettingsProps {
  return {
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
    launcherText
  }
}

// $effect is client-only in Svelte, which keeps server rendering free of
// browser globals. Only workspaceId/apiUrl are tracked here; all other
// settings belong to the patch effect below instead of remounting the widget.
$effect(() => {
  const sessionWorkspaceId = workspaceId
  const sessionApiUrl = apiUrl
  const active = mountSubizaWidget(
    untrack(() =>
      buildEmbedOptions({
        ...currentProps(),
        workspaceId: sessionWorkspaceId,
        apiUrl: sessionApiUrl
      })
    )
  )
  controller = active
  lastIdentifyKey = null

  return () => {
    if (controller === active) controller = null
    active.destroy()
  }
})

$effect(() => {
  const active = controller
  if (!active) return
  active.update(buildEmbedUpdate(currentProps()))
})

$effect(() => {
  const active = controller
  if (!active || !userId || !userHash) return
  const key = identifyKey(currentProps())
  if (lastIdentifyKey === key) return
  lastIdentifyKey = key
  active.identify({ userId, userHash, name, email, attributes })
})

setSubizaContext({
  open: () => controller?.open(),
  close: () => controller?.close(),
  toggle: () => controller?.toggle(),
  identify: (payload) => controller?.identify(payload)
})
</script>

{@render children?.()}
