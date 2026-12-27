import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { RecordedPoint } from './runRecorder';

export interface NativeRecorderStatus {
  status: 'idle' | 'recording' | 'paused';
  sport: string;
  startTime: number;
  pausedAccumulatedMs: number;
  lastPauseAt: number;
  points: RecordedPoint[];
}

interface RunRecorderPlugin {
  checkPermissions(): Promise<{ location: boolean; notifications: boolean }>;
  requestPermissions(): Promise<{ location: boolean; notifications: boolean }>;
  ensureLocationEnabled(): Promise<{ enabled: boolean }>;
  getCurrentPosition(): Promise<{ found: boolean } & Partial<RecordedPoint>>;
  start(options: { sport: string }): Promise<{ started: boolean }>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<NativeRecorderStatus>;
  getStatus(): Promise<NativeRecorderStatus>;
  addListener(
    eventName: 'onTrackPoint',
    listenerFunc: (point: RecordedPoint) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'onStateChange',
    listenerFunc: (state: { status: 'recording' | 'paused' | 'idle' }) => void,
  ): Promise<PluginListenerHandle>;
}

const NativeRunRecorder = registerPlugin<RunRecorderPlugin>('RunRecorder');

export function isNativeRunRecorderAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export { NativeRunRecorder };
