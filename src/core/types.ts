export interface Track {
  name: string;
  hasTime: boolean;           // false for planned routes without timestamps
  hasHeartRate: boolean;
  startTime: number;          // epoch ms of the first sample, NaN for untimed routes
  elevationSource: 'gpx' | 'dem' | 'none';
  // Resampled at 1 s intervals (or 10 m steps when there is no time)
  t: Float64Array;            // seconds since start
  lon: Float64Array;
  lat: Float64Array;
  ele: Float32Array;          // metres, smoothed (GPX or DEM)
  dist: Float64Array;         // cumulative metres
  speed: Float32Array;        // m/s, smoothed over ~8 s (used for stop detection)
  paceSpeed: Float32Array;    // m/s for the pace/speed cards: ~400 m of moving time, pauses excluded
  grade: Float32Array;        // %, smoothed over ~100 m
  gain: Float32Array;         // cumulative ascent with 3 m hysteresis
  moving: Float64Array;       // cumulative moving time, pauses removed
  hr?: Float32Array;
  bbox: [number, number, number, number];
}

export interface FrameState {
  sampleIndex: number;        // fractional index into Track arrays
  lon: number; lat: number;   // dot position
  progress: number;           // 0..1 of route length, for the line gradient
  camera: { lon: number; lat: number; alt: number;      // camera position, metres
            tLon: number; tLat: number; tAlt: number };  // look-at target
  stats: {
    speed: number; dist: number; ele: number; gain: number;
    grade: number; elapsed: number; moving: number; clock: number; hr?: number;
    isFinal?: boolean;
  };
  hideDot?: boolean;
  startOpacity?: number;
}

export interface Timeline {
  fps: number;
  exaggeration: number;       // terrain exaggeration the camera was planned for
  frames: FrameState[];       // length = durationSeconds * fps
  introFrames: number;
  outroFrames: number;
}
