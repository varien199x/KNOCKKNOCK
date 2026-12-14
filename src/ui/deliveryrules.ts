import { STRINGS } from '../strings.ts';

/**
 * Delivery Rules & Last-Pixel Rule card (AC-FM01.1).
 * Presented in the Inject workspace (first-run) and Output Lab (post-embed).
 */
export function createDeliveryRulesCard(testId: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'delivery-card';
  card.dataset.testid = testId;

  const heading = document.createElement('div');
  heading.className = 'delivery-heading';
  heading.textContent = STRINGS.delivery.heading;

  const rule = document.createElement('p');
  rule.className = 'delivery-rule';
  rule.textContent = STRINGS.delivery.ruleLine;

  const pipeline = document.createElement('code');
  pipeline.className = 'delivery-pipeline';
  pipeline.textContent = STRINGS.delivery.pipelineLine;

  const grid = document.createElement('div');
  grid.className = 'delivery-grid';

  const safeBox = document.createElement('div');
  safeBox.className = 'delivery-col delivery-safe';
  safeBox.textContent = STRINGS.delivery.safeChannels;

  const unsafeBox = document.createElement('div');
  unsafeBox.className = 'delivery-col delivery-unsafe';
  unsafeBox.textContent = STRINGS.delivery.unsafeChannels;

  grid.append(safeBox, unsafeBox);

  const tip = document.createElement('div');
  tip.className = 'field-hint';
  tip.textContent = STRINGS.delivery.grainTip;

  card.append(heading, rule, pipeline, grid, tip);
  return card;
}
