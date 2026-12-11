<script lang="ts">
import { getSubiza, type SubizaContextValue } from '../lib/context'

interface Props {
  capture: (api: SubizaContextValue) => void
}

let { capture }: Props = $props()
const api = getSubiza()

$effect(() => {
  capture(api)
})
</script>
