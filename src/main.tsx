import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// تطبيق ويب يعمل بلا إنترنت للصفحات التي زُرِت من قبل.
// ملف عامل الخدمة مكتوب يدويًا في public/sw.js، ويعمل في الإنتاج فقط.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* العمل بلا عامل خدمة مقبول: كل شيء يعمل، فقط بلا تخزين مؤقت */
    })
  })
}
