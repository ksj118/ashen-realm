/**
 * ASHEN REALM 3단계 콘텐츠 — 5지역 · 보스 10종 · 생활 4종 · 제작법 60종 · 코디/칭호.
 *
 * 원칙
 * - 기존 content.ts(무기·전문화·룬·몹 티어·경제)는 그대로 두고 그 위에 얹는다.
 *   (파이썬 G0 파리티 테스트가 content.ts 를 기준으로 돌기 때문)
 * - 밸런스 기준값은 content.ts 의 BOSSES(base) · TIER_* 를 재사용한다.
 * - 모든 수치는 [초기값]이며 tests/balance_bosses.mjs 로 실측한다.
 */
import { BOSSES, GEAR, MATERIALS, TIER_ATK_PM, TIER_DEF_PM, TIER_HP_PM, type BossDef } from './content';

// --------------------------------------------------------------------------- 지역
export interface RegionDef {
  id: string;
  name: string;
  short: string;
  bg: string;
  tier: number;
  unlockLevel: number;
  mobs: string[];
  desc: string;
  tint: number;
  accent: string;
}

export const REGIONS: RegionDef[] = [
  {
    id: 'forest',
    name: '에메랄드 숲 유적',
    short: '숲',
    bg: 'forest',
    tier: 1,
    unlockLevel: 1,
    mobs: ['slime', 'slime'],
    desc: '햇살 드는 유적 숲. 초보 사냥터.',
    tint: 0xfff2c8,
    accent: '#6ee7a8',
  },
  {
    id: 'gate',
    name: '성문 앞 초원 대장간',
    short: '성문',
    bg: 'gate',
    tier: 2,
    unlockLevel: 5,
    mobs: ['slime', 'goblin'],
    desc: '대장간이 있는 관문 초원. 고블린 무리.',
    tint: 0xfff0c0,
    accent: '#fbbf24',
  },
  {
    id: 'crystal',
    name: '수정 동굴',
    short: '수정',
    bg: 'crystal',
    tier: 3,
    unlockLevel: 20,
    mobs: ['bat', 'crab', 'golem'],
    desc: '빛나는 결정이 자라는 지하 동굴. 광석과 보석이 많다.',
    tint: 0xbfe9ff,
    accent: '#67e8f9',
  },
  {
    id: 'plateau',
    name: '황혼 고원',
    short: '고원',
    bg: 'plateau',
    tier: 4,
    unlockLevel: 30,
    mobs: ['gryphon', 'golem', 'crab'],
    desc: '노을이 지는 바람의 고원. 그리핀 군주가 산다.',
    tint: 0xffd9a8,
    accent: '#fca5a5',
  },
  {
    id: 'abyss',
    name: '심연 용광로',
    short: '심연',
    bg: 'abyss',
    tier: 5,
    unlockLevel: 40,
    mobs: ['hound', 'wraith', 'fire'],
    desc: '용암이 흐르는 최심부. 최상위 보스의 영역.',
    tint: 0xff9a6a,
    accent: '#fb7185',
  },
];

export const REGION_BY_ID: Record<string, RegionDef> = Object.fromEntries(REGIONS.map((r) => [r.id, r]));

export function regionForLevel(level: number): RegionDef {
  let out = REGIONS[0];
  for (const r of REGIONS) if (level >= r.unlockLevel) out = r;
  return out;
}

// --------------------------------------------------------------------------- 몹
export interface MobView {
  id: string;
  name: string;
  tier: number;
  region: string;
  sprite: string;
}

/** 지역별 몹 이름표(스프라이트 재사용). 티어별 스탯은 content.MOBS[tier] 를 쓴다. */
export const MOB_VIEWS: Record<string, MobView> = {
  slime: { id: 'slime', name: '슬라임', tier: 1, region: 'forest', sprite: 'slime' },
  goblin: { id: 'goblin', name: '고블린', tier: 2, region: 'gate', sprite: 'goblin' },
  golem: { id: 'golem', name: '스톤 골렘', tier: 3, region: 'crystal', sprite: 'golem' },
  fire: { id: 'fire', name: '화염 정령', tier: 5, region: 'abyss', sprite: 'fire' },
  bat: { id: 'bat', name: '수정 박쥐', tier: 3, region: 'crystal', sprite: 'bat' },
  crab: { id: 'crab', name: '광석 게', tier: 3, region: 'crystal', sprite: 'crab' },
  gryphon: { id: 'gryphon', name: '바람 그리핀', tier: 4, region: 'plateau', sprite: 'gryphon' },
  hound: { id: 'hound', name: '용암 사냥개', tier: 5, region: 'abyss', sprite: 'hound' },
  wraith: { id: 'wraith', name: '심연 망령', tier: 5, region: 'abyss', sprite: 'wraith' },
};

// --------------------------------------------------------------------------- 보스 10종
export type BossClass = 'normal' | 'advanced' | 'apex';

export interface BossPatternV3 {
  id: string;
  name: string;
  telegraph_ms: number;
  damage_pct: number;
  area: 'melee' | 'aoe' | 'line';
  /** 같은 예고에 연속 타격(다단히트). 기본 1 */
  hits?: number;
  /** 명중 시 지속 피해(초당, 최대 HP 비율 bp) */
  dot_bp?: number;
  /** 남은 HP 30% 이하에서 예고가 빨라진다 */
  enrage?: boolean;
}

export interface BossV3 {
  id: string;
  name: string;
  sprite: string;
  tint: number;
  region: string;
  /** content.BOSSES 키 — HP/방어/골드 기준값 */
  base: keyof typeof BOSSES;
  tier: number;
  unlockLevel: number;
  klass: BossClass;
  hpMul_bp: number;
  /** 패턴 피해 배율(자동/손컨 승률을 목표선에 맞추는 튜닝 값) */
  dmgMul_bp?: number;
  goldMul_bp: number;
  mats: Record<string, number>;
  runeshard: number;
  /** 첫 처치 시 지급되는 희귀 도안(제작 해금) */
  blueprint?: string;
  title?: string;
  gimmick: string;
  patterns: BossPatternV3[];
  /** 목표 승률(자동/손컨) — 실측으로 대체 확인한다 */
  target: { auto: [number, number]; manual: [number, number] };
}

export const BOSSES_V3: BossV3[] = [
  {
    id: 'smithmaster',
    name: '잿불 대장장이',
    sprite: 'smith',
    tint: 0xffffff,
    region: 'gate',
    base: 'normal',
    tier: 3,
    unlockLevel: 10,
    klass: 'normal',
    hpMul_bp: 16000,
    dmgMul_bp: 22000,
    goldMul_bp: 10000,
    mats: { ore: 8, mana: 2 },
    runeshard: 1,
    title: '잿불의 첫 담금질',
    gimmick: '망치 예고 후 광역 불똥. 측면 이동으로 회피.',
    patterns: [
      { id: 'hammer', name: '대장장이의 망치', telegraph_ms: 900, damage_pct: 1500, area: 'melee' },
      { id: 'spark', name: '불똥 세례', telegraph_ms: 1200, damage_pct: 820, area: 'aoe' },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'mirequeen',
    name: '수렁의 여왕',
    sprite: 'mirequeen',
    tint: 0xffffff,
    region: 'gate',
    base: 'normal',
    tier: 3,
    unlockLevel: 15,
    klass: 'normal',
    hpMul_bp: 8000,
    dmgMul_bp: 30000,
    goldMul_bp: 11000,
    mats: { herb: 12, leather: 6 },
    runeshard: 2,
    title: '수렁을 걷는 자',
    gimmick: '독 구슬이 2연타. 두 번째 타격 전에 회피를 눌러야 한다.',
    patterns: [
      { id: 'poison_orb', name: '독 구슬', telegraph_ms: 1000, damage_pct: 700, area: 'line', hits: 2, dot_bp: 120 },
      { id: 'root', name: '가시 덩굴', telegraph_ms: 1350, damage_pct: 1200, area: 'melee' },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'guardian',
    name: '수정 수호자',
    sprite: 'crystal',
    tint: 0xffffff,
    region: 'crystal',
    base: 'advanced',
    tier: 4,
    unlockLevel: 20,
    klass: 'advanced',
    hpMul_bp: 10500,
    dmgMul_bp: 32000,
    goldMul_bp: 10000,
    mats: { gem: 3, mana: 4 },
    runeshard: 3,
    blueprint: 'bp_guardian',
    title: '결정의 파수꾼',
    gimmick: '결정 파동이 직선으로 관통. 2연타.',
    patterns: [
      { id: 'slam', name: '문지기의 강타', telegraph_ms: 950, damage_pct: 1100, area: 'melee' },
      { id: 'sweep', name: '결정 파동', telegraph_ms: 1300, damage_pct: 800, area: 'line', hits: 2 },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'golemking',
    name: '수정 골렘왕',
    sprite: 'golemking',
    tint: 0xffffff,
    region: 'crystal',
    base: 'advanced',
    tier: 4,
    unlockLevel: 25,
    klass: 'advanced',
    hpMul_bp: 14500,
    dmgMul_bp: 26500,
    goldMul_bp: 12000,
    mats: { gem: 4, ore: 10 },
    runeshard: 3,
    blueprint: 'bp_golemking',
    title: '왕관을 깬 자',
    gimmick: '지진 강타 → 광역 충격파. HP 30% 이하에서 예고가 빨라진다.',
    patterns: [
      { id: 'quake', name: '지진 강타', telegraph_ms: 1050, damage_pct: 1300, area: 'melee', enrage: true },
      { id: 'shockwave', name: '결정 충격파', telegraph_ms: 1400, damage_pct: 860, area: 'aoe', enrage: true },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'sphinxlord',
    name: '황혼의 스핑크스',
    sprite: 'sphinx',
    tint: 0xffffff,
    region: 'plateau',
    base: 'advanced',
    tier: 4,
    unlockLevel: 30,
    klass: 'advanced',
    hpMul_bp: 11000,
    dmgMul_bp: 38500,
    goldMul_bp: 13000,
    mats: { mana: 5, gem: 2 },
    runeshard: 4,
    blueprint: 'bp_sphinx',
    title: '수수께끼를 푼 자',
    gimmick: '수수께끼 광선(직선)과 날개 강타(근접)가 번갈아 온다.',
    patterns: [
      { id: 'riddle', name: '수수께끼 광선', telegraph_ms: 1150, damage_pct: 950, area: 'line' },
      { id: 'wing', name: '날개 강타', telegraph_ms: 900, damage_pct: 1250, area: 'melee' },
      { id: 'sand', name: '모래 폭풍', telegraph_ms: 1450, damage_pct: 700, area: 'aoe', dot_bp: 90 },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'wyrm',
    name: '서리 고룡',
    sprite: 'wyrm',
    tint: 0xffffff,
    region: 'plateau',
    base: 'apex',
    tier: 5,
    unlockLevel: 35,
    klass: 'apex',
    hpMul_bp: 10500,
    dmgMul_bp: 19250,
    goldMul_bp: 8000,
    mats: { gem: 5, mana: 6 },
    runeshard: 5,
    blueprint: 'bp_wyrm',
    title: '서리를 삼킨 자',
    gimmick: '브레스 3연타. 예고가 길지만 피해가 크다.',
    patterns: [
      { id: 'breath', name: '서리 브레스', telegraph_ms: 1400, damage_pct: 700, area: 'line', hits: 3 },
      { id: 'tail', name: '꼬리 휩쓸기', telegraph_ms: 950, damage_pct: 1150, area: 'melee' },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'colossus',
    name: '용암 거상',
    sprite: 'colossus',
    tint: 0xffffff,
    region: 'abyss',
    base: 'apex',
    tier: 5,
    unlockLevel: 40,
    klass: 'apex',
    hpMul_bp: 7000,
    dmgMul_bp: 30500,
    goldMul_bp: 9000,
    mats: { ore: 14, gem: 4 },
    runeshard: 6,
    blueprint: 'bp_colossus',
    title: '용광로를 건넌 자',
    gimmick: '주먹 강타 2연타 + 광역 분출. 가드보다 회피가 유리.',
    patterns: [
      { id: 'fist', name: '용암 주먹', telegraph_ms: 900, damage_pct: 820, area: 'melee', hits: 2 },
      { id: 'erupt', name: '용암 분출', telegraph_ms: 1350, damage_pct: 1300, area: 'aoe', enrage: true },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'sovereign',
    name: '심연의 군주',
    sprite: 'sovereign',
    tint: 0xffffff,
    region: 'abyss',
    base: 'apex',
    tier: 5,
    unlockLevel: 45,
    klass: 'apex',
    hpMul_bp: 7000,
    dmgMul_bp: 20000,
    goldMul_bp: 10000,
    mats: { runeshard: 2, gem: 6 },
    runeshard: 8,
    blueprint: 'bp_sovereign',
    title: '심연의 군주를 넘은 자',
    gimmick: '3패턴 순환. 흑염 참격은 3연타, 군주의 낙인은 지속 피해.',
    patterns: [
      { id: 'darkblade', name: '흑염 참격', telegraph_ms: 1000, damage_pct: 750, area: 'line', hits: 3 },
      { id: 'brand', name: '군주의 낙인', telegraph_ms: 1250, damage_pct: 1100, area: 'melee', dot_bp: 150 },
      { id: 'void', name: '공허 폭발', telegraph_ms: 1500, damage_pct: 1500, area: 'aoe', enrage: true },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'abyssmaw',
    name: '심연의 아가리',
    sprite: 'wyrm',
    tint: 0xb98cff,
    region: 'abyss',
    base: 'apex',
    tier: 5,
    unlockLevel: 48,
    klass: 'apex',
    hpMul_bp: 8500,
    dmgMul_bp: 30000,
    goldMul_bp: 10500,
    mats: { runeshard: 3, gem: 7 },
    runeshard: 9,
    blueprint: 'bp_abyssmaw',
    title: '아가리를 닫은 자',
    gimmick: '삼킴 예고 후 즉사급 피해. 회피 실패는 곧 패배.',
    patterns: [
      { id: 'devour', name: '삼킴', telegraph_ms: 1300, damage_pct: 3200, area: 'melee' },
      { id: 'spit', name: '심연 토사', telegraph_ms: 1000, damage_pct: 800, area: 'aoe', hits: 2, dot_bp: 130 },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
  {
    id: 'ashenlord',
    name: '재의 군주 · 각성',
    sprite: 'colossus',
    tint: 0xff8a5c,
    region: 'abyss',
    base: 'apex',
    tier: 5,
    unlockLevel: 50,
    klass: 'apex',
    hpMul_bp: 13500,
    dmgMul_bp: 14000,
    goldMul_bp: 12000,
    mats: { runeshard: 4, gem: 8, ore: 16 },
    runeshard: 10,
    blueprint: 'bp_ashen',
    title: '재의 군주를 넘어선 자',
    gimmick: '최상위 보스. 재의 일격 + 잿불 폭발, 30% 이하 폭주.',
    patterns: [
      { id: 'cleave', name: '재의 일격', telegraph_ms: 1100, damage_pct: 2600, area: 'melee', enrage: true },
      { id: 'nova', name: '잿불 폭발', telegraph_ms: 1450, damage_pct: 1800, area: 'aoe', enrage: true },
      { id: 'rain', name: '재의 비', telegraph_ms: 1200, damage_pct: 600, area: 'line', hits: 2, dot_bp: 100 },
    ],
    target: { auto: [40, 60], manual: [85, 95] },
  },
];

export const BOSS_BY_ID: Record<string, BossV3> = Object.fromEntries(BOSSES_V3.map((b) => [b.id, b]));

export function bossStats(b: BossV3): { hp: number; dfn: number; gold: number } {
  const base: BossDef = BOSSES[b.base];
  return {
    hp: Math.round((base.hp * b.hpMul_bp) / 10000),
    dfn: base.dfn,
    gold: Math.round((base.gold * b.goldMul_bp) / 10000),
  };
}

// --------------------------------------------------------------------------- 생활 4종
export interface SkillDef {
  id: string;
  name: string;
  icon: string;
  main: string;
  side: string;
  desc: string;
}

export const SKILLS: SkillDef[] = [
  { id: 'mining', name: '채광', icon: '⛏', main: 'ore', side: 'gem', desc: '철광석을 캐고 가끔 보석을 얻는다.' },
  { id: 'herbalism', name: '약초채집', icon: '🌿', main: 'herb', side: 'mana', desc: '약초를 모아 물약을 만든다.' },
  { id: 'leatherwork', name: '가죽', icon: '🧵', main: 'leather', side: 'herb', desc: '가죽을 벗겨 장비 재료로 쓴다.' },
  { id: 'woodcutting', name: '벌목', icon: '🪓', main: 'wood', side: 'leather', desc: '목재를 베어 수리 키트를 만든다.' },
  // 4단계 추가 — 손컨 대어 낚시(크기 랭킹)
  { id: 'fishing', name: '낚시', icon: '🎣', main: 'fish', side: 'gem', desc: '물고기를 잡아 대어 기록을 세운다.' },
];

/**
 * 4단계 추가 재료 — 강화·손컨 보상 전용.
 * content.MATERIALS(파이썬 파리티 기준)는 건드리지 않고 여기서 확장한다.
 * NPC 상점(C.MATERIAL_IDS)에는 넣지 않는다: 강화 재료는 플레이로만 얻는다.
 */
export const EXTRA_MATERIALS: Record<string, { id: string; name: string; base: number; desc: string }> = {
  fabranium: { id: 'fabranium', name: '파브라늄', base: 2200, desc: '강화·슬롯 단련의 핵심 금속. 손컨 보상과 파괴 환급으로만 얻는다.' },
  shard: { id: 'shard', name: '장비 파편', base: 45, desc: '장비를 두드리고 부순 자리에 남는 파편. 강화 재료.' },
  fish: { id: 'fish', name: '물고기', base: 32, desc: '손컨 낚시로 잡은 물고기. 크기 기록은 랭킹에 남는다.' },
};

/** 재료 이름 — 기본 재료 → 4단계 확장 재료 순으로 찾는다. */
export function matName(id: string): string {
  return MATERIALS[id]?.name ?? EXTRA_MATERIALS[id]?.name ?? id;
}

export const SKILL_BY_ID: Record<string, SkillDef> = Object.fromEntries(SKILLS.map((s) => [s.id, s]));

/** 시간당 채집 단위(스킬 숙련도 1~5) — content.GATHER_UNITS_H 와 같은 스케일 */
export const SKILL_UNITS_H = [22, 41, 56, 70, 81];

export function skillTierFor(level: number): number {
  return Math.max(1, Math.min(5, Math.floor((level - 1) / 10) + 1));
}

export function skillLevelForXp(xp: number): { level: number; xp: number } {
  // 레벨 1~50, 필요 경험치 = 40 * level^1.6 (정수 3자리)
  let level = 1;
  let rest = Math.max(0, Math.round(xp));
  while (level < 50) {
    const need = Math.round(40 * Math.pow(level, 1.6));
    if (rest < need) break;
    rest -= need;
    level += 1;
  }
  return { level, xp: rest };
}

/** 채집 1분당 지급량(정수) — 온라인·오프라인 공통 결정식 */
export function gatherUnits(unitsPerHour: number, minutes: number): number {
  return Math.floor((unitsPerHour * minutes) / 60);
}

// --------------------------------------------------------------------------- 제작법 60종
export type RecipeKind = 'gear' | 'armor' | 'kit' | 'potion' | 'rune';

export interface Recipe {
  id: string;
  name: string;
  kind: RecipeKind;
  tier: number;
  gold: number;
  mats: Record<string, number>;
  /** 결과: gear = 무기 세트(무기 id), rune = 룬 id, kit/potion = 수량 */
  out: { weapon?: string; rune?: string; qty?: number };
  skill?: string;
  skillLevel?: number;
  desc: string;
}

const GEAR_LABEL: Record<string, string> = {
  greatsword: '대검',
  twin: '쌍검',
  longbow: '장궁',
  staff: '지팡이',
  mace: '둔기',
  grimoire: '마도서',
};

function weaponRecipes(): Recipe[] {
  const out: Recipe[] = [];
  for (let tier = 1; tier <= 5; tier++) {
    for (const w of Object.keys(GEAR_LABEL)) {
      const baseGold = GEAR[tier].craft_gold;
      const gold = Math.round(baseGold * (w === 'greatsword' || w === 'mace' ? 1.0 : 0.94));
      const mats: Record<string, number> = {
        ore: 30 * tier,
        wood: 14 * tier,
        leather: 10 * tier,
        mana: 8 * tier,
        gem: 2 * tier,
        runeshard: tier >= 4 ? tier : Math.max(1, tier - 1),
      };
      out.push({
        id: `gear_${w}_t${tier}`,
        name: `T${tier} ${GEAR_LABEL[w]} 세트`,
        kind: 'gear',
        tier,
        gold,
        mats,
        out: { weapon: w },
        desc: `${GEAR_LABEL[w]} 전용 세트. 같은 무기를 쓸 때 공격력이 오른다.`,
      });
    }
  }
  return out;
}

function armorRecipes(): Recipe[] {
  const out: Recipe[] = [];
  for (let tier = 1; tier <= 5; tier++) {
    out.push({
      id: `armor_t${tier}`,
      name: `T${tier} 방어구 세트`,
      kind: 'armor',
      tier,
      gold: Math.round(GEAR[tier].craft_gold * 0.9),
      mats: { leather: 26 * tier, ore: 16 * tier, gem: 2 * tier, wood: 10 * tier },
      out: {},
      desc: '생명력·방어력이 오르는 방어구. 장비 수명은 그대로.',
    });
  }
  return out;
}

function kitRecipes(): Recipe[] {
  const out: Recipe[] = [];
  for (let tier = 1; tier <= 5; tier++) {
    out.push({
      id: `kit_t${tier}`,
      name: `T${tier} 수리 키트`,
      kind: 'kit',
      tier,
      gold: 600 * tier,
      mats: { wood: 12 * tier, leather: 8 * tier, ore: 4 * tier },
      out: { qty: 3 },
      skill: 'woodcutting',
      skillLevel: tier,
      desc: '장비 수리 3회분. 오프라인 자동 수리에 쓰인다.',
    });
  }
  return out;
}

function potionRecipes(): Recipe[] {
  const tiers: [number, string, number][] = [
    [1, '하급 회복 물약', 30],
    [2, '중급 회복 물약', 60],
    [3, '상급 회복 물약', 120],
    [5, '비약', 240],
  ];
  return tiers.map(([tier, name, qty]) => ({
    id: `potion_t${tier}`,
    name,
    kind: 'potion' as const,
    tier,
    gold: 900 * tier,
    mats: { herb: 20 * tier, mana: 4 * tier },
    out: { qty },
    skill: 'herbalism',
    skillLevel: tier,
    desc: `회복 물약 ${qty}개 묶음.`,
  }));
}

function runeRecipes(): Recipe[] {
  const ids: [string, string, number][] = [
    ['flame', '화염 룬', 3],
    ['frost', '냉기 룬', 3],
    ['poison', '독 룬', 3],
    ['bleed', '출혈 룬', 3],
    ['shock', '감전 룬', 3],
    ['counter', '반격 룬', 4],
    ['bulwark', '철벽 룬', 4],
    ['pierce', '관통 룬', 4],
    ['crit', '치명 룬', 4],
    ['haste', '가속 룬', 4],
    ['leech', '흡혈 룬', 4],
    ['spread', '확산 룬', 4],
    ['overload', '과부하 룬', 5],
    ['precision', '정밀 룬', 5],
    ['ward', '수호 룬', 5],
    ['momentum', '쇄도 룬', 5],
  ];
  return ids.map(([rune, name, tier]) => ({
    id: `rune_${rune}`,
    name: `${name} 제작`,
    kind: 'rune' as const,
    tier,
    gold: 4000 * tier,
    mats: { runeshard: 2 * tier, gem: 3 * tier, mana: 6 * tier },
    out: { rune },
    skill: 'mining',
    skillLevel: tier,
    desc: '룬을 직접 제작해 장착하거나 거래소에 판다.',
  }));
}

export const RECIPES: Recipe[] = [...weaponRecipes(), ...armorRecipes(), ...kitRecipes(), ...potionRecipes(), ...runeRecipes()];
export const RECIPE_BY_ID: Record<string, Recipe> = Object.fromEntries(RECIPES.map((r) => [r.id, r]));

// --------------------------------------------------------------------------- 코디·칭호
export type CosmeticSlot = 'hair' | 'outfit' | 'face' | 'weapon_skin';

export interface Cosmetic {
  id: string;
  name: string;
  slot: CosmeticSlot;
  value: string;
  gold: number;
  desc: string;
}

/** 코디 상점 — 헤어 3종 · 성형 3종 · 옷 3종 · 무기 스킨 3종 (4단계 구성) */
export const COSMETICS: Cosmetic[] = [
  { id: 'hair_a', name: '검은 단발', slot: 'hair', value: 'a', gold: 0, desc: '기본 검은 단발머리' },
  { id: 'hair_b', name: '갈색 양갈래', slot: 'hair', value: 'b', gold: 4000, desc: '갈색으로 묶은 양갈래머리' },
  { id: 'hair_c', name: '분홍 긴 웨이브', slot: 'hair', value: 'c', gold: 9000, desc: '길게 늘어뜨린 분홍 웨이브' },
  { id: 'face_a', name: '기본 얼굴', slot: 'face', value: 'a', gold: 0, desc: '또렷한 갈색 눈' },
  { id: 'face_b', name: '웃는 얼굴', slot: 'face', value: 'b', gold: 2500, desc: '웃는 눈에 미소를 머금은 표정' },
  { id: 'face_c', name: '진지한 얼굴', slot: 'face', value: 'c', gold: 5000, desc: '가는 눈매에 입을 다문 표정' },
  { id: 'outfit_a', name: '모험가 복장', slot: 'outfit', value: 'a', gold: 0, desc: '처음부터 입고 있는 기본 복장' },
  { id: 'outfit_b', name: '기사 갑주', slot: 'outfit', value: 'b', gold: 7000, desc: '은빛 판금 갑주' },
  { id: 'outfit_c', name: '마법사 로브', slot: 'outfit', value: 'c', gold: 14000, desc: '보랏빛 로브' },
  { id: 'skin_default', name: '기본 광택', slot: 'weapon_skin', value: 'default', gold: 0, desc: '무기의 본래 금속 광택' },
  { id: 'skin_gold', name: '황금 광택', slot: 'weapon_skin', value: 'gold', gold: 6000, desc: '무기를 금빛으로 물들인다' },
  { id: 'skin_abyss', name: '심연 광택', slot: 'weapon_skin', value: 'abyss', gold: 12000, desc: '무기를 보랏빛으로 물들인다' },
];

/** 슬롯별 코디 값 목록(검증용) */
export function cosmeticValues(slot: CosmeticSlot): string[] {
  return COSMETICS.filter((c) => c.slot === slot).map((c) => c.value);
}

export const COSMETIC_BY_ID: Record<string, Cosmetic> = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));
export const SKIN_TINT: Record<string, number> = { default: 0xffffff, gold: 0xffd977, abyss: 0xc4a3ff };

// --------------------------------------------------------------------------- 유틸
export interface StatLine {
  atk: number;
  hp: number;
  dfn: number;
}

/** 지역·장비 세트·방어구로 보정된 표시용 스탯 */
export function deriveStats(
  base: StatLine,
  tier: number,
  gearBonus: { weapon: number; armor: number },
): StatLine {
  const atkMul = TIER_ATK_PM[tier] / 1000;
  const hpMul = TIER_HP_PM[tier] / 1000;
  const dfnMul = TIER_DEF_PM[tier] / 1000;
  return {
    atk: Math.round(base.atk * atkMul * (1 + gearBonus.weapon * 0.03)),
    hp: Math.round(base.hp * hpMul * (1 + gearBonus.armor * 0.02)),
    dfn: Math.round(base.dfn * dfnMul * (1 + gearBonus.armor * 0.03)),
  };
}

export const MATERIAL_NAME = (id: string): string => MATERIALS[id]?.name ?? id;
