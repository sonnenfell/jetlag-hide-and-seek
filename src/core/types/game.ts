export type PlayerRole = 'hider' | 'seeker' | 'spectator';

export type SessionStatus = 'lobby' | 'drafting' | 'hiding' | 'seeking' | 'finished';

export type OverlayMode = 'auto' | 'manual';

export type ScaleTier = 'small' | 'medium' | 'large';

export type TransitMode = 'rail' | 'regional' | 'sbahn' | 'ubahn' | 'tram' | 'bus' | 'ferry';

export type QuestionCategory =
  | 'radar'
  | 'thermometer'
  | 'tentacles'
  | 'matching'
  | 'measuring'
  | 'photo'
  | 'custom';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface SuggestedStartPoint {
  name: string;
  position: LatLng;
  reason: string;
}

export interface ScaledRegionParameters {
  scaleTier: ScaleTier;
  hidingTimeMinutes: number;
  endgameRadiusMeters: number;
  radarRadiiKm: number[];
  thermometerDistancesKm: number[];
  tentaclesRadiusKm: number;
  tentaclesMaxTargets: number;
  recommendedMaxDeckPower: number;
}

export interface SessionRegion {
  presetId?: string;
  name: string;
  center: LatLng;
  radiusKm: number;
  bounds: BoundingBox;
  suggestedStart: SuggestedStartPoint;
  scaleTier: ScaleTier;
}

export interface DraftModeSettings {
  enabled: boolean;
  maxDeckPower: number;
  minCards: number;
  maxCards: number;
}

export interface SessionSettings {
  hidingTimeMinutes: number;
  endgameRadiusMeters: number;
  overlayMode: OverlayMode;
  allowTransitReachability: boolean;
  allowedTransitModes: TransitMode[];
  draftMode: DraftModeSettings;
  handLimit: number;
  vetoCooldownMinutes: number;
  vetoLocksCategory: boolean;
  vetoBonusDraw: number;
  curseDurationMultiplier: number;
  timeBonusMultiplier: number;
  allowPhotoQuestions: boolean;
}

export interface SessionPlayer {
  id: string;
  displayName: string;
  role: PlayerRole;
  ready: boolean;
  joinedAt: number;
}

export type OverlayType =
  | 'radar_exclude'
  | 'radar_include'
  | 'thermometer'
  | 'voronoi'
  | 'manual_polygon'
  | 'manual_circle'
  | 'clue_pin'
  | 'reachability'
  | 'photo_clue';

export interface OverlayStyle {
  color: string;
  hatch?: boolean;
  opacity?: number;
}

export interface MapOverlayItem {
  id: string;
  sessionId: string;
  ownerId: string;
  type: OverlayType;
  label: string;
  source: 'auto' | 'manual';
  questionId?: string;
  geoJsonString: string;
  style: OverlayStyle;
  visible: boolean;
  createdAt: number;
}

export interface GameQuestion {
  id: string;
  sessionId: string;
  askedById: string;
  askedByName: string;
  category: QuestionCategory;
  prompt: string;
  paramsJson: string;
  costDraw: number;
  costKeep: number;
  status: 'open' | 'answered' | 'vetoed' | 'randomized';
  answerText?: string;
  answerBoolean?: boolean;
  answerPhotoDataUrl?: string;
  answerPhotoIsPrepared: boolean;
  answerPhotoCapturedAt: number | null;
  answerPhotoWeatherNote?: string;
  answeredById?: string;
  answeredAt?: number;
  createdAt: number;
}

export interface CardInstance {
  instanceId: string;
  cardId: string;
  name: string;
  kind: 'time_bonus' | 'powerup' | 'curse' | 'custom';
  description: string;
  powerCost: number;
  minutesBonus?: number;
  effectKey?: string;
  curseMinutes?: number;
}

export interface ActiveCurse {
  id: string;
  cardId: string;
  name: string;
  description: string;
  activatedAt: number;
  expiresAt: number;
}

export interface PlayerDeckState {
  playerId: string;
  sessionId: string;
  draftSubmitted: boolean;
  draftPowerTotal: number;
  drawPile: CardInstance[];
  hand: CardInstance[];
  discardPile: CardInstance[];
  pendingDraw: { cards: CardInstance[]; keepCount: number } | null;
  activeCurses: ActiveCurse[];
  earnedTimeBonusMinutes: number;
  updatedAt: number;
}

export interface PreparedPhoto {
  id: string;
  sessionId: string;
  ownerId: string;
  category: string;
  label: string;
  dataUrl: string;
  capturedAt: number;
  captureSource: 'exif' | 'file_mtime' | 'clock';
  weatherNote: string;
  usedInQuestionId: string | null;
  createdAt: number;
}

export interface CategoryLock {
  category: QuestionCategory;
  lockedUntil: number;
  reason: string;
}

export interface GameSession {
  id: string;
  joinCode: string;
  name: string;
  hostId: string;
  hostName: string;
  status: SessionStatus;
  rulesetId: string;
  activePatchIds: string[];
  activePluginIds: string[];
  region: SessionRegion;
  settings: SessionSettings;
  players: SessionPlayer[];
  overlays: MapOverlayItem[];
  questions: GameQuestion[];
  categoryLocks: CategoryLock[];
  hidingEndsAt: number | null;
  seekingStartedAt: number | null;
  timeBonusMinutes: number;
  createdAt: number;
  updatedAt: number;
  myDeck?: PlayerDeckState | null;
  myPreparedPhotos?: PreparedPhoto[];
}
