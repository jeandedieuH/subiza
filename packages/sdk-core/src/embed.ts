import { createSubizaEmbedRuntime } from './embed-runtime'

const defaultRuntime = createSubizaEmbedRuntime()

export const mountSubizaWidget = defaultRuntime.mountSubizaWidget

export type {
  SubizaEmbedController,
  SubizaEmbedOptions,
  SubizaEmbedUpdate,
  SubizaIdentifyInput,
  SubizaWidgetPosition,
  SubizaWidgetSettings,
  SubizaWidgetThemeMode
} from './embed-runtime'
