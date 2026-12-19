import './styles/tokens.css'
import './styles/app.css'
import './styles/hardware.css'
import './styles/library-prep.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

// Files dropped anywhere but a deck do nothing (the browser default would open them).
addEventListener('dragover', (ev) => ev.preventDefault())
addEventListener('drop', (ev) => ev.preventDefault())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
