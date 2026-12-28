import type {
  SubizaEmbedOptions,
  SubizaEmbedUpdate,
  SubizaWidgetPosition,
  SubizaWidgetThemeMode
} from '@subiza/core/embed'

export interface SubizaWidgetSettingsProps {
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

export function buildEmbedOptions(props: SubizaWidgetSettingsProps): SubizaEmbedOptions {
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

export function buildEmbedUpdate(
  props: Omit<SubizaWidgetSettingsProps, 'workspaceId' | 'apiUrl'>
): SubizaEmbedUpdate {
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

export function identifyKey(
  props: Pick<
    SubizaWidgetSettingsProps,
    'workspaceId' | 'userId' | 'userHash' | 'name' | 'email' | 'attributes'
  >
): string {
  return `${props.workspaceId}:${props.userId ?? ''}:${props.userHash ?? ''}:${props.name ?? ''}:${props.email ?? ''}:${JSON.stringify(props.attributes ?? {})}`
}
