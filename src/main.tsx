import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import './styles/charts.css'
import './styles/today.css'
import './styles/session.css'
import './styles/assistant.css'
import './styles/browse.css'
import './styles/details.css'
import './styles/review.css'
import './styles/login.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
