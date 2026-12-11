import { GlobalRegistrator } from '@happy-dom/global-registrator'

// Vue's runtime expects browser globals before component tests evaluate it.
if (!globalThis.document) {
  GlobalRegistrator.register()
}
