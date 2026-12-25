#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

/**
 * Reusable Play Store Feature Graphic generator (1024x500 24-bit RGB PNG).
 * Edit CONFIG below to update copy, pills, or screenshots, then run:
 *   npm run playstore:graphic
 */
export const CONFIG = {
  outputPath: 'public/feature-graphic.png',
  brand: {
    iconPath: 'public/icon-512.png',
    nameLead: 'Stride',
    nameAccent: 'Lens',
  },
  headlineLines: [
    'Every run in <span>3D</span> motion, full Stats',
    'Connected to your <span>AI</span>',
  ],
  subtextLines: [
    'Sync from Garmin or GPX/FIT files, free 3D flyovers &amp; full stats.',
    'MCP to plan your training with ChatGPT &amp; Claude.',
  ],
  pills: [
    { label: '🤖 ChatGPT &amp; Claude MCP', accent: true },
    { label: '🌍 Globe &amp; 3D Terrain', accent: false },
    { label: '📈 GAP &amp; HR Zones', accent: false },
  ],
  screenshots: {
    back: 'docs/screenshots/timeline.jpeg',
    front: 'docs/screenshots/flyover.jpeg',
  },
};

const root = process.cwd();
const toDataUri = (rel, mime) => {
  const buf = fs.readFileSync(path.join(root, rel));
  return `data:${mime};base64,${buf.toString('base64')}`;
};

const iconUri = toDataUri(CONFIG.brand.iconPath, 'image/png');
const backUri = toDataUri(CONFIG.screenshots.back, 'image/jpeg');
const frontUri = toDataUri(CONFIG.screenshots.front, 'image/jpeg');

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1024px;
    height: 500px;
    overflow: hidden;
    background: #0b0e14;
    color: #f3f5f8;
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .canvas {
    position: relative;
    width: 1024px;
    height: 500px;
    background:
      radial-gradient(circle at 75% 48%, rgba(255, 90, 31, 0.20), transparent 54%),
      radial-gradient(circle at 18% 85%, rgba(46, 212, 122, 0.08), transparent 45%),
      #0b0e14;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 44px 54px;
  }
  .bg-svg {
    position: absolute;
    inset: 0;
    width: 1024px;
    height: 500px;
    z-index: 0;
  }
  .left {
    position: relative;
    z-index: 2;
    width: 545px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .brand-row { display: flex; align-items: center; gap: 15px; }
  .brand-icon {
    width: 54px;
    height: 54px;
    border-radius: 14px;
    box-shadow: 0 8px 24px rgba(255, 90, 31, 0.28);
  }
  .brand-name {
    font-size: 38px;
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 1;
  }
  .brand-name span { color: #ff5a1f; }
  h1 {
    font-size: 31px;
    font-weight: 800;
    line-height: 1.18;
    letter-spacing: -0.025em;
  }
  h1 span { color: #ff5a1f; }
  .sub {
    font-size: 15.5px;
    line-height: 1.5;
    color: #adb8c9;
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 9px;
    margin-top: 2px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 13px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: #e6e9f0;
  }
  .pill.accent {
    background: rgba(255, 90, 31, 0.15);
    border-color: rgba(255, 90, 31, 0.45);
    color: #ff8c61;
  }
  .right {
    position: relative;
    z-index: 2;
    width: 375px;
    height: 420px;
  }
  .phone {
    position: absolute;
    border-radius: 26px;
    padding: 6px;
    background: linear-gradient(145deg, #2b3242, #151922);
    box-shadow: 0 22px 50px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.08);
  }
  .phone img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
    border-radius: 20px;
  }
  .p1 { width: 192px; height: 392px; right: 158px; top: 20px; transform: rotate(-7deg); z-index: 1; }
  .p2 { width: 200px; height: 408px; right: 0; top: 4px; transform: rotate(5deg); z-index: 2; }
</style>
</head>
<body>
  <div class="canvas">
    <svg class="bg-svg" viewBox="0 0 1024 500" fill="none" aria-hidden="true">
      <g stroke="rgba(255,255,255,0.06)" stroke-width="1.5">
        <path d="M-20 420 C160 360 280 430 470 360 S760 220 1050 280" />
        <path d="M-20 355 C180 295 300 365 490 295 S780 155 1050 215" />
        <path d="M-20 290 C200 230 320 300 510 230 S800 90 1050 150" />
        <path d="M-20 225 C220 165 340 235 530 165 S820 25 1050 85" />
      </g>
    </svg>
    <div class="left">
      <div class="brand-row">
        <img class="brand-icon" src="${iconUri}" alt="StrideLens icon" />
        <div class="brand-name">${CONFIG.brand.nameLead}<span>${CONFIG.brand.nameAccent}</span></div>
      </div>
      <h1>${CONFIG.headlineLines.join('<br />')}</h1>
      <div class="sub">${CONFIG.subtextLines.join('<br />')}</div>
      <div class="pills">
        ${CONFIG.pills
          .map(p => `<span class="pill${p.accent ? ' accent' : ''}">${p.label}</span>`)
          .join('\n        ')}
      </div>
    </div>
    <div class="right">
      <div class="phone p1"><img src="${backUri}" alt="Timeline screenshot" /></div>
      <div class="phone p2"><img src="${frontUri}" alt="3D Flyover screenshot" /></div>
    </div>
  </div>
</body>
</html>`;

const outPath = path.join(root, CONFIG.outputPath);
fs.mkdirSync(path.dirname(outPath), { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: outPath, omitBackground: false });
} finally {
  await browser.close();
}

console.log(`Saved ${CONFIG.outputPath} (1024x500)`);
