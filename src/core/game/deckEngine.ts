import type { CardDefinition } from '../plugins/schema';
import type { CardInstance, DraftModeSettings } from '../types/game';

export function createCardInstance(def: CardDefinition, index: number): CardInstance {
  return {
    instanceId: `${def.id}__${index}_${Math.random().toString(36).slice(2, 7)}`,
    cardId: def.id,
    name: def.name,
    kind: def.kind,
    description: def.description,
    powerCost: def.powerCost,
    minutesBonus: def.minutesBonus,
    effectKey: def.effectKey,
    curseMinutes: def.curseMinutes,
  };
}

export function expandStandardDeck(cards: CardDefinition[]): CardInstance[] {
  const pool: CardInstance[] = [];
  for (const def of cards) {
    const count = Math.max(1, def.copies ?? 1);
    for (let i = 0; i < count; i += 1) {
      pool.push(createCardInstance(def, i));
    }
  }
  return shuffleCards(pool);
}

export function shuffleCards<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function calculateDraftPower(
  selectedCounts: Record<string, number>,
  catalog: CardDefinition[]
): { totalPower: number; totalCards: number } {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  let totalPower = 0;
  let totalCards = 0;
  for (const [cardId, qty] of Object.entries(selectedCounts)) {
    const def = byId.get(cardId);
    if (!def || qty <= 0) continue;
    totalPower += def.powerCost * qty;
    totalCards += qty;
  }
  return { totalPower, totalCards };
}

export function validateDraftDeck(
  selectedCounts: Record<string, number>,
  catalog: CardDefinition[],
  draftSettings: DraftModeSettings
): { valid: boolean; totalPower: number; totalCards: number; errors: string[] } {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const errors: string[] = [];
  let totalPower = 0;
  let totalCards = 0;

  for (const [cardId, qty] of Object.entries(selectedCounts)) {
    if (qty <= 0) continue;
    const def = byId.get(cardId);
    if (!def) {
      errors.push(`Unbekannte Karte im Draft: ${cardId}`);
      continue;
    }
    const maxCopies = Math.max(1, def.copies ?? 1);
    if (qty > maxCopies) {
      errors.push(`${def.name}: maximal ${maxCopies}x erlaubt (gewählt: ${qty}).`);
    }
    totalPower += def.powerCost * qty;
    totalCards += qty;
  }

  if (totalPower > draftSettings.maxDeckPower) {
    errors.push(
      `Gesamtstärke überschreitet Raum-Limit (${totalPower} / ${draftSettings.maxDeckPower}).`
    );
  }
  if (totalCards < draftSettings.minCards) {
    errors.push(`Mindestens ${draftSettings.minCards} Karten wählen (aktuell: ${totalCards}).`);
  }
  if (totalCards > draftSettings.maxCards) {
    errors.push(`Maximal ${draftSettings.maxCards} Karten erlaubt (aktuell: ${totalCards}).`);
  }

  return {
    valid: errors.length === 0,
    totalPower,
    totalCards,
    errors,
  };
}

export function buildDraftDeckInstances(
  selectedCounts: Record<string, number>,
  catalog: CardDefinition[]
): CardInstance[] {
  const byId = new Map(catalog.map((c) => [c.id, c]));
  const list: CardInstance[] = [];
  for (const [cardId, qty] of Object.entries(selectedCounts)) {
    const def = byId.get(cardId);
    if (!def || qty <= 0) continue;
    for (let i = 0; i < qty; i += 1) {
      list.push(createCardInstance(def, i));
    }
  }
  return shuffleCards(list);
}

export function autoFillBalancedDraft(
  catalog: CardDefinition[],
  draftSettings: DraftModeSettings
): Record<string, number> {
  const counts: Record<string, number> = {};
  let power = 0;
  let total = 0;
  const sorted = [...catalog].sort((a, b) => a.powerCost - b.powerCost);

  // First pass: at least one cheap time bonus & utility cards
  for (const card of sorted) {
    const maxCopies = Math.max(1, card.copies ?? 1);
    for (let c = 0; c < Math.min(2, maxCopies); c += 1) {
      if (total >= draftSettings.minCards + 2) break;
      if (power + card.powerCost <= draftSettings.maxDeckPower && total < draftSettings.maxCards) {
        counts[card.id] = (counts[card.id] || 0) + 1;
        power += card.powerCost;
        total += 1;
      }
    }
  }

  // Second pass: add higher impact cards while staying in budget
  for (const card of [...sorted].reverse()) {
    const current = counts[card.id] || 0;
    const maxCopies = Math.max(1, card.copies ?? 1);
    if (current < maxCopies && power + card.powerCost <= draftSettings.maxDeckPower && total < draftSettings.maxCards) {
      counts[card.id] = current + 1;
      power += card.powerCost;
      total += 1;
    }
  }

  return counts;
}
