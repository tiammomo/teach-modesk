import { startDesk } from '../../packages/web/root'
import '../../packages/web/fonts/index.css'
import './base.css'
import App from './App'
import './theme.css'

// Keep existing appearance preferences after the name change.
try {
  const legacy = localStorage.getItem('DdevDesk.ui')
  if (legacy && !localStorage.getItem('DevDesk.ui')) localStorage.setItem('DevDesk.ui', legacy)
} catch {
  /* Storage is optional. */
}

startDesk(App)
