import { useEffect, useState } from 'react';
import { restorePrefs } from '../state/store';
import { loadFonts } from '../core/overlays/render';
import { MobileShell } from './mobile/MobileShell';

export function App() {
  const [, force] = useState(0);

  useEffect(() => {
    restorePrefs();
    loadFonts().then(() => force(x => x + 1)); // overlays redraw once bundled fonts are ready
  }, []);

  return <MobileShell />;
}
