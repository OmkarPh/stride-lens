import { Capacitor, registerPlugin } from '@capacitor/core';
import type { SamsungExportEntry } from './samsungZip';

interface NativeFolderEntry {
  name: string;
  text: string;
}

interface FolderPickerResult {
  cancelled: boolean;
  folderName?: string;
  entries?: NativeFolderEntry[];
}

interface FolderPickerPlugin {
  pickSamsungFolder(): Promise<FolderPickerResult>;
}

const NativeFolderPicker = registerPlugin<FolderPickerPlugin>('FolderPicker');

export function isNativeFolderPickerAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function pickSamsungFolderNative(): Promise<{
  cancelled: boolean;
  folderName: string;
  entries: SamsungExportEntry[];
}> {
  const res = await NativeFolderPicker.pickSamsungFolder();
  if (res.cancelled) {
    return { cancelled: true, folderName: '', entries: [] };
  }
  const entries: SamsungExportEntry[] = (res.entries || []).map(e => ({
    name: e.name,
    readText: async () => e.text,
  }));
  return {
    cancelled: false,
    folderName: res.folderName || 'Samsung Health Export',
    entries,
  };
}
