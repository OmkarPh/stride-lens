#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

/**
 * Generates 1080x1920 (exact 9:16) Play Store phone screenshots.
 * Run:
 *   node scripts/generate-playstore-screenshots.mjs
 */
const SLIDES = [
  {
    src: 'docs/screenshots/timeline.jpeg',
    out: 'docs/screenshots/playstore/1-timeline.png',
    badge: 'ACTIVITY TIMELINE',
    title: 'All your runs in <span>one place</span>',
    subtitle: 'Import GPX, FIT, TCX, Garmin &amp; Samsung Health',
  },
  {
    src: 'docs/screenshots/flyover.jpeg',
    out: 'docs/screenshots/playstore/2-flyover.png',
    badge: '3D TERRAIN FLYOVER',
    title: 'Replay every run in <span>3D motion</span>',
    subtitle: 'Live elevation profile, camera presets &amp; MP4 export',
  },
  {
    src: 'docs/screenshots/stats.jpeg',
    out: 'docs/screenshots/playstore/3-stats.png',
    badge: 'STATS &amp; PERSONAL RECORDS',
    title: 'Track volume, pace &amp; <span>PRs</span>',
    subtitle: 'Splits, Grade Adjusted Pace, HR zones &amp; trends',
  },
  {
    src: 'docs/screenshots/mcp.jpeg',
    out: 'docs/screenshots/playstore/4-mcp.png',
    badge: 'AI COACHING VIA MCP',
    title: 'Connect runs to <span>your AI</span>',
    subtitle: 'Plan training with ChatGPT, Claude &amp; MCP clients',
  },
];

const root = process.cwd();
const toDataUri = (rel, mime) => {
  const buf = fs.readFileSync(path.join(root, rel));
  return `data:${mime};base64,${buf.toString('base64')}`;
};

const renderHtml = (slide) => {
  const imgUri = toDataUri(slide.src, 'image/jpeg');
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1080px;
    height: 1920px;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", sans-serif;
    background: #0b0d12;
    color: #f8fafc;
  }
  .canvas {
    position: relative;
    width: 1080px;
    height: 1920px;
    padding: 84px 72px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    background:
      radial-gradient(900px 620px at 50% 8%, rgba(255, 90, 31, 0.22), transparent 65%),
      radial-gradient(800px 600px at 50% 92%, rgba(255, 90, 31, 0.14), transparent 70%),
      linear-gradient(180deg, #0b0d12 0%, #0f131b 55%, #090b10 100%);
  }
  .header {
    text-align: center;
    max-width: 920px;
    margin-bottom: 56px;
  }
  .badge {
    display: inline-block;
    padding: 10px 22px;
    border-radius: 999px;
    background: rgba(255, 90, 31, 0.14);
    border: 1px solid rgba(255, 90, 31, 0.4);
    color: #ff8a5b;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.1em;
    margin-bottom: 24px;
  }
  h1 {
    font-size: 62px;
    font-weight: 800;
    line-height: 1.12;
    letter-spacing: -0.025em;
    margin-bottom: 20px;
    color: #ffffff;
  }
  h1 span {
    color: #ff6b35;
  }
  .subtitle {
    font-size: 30px;
    font-weight: 500;
    line-height: 1.35;
    color: #94a3b8;
  }
  .phone-wrap {
    position: relative;
    flex: 1;
    width: 720px;
    display: flex;
    justify-content: center;
    align-items: flex-start;
  }
  .phone-frame {
    width: 688px;
    border-radius: 56px;
    padding: 16px;
    background: linear-gradient(180deg, #272d3b 0%, #151922 100%);
    box-shadow:
      0 40px 100px rgba(0, 0, 0, 0.75),
      0 0 0 1px rgba(255, 255, 255, 0.12);
  }
  .phone-frame img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 42px;
  }
</style>
</head>
<body>
  <div class="canvas">
    <div class="header">
      <div class="badge">${slide.badge}</div>
      <h1>${slide.title}</h1>
      <p class="subtitle">${slide.subtitle}</p>
    </div>
    <div class="phone-wrap">
      <div class="phone-frame">
        <img src="${imgUri}" alt="" />
      </div>
    </div>
  </div>
</body>
</html>`;
};

fs.mkdirSync(path.join(root, 'docs/screenshots/playstore'), { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1,
  });

  for (const slide of SLIDES) {
    await page.setContent(renderHtml(slide), { waitUntil: 'load' });
    const outFile = path.join(root, slide.out);
    await page.screenshot({ path: outFile, type: 'png' });
    console.log(`Generated ${slide.out}`);
  }
} finally {
  await browser.close();
}
