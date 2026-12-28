import {
  mountSubizaWidget,
  type SubizaEmbedController,
  type SubizaEmbedOptions,
  type SubizaEmbedUpdate,
  type SubizaIdentifyInput,
  type SubizaWidgetPosition,
  type SubizaWidgetThemeMode
} from '@subiza/core/embed'
import {
  defineComponent,
  Fragment,
  h,
  type InjectionKey,
  inject,
  onBeforeUnmount,
  onMounted,
  type PropType,
  provide,
  shallowRef,
  watch
} from 'vue'

export interface SubizaWidgetProps {
  workspaceId: string
  apiUrl: string
  brandColor?: string | undefined
  locale?: string | undefined
  userId?: string | undefined
  userHash?: string | undefined
  name?: string | undefined
  email?: string | undefined
  attributes?: Record<string, unknown> | undefined
  theme?: SubizaWidgetThemeMode | undefined
  position?: SubizaWidgetPosition | undefined
  greeting?: string | undefined
  subtitle?: string | undefined
  quickPrompts?: string[] | undefined
  voiceNotes?: boolean | undefined
  sound?: boolean | undefined
  launcherText?: string | undefined
  hideLauncher?: boolean | undefined
}

export interface SubizaContextValue {
  open: () => void
  close: () => void
  toggle: () => void
  hide: () => void
  show: () => void
  identify: (payload: SubizaIdentifyInput) => void
}

export const subizaInjectionKey: InjectionKey<SubizaContextValue> = Symbol('SubizaWidget')

const optionalString = { type: String, required: false } as const

function buildEmbedOptions(props: SubizaWidgetProps): SubizaEmbedOptions {
  return {
    workspaceId: props.workspaceId,
    apiUrl: props.apiUrl,
    brandColor: props.brandColor,
    locale: props.locale,
    userId: props.userId,
    userHash: props.userHash,
    name: props.name,
    email: props.email,
    attributes: props.attributes,
    theme: props.theme,
    position: props.position,
    greeting: props.greeting,
    subtitle: props.subtitle,
    quickPrompts: props.quickPrompts,
    voiceNotes: props.voiceNotes,
    sound: props.sound,
    launcherText: props.launcherText,
    hideLauncher: props.hideLauncher
  }
}

function buildEmbedUpdate(props: SubizaWidgetProps): SubizaEmbedUpdate {
  return {
    brandColor: props.brandColor,
    locale: props.locale,
    userId: props.userId,
    userHash: props.userHash,
    name: props.name,
    email: props.email,
    attributes: props.attributes,
    theme: props.theme,
    position: props.position,
    greeting: props.greeting,
    subtitle: props.subtitle,
    quickPrompts: props.quickPrompts,
    voiceNotes: props.voiceNotes,
    sound: props.sound,
    launcherText: props.launcherText,
    hideLauncher: props.hideLauncher
  }
}

function identifyKey(props: SubizaWidgetProps): string {
  return `${props.workspaceId}:${props.userId ?? ''}:${props.userHash ?? ''}:${props.name ?? ''}:${props.email ?? ''}:${JSON.stringify(props.attributes ?? {})}`
}

export const SubizaWidget = defineComponent({
  name: 'SubizaWidget',
  props: {
    workspaceId: { type: String, required: true },
    apiUrl: { type: String, required: true },
    brandColor: optionalString,
    locale: optionalString,
    userId: optionalString,
    userHash: optionalString,
    name: optionalString,
    email: optionalString,
    attributes: { type: Object as PropType<Record<string, unknown>> },
    theme: { type: String as PropType<SubizaWidgetThemeMode> },
    position: { type: String as PropType<SubizaWidgetPosition> },
    greeting: optionalString,
    subtitle: optionalString,
    quickPrompts: { type: Array as PropType<string[]> },
    voiceNotes: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    sound: { type: Boolean as PropType<boolean | undefined>, default: undefined },
    launcherText: optionalString,
    hideLauncher: { type: Boolean as PropType<boolean | undefined>, default: undefined }
  },
  setup(rawProps, { slots }) {
    const props = rawProps as SubizaWidgetProps
    const controller = shallowRef<SubizaEmbedController | null>(null)
    const lastIdentifyKey = shallowRef<string | null>(null)
    let isMounted = false

    function identifyFromProps(): void {
      if (!props.userId || !props.userHash) {
        lastIdentifyKey.value = null
        return
      }
      const key = identifyKey(props)
      if (lastIdentifyKey.value === key) return
      lastIdentifyKey.value = key
      controller.value?.identify({
        userId: props.userId,
        userHash: props.userHash,
        name: props.name,
        email: props.email,
        attributes: props.attributes
      })
    }

    function mount(): void {
      controller.value?.destroy()
      controller.value = null
      lastIdentifyKey.value = null
      if (!props.workspaceId || !props.apiUrl) return
      controller.value = mountSubizaWidget(buildEmbedOptions(props))
      identifyFromProps()
    }

    onMounted(() => {
      isMounted = true
      mount()
    })

    onBeforeUnmount(() => {
      isMounted = false
      controller.value?.destroy()
      controller.value = null
      lastIdentifyKey.value = null
    })

    watch(
      () => [props.workspaceId, props.apiUrl],
      ([workspaceId, apiUrl], [previousWorkspaceId, previousApiUrl]) => {
        if (!isMounted) return
        if (workspaceId === previousWorkspaceId && apiUrl === previousApiUrl) return
        // The hosted loader has one visible widget per page, so identity-level
        // changes replace the lifecycle session rather than patching settings.
        mount()
      }
    )

    watch(
      () => [
        props.brandColor,
        props.locale,
        props.userId,
        props.userHash,
        props.name,
        props.email,
        props.attributes,
        props.theme,
        props.position,
        props.greeting,
        props.subtitle,
        props.quickPrompts,
        props.voiceNotes,
        props.sound,
        props.launcherText,
        props.hideLauncher
      ],
      () => controller.value?.update(buildEmbedUpdate(props)),
      { deep: true }
    )

    watch(
      () => [
        props.workspaceId,
        props.userId,
        props.userHash,
        props.name,
        props.email,
        props.attributes
      ],
      identifyFromProps,
      { deep: true }
    )

    const controls: SubizaContextValue = {
      open: () => controller.value?.open(),
      close: () => controller.value?.close(),
      toggle: () => controller.value?.toggle(),
      hide: () => controller.value?.hide(),
      show: () => controller.value?.show(),
      identify: (payload) => controller.value?.identify(payload)
    }
    provide(subizaInjectionKey, controls)

    return () => h(Fragment, null, slots.default?.() ?? [])
  }
})

export function useSubiza(): SubizaContextValue {
  const context = inject(subizaInjectionKey, null)
  if (!context) throw new Error('useSubiza must be used within a SubizaWidget')
  return context
}
