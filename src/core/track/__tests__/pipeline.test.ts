import { describe, expect, it } from 'vitest';
import { buildTrack, type RawArrays } from '../pipeline';
import { buildTimeline } from '../../timeline/build';
import { formatStat } from '../../overlays/format';

/** Straight line north from (0,0), one point per second at `speed` m/s, with optional pause and spike. */
function line(n: number, speed: number, opts: { pauseAt?: number; pauseS?: number; spikeAt?: number; ele?: (i: number) => number } = {}): RawArrays {
  const lon = new Float64Array(n), lat = new Float64Array(n), ele = new Float64Array(n), time = new Float64Array(n), hr = new Float64Array(n).fill(NaN);
  let y = 0, t = 0;
  for (let i = 0; i < n; i++) {
    const paused = opts.pauseAt !== undefined && i >= opts.pauseAt && i < opts.pauseAt + (opts.pauseS ?? 0);
    if (i > 0 && !paused) y += speed;
    lat[i] = y / 111_195; lon[i] = 0;
    if (opts.spikeAt === i) lat[i] += 0.05;           // ~5.5 km jump: GPS spike
    ele[i] = opts.ele ? opts.ele(i) : 100;
    time[i] = Date.UTC(2026, 0, 1) + t * 1000; t++;
  }
  return { name: 'test', lon, lat, ele, time, hr };
}

const opts = { plannedPaceSecPerKm: 360 };

describe('track pipeline', () => {
  it('computes distance and speed for a steady timed track', () => {
    const tr = buildTrack(line(601, 3), opts);
    expect(tr.hasTime).toBe(true);
    expect(tr.dist[tr.dist.length - 1]).toBeCloseTo(1800, -1);
    expect(tr.speed[300]).toBeCloseTo(3, 1);
  });

  it('drops GPS spikes', () => {
    const tr = buildTrack(line(601, 3, { spikeAt: 300 }), opts);
    expect(tr.dist[tr.dist.length - 1]).toBeLessThan(1850);
  });

  it('excludes long pauses from moving time', () => {
    const tr = buildTrack(line(700, 3, { pauseAt: 200, pauseS: 100 }), opts);
    const elapsed = tr.t[tr.t.length - 1], moving = tr.moving[tr.moving.length - 1];
    expect(elapsed - moving).toBeGreaterThan(80);
  });

  it('ignores elevation noise below the 3 m hysteresis', () => {
    const tr = buildTrack(line(601, 3, { ele: i => 100 + (i % 2 ? 1.5 : -1.5) }), opts);
    expect(tr.gain[tr.gain.length - 1]).toBeLessThan(3);
  });

  it('counts a real climb', () => {
    const tr = buildTrack(line(601, 3, { ele: i => 100 + i * 0.2 }), opts);
    expect(tr.gain[tr.gain.length - 1]).toBeGreaterThan(110);
  });

  it('synthesizes time for untimed routes from the planned pace', () => {
    const raw = line(301, 10); raw.time.fill(NaN);
    const tr = buildTrack(raw, opts);
    expect(tr.hasTime).toBe(false);
    expect(tr.t[tr.t.length - 1]).toBeCloseTo(3000 / 1000 * 360, -1);
  });
});

describe('timeline', () => {
  it('produces the requested number of frames with monotonic progress in cinematic and chase modes', () => {
    const tr = buildTrack(line(601, 3), opts);
    const tlCinematic = buildTimeline(tr, { durationS: 20, fps: 30, mode: 'distance', cameraMode: 'cinematic', pitch: 62, distanceScale: 1, aspect: 9 / 16, exaggeration: 1.3 }, null);
    expect(tlCinematic.frames).toHaveLength(600);
    for (let i = 1; i < tlCinematic.frames.length; i++) expect(tlCinematic.frames[i].progress).toBeGreaterThanOrEqual(tlCinematic.frames[i - 1].progress - 1e-9);
    expect(tlCinematic.frames.at(-1)!.progress).toBeCloseTo(1, 5);
    for (const f of tlCinematic.frames) expect(f.camera.alt).toBeGreaterThan(f.camera.tAlt);

    const tlChase = buildTimeline(tr, { durationS: 20, fps: 30, mode: 'distance', cameraMode: 'chase', pitch: 62, distanceScale: 1, aspect: 9 / 16, exaggeration: 1.3 }, null);
    expect(tlChase.frames).toHaveLength(600);
    // Cinematic camera sits at a wider distance / higher altitude than Chase mode
    expect(tlCinematic.frames[300].camera.alt).toBeGreaterThan(tlChase.frames[300].camera.alt);

    // Final pace at end of run / outro
    const lastFrame = tlCinematic.frames[tlCinematic.frames.length - 1];
    expect(lastFrame.stats.isFinal).toBe(true);
    const expectedOverallSpeed = tr.dist[tr.dist.length - 1] / tr.moving[tr.moving.length - 1];
    expect(lastFrame.stats.speed).toBeCloseTo(expectedOverallSpeed, 4);
  });

  it('keeps camera steady without orbiting during compact park laps', () => {
    // 1.2 km straight east -> 3 laps around a 120m-radius park -> 1.2 km straight east
    const lon: number[] = [];
    const lat: number[] = [];
    const ele: number[] = [];
    const time: number[] = [];
    const hr: number[] = [];
    const mPerLon = 111320 * Math.cos(19 * Math.PI / 180);
    const mPerLat = 111320;
    const baseMs = Date.UTC(2026, 0, 1);
    let t = 0;

    // Straight approach (1200m east)
    for (let x = 0; x <= 1200; x += 20) {
      lon.push(72.8 + x / mPerLon);
      lat.push(19.0);
      ele.push(10);
      time.push(baseMs + t * 1000);
      hr.push(145);
      t += 6;
    }
    // 3 laps around 90m radius circle centered at (1200, 90) (fits inside safe viewport)
    const cx = 1200, cy = 90, r = 90;
    for (let deg = 0; deg <= 3 * 360; deg += 10) {
      const rad = (deg - 90) * Math.PI / 180;
      lon.push(72.8 + (cx + r * Math.cos(rad)) / mPerLon);
      lat.push(19.0 + (cy + r * Math.sin(rad)) / mPerLat);
      ele.push(10);
      time.push(baseMs + t * 1000);
      hr.push(155);
      t += 6;
    }
    // Straight exit (1200m east)
    for (let x = 1220; x <= 2400; x += 20) {
      lon.push(72.8 + x / mPerLon);
      lat.push(19.0);
      ele.push(10);
      time.push(baseMs + t * 1000);
      hr.push(150);
      t += 6;
    }

    const tr = buildTrack({
      name: 'Park laps',
      lon: Float64Array.from(lon),
      lat: Float64Array.from(lat),
      ele: Float64Array.from(ele),
      time: Float64Array.from(time),
      hr: Float64Array.from(hr),
    }, opts);

    const tl = buildTimeline(tr, {
      durationS: 20, fps: 30, mode: 'distance', cameraMode: 'cinematic',
      pitch: 50, distanceScale: 1, aspect: 9 / 16, exaggeration: 1,
    }, null);

    const main = tl.frames.slice(tl.introFrames, tl.frames.length - tl.outroFrames);
    let totalAbsTurn = 0;
    let lapAbsTurn = 0;
    const lapStart = Math.floor(main.length * 0.28);
    const lapEnd = Math.floor(main.length * 0.72);
    let prevBrg = Math.atan2(main[0].camera.tLon - main[0].camera.lon, main[0].camera.tLat - main[0].camera.lat);
    for (let i = 1; i < main.length; i++) {
      const brg = Math.atan2(main[i].camera.tLon - main[i].camera.lon, main[i].camera.tLat - main[i].camera.lat);
      const stepTurn = Math.abs(Math.atan2(Math.sin(brg - prevBrg), Math.cos(brg - prevBrg)));
      totalAbsTurn += stepTurn;
      if (i >= lapStart && i <= lapEnd) lapAbsTurn += stepTurn;
      prevBrg = brg;
    }
    // Without lap stabilization, 3 laps would spin ~1080 deg (6*PI).
    expect(lapAbsTurn).toBeLessThan(Math.PI * 0.75);
    expect(totalAbsTurn).toBeLessThan(Math.PI);
  });
});

describe('formatting', () => {
  const st = { speed: 1000 / 330, dist: 5123, ele: 412.4, gain: 300, grade: -0.01, elapsed: 3725, moving: 3600, clock: NaN };
  it('formats pace, distance and grade', () => {
    expect(formatStat('pace', st, 'metric')).toEqual(['5:30', '/km']);
    expect(formatStat('distance', st, 'metric')).toEqual(['5.12', 'km']);
    expect(formatStat('grade', st, 'metric')).toEqual(['0.0', '%']);
    expect(formatStat('elapsed', st, 'metric')).toEqual(['1:02:05', '']);
  });
});

describe('display pace', () => {
  it('is steady on a noisy steady run and ignores pauses', () => {
    const r = line(1200, 3, { pauseAt: 600, pauseS: 60 });
    // jitter positions ±1.5 m to mimic GPS noise
    for (let i = 0; i < r.lat.length; i++) r.lat[i] += ((i * 7919) % 13 - 6) / 4 / 111320;
    const tr = buildTrack(r, { plannedPaceSecPerKm: 360 });
    let maxDev = 0;
    for (let i = 100; i < tr.paceSpeed.length - 100; i++) {
      if (tr.paceSpeed[i] === 0) continue;   // stopped
      maxDev = Math.max(maxDev, Math.abs(tr.paceSpeed[i] - 3));
    }
    expect(maxDev).toBeLessThan(0.15);
  });
});

describe('line of sight', () => {
  it('raises the camera over a ridge between it and the runner, and not on flat ground', async () => {
    const { sightlineAltitude } = await import('../../timeline/build');
    const flat = () => 100;
    // point at x=0 (alt 100), camera 1000 m away: flat ground needs nothing beyond the small margin
    expect(sightlineAltitude(0, 0, 100, 1000, 0, flat)).toBeLessThan(250);
    // 300 m tall ridge halfway: sightline must pass above 400 m at u=0.5 → camera ≥ ~700 m
    const ridge = (x: number) => (Math.abs(x - 500) < 40 ? 400 : 100);
    expect(sightlineAltitude(0, 0, 100, 1000, 0, ridge)).toBeGreaterThan(700);
  });
});
