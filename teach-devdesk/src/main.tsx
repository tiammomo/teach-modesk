import { startDesk } from '../../packages/web/root'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import '@fontsource-variable/noto-sans-sc'
import './base.css'
import App from './App'
import './theme.css'

// Keep existing preferences and exercise progress on port 4317 after the name change.
try {
  for (const key of ['ui', 'practice.v1']) {
    const legacy = localStorage.getItem('DdevDesk.' + key)
    if (legacy && !localStorage.getItem('DevDesk.' + key)) localStorage.setItem('DevDesk.' + key, legacy)
  }
} catch {
  /* Storage is optional. */
}

startDesk(App)
