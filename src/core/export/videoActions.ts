interface StrideLensNativeBridge {
  saveVideoToDownloads?: (fileName: string, base64Data: string) => string;
  shareVideo?: (fileName: string, title: string, base64Data: string) => string;
}

function getNativeBridge(): StrideLensNativeBridge | undefined {
  return (window as unknown as { StrideLensNative?: StrideLensNativeBridge }).StrideLensNative;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      if (idx === -1) reject(new Error('Failed to encode video for native save'));
      else resolve(result.slice(idx + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read video blob'));
    reader.readAsDataURL(blob);
  });
}

export async function downloadVideoBlob(
  blob: Blob,
  fileName: string,
): Promise<{ status: 'downloaded' | 'shared'; message: string }> {
  const native = getNativeBridge();
  if (native?.saveVideoToDownloads) {
    const b64 = await blobToBase64(blob);
    const raw = native.saveVideoToDownloads(fileName, b64);
    const res = JSON.parse(raw) as { ok: boolean; path?: string; error?: string };
    if (!res.ok) throw new Error(res.error || 'Could not save video to Downloads');
    return { status: 'downloaded', message: `Saved to ${res.path ?? `Downloads/StrideLens/${fileName}`}` };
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
  return { status: 'downloaded', message: `Saved ${fileName}` };
}

export async function shareVideoBlob(
  blob: Blob,
  fileName: string,
  title = 'My 3D Run Flyover',
): Promise<{ status: 'shared' | 'downloaded'; message: string }> {
  const native = getNativeBridge();
  if (native?.shareVideo) {
    const b64 = await blobToBase64(blob);
    const raw = native.shareVideo(fileName, title, b64);
    const res = JSON.parse(raw) as { ok: boolean; error?: string };
    if (!res.ok) throw new Error(res.error || 'Could not open share sheet');
    return { status: 'shared', message: 'Opened share sheet' };
  }

  const file = new File([blob], fileName, { type: 'video/mp4' });
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const canShareFiles = typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : true;
    if (canShareFiles) {
      await navigator.share({
        files: [file],
        title,
        text: 'Check out my 3D run flyover!',
      });
      return { status: 'shared', message: 'Shared video' };
    }
  }

  const dl = await downloadVideoBlob(blob, fileName);
  return {
    status: 'downloaded',
    message: `${dl.message} — share sheet unavailable in this browser`,
  };
}
