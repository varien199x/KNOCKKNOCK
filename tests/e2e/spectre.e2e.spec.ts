import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

const ROOT = resolve(import.meta.dirname, '..', '..');
const PARROT_PATH = resolve(ROOT, 'fixtures', 'parrot.png');
const GUEST_PATH = resolve(ROOT, 'fixtures', 'guest.png');

test.describe('GATE-F: Export Integrity, End-to-End Flows & OPSEC Privacy', () => {
  test('VG v2 authenticated inject -> Output Lab -> OPSEC & lab PNG export -> pixel equality -> fresh-context decode', async ({
    page,
    browser
  }) => {
    await page.goto('/');

    // Default state: Ghost Byte active, VG v2 selected, Delivery Rules visible (AC-FM01.1)
    await expect(page.getByTestId('mode-card-ghost')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('protocol-version-select')).toHaveValue('v2');
    await expect(page.getByTestId('remember-key-checkbox')).not.toBeChecked();
    await expect(page.getByTestId('first-run-delivery-rules')).toBeVisible();
    await expect(page.getByTestId('first-run-delivery-rules')).toContainText('LAST-PIXEL RULE');
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();

    // Upload cover image (AC-01.1, AC-01.4, alpha-flattening disclosure)
    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await expect(page.getByTestId('cover-loaded-info')).toBeVisible();
    await expect(page.getByTestId('cover-loaded-info')).toContainText('512×512');
    await expect(page.getByTestId('cover-alpha-note')).toContainText(/alpha channel flattened/i);
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();

    // Multi-script + Emoji payload (AC-03.3)
    const secretPayload = 'SPECTRE//DEAD-DROP: Sector 7 🔐 日本語 + Кириллица + العربية!';
    const secretKey = 'e2e-shared-passphrase-2077';
    await page.getByTestId('payload-message-input').fill(secretPayload);
    await page.getByTestId('inject-key-input').fill(secretKey);

    await expect(page.getByTestId('run-attack-btn')).toBeEnabled();
    await page.getByTestId('run-attack-btn').click();

    // Output Lab appears on Result tab with cosmetic DOM scanline overlay + Delivery Rules card
    await expect(page.getByTestId('output-lab')).toBeVisible();
    await expect(page.getByTestId('lab-tab-result')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('scanline-overlay')).toBeVisible();
    await expect(page.getByTestId('stat-psnr')).toContainText('dB');
    await expect(page.getByTestId('jpeg-warning')).toBeVisible();
    await expect(page.getByTestId('output-delivery-rules')).toBeVisible();

    // Snapshot raw canvas pixel bytes BEFORE download (AC-07.2)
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

    // Switch to Forensic Diff and adjust gain slider (US-05)
    await page.getByTestId('lab-tab-diff').click();
    await expect(page.getByTestId('diff-controls')).toBeVisible();
    await expect(page.getByTestId('scanline-overlay')).toBeHidden();
    await page.locator('#diff-gain-slider').fill('48');
    await page.locator('#diff-gain-slider').dispatchEvent('input');
    await expect(page.getByTestId('diff-gain-value')).toHaveText('×48');

    // Switch to Bit Plane inspector and verify R/G/B x 0..3 controls (US-06)
    await page.getByTestId('lab-tab-bitplane').click();
    await expect(page.getByTestId('bitplane-controls')).toBeVisible();
    await expect(page.getByTestId('bp-channel-R')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('bp-bit-0')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('bp-channel-B').click();
    await page.getByTestId('bp-bit-2').click();
    await expect(page.getByTestId('bp-channel-B')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('bp-bit-2')).toHaveAttribute('aria-pressed', 'true');

    // Default OPSEC export filename hides mode & timestamp (A5): IMG_xxxx.png
    await expect(page.getByTestId('opsec-filename-checkbox')).toBeChecked();
    const [opsecDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-btn').click()
    ]);
    expect(opsecDownload.suggestedFilename()).toMatch(/^IMG_\d{4}\.png$/);

    // Unchecking cover-story restores lab filename spectre_{mode}_{yyyymmdd_hhmmss}.png (AC-07.1)
    await page.getByTestId('opsec-filename-checkbox').uncheck();
    const [labDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-btn').click()
    ]);
    expect(labDownload.suggestedFilename()).toMatch(/^spectre_ghost_\d{8}_\d{6}\.png$/);

    const savedPath = await opsecDownload.path();
    expect(savedPath).toBeTruthy();

    const pngBytes = readFileSync(savedPath!);
    const decodedPng = PNG.sync.read(pngBytes);
    expect(decodedPng.width).toBe(canvasPixelsBase64.width);
    expect(decodedPng.height).toBe(canvasPixelsBase64.height);

    const canvasRaw = Buffer.from(canvasPixelsBase64.b64, 'base64');
    expect(Buffer.compare(decodedPng.data, canvasRaw)).toBe(0);

    // Privacy OPSEC check (A5 / US-10): key NOT stored in localStorage by default, message NEVER stored
    const storedDefault = await page.evaluate(() => localStorage.getItem('spectre_stego_prefs_v1'));
    expect(storedDefault).not.toContain(secretKey);
    expect(storedDefault).not.toContain('DEAD-DROP');

    // Opt-in remember-key stores key (still never message)
    await page.getByTestId('remember-key-checkbox').check();
    const storedOptIn = await page.evaluate(() => localStorage.getItem('spectre_stego_prefs_v1'));
    expect(storedOptIn).toContain(secretKey);
    expect(storedOptIn).not.toContain('DEAD-DROP');

    // Decode in a completely FRESH browser context (GATE-F)
    const freshCtx = await browser.newContext();
    const freshPage = await freshCtx.newPage();
    await freshPage.goto('/');
    await freshPage.getByTestId('top-tab-decode').click();
    await freshPage.locator('#decode-file-input').setInputFiles(savedPath!);
    await freshPage.getByTestId('decode-mode-select').selectOption('ghost');
    await freshPage.getByTestId('decode-key-input').fill(secretKey);
    await freshPage.getByTestId('decode-run-btn').click();

    await expect(freshPage.getByTestId('decode-plaintext')).toBeVisible();
    await expect(freshPage.getByTestId('decode-plaintext')).toHaveText(secretPayload);
    await expect(freshPage.getByTestId('decode-meta')).toContainText('VG v2 AUTHENTICATED');

    // Wrong key diagnostic check (VG v2 -> Authentication failed) + Recovery Help tree (AC-FM01.2)
    await freshPage.getByTestId('decode-key-input').fill('wrong-key');
    await freshPage.getByTestId('decode-run-btn').click();
    await expect(freshPage.getByTestId('decode-extract-error')).toBeVisible();
    await expect(freshPage.getByTestId('decode-extract-error')).toContainText(
      /authentication failed/i
    );
    await expect(freshPage.getByTestId('decode-recovery-help-btn')).toBeVisible();
    await freshPage.getByTestId('decode-recovery-help-btn').click();
    await expect(freshPage.getByTestId('decode-recovery-tree')).toBeVisible();
    await expect(freshPage.getByTestId('decode-recovery-diagnosis')).toContainText(
      /AUTH_FAILED/i
    );

    // Wrong mode diagnostic check (select Fringe for a Ghost PNG with right key -> Wrong mode)
    await freshPage.getByTestId('decode-key-input').fill(secretKey);
    await freshPage.getByTestId('decode-mode-select').selectOption('fringe');
    await freshPage.getByTestId('decode-run-btn').click();
    await expect(freshPage.getByTestId('decode-extract-error')).toBeVisible();
    await expect(freshPage.getByTestId('decode-extract-error')).toContainText(/wrong mode/i);

    await freshCtx.close();
  });

  test('Double Exposure (M6) end-to-end embed, export, and buried image recovery', async ({
    page
  }) => {
    await page.goto('/');
    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await page.getByTestId('mode-card-mask').click();

    await expect(page.getByTestId('guest-dropzone-wrap')).toBeVisible();
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();
    await expect(page.getByTestId('mask-mode-note')).toContainText('Pick a hidden image first');

    await page.locator('#guest-file-input').setInputFiles(GUEST_PATH);
    await expect(page.getByTestId('run-attack-btn')).toBeEnabled();
    await page.getByTestId('run-attack-btn').click();

    await expect(page.getByTestId('output-lab')).toBeVisible();
    await expect(page.getByTestId('stat-capacity')).toContainText('512×512');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-png-btn').click()
    ]);
    expect(download.suggestedFilename()).toMatch(/^IMG_\d{4}\.png$/);
    const savedPath = await download.path();

    await page.getByTestId('top-tab-decode').click();
    await page.locator('#decode-file-input').setInputFiles(savedPath!);
    await page.getByTestId('decode-mode-select').selectOption('mask');
    await page.getByTestId('decode-run-btn').click();

    await expect(page.getByTestId('decode-buried-canvas')).toBeVisible();
  });

  test('rejects unsupported file formats and blocks oversize payloads cleanly', async ({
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

    const tinyPng = new PNG({ width: 4, height: 4 });
    tinyPng.data.fill(128);
    const tinyBuf = PNG.sync.write(tinyPng);
    await page.locator('#cover-file-input').setInputFiles({
      name: 'tiny.png',
      mimeType: 'image/png',
      buffer: tinyBuf
    });
    await page.getByTestId('payload-message-input').fill('This message exceeds tiny capacity!');
    await expect(page.getByTestId('inject-error')).toBeVisible();
    await expect(page.getByTestId('inject-error')).toContainText(/exceeds capacity/i);
    await expect(page.getByTestId('run-attack-btn')).toBeDisabled();
  });
});

test.describe('GATE-H: Accessibility (WCAG 2.1 AA), Keyboard Flow & Mobile Responsiveness', () => {
  test('zero critical or serious axe-core violations on both Dark and Light themes', async ({
    page
  }) => {
    await page.goto('/');
    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);
    await page.getByTestId('payload-message-input').fill('Accessibility check payload');
    await page.getByTestId('run-attack-btn').click();
    await expect(page.getByTestId('output-lab')).toBeVisible();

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

  test('keyboard-complete workflow (mode -> slider -> textarea -> key -> run) and 360px viewport', async ({
    page
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);

    await page.locator('#cover-file-input').setInputFiles(PARROT_PATH);

    await page.getByTestId('mode-card-fringe').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('mode-slider-box')).toBeVisible();

    await page.locator('#mode-strength-slider').focus();
    await page.keyboard.press('ArrowRight');
    await page.getByTestId('payload-message-input').focus();
    await page.keyboard.type('Keyboard-driven stego payload');
    await page.getByTestId('inject-key-input').focus();
    await page.keyboard.type('kbd-key');
    await page.getByTestId('run-attack-btn').focus();
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('output-lab')).toBeVisible();
  });
});
