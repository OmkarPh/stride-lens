import { Capacitor } from '@capacitor/core';

export const APP_INVITE_TEXT = [
  'Try out StrideLens - MCP for AI agents, 3D run flyovers & stats analysis for your runs - no membership needed!',
  '',
  'Android -',
  'Install APK from https://drive.google.com/file/d/15Sv_PWelc9SH_ZaAamTItxLKbh_eTWoL/view?usp=sharing',
  '',
  'iOS -',
  'Open https://omkarph.github.io/stride-lens/ in Safari or Chrome -> Share icon -> Add to Home Screen',
  '',
  'Try out on web:',
  'https://omkarph.github.io/stride-lens/',
].join('\n');

/** Share the Stride Lens app invite via native Android share, Web Share API, or clipboard fallback. */
export async function shareAppInvite(onToast?: (msg: string) => void): Promise<void> {
  const nativeBridge = (window as unknown as {
    StrideLensNative?: { shareText?: (title: string, text: string) => boolean };
  }).StrideLensNative;
  if (Capacitor.isNativePlatform() && nativeBridge?.shareText?.('Stride Lens', APP_INVITE_TEXT)) {
    return;
  }
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Stride Lens', text: APP_INVITE_TEXT });
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
    }
  }
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(APP_INVITE_TEXT).then(
      () => onToast?.('Invite message copied!'),
      () => onToast?.('Unable to copy invite message'),
    );
  } else {
    onToast?.('Sharing is not supported in this browser');
  }
}
