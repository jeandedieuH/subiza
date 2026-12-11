import { GlobalRegistrator } from '@happy-dom/global-registrator'

// React DOM expects browser globals before it is evaluated. Registering them in
// a dedicated first import keeps component tests close to real browser behavior.
if (!globalThis.document) {
  GlobalRegistrator.register()
}
