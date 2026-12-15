import type { EmbedStats } from '../core/types.ts';

export interface StatsPanelHandle {
  element: HTMLElement;
  update(stats: EmbedStats | null): void;
}

function makeTile(labelText: string, testId: string): {
  tile: HTMLElement;
  val: HTMLElement;
  sub: HTMLElement;
} {
  const tile = document.createElement('div');
  tile.className = 'stat-tile';
  tile.dataset.testid = testId;

  const label = document.createElement('span');
  label.className = 'stat-label';
  label.textContent = labelText;

  const val = document.createElement('span');
  val.className = 'stat-value';
  val.textContent = '—';

  const sub = document.createElement('span');
  sub.className = 'stat-sub';
  sub.textContent = '';

  tile.append(label, val, sub);
  return { tile, val, sub };
}

export function createStatsPanel(): StatsPanelHandle {
  const grid = document.createElement('div');
  grid.className = 'stats-grid';
  grid.dataset.testid = 'stats-grid';

  const psnrTile = makeTile('PSNR', 'stat-psnr');
  const deltaTile = makeTile('MAX CHANNEL Δ', 'stat-max-delta');
  const alteredTile = makeTile('PIXELS ALTERED', 'stat-altered');
  const capTile = makeTile('CAPACITY', 'stat-capacity');

  grid.append(psnrTile.tile, deltaTile.tile, alteredTile.tile, capTile.tile);

  return {
    element: grid,
    update(stats: EmbedStats | null): void {
      if (!stats) {
        psnrTile.val.textContent = '—';
        psnrTile.sub.textContent = '';
        deltaTile.val.textContent = '—';
        deltaTile.sub.textContent = '';
        alteredTile.val.textContent = '—';
        alteredTile.sub.textContent = '';
        capTile.val.textContent = '—';
        capTile.sub.textContent = '';
        return;
      }

      psnrTile.val.textContent = Number.isFinite(stats.psnr)
        ? `${stats.psnr.toFixed(2)} dB`
        : '∞ dB';
      psnrTile.sub.textContent = stats.selfCheckPassed
        ? `${stats.elapsedMs.toFixed(0)} ms · Q${stats.robustProfile === 'ROBUST_Q85' ? 85 : 80} self-check PASS (T${stats.robustTierUsed ?? 0})`
        : `${stats.elapsedMs.toFixed(1)} ms embed`;

      deltaTile.val.textContent = `±${stats.maxChannelDelta}`;
      deltaTile.sub.textContent =
        stats.edgePurityTop35 === true
          ? 'Edge top-35% purity active'
          : 'Peak RGB channel shift';

      alteredTile.val.textContent = `${stats.alteredPercent.toFixed(2)}%`;
      alteredTile.sub.textContent = `${stats.alteredPixels.toLocaleString('en-US')} / ${stats.totalPixels.toLocaleString('en-US')} px`;

      if (stats.guestWidth && stats.guestHeight) {
        capTile.tile.querySelector('.stat-label')!.textContent = 'BURIED DIMS';
        capTile.val.textContent = `${stats.guestWidth}×${stats.guestHeight}`;
        capTile.sub.textContent = '2 bpp RGB shadow layer';
      } else {
        capTile.tile.querySelector('.stat-label')!.textContent = 'CAPACITY';
        capTile.val.textContent = `${stats.capacityBytes.toLocaleString('en-US')} B`;
        const pct =
          stats.capacityBits > 0 ? ((stats.usedBits / stats.capacityBits) * 100).toFixed(2) : '0';
        capTile.sub.textContent = `${stats.payloadBytes.toLocaleString('en-US')} B payload (${pct}%)`;
      }
    }
  };
}
