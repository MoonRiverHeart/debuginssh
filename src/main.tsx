import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ensureConfigDefaults } from './config'
import { migrateLegacyStorage } from './storage'
import './styles.css'

migrateLegacyStorage()
ensureConfigDefaults()

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  /* Issue #43: an installed PWA used to keep serving an old index.html whose
     hashed assets the new deployment had already deleted (a 404 page). The
     worker is now version-stamped and network-first; when a new one takes
     over, reload once so the page matches the assets that exist. */
  let refreshing = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return
    if (sessionStorage.getItem('debuginssh.sw-reloaded') === '1') return
    refreshing = true
    sessionStorage.setItem('debuginssh.sw-reloaded', '1')
    window.location.reload()
  })
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        const check = () => registration.update().catch(() => undefined)
        window.setInterval(check, 60_000)
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void check()
        })
      })
      .catch(() => undefined)
  })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
