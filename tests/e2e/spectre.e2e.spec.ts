import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import sharp from 'sharp';

const ROOT = resolve(import.meta.dirname, '..', '..');
const PARROT_PATH = resolve(ROOT, 'fixtures', 'parrot.png');
const PARROT_HEIC_PATH = resolve(ROOT, 'fixtures', 'parrot.heic');
const GUEST_PATH = resolve(ROOT, 'fixtures', 'guest.png');
const STRONG_PASSPHRASE = 'amber-falcon-quartz-velvet-84';

test.describe('GATE-F & V3 DEEPWATER: Export Integrity, MozJPEG Q80 Survival, Auto-Decode & Zero-Network CSP', () => {
  test('M7 Deepwater default -> strong passphrase -> Q80 self-check -> PNG export -> MozJPEG Q80 transcode -> fresh-context AUTO-DECODE', async ({
    page,
    browser
  }) => {
    // Enforce zero third-party network requests & zero CSP violations (V3 §12)
    const externalRequests: string[] = [];
    const cspErrors: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });

    await page.goto('/');

    // Default profile is Robust (M7 Deepwater), remember-key unchecked, primary CTA disabled
    await expect(page.getByTestId('profile-card-robust')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('remember-key-checkbox')).not.toBeChecked();
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();

    // Upload cover image & verify alpha-flattening disclosure
    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await expect(page.getByTestId('cover-loaded-info')).toBeVisible();
    await expect(page.getByTestId('cover-alpha-note')).toContainText(/alpha channel flattened/i);

    const secretPayload = 'DEEPWATER//V3: Sector 7 🔐 日本語 + Кириллица!';
    await page.getByTestId('payload-message-input').fill(secretPayload);

    // Weak passphrase MUST keep Embed disabled and display inline rejection (§4.3)
    await page.getByTestId('inject-key-input').fill('password1234');
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();
    await expect(page.getByTestId('inject-error')).toBeVisible();

    // One-click strong passphrase generator produces an accepted passphrase
    await page.getByTestId('generate-passphrase-btn').click();
    await expect(page.getByTestId('run-attack-btn')).toBeEnabled();

    // Set known strong passphrase for round-trip verification
    await page.getByTestId('inject-key-input').fill(STRONG_PASSPHRASE);
    await expect(page.getByTestId('run-attack-btn')).toBeEnabled();
    await page.getByTestId('run-attack-btn').click();

    // Output Lab appears only AFTER closed-loop JPEG Q80 self-check succeeds
    await expect(page.getByTestId('output-lab')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('stat-psnr')).toContainText(/Q80 self-check PASS/i);
    await expect(page.getByTestId('output-delivery-rules')).toBeVisible();

    // Snapshot raw canvas pixels BEFORE download
    const canvasPixelsBase64 = await page.evaluate(() => {
      const canvas = document.querySelector('[data-testid="output-canvas"]') as HTMLCanvasElement;
      const ctx = canvas.getContext('2d', { colorSpace: 'srgb' })!;
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let bin = '';
      const chunk = 0x8000;
      for (let i = 0; i < img.data.length; i += chunk) {
        bin += String.fromCharCode(...img.data.subarray(i, i + chunk));
      }
      return { width: canvas.width, height: canvas.height, b64: btoa(bin) };
    });

    // Forensic Diff & Bit Plane controls still work cleanly
    await page.getByTestId('lab-tab-diff').click();
    await expect(page.getByTestId('diff-controls')).toBeVisible();
    await page.getByTestId('lab-tab-bitplane').click();
    await expect(page.getByTestId('bitplane-controls')).toBeVisible();

    // Default OPSEC cover-story export filename (IMG_xxxx.png)
    await expect(page.getByTestId('opsec-filename-checkbox')).toBeChecked();
    const [opsecDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-btn').click()
    ]);
    expect(opsecDownload.suggestedFilename()).toMatch(/^IMG_\d{4}\.png$/);

    // Byte-identical PNG verification
    const savedPath = await opsecDownload.path();
    const pngBytes = readFileSync(savedPath!);
    const decodedPng = PNG.sync.read(pngBytes);
    const canvasRaw = Buffer.from(canvasPixelsBase64.b64, 'base64');
    expect(Buffer.compare(decodedPng.data, canvasRaw)).toBe(0);

    // Transcode exported PNG through independent native MozJPEG Q80 4:2:0!
    const mozjpegQ80Buffer = await sharp(pngBytes)
      .jpeg({ quality: 80, chromaSubsampling: '4:2:0', mozjpeg: true })
      .toBuffer();

    // Privacy check: passphrase NOT persisted to localStorage by default
    const storedDefault = await page.evaluate(() => localStorage.getItem('spectre_stego_prefs_v1'));
    expect(storedDefault).not.toContain(STRONG_PASSPHRASE);
    expect(storedDefault).not.toContain('DEEPWATER//V3');

    // Fresh-context unified AUTO-DECODE directly from the MozJPEG Q80 .jpg (no mode selection!)
    const freshCtx = await browser.newContext();
    const freshPage = await freshCtx.newPage();
    await freshPage.goto('/');
    await freshPage.getByTestId('top-tab-decode').click();
    await freshPage.locator('#decode-file-input').setInputFiles({
      name: 'transcoded-q80.jpg',
      mimeType: 'image/jpeg',
      buffer: mozjpegQ80Buffer
    });
    await freshPage.getByTestId('decode-key-input').fill(STRONG_PASSPHRASE);
    await freshPage.getByTestId('decode-run-btn').click();

    await expect(freshPage.getByTestId('decode-plaintext')).toBeVisible({ timeout: 20000 });
    await expect(freshPage.getByTestId('decode-plaintext')).toHaveText(secretPayload);
    await expect(freshPage.getByTestId('decode-meta')).toContainText('VG v3 AUTHENTICATED');

    // Wrong passphrase after MozJPEG Q80 -> AUTH_FAILED + Recovery Help tree
    await freshPage.getByTestId('decode-key-input').fill('wrong-passphrase-different-words-99');
    await freshPage.getByTestId('decode-run-btn').click();
    await expect(freshPage.getByTestId('decode-extract-error')).toBeVisible({ timeout: 15000 });
    await expect(freshPage.getByTestId('decode-extract-error')).toContainText(/authentication failed/i);
    await freshPage.getByTestId('decode-recovery-help-btn').click();
    await expect(freshPage.getByTestId('decode-recovery-tree')).toBeVisible();

    await freshCtx.close();

    // Verify ZERO third-party requests and ZERO CSP errors!
    expect(externalRequests).toEqual([]);
    expect(cspErrors).toEqual([]);
  });

  test('Art profile (M6 Double Exposure) embeds and decodes as explicitly UNAUTHENTICATED', async ({
    page
  }) => {
    await page.goto('/');
    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await page.getByTestId('profile-card-art').click();

    await expect(page.getByTestId('guest-dropzone-wrap')).toBeVisible();
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();
    await page.locator('#guest-file-input').setInputFiles(GUEST_PATH);
    await expect(page.getByTestId('run-attack-btn')).toBeEnabled();
    await page.getByTestId('run-attack-btn').click();

    await expect(page.getByTestId('output-lab')).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-btn').click()
    ]);
    const savedPath = await download.path();

    await page.getByTestId('top-tab-decode').click();
    await page.locator('#decode-file-input').setInputFiles(savedPath!);
    await page.getByTestId('decode-advanced-toggle').click();
    await page.getByTestId('decode-mode-select').selectOption('mask');
    await page.getByTestId('decode-run-btn').click();

    await expect(page.getByTestId('decode-buried-canvas')).toBeVisible();
    await expect(page.getByTestId('decode-meta')).toContainText('UNAUTHENTICATED');
  });

  test('HEIC (.heic) iPhone cover decodes locally under strict CSP, renders preview, embeds M7 Deepwater, and auto-decodes', async ({
    page
  }) => {
    const externalRequests: string[] = [];
    const cspErrors: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /content security policy/i.test(msg.text())) {
        cspErrors.push(msg.text());
      }
    });

    await page.goto('/');
    await page.locator('#cover-file-input').setInputFiles(PARROT_HEIC_PATH);

    await expect(page.getByTestId('cover-loaded-info')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('cover-loaded-info')).toContainText('parrot.heic');
    await expect(page.getByTestId('cover-loaded-info')).toContainText('512 × 512');

    // Verify rendered preview thumbnail actually decoded (naturalWidth > 0 even in Chrome/Firefox)
    const previewDims = await page.evaluate(() => {
      const img = document.querySelector('[data-testid="inject-workspace"] .shot img') as HTMLImageElement | null;
      return img ? { complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight } : null;
    });
    expect(previewDims?.naturalWidth).toBe(512);
    expect(previewDims?.naturalHeight).toBe(512);

    const heicSecret = 'HEIC iPhone photo -> Deepwater VG v3 round-trip!';
    await page.getByTestId('payload-message-input').fill(heicSecret);
    await page.getByTestId('inject-key-input').fill(STRONG_PASSPHRASE);
    await page.getByTestId('run-attack-btn').click();
    await expect(page.getByTestId('output-lab')).toBeVisible({ timeout: 20000 });

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-btn').click()
    ]);
    const savedPath = await download.path();

    await page.getByTestId('top-tab-decode').click();
    await page.locator('#decode-file-input').setInputFiles(savedPath!);
    await page.getByTestId('decode-key-input').fill(STRONG_PASSPHRASE);
    await page.getByTestId('decode-run-btn').click();

    await expect(page.getByTestId('decode-plaintext')).toHaveText(heicSecret, { timeout: 20000 });
    await expect(page.getByTestId('decode-meta')).toContainText('VG v3 AUTHENTICATED');
    expect(externalRequests).toEqual([]);
    expect(cspErrors).toEqual([]);
  });

  test('rejects unsupported file formats and unsuitable tiny covers cleanly with no LSB fallback', async ({
    page
  }) => {
    await page.goto('/');

    await page.locator('#cover-file-input').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image')
    });
    await expect(page.getByTestId('cover-error')).toBeVisible();
    await expect(page.getByTestId('cover-error')).toContainText(/Unsupported file format/i);

    const tinyPng = new PNG({ width: 32, height: 32 });
    tinyPng.data.fill(128);
    await page.locator('#cover-file-input').setInputFiles({
      name: 'tiny.png',
      mimeType: 'image/png',
      buffer: PNG.sync.write(tinyPng)
    });
    await expect(page.getByTestId('inject-error')).toBeVisible();
    await expect(page.getByTestId('inject-error')).toContainText(/too small for ROBUST_Q80/i);
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();
  });
});

test.describe('GATE-H: Accessibility (WCAG 2.1 AA), Keyboard Flow & 360px Mobile', () => {
  test('zero critical or serious axe-core violations on both Dark and Light themes', async ({
    page
  }) => {
    await page.goto('/');
    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await page.getByTestId('payload-message-input').fill('Accessibility check payload');
    await page.getByTestId('inject-key-input').fill(STRONG_PASSPHRASE);
    await page.getByTestId('run-attack-btn').click();
    await expect(page.getByTestId('output-lab')).toBeVisible({ timeout: 20000 });

    const darkResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const darkBad = darkResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(darkBad, JSON.stringify(darkBad, null, 2)).toEqual([]);

    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.waitForTimeout(220);
    const lightResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const lightBad = lightResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious'
    );
    expect(lightBad, JSON.stringify(lightBad, null, 2)).toEqual([]);

    await page.getByTestId('top-tab-decode').click();
    const decodeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      decodeResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    ).toEqual([]);

    await page.getByTestId('top-tab-manual').click();
    const manualResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    expect(
      manualResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
    ).toEqual([]);
  });

  test('keyboard-complete workflow and 360px viewport zero horizontal overflow', async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);

    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await page.getByTestId('profile-card-capacity').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('capacity-options-box')).toBeVisible();

    await page.getByTestId('payload-message-input').focus();
    await page.keyboard.type('Keyboard-driven capacity payload');
    await page.getByTestId('inject-key-input').focus();
    await page.keyboard.type(STRONG_PASSPHRASE);
    await page.getByTestId('run-attack-btn').focus();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('output-lab')).toBeVisible({ timeout: 15000 });
  });
});
