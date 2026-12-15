import type { EmbedStats } from '../core/types.ts';

export interface StatsPanelHandle {
  element: HTMLElement;
  update(stats: EmbedStats | null): void;
}

function makeTile(labelText: string, testId: string): {
  tile: HTMLElement;
  label: HTMLElement;
  val: HTMLElement;
  sub: HTMLElement;
} {
  const tile = document.createElement('div');
  tile.className = 'stat';
  tile.dataset.testid = testId;

  const label = document.createElement('span');
  label.className = 'stat__label';
  label.textContent = labelText;

  const val = document.createElement('span');
  val.className = 'stat__value';
  val.textContent = '—';

  const sub = document.createElement('span');
  sub.className = 'stat__sub';
  sub.textContent = '';

  tile.append(label, val, sub);
  return { tile, label, val, sub };
}

export function createStatsPanel(): StatsPanelHandle {
  const grid = document.createElement('div');
  grid.className = 'stats';
  grid.dataset.testid = 'stats-grid';

  const psnrTile = makeTile('PSNR', 'stat-psnr');
  const deltaTile = makeTile('Max channel Δ', 'stat-max-delta');
  const alteredTile = makeTile('Pixels altered', 'stat-altered');
  const capTile = makeTile('Capacity', 'stat-capacity');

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
        ? `Q${stats.robustProfile === 'ROBUST_Q85' ? 85 : 80} self-check pass`
        : `${stats.elapsedMs.toFixed(1)} ms embed`;

      deltaTile.val.textContent = `±${stats.maxChannelDelta}`;
      deltaTile.sub.textContent =
        stats.edgePurityTop35 === true ? 'Edge top-35% purity' : 'Peak RGB shift';

      alteredTile.val.textContent = `${stats.alteredPercent.toFixed(2)}%`;
      alteredTile.sub.textContent = `${stats.alteredPixels.toLocaleString('en-US')} / ${stats.totalPixels.toLocaleString('en-US')} px`;

      if (stats.guestWidth && stats.guestHeight) {
        capTile.label.textContent = 'Buried dims';
        capTile.val.textContent = `${stats.guestWidth}×${stats.guestHeight}`;
        capTile.sub.textContent = '2 bpp RGB shadow';
      } else {
        capTile.label.textContent = 'Capacity';
        capTile.val.textContent = `${stats.capacityBytes.toLocaleString('en-US')} B`;
        capTile.sub.textContent = `${stats.payloadBytes.toLocaleString('en-US')} B message`;
      }
    }
  };
}
