import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import App from './App'
import './assets/main.css'
import { isAppearanceAccent } from '../../shared/settings'
import { accentVars } from './components/settings/appearanceUtils'

try {
  const params = new URLSearchParams(window.location.search)
  const rawTheme = params.get('theme')
  const initialTheme: 'dark' | 'light' = rawTheme === 'light' ? 'light' : 'dark'
  const rawAccent = params.get('accent')
  const initialAccent = isAppearanceAccent(rawAccent) ? rawAccent : 'indigo'
  const vars = accentVars(initialAccent, initialTheme)

  document.documentElement.dataset.theme = initialTheme
  document.body.dataset.theme = initialTheme
  document.documentElement.style.setProperty('--accent', vars['--accent'])
  document.documentElement.style.setProperty('--accent-text', vars['--accent-text'])
  document.documentElement.style.setProperty('--accent-soft', vars['--accent-soft'])
} catch {
  // ignore
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
