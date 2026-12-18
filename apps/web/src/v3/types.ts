import type {
  CollectionInfo,
  DerivedSkill as CoreDerivedSkill,
  DerivedStats,
  QuestView,
  V3State,
} from '../../../../packages/core/src/v3_rules';

export type DerivedSkill = CoreDerivedSkill;

export interface V3PublicState {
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
  updatedAt: number;
}
