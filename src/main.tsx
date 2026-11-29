import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/archivo/700.css';
import '@fontsource/oswald/700.css';
import { App } from './ui/App';
import './ui/app.css';
import { useStore } from './state/store';
import { getPreviewMap } from './core/map/previewMap';
import { initDiagnostics } from './core/diagnostics/logger';

initDiagnostics();

if (import.meta.env.DEV) {
  (window as any).__useStore = useStore;
  (window as any).__getPreviewMap = getPreviewMap;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
