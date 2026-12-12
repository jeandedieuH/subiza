import { GlobalRegistrator } from '@happy-dom/global-registrator'

// Solid's render runtime expects browser globals before component tests evaluate it.
if (!globalThis.document) {
  GlobalRegistrator.register()
}
