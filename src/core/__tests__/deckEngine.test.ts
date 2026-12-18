import { describe, expect, it } from 'vitest';
import { createDefaultPluginKernel } from '../plugins/builtins';
import {
  autoFillBalancedDraft,
  buildDraftDeckInstances,
  validateDraftDeck,
} from '../game/deckEngine';

describe('deckEngine', () => {
  const kernel = createDefaultPluginKernel();
  const classicCards = kernel.resolveGameConfiguration({
    rulesetId: 'classic',
    activePatchIds: [],
    regionRadiusKm: 20,
  }).cards;

  it('rejects draft decks exceeding maxDeckPower and validates balanced auto-fill decks', () => {
    const draftSettings = { enabled: true, maxDeckPower: 35, minCards: 8, maxCards: 20 };

    const tooExpensive = validateDraftDeck(
      { 'classic.time_30': 1, 'classic.power_move': 1, 'classic.time_20': 2 },
      classicCards,
      draftSettings
    );
    expect(tooExpensive.valid).toBe(false);
    expect(tooExpensive.totalPower).toBeGreaterThan(35);

    const balancedCounts = autoFillBalancedDraft(classicCards, draftSettings);
    const validCheck = validateDraftDeck(balancedCounts, classicCards, draftSettings);
    expect(validCheck.valid).toBe(true);
    expect(validCheck.totalPower).toBeLessThanOrEqual(35);

    const instances = buildDraftDeckInstances(balancedCounts, classicCards);
    expect(instances.length).toBe(validCheck.totalCards);
  });
});
