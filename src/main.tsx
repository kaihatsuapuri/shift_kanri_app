import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// フォント（Noto Sans JP）はアプリに同梱。外部サービスからは読み込まない
import '@fontsource-variable/noto-sans-jp'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
