import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const URL = process.env.APP_URL || 'http://localhost:5173';

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message || String(err)));
  page.on('console', msg => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  await page.goto(URL, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('select');

  // 1. Verify last sample option is marines-no-ele-no-hr.gpx
  const lastVal = await page.$$eval('select option', opts => opts[opts.length - 1]?.value);
  assert.equal(lastVal, 'marines-no-ele-no-hr.gpx', 'Last sample should be marines-no-ele-no-hr.gpx');

  await page.selectOption('select', 'marines-no-ele-no-hr.gpx');
  await page.waitForFunction(() => window.__store?.getState().status === 'ready', { timeout: 20000 });

  const stateNoEle = await page.evaluate(() => {
    const s = window.__store.getState();
    return {
      eleSrc: s.track?.elevationSource,
      hasHr: s.track?.hasHeartRate,
      hasTime: s.track?.hasTime,
    };
  });
  assert.equal(stateNoEle.eleSrc, 'none', 'elevationSource should be none');
  assert.equal(stateNoEle.hasHr, false, 'hasHeartRate should be false');
  assert.equal(stateNoEle.hasTime, true, 'hasTime should be true');

  // Verify disabled UI + toasts on click
  for (const label of ['Elevation', 'Climb', 'Grade', 'Heart rate']) {
    const chip = page.locator('button.chip', { hasText: label });
    assert.equal(await chip.getAttribute('data-unavailable'), 'true', `${label} should be marked unavailable`);
    assert.equal(await chip.getAttribute('aria-disabled'), 'true', `${label} should be aria-disabled`);
  }

  await page.locator('button.chip', { hasText: 'Heart rate' }).click({ force: true });
  await page.locator('.sidebar-toast', { hasText: "Heart rate isn't available in this file" }).waitFor({ timeout: 3000 });

  await page.locator('button.chip', { hasText: 'Elevation' }).click({ force: true });
  await page.locator('.sidebar-toast', { hasText: "Elevation data isn't available for this route" }).waitFor({ timeout: 3000 });

  const eleToggle = page.locator('label.toggle', { hasText: 'Elevation profile' });
  assert.equal(await eleToggle.getAttribute('aria-disabled'), 'true', 'Elevation profile toggle should be aria-disabled');
  await eleToggle.click({ force: true });
  await page.locator('.sidebar-toast', { hasText: "Elevation profile isn't available" }).waitFor({ timeout: 3000 });

  // 2. Load hilly run (lonavla.gpx) and test Elevation profile toggle + Outdoor map (prev bug)
  await page.selectOption('select', 'personal/lonavla.gpx');
  await page.waitForFunction(
    () => window.__store?.getState().status === 'ready' && window.__store?.getState().fileName === 'personal/lonavla.gpx',
    { timeout: 20000 },
  );

  // Toggle Elevation profile OFF then ON (with 3 stats and with 4 stats)
  await eleToggle.click();
  let prof = await page.evaluate(() => window.__store.getState().layout.profile);
  assert.equal(prof, false, 'Elevation profile should toggle OFF');
  await eleToggle.click();
  prof = await page.evaluate(() => window.__store.getState().layout.profile);
  assert.equal(prof, true, 'Elevation profile should toggle ON');

  await page.locator('button.chip', { hasText: 'Climb' }).click();
  await eleToggle.click();
  await eleToggle.click();

  // Switch to Outdoor (vector) map and verify noisy MapLibre expression errors are suppressed
  await page.locator('button', { hasText: 'Outdoor' }).click();
  await page.waitForTimeout(2000);

  // 3. Mobile viewport check: title input & long wrapping title
  await page.setViewportSize({ width: 412, height: 915 });
  await page.locator('button', { hasText: 'Flyover' }).click();
  await page.locator('[data-testid="flyover-title-input"]').waitFor({ timeout: 5000 });
  await page.locator('[data-testid="flyover-title-input"]').fill(
    'This is an extra long morning trail run title across the ridge that should wrap neatly onto multiple lines',
  );
  await page.waitForTimeout(500);

  const nullTypeErrors = consoleErrors.filter(e => e.includes('Expected value to be of type'));
  assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
  assert.equal(nullTypeErrors.length, 0, `Unexpected MapLibre null-type errors: ${nullTypeErrors.join('; ')}`);

  console.log('PASS: All no-elevation/no-HR, toast, elevation-toggle, and mobile title checks passed with 0 errors.');
  await browser.close();
}

run().catch(err => {
  console.error('FAIL:', err);
  process.exit(1);
});
