import type {
  CollectionInfo,
  DerivedSkill as CoreDerivedSkill,
  DerivedStats,
  MapAccess,
  NextObjective,
  QuestView,
  V3State,
} from '../../../../packages/core/src/v3_rules';
import type { GearItem, GearSlot, GearTotals } from '../../../../packages/core/src/v3_gear';

export type DerivedSkill = CoreDerivedSkill;

export interface V3PublicState {
  /** v3.2 — 서버 응답 시각(오래된 폴링 응답이 최신 상태를 덮어쓰지 않게) */
  serverNow?: number;
  id: string;
  name: string;
  gender: 'm' | 'f';
  level: number;
  xp: number;
  xpNeed: number;
  gold: number;
  mapId: string;
  activity: string;
  lookSkin: string;
  statSkin: string;
  skins: Record<string, number>;
  statLv: Record<string, number>;
  slotLevel: number;
  artisan: number;
  artisanCeil: number;
  gems: V3State['gems'];
  supports: V3State['supports'];
  loadout: V3State['loadout'];
  inv: Record<string, number>;
  buffs: { atk: number; def: number; haste: number };
  buffsActive: { atk: boolean; def: boolean; haste: boolean };
  stats: DerivedStats;
  collection: CollectionInfo;
  quests: QuestView[];
  tickets: {
    down: number;
    guard: number;
    guardBought: number;
    guardLimit: number;
    guardLeft: number;
    guardCost: { gold: number; essence: number; bought: number; limit: number; left: number; weekReset: boolean };
    downCost: number;
  };
  slot: {
    nextTarget: number;
    rateBp: number;
    goldCost: number;
    essenceCost: number;
    artisanCeil: number;
    safeLine: number;
    maxed: boolean;
  };
  shop: { kind: 'main' | 'support'; id: string; price: number }[];
  shardNeed: number;
  life: { fishing: number; hunting: number };
  totals: V3State['totals'];
  carryKillMs: number;
  carryPotionMs: number;
  gear: GearItem[];
  gearEquipped: Record<GearSlot, string | null>;
  equippedGear: (GearItem | null)[];
  gearTotals: GearTotals;
  conquests: string[];
  legacyMaps: string[];
  gateVer: number;
  mapAccess: Record<string, MapAccess>;
  unlockedMaps: string[];
  nextObjective: NextObjective;
  bossHistory: V3State['bossHistory'];
  updatedAt: number;
}
