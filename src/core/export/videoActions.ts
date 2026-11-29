import { Capacitor } from '@capacitor/core';

export async function downloadVideoBlob(blob: Blob, fileName: string): Promise<'downloaded' | 'shared'> {
  if (Capacitor.isNativePlatform() && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], fileName, { type: 'video/mp4' });
    const canShareFiles = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
    if (canShareFiles) {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 60_000);
  return 'downloaded';
}

export async function shareVideoBlob(
  blob: Blob,
  fileName: string,
  title = 'My 3D Run Flyover',
): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], fileName, { type: 'video/mp4' });
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const canShareFiles = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
    if (canShareFiles) {
      await navigator.share({
        files: [file],
        title,
        text: 'Check out my 3D run flyover!',
      });
      return 'shared';
    }
  }
  await downloadVideoBlob(blob, fileName);
  return 'downloaded';
}
