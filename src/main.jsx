import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'   // loads Tailwind CSS
import App from './App.jsx'

// Find the <div id="root"> in index.html and render our App inside it.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
