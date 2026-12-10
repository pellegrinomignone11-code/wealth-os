import { boot } from './persist/boot.js'
import { createController } from './persist/controller.js'
import { createMemoryStorage } from './persist/storage.js'
import { createDefaultState } from './schema/fields.js'
import { mount } from './ui/app.js'
import { registerServiceWorker } from './pwa/register.js'

function openStorage() {
  try {
    localStorage.setItem('__wealth_probe', '1')
    localStorage.removeItem('__wealth_probe')
    return localStorage
  } catch {
    return null
  }
}

const storage = openStorage()
const booted = storage
  ? boot(storage)
  : { status: 'memory', state: createDefaultState(), corruptRaw: null, corruptKey: null }
const controller = createController(storage || createMemoryStorage(), booted)
mount(document.querySelector('#app'), controller)
registerServiceWorker()
