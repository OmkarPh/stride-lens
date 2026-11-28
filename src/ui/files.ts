import { useStore } from '../state/store';

export async function loadFile(file: File) {
  await useStore.getState().loadGpx(file.name, await file.text());
}

export function openFilePicker() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.gpx,application/gpx+xml';
  input.onchange = () => { const f = input.files?.[0]; if (f) loadFile(f); };
  input.click();
}
