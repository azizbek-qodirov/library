import Notifications from '../../shared/Notifications';
import { initializeLanguage } from '../../shared/i18n';
import 'bootstrap/dist/css/bootstrap.css'
import './fonts.css';
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'

initializeLanguage('uz');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Notifications />
    <App />
  </StrictMode>,
)
