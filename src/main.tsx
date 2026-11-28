import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/archivo/700.css';
import '@fontsource/oswald/700.css';
import { App } from './ui/App';
import './ui/app.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
