import type { PluginManifest } from '../schema';

export const standardPatchesPlugin: PluginManifest = {
  id: 'core.patches.standard',
  name: 'Standard Balance-Patches',
  version: '1.0.0',
  author: 'Jet Lag Core',
  description:
    'Modulare Regelset-Patches (z. B. Stärkere Vetos im Classic-Regelset, Schnelleres Verstecken, Nur Schienenverkehr oder Automatisches Kartenoverlay).',
  isBuiltin: true,
  tags: ['core', 'patches', 'balance'],
  rulesets: [],
  patches: [
    {
      id: 'patch.stronger_veto',
      name: 'Stärkere Vetos',
      description:
        'Ein Veto blockiert die abgelehnte Fragekategorie für 15 Minuten und lässt den Verstecker zusätzlich 1 Bonuskarte ziehen.',
      modifications: {
        vetoLocksCategory: true,
        vetoCooldownMinutes: 15,
        vetoBonusDraw: 1,
      },
    },
    {
      id: 'patch.faster_hiding',
      name: 'Schnelleres Verstecken (-25 %)',
      description:
        'Verkürzt die anfängliche Versteckzeit um 25 % für zügigere Abend- oder Feierabend-Runden.',
      modifications: {
        hidingTimeMultiplier: 0.75,
      },
    },
    {
      id: 'patch.double_curses',
      name: 'Verstärkte Flüche (+50 % Dauer)',
      description:
        'Alle aktiven Flüche dauern 50 % länger und erhöhen den strategischen Druck auf die Sucher.',
      modifications: {
        curseDurationMultiplier: 1.5,
      },
    },
    {
      id: 'patch.rail_only',
      name: 'Nur Schienenverkehr',
      description:
        'Erlaubt in Fahrplan und Reichweiten-Isochrone ausschließlich Zug, S-Bahn, U-Bahn und Tram (keine Busse/Fähren).',
      modifications: {
        allowedTransitModesOverride: ['rail', 'regional', 'sbahn', 'ubahn', 'tram'],
      },
    },
    {
      id: 'patch.no_photo_questions',
      name: 'Ohne Fotofragen',
      description:
        'Entfernt Bildfragen aus dem aktiven Regelset (z. B. bei Dunkelheit oder starkem Regen).',
      modifications: {
        disablePhotoQuestions: true,
      },
    },
    {
      id: 'patch.auto_overlay_clues',
      name: 'Automatisches Kartenoverlay erzwingen',
      description:
        'Jede beantwortete Radar-, Thermometer- oder Tentakel-Frage wird sofort automatisch auf das Spielfeld gezeichnet.',
      modifications: {
        forceOverlayMode: 'auto',
      },
    },
    {
      id: 'patch.high_stakes_cards',
      name: 'High-Stakes Deck (+1 Handlimit, +25 % Zeitboni)',
      description:
        'Erhöht das Handlimit um 1 Karte und verstärkt alle Zeitboni um 25 %.',
      modifications: {
        handLimitDelta: 1,
        timeBonusMultiplier: 1.25,
      },
    },
  ],
  cards: [],
  questionTypes: [],
  mapLayers: [],
  regions: [],
};
