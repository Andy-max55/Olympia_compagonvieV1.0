import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import CreateProgramView from './views/CreateProgramView.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <CreateProgramView />
  </StrictMode>,
)
