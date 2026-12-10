import { openSession, SESSION_KEY } from './persist/session.js'
import { MANAGED_KEYS } from './persist/keys.js'
import { mount } from './ui/app.js'
import { registerServiceWorker } from './pwa/register.js'

const controller = openSession(() => localStorage, navigator.locks)
const ui = mount(document.querySelector('#app'), controller)
window.addEventListener('storage', event => {
  if (event.key === null || [SESSION_KEY, ...MANAGED_KEYS].includes(event.key)) {
    if (controller.check() === 'purged') ui.clearPurgedView()
    else ui.refreshStatus()
    ui.refreshLegacy()
  }
})
window.addEventListener('pageshow', () => {
  if (controller.check() === 'purged') ui.clearPurgedView()
  else ui.refreshStatus()
  ui.refreshLegacy()
})
registerServiceWorker(ui)
