<script lang="ts">
import { untrack } from 'svelte'
import type { SubizaContextValue } from '../lib/context'
// biome-ignore lint/correctness/noUnusedImports: used by the Svelte template
import SubizaWidget from '../lib/SubizaWidget.svelte'
import type { SubizaWidgetSettingsProps } from '../lib/settings'
// biome-ignore lint/correctness/noUnusedImports: used by the Svelte template
import ApiCapture from './ApiCapture.svelte'

interface Props {
  initialProps: SubizaWidgetSettingsProps
  captureApi?: ((api: SubizaContextValue) => void) | undefined
}

let { initialProps, captureApi }: Props = $props()
let widgetProps = $state(untrack(() => ({ ...initialProps })))

export function updateProps(patch: Partial<SubizaWidgetSettingsProps>): void {
  Object.assign(widgetProps, patch)
}

// biome-ignore lint/correctness/noUnusedVariables: passed to the template below
function capture(api: SubizaContextValue): void {
  captureApi?.(api)
}
</script>

<SubizaWidget {...widgetProps}>
  <ApiCapture {capture} />
</SubizaWidget>
