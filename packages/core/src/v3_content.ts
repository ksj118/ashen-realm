/**
 * ASHEN REALM v3 — 《달토끼 키우기》식 넓은 맵 몹몰이 마검사 RPG 콘텐츠 정의
 *
 * 변경 요약 (v2 → v3)
 *  - 직업/무기/전plus문화/룬/장비 드랍·제작 폐지 → **마검사 단일 클래스**
 *  - 회피(Dodge/Evasion) 스탯·기능 완전 제거
 *  - 메인 스킬잼 38종 + 궁극기 1종 + 보조잼 20종, 잼 5레벨 성장(3/5/10/20)
 *  - 스킨 D·C·B·A 4등급 16벌 · 15돌 각성 · 도감 영구 스펙업 · 성능/외형 슬롯 분리
 *  - 캐릭터 슬롯 1~100강(안전선 10단위 · 장인의 기운 천장 · 방지권)
 *  - 생활 2종(낚시·밀렵) + 물약 고갈 시 사망 → 1단계 안전 사냥터 자동 복귀
 *  - 사냥터 5곳(달토끼식 사선 탑뷰 몹몰이) + 보스 3종(장판 텔레그래프·브레이크 게이지)
 */

export const V3_VERSION = 'ashen-v3.2';

// --------------------------------------------------------------------------- 등급·공통
export type Grade = 'D' | 'C' | 'B' | 'A';

export const GRADE_ORDER: Grade[] = ['D', 'C', 'B', 'A'];

/** 스킨 등급별 성능 배수 (10000 = 100%) */
export const GRADE_PM: Record<Grade, number> = { D: 10000, C: 11500, B: 13500, A: 16000 };
/** 15돌 각성 1돌당 성능 가산 (bp, 150 = +1.5%p — 등급 배수에 더한다) */
export const AWAKEN_PM_PER_STONE = 150;
export const SKIN_MAX_AWAKEN = 15;
/** 스킨조각 10개 → 랜덤 스킨 소환권 1회 */
export const SHARD_PER_SUMMON = 10;
/** 랜덤 스킨 등급 확률 (bp 합 10000) */
export const SUMMON_WEIGHTS: Record<Grade, number> = { D: 6000, C: 2500, B: 1200, A: 300 };

// --------------------------------------------------------------------------- 스킨 16벌
export interface SkinDef {
  id: string;
  name: string;
  grade: Grade;
  gender: 'm' | 'f';
  art: string;
  desc: string;
  accent: string;
}

export const V3_SKINS: SkinDef[] = [
  // D등급 — 초라하지만 얼굴은 예쁜 시작
  { id: 'D_f1', name: '낡은 린넨 검사', grade: 'D', gender: 'f', art: 'D_f1', desc: '밤색 단발에 낡은 베이지 튜닉, 무딘 철검. 누구나 이렇게 시작한다.', accent: '#b59f7d' },
  { id: 'D_f2', name: '작업복 소녀', grade: 'D', gender: 'f', art: 'D_f2', desc: '높게 묶은 주황 포니테일과 누더기 앞치마 원피스.', accent: '#d98b4a' },
  { id: 'D_m1', name: '떠돌이 견습생', grade: 'D', gender: 'm', art: 'D_m1', desc: '덥수룩한 모래색 머리, 이 빠진 철검을 든 견습생.', accent: '#a9916b' },
  { id: 'D_m2', name: '수습생 소년', grade: 'D', gender: 'm', art: 'D_m2', desc: '검은 반곱슬 머리에 허름한 남색 망토.', accent: '#4d5f86' },
  // C등급 — 깔끔한 초보 모험가
  { id: 'C_f1', name: '초보 마력검사', grade: 'C', gender: 'f', art: 'C_f1', desc: '청록 단발과 가죽 아머, 연둣빛 숄의 초급 마력검.', accent: '#3fa58c' },
  { id: 'C_f2', name: '새침한 레이피어', grade: 'C', gender: 'f', art: 'C_f2', desc: '연보라 반묶음에 네이비 가죽 자켓, 은빛 레이피어.', accent: '#8f7ac9' },
  { id: 'C_m1', name: '쾌활한 검객', grade: 'C', gender: 'm', art: 'C_m1', desc: '적갈색 스포츠컷과 붉은 스카프, 강철 장검.', accent: '#b4553c' },
  { id: 'C_m2', name: '모험가 코트', grade: 'C', gender: 'm', art: 'C_m2', desc: '은회색 가르마와 청안, 깔끔한 모험가 코트.', accent: '#6c86a8' },
  // B등급 — 정예 마검사
  { id: 'B_f1', name: '벚꽃 성당기사', grade: 'B', gender: 'f', art: 'B_f1', desc: '벚꽃 핑크 롱헤어, 화이트&사쿠라 골드 기사단 제복.', accent: '#f08bb0' },
  { id: 'B_f2', name: '비취 무사', grade: 'B', gender: 'f', art: 'B_f2', desc: '에메랄드 트윈번과 청록 도포, 비취 환도.', accent: '#2fae8a' },
  { id: 'B_m1', name: '왕실 근위대', grade: 'B', gender: 'm', art: 'B_m1', desc: '백금발 샤기컷, 아이보리&로열블루 근위대 제복.', accent: '#e0c56a' },
  { id: 'B_m2', name: '밤의 암살 마검사', grade: 'B', gender: 'm', art: 'B_m2', desc: '짙은 와인색 머리와 적안, 다크그린 암살 코트.', accent: '#8a3348' },
  // A등급 — 최상위 마검사
  { id: 'A_f1', name: '흑장미 여제', grade: 'A', gender: 'f', art: 'A_f1', desc: '검은 장미가 피어나는 흑장미 마검사. 최상위 여성 스킨.', accent: '#c0305e' },
  { id: 'A_f2', name: '빙결 여제', grade: 'A', gender: 'f', art: 'A_f2', desc: '서리 왕관과 눈꽃 레이스, 얼음 결정 마검의 빙결 여제.', accent: '#7fd4f0' },
  { id: 'A_m1', name: '나른한 검귀', grade: 'A', gender: 'm', art: 'A_m1', desc: '흑발에 나른한 눈빛, 검은 제복의 최상위 남성 스킨.', accent: '#5b5470' },
  { id: 'A_m2', name: '은발 기사', grade: 'A', gender: 'm', art: 'A_m2', desc: '은발에 서늘한 청안, 기사단장의 마검.', accent: '#b8c4d8' },
];

export const SKIN_BY_ID: Record<string, SkinDef> = Object.fromEntries(V3_SKINS.map((s) => [s.id, s]));

export function skinsForGender(gender: 'm' | 'f', grade: Grade = 'D'): SkinDef[] {
  return V3_SKINS.filter((s) => s.gender === gender && s.grade === grade);
}

/** 아직 출시 전인 상위 등급 — 도감에서 잠금 표시만 한다. */
export const FUTURE_GRADES: { grade: string; label: string; note: string }[] = [
  { grade: 'S', label: 'S 등급', note: '추후 업데이트 예정' },
  { grade: 'SS', label: 'SS 등급', note: '추후 업데이트 예정' },
  { grade: 'SSS', label: 'SSS 등급', note: '추후 업데이트 예정' },
];

// --------------------------------------------------------------------------- 스탯
export type StatKey = 'atk' | 'hp' | 'dfn' | 'spd' | 'crit';

export interface StatEnhanceDef {
  id: StatKey;
  name: string;
  icon: string;
  maxLv: number; // -1 = 무한
  gainPm: number; // 레벨당 가산 (%p × 100)
  baseCost: number;
  growthPm: number; // 레벨당 비용 배수
  desc: string;
}

export const STAT_ENHANCE: StatEnhanceDef[] = [
  { id: 'atk', name: '공격력', icon: '⚔', maxLv: -1, gainPm: 400, baseCost: 60, growthPm: 1065, desc: '레벨당 공격력 +4% (무한 강화)' },
  { id: 'hp', name: '체력', icon: '❤', maxLv: -1, gainPm: 400, baseCost: 50, growthPm: 1065, desc: '레벨당 최대 생명력 +4% (무한 강화)' },
  { id: 'dfn', name: '방어력', icon: '🛡', maxLv: -1, gainPm: 300, baseCost: 45, growthPm: 1065, desc: '레벨당 방어력 +3% (무한 강화)' },
  { id: 'spd', name: '공격속도', icon: '⚡', maxLv: 100, gainPm: 100, baseCost: 120, growthPm: 1075, desc: '레벨당 공격속도 +1% (최대 100레벨)' },
  { id: 'crit', name: '치명타', icon: '💥', maxLv: 100, gainPm: 20, baseCost: 150, growthPm: 1075, desc: '레벨당 치명타 확률 +0.2%p (최대 100레벨)' },
];

export const STAT_BY_ID: Record<StatKey, StatEnhanceDef> = Object.fromEntries(STAT_ENHANCE.map((s) => [s.id, s])) as Record<StatKey, StatEnhanceDef>;

// --------------------------------------------------------------------------- 캐릭터 슬롯 1~100강
export const SLOT_MAX_LEVEL = 100;
/** 강레벨당 공격력·체력·방어력 가산 (200 = +2%p) */
export const SLOT_GAIN_PM = 200;
/** 구간별 기본 성공률 (bp) */
export const SLOT_RATE_LOW: number[] = [9500, 9000, 8500, 8000, 7500]; // 1~5강
export const SLOT_RATE_MID: number[] = [7000, 6500, 6000, 5500, 5000]; // 6~10강
export const SLOT_RATE_HIGH_BASE = 5000; // 11강 = 50%
export const SLOT_RATE_HIGH_DECAY = 45; // 강당 -0.45%p
export const SLOT_RATE_HIGH_MIN = 800; // 100강 = 8%

export function slotRateBp(target: number): number {
  if (target <= 5) return SLOT_RATE_LOW[Math.max(1, target) - 1];
  if (target <= 10) return SLOT_RATE_MID[target - 6];
  return Math.max(SLOT_RATE_HIGH_MIN, SLOT_RATE_HIGH_BASE - (target - 11) * SLOT_RATE_HIGH_DECAY);
}

/** 직전 10단위 안전선: target 11→10, 20→10, 21→20, 100→90 */
export function slotSafeLine(target: number): number {
  return Math.floor((target - 1) / 10) * 10;
}

/** 강화 비용 — 골드 */
export function slotGoldCost(target: number): number {
  return Math.round(1500 * Math.pow(1.086, target - 1));
}

/** 강화 비용 — 재화(심연 정수). 1~5강은 골드만 소모 */
export function slotEssenceCost(target: number): number {
  if (target <= 5) return 0;
  return 1 + Math.floor((target - 6) / 4);
}

/** 장인의 기운 천장 스택 (실패마다 +1, 가득 차면 다음 시도 확정 성공) */
export function artisanCeiling(target: number): number {
  if (target <= 20) return 6;
  if (target <= 40) return 8;
  if (target <= 60) return 10;
  if (target <= 80) return 12;
  return 14;
}

/** 하락방지권(6~10강) 골드 가격 */
export function downTicketPrice(target: number): number {
  return Math.round(slotGoldCost(Math.max(6, target)) * 0.6);
}
/** 회귀방지권(11~100강) 골드 가격 + 재화 — 주간 구매 제한 */
export function guardTicketPrice(target: number): { gold: number; essence: number } {
  return { gold: Math.round(slotGoldCost(Math.max(11, target)) * 0.5), essence: 2 + Math.floor(target / 15) };
}
export const GUARD_TICKET_WEEKLY_LIMIT = 3;

// --------------------------------------------------------------------------- 잼(스킬·보조)
export type GemRarity = 'basic' | 'rare' | 'epic';
export type GemSchool = 'sword' | 'magic' | 'ult';
export type GemShape = 'cone' | 'circle' | 'ring' | 'line' | 'dash' | 'rain' | 'vortex' | 'summon' | 'chain' | 'beam';
export type VfxLayer = 'slash' | 'orb' | 'bolt' | 'flame' | 'ice' | 'dark' | 'holy' | 'void' | 'blade' | 'meteor' | 'wave' | 'ring';
export type GemFx = 'burn' | 'freeze' | 'shock' | 'bleed' | 'slow' | 'pull' | 'stun' | 'heal' | 'shield' | 'vuln' | 'execute' | 'none';

export interface GemVfx {
  c: number;
  c2: number;
  layer: VfxLayer;
  n: number;
}

export interface MainGemDef {
  id: string;
  name: string;
  school: GemSchool;
  rarity: GemRarity;
  shape: GemShape;
  cdMs: number;
  /** Lv.1 총 피해 배율 (10000 = 공격력의 100%) */
  multPm: number;
  hits: number;
  /** 효과 반지름/사거리 (px, 1400×820 월드 기준) */
  radius: number;
  /** 브레이크 게이지 피해 배율 (10000 = 100%) */
  breakPm: number;
  fx: GemFx;
  fxChanceBp: number;
  fxMs: number;
  /** 레벨당 피해 증가 (%p, 1500 = +15%) */
  lvGainPm: number;
  shopPrice?: number;
  vfx: GemVfx;
  desc: string;
}

const G = (
  id: string,
  name: string,
  school: GemSchool,
  rarity: GemRarity,
  shape: GemShape,
  cdMs: number,
  multPm: number,
  hits: number,
  radius: number,
  breakPm: number,
  fx: GemFx,
  fxChanceBp: number,
  fxMs: number,
  vfx: GemVfx,
  desc: string,
  shopPrice?: number,
): MainGemDef => ({ id, name, school, rarity, shape, cdMs, multPm, hits, radius, breakPm, fx, fxChanceBp, fxMs, lvGainPm: 1500, shopPrice, vfx, desc });

export const MAIN_GEMS: MainGemDef[] = [
  // ── 검술 18종 ─────────────────────────────────────────────
  G('sw_slash', '기본 참격', 'sword', 'basic', 'cone', 2000, 2600, 1, 190, 13000, 'bleed', 800, 4000, { c: 0xe8eef5, c2: 0x9fb4c8, layer: 'slash', n: 1 }, '앞쪽 부채꼴로 빠르게 베어낸다. 가장 기본적인 검술.', 400),
  G('sw_thrust', '관통 찌르기', 'sword', 'rare', 'line', 2800, 3000, 1, 280, 11000, 'bleed', 1000, 4000, { c: 0xd7e3f2, c2: 0x7fb4e0, layer: 'slash', n: 1 }, '전방 직선을 꿰뚫는 찌르기. 줄 선 몹에게 강하다.'),
  G('sw_iai', '발도', 'sword', 'rare', 'line', 4200, 4800, 1, 320, 14500, 'bleed', 1500, 5000, { c: 0xf5f7ff, c2: 0x8fb8ff, layer: 'slash', n: 2 }, '칼집에서 뽑아내는 일격. 한 줄로 길게 참격이 뻗는다.'),
  G('sw_dash', '돌진', 'sword', 'basic', 'dash', 5000, 3200, 1, 300, 12000, 'none', 0, 0, { c: 0xcfe3ff, c2: 0x7aa2e8, layer: 'wave', n: 2 }, '전방으로 돌진하며 지나가는 모든 적을 벤다.', 1800),
  G('sw_spin', '회전 베기', 'sword', 'rare', 'circle', 4500, 3800, 1, 200, 13000, 'bleed', 800, 4000, { c: 0xe6f0ff, c2: 0x86a8d8, layer: 'slash', n: 2 }, '몸을 한 바퀴 돌려 주변 360°를 벤다.'),
  G('sw_flurry', '연타', 'sword', 'rare', 'cone', 4000, 4200, 5, 170, 16000, 'bleed', 1200, 4000, { c: 0xffe9c8, c2: 0xffa85c, layer: 'slash', n: 3 }, '앞쪽에 5연속 참격을 퍼붓는다.'),
  G('sw_wave', '검기', 'sword', 'rare', 'line', 3200, 3000, 1, 400, 12000, 'none', 0, 0, { c: 0x9fe8ff, c2: 0x3fa8ff, layer: 'wave', n: 1 }, '전방으로 푸른 검기를 날린다.'),
  G('sw_cross', '십자 참', 'sword', 'rare', 'circle', 5200, 4600, 1, 240, 15000, 'bleed', 1500, 5000, { c: 0xfff3d6, c2: 0xffb04a, layer: 'slash', n: 2 }, '거대한 십자 참격으로 넓은 범위를 가른다.'),
  G('sw_whirl', '회천검', 'sword', 'epic', 'vortex', 6500, 5200, 2, 230, 15000, 'pull', 3000, 1500, { c: 0xa9c8ff, c2: 0x5f7fe0, layer: 'ring', n: 3 }, '회오리 검풍이 주변 적을 끌어당기며 연속으로 벤다.'),
  G('sw_rain', '검우', 'sword', 'epic', 'rain', 6000, 5600, 4, 280, 14000, 'bleed', 1200, 4000, { c: 0xdceaff, c2: 0x88a4ff, layer: 'blade', n: 6 }, '하늘에서 검들이 쏟아져 범위를 폭격한다.'),
  G('sw_form', '검진', 'sword', 'epic', 'summon', 7000, 5000, 6, 260, 16000, 'none', 0, 0, { c: 0xcbe7ff, c2: 0x6f9dff, layer: 'blade', n: 5 }, '허공에 부상한 검들이 적들을 차례로 베어낸다.'),
  G('sw_cleave', '일섬', 'sword', 'epic', 'cone', 6000, 7000, 1, 300, 18000, 'bleed', 2000, 5000, { c: 0xffd9d9, c2: 0xff6b6b, layer: 'slash', n: 3 }, '가로로 길게 베어내는 일도양단. 브레이크 피해가 크다.'),
  G('sw_pierce', '연격 발도', 'sword', 'epic', 'line', 5000, 5400, 3, 360, 15000, 'bleed', 1500, 4000, { c: 0xfff0e0, c2: 0xff9e60, layer: 'slash', n: 3 }, '직선상의 적을 세 번 연달아 베어낸다.'),
  G('sw_guard', '반격 태세', 'sword', 'rare', 'circle', 8000, 3000, 1, 180, 9000, 'shield', 10000, 4000, { c: 0xffe6a8, c2: 0xd7a23c, layer: 'ring', n: 2 }, '방어막을 두르고 주변을 노리고 베어낸다.'),
  G('sw_storm', '검의 폭풍', 'sword', 'epic', 'circle', 7500, 6200, 4, 240, 15000, 'bleed', 1500, 5000, { c: 0xe3f0ff, c2: 0x7fa8ff, layer: 'slash', n: 4 }, '주변을 폭풍 같은 연속 참격으로 휩쓴다.'),
  G('sw_moon', '월하 참', 'sword', 'epic', 'cone', 6800, 6400, 1, 280, 16000, 'bleed', 2000, 5000, { c: 0xd8dcff, c2: 0x8f8fff, layer: 'slash', n: 2 }, '초승달 모양의 참격이 쏘아진다.'),
  G('sw_echo', '공명검', 'sword', 'rare', 'line', 4500, 3600, 2, 340, 13000, 'none', 0, 0, { c: 0xd9fff5, c2: 0x5fe0c0, layer: 'wave', n: 2 }, '울리는 검기가 두 번 퍼져 나간다.'),
  G('sw_execute', '처형참', 'sword', 'epic', 'cone', 7000, 5200, 1, 240, 17000, 'execute', 10000, 0, { c: 0xffc4c4, c2: 0xd43a3a, layer: 'slash', n: 2 }, '생명력이 낮은 적에게 더 큰 피해를 준다.'),

  // ── 마법 20종 ─────────────────────────────────────────────
  G('mg_fireball', '화염구', 'magic', 'basic', 'circle', 1800, 2400, 1, 150, 9000, 'burn', 2500, 4000, { c: 0xffb347, c2: 0xff5a1f, layer: 'flame', n: 2 }, '불덩이를 던져 범위를 태운다.', 400),
  G('mg_firestorm', '화염 폭풍', 'magic', 'rare', 'circle', 5000, 4200, 2, 220, 9000, 'burn', 3500, 5000, { c: 0xff9248, c2: 0xff3b1f, layer: 'flame', n: 4 }, '불길이 소용돌이치는 폭풍을 일으킨다.'),
  G('mg_inferno', '인페르노', 'magic', 'epic', 'circle', 8000, 6600, 3, 280, 10000, 'burn', 5000, 6000, { c: 0xffd166, c2: 0xff3d00, layer: 'flame', n: 6 }, '지옥불이 솟구쳐 범위를 잿더미로 만든다.'),
  G('mg_ice_spear', '빙결창', 'magic', 'basic', 'line', 2400, 2700, 1, 300, 11000, 'freeze', 1500, 2500, { c: 0xbef0ff, c2: 0x4fb8ff, layer: 'ice', n: 1 }, '얼음 창을 쏘아 직선의 적을 꿰뚫는다.', 400),
  G('mg_ice_nova', '서리 폭발', 'magic', 'rare', 'ring', 4800, 3800, 1, 240, 12000, 'freeze', 2200, 3000, { c: 0xd4f4ff, c2: 0x6fd0ff, layer: 'ice', n: 4 }, '몸 주위로 냉기가 터져 나와 적을 얼린다.'),
  G('mg_blizzard', '눈보라', 'magic', 'epic', 'rain', 7000, 5600, 4, 300, 11000, 'freeze', 2500, 3500, { c: 0xe0f6ff, c2: 0x7fc8ff, layer: 'ice', n: 6 }, '거대한 눈보라가 범위를 휩쓸며 얼려 버린다.'),
  G('mg_bolt', '번개장', 'magic', 'basic', 'chain', 2200, 2500, 1, 260, 10000, 'shock', 1500, 2500, { c: 0xfff68f, c2: 0xffd21f, layer: 'bolt', n: 1 }, '번개를 맞힌 적에게 튀어 오르는 감전을 건다.', 400),
  G('mg_chain', '연쇄 번개', 'magic', 'rare', 'chain', 3600, 3400, 4, 320, 11000, 'shock', 2000, 3000, { c: 0xfff9b8, c2: 0xffc400, layer: 'bolt', n: 4 }, '번개가 최대 4마리를 연쇄로 때린다.'),
  G('mg_thunder', '뇌격', 'magic', 'rare', 'beam', 4600, 4400, 1, 380, 13000, 'stun', 1500, 1500, { c: 0xffffff, c2: 0xa78bff, layer: 'bolt', n: 2 }, '하늘에서 굵은 낙뢰가 일직선을 내려친다.'),
  G('mg_thunderstorm', '뇌우', 'magic', 'epic', 'rain', 7500, 6000, 4, 300, 12000, 'stun', 2000, 1500, { c: 0xf2f0ff, c2: 0x7c6bff, layer: 'bolt', n: 6 }, '폭풍 구름에서 번개가 무수히 쏟아진다.'),
  G('mg_dark_orb', '암흑구', 'magic', 'rare', 'vortex', 3800, 3000, 3, 200, 11000, 'pull', 2500, 2000, { c: 0x9b6bff, c2: 0x2a0a4a, layer: 'dark', n: 3 }, '어둠의 구체가 적을 빨아들이며 깎아낸다.'),
  G('mg_abyss', '심연 파동', 'magic', 'epic', 'ring', 5600, 4800, 2, 260, 12000, 'slow', 3000, 3000, { c: 0x6d4aff, c2: 0x14002e, layer: 'dark', n: 5 }, '심연의 파동이 퍼지며 적을 늦춘다.'),
  G('mg_curse', '저주', 'magic', 'rare', 'circle', 5000, 2000, 1, 220, 12000, 'vuln', 10000, 6000, { c: 0xb06bff, c2: 0x3a1260, layer: 'dark', n: 3 }, '적을 저주해 잠시 받는 피해를 늘린다.'),
  G('mg_holy', '신성 폭발', 'magic', 'rare', 'circle', 3600, 3400, 1, 200, 11000, 'heal', 3000, 0, { c: 0xfff7c2, c2: 0xffd75e, layer: 'holy', n: 3 }, '성광이 터지며 적을 태우고 자신을 치유한다.'),
  G('mg_judgment', '심판의 빛', 'magic', 'epic', 'beam', 5800, 5800, 1, 420, 15000, 'none', 0, 0, { c: 0xfffacd, c2: 0xffc23c, layer: 'holy', n: 3 }, '하늘에서 심판의 빛줄기가 내려온다.'),
  G('mg_sanctuary', '성역', 'magic', 'epic', 'ring', 9000, 1800, 1, 260, 8000, 'heal', 10000, 5000, { c: 0xfff2b0, c2: 0xffe37a, layer: 'holy', n: 4 }, '신성한 결계를 펼쳐 회복하고 방어막을 얻는다.'),
  G('mg_blackhole', '블랙홀', 'magic', 'epic', 'vortex', 11000, 6200, 4, 320, 14000, 'pull', 10000, 3000, { c: 0x9f7bff, c2: 0x0a0018, layer: 'void', n: 8 }, '거대한 블랙홀이 모든 적을 한곳으로 빨아들인다.'),
  G('mg_meteor', '유성우', 'magic', 'epic', 'rain', 9500, 7800, 3, 320, 16000, 'burn', 5000, 6000, { c: 0xffb05c, c2: 0xff4d00, layer: 'meteor', n: 5 }, '하늘에서 운석이 쏟아져 넓은 범위를 폭발시킨다.'),
  G('mg_sword_summon', '소환검 · 월광', 'magic', 'epic', 'summon', 6500, 5200, 5, 240, 15000, 'none', 0, 0, { c: 0xe6f2ff, c2: 0x8fd0ff, layer: 'blade', n: 5 }, '허공에 소환된 마검들이 적을 내리친다.'),
  G('mg_sword_storm', '소환검진 · 천검', 'magic', 'epic', 'summon', 8500, 6600, 8, 300, 17000, 'none', 0, 0, { c: 0xd6ecff, c2: 0x6fb6ff, layer: 'blade', n: 9 }, '수많은 소환검이 검진을 이루어 폭격한다.'),

  // ── 궁극기 (R 고정) ────────────────────────────────────────
  G('ult_ashen', '재의 마검 · 천상강림', 'ult', 'epic', 'circle', 18000, 15000, 3, 360, 22000, 'shock', 4000, 2000, { c: 0xffe9c8, c2: 0xff8a3c, layer: 'meteor', n: 9 }, '하늘을 가르는 거대한 마검이 내려온다. 보스 브레이크를 크게 깎는다.', 50000),
];

export const MAIN_GEM_BY_ID: Record<string, MainGemDef> = Object.fromEntries(MAIN_GEMS.map((g) => [g.id, g]));

// --------------------------------------------------------------------------- 보조잼 20종
export interface SupportMods {
  dmgPm?: number; // 총 피해 +%p (1000 = +10%)
  cdPm?: number; // 쿨타임 -%p (1500 = -15%)
  aoePm?: number; // 범위 +%p
  hitsAdd?: number;
  chainAdd?: number;
  pierceAdd?: number;
  critAddBp?: number;
  critMultPm?: number;
  leechBp?: number;
  breakPm?: number; // 브레이크 피해 +%p
  dotPm?: number; // 지속 피해 추가 %p
  stunBp?: number;
  executePm?: number; // 대상 체력 40% 이하일 때 추가 피해 %p
  multiCast?: number; // 추가 시전 횟수
  selfDmgBp?: number;
  healBp?: number;
  element?: GemFx;
  singlePm?: number; // 단일 대상 피해 +%p
}

export interface SupportGemDef {
  id: string;
  name: string;
  rarity: GemRarity;
  mods: SupportMods;
  lvGainPm: number; // 레벨당 모드 증가 (%p, 2500 = +25%)
  shopPrice?: number;
  vfxColor: number;
  desc: string;
}

export const SUPPORT_GEMS: SupportGemDef[] = [
  { id: 'sup_pierce', name: '관통', rarity: 'basic', mods: { pierceAdd: 1, dmgPm: 500 }, lvGainPm: 2500, shopPrice: 900, vfxColor: 0xcfe3ff, desc: '투사체·직선 스킬이 적을 1회 더 관통한다. 피해 +5%.' },
  { id: 'sup_spread', name: '확대', rarity: 'basic', mods: { aoePm: 2500 }, lvGainPm: 2500, shopPrice: 900, vfxColor: 0x9fe8ff, desc: '스킬 범위 +25%. 많은 몹을 한 번에 쓸어담는다.' },
  { id: 'sup_crit', name: '치명', rarity: 'basic', mods: { critAddBp: 800 }, lvGainPm: 2500, shopPrice: 900, vfxColor: 0xffd166, desc: '치명타 확률 +8%p.' },
  { id: 'sup_chain', name: '연쇄', rarity: 'rare', mods: { chainAdd: 2, dmgPm: -1000 }, lvGainPm: 2500, vfxColor: 0xfff28f, desc: '적중 시 2마리에게 연쇄 번개. 피해 -10%.' },
  { id: 'sup_boom', name: '폭발', rarity: 'rare', mods: { dmgPm: 1000, aoePm: 1500 }, lvGainPm: 2500, vfxColor: 0xff9e5c, desc: '적중 지점이 폭발해 주변에 피해를 준다. 피해 +10%, 범위 +15%.' },
  { id: 'sup_haste', name: '가속', rarity: 'rare', mods: { cdPm: -1500 }, lvGainPm: 2500, vfxColor: 0x8fe3ff, desc: '쿨타임 -15%.' },
  { id: 'sup_overload', name: '과부하', rarity: 'epic', mods: { dmgPm: 4000, cdPm: 1000, selfDmgBp: 200 }, lvGainPm: 2500, vfxColor: 0xff6b4a, desc: '피해 +40%, 쿨타임 +10%. 시전마다 생명력 2% 소모.' },
  { id: 'sup_deadly', name: '약점간파', rarity: 'rare', mods: { critMultPm: 2500 }, lvGainPm: 2500, vfxColor: 0xff8a8a, desc: '치명타 피해 +25%.' },
  { id: 'sup_leech', name: '흡혈', rarity: 'rare', mods: { leechBp: 150 }, lvGainPm: 2500, vfxColor: 0xc04a6a, desc: '가한 피해의 1.5%를 회복한다.' },
  { id: 'sup_flame', name: '화염 부여', rarity: 'rare', mods: { dmgPm: 1000, element: 'burn' }, lvGainPm: 2500, vfxColor: 0xff8a3c, desc: '스킬에 불길을 입혀 화상 피해를 입힌다. 피해 +10%.' },
  { id: 'sup_frost', name: '냉기 부여', rarity: 'rare', mods: { dmgPm: 800, element: 'freeze' }, lvGainPm: 2500, vfxColor: 0x8fd8ff, desc: '스킬에 냉기를 입혀 적을 얼린다. 피해 +8%.' },
  { id: 'sup_shock', name: '번개 부여', rarity: 'rare', mods: { dmgPm: 800, chainAdd: 1 }, lvGainPm: 2500, vfxColor: 0xffe94a, desc: '스킬이 번개를 띠어 1마리에게 연쇄한다. 피해 +8%.' },
  { id: 'sup_dark', name: '암흑 부여', rarity: 'rare', mods: { dmgPm: 1000, dotPm: 2000 }, lvGainPm: 2500, vfxColor: 0x9b6bff, desc: '암흑 지속 피해를 추가한다. 피해 +10%.' },
  { id: 'sup_holy', name: '신성 부여', rarity: 'epic', mods: { dmgPm: 1200, healBp: 80 }, lvGainPm: 2500, vfxColor: 0xfff2a8, desc: '신성한 힘으로 피해 +12%를 주고 최대 생명력의 0.8%를 회복한다.' },
  { id: 'sup_venom', name: '맹독', rarity: 'rare', mods: { dotPm: 3000 }, lvGainPm: 2500, vfxColor: 0x7ac74f, desc: '치명적인 독을 발라 지속 피해를 크게 늘린다.' },
  { id: 'sup_stun', name: '기절', rarity: 'epic', mods: { stunBp: 1500, dmgPm: 500 }, lvGainPm: 2500, vfxColor: 0xffd98f, desc: '적을 기절시킬 확률 +15%. 피해 +5%.' },
  { id: 'sup_break', name: '파쇄', rarity: 'rare', mods: { breakPm: 4000 }, lvGainPm: 2500, vfxColor: 0xffb36b, desc: '브레이크 게이지 피해 +40%. 보스전 필수.' },
  { id: 'sup_exec', name: '처형', rarity: 'epic', mods: { executePm: 3000 }, lvGainPm: 2500, vfxColor: 0xff5c5c, desc: '생명력 40% 이하의 적에게 주는 피해 +30%.' },
  { id: 'sup_multi', name: '다중시전', rarity: 'epic', mods: { multiCast: 1, dmgPm: -2500, cdPm: 1500 }, lvGainPm: 2500, vfxColor: 0xd0b0ff, desc: '스킬을 한 번 더 시전한다. 피해 -25%, 쿨타임 +15%.' },
  { id: 'sup_focus', name: '집중', rarity: 'rare', mods: { singlePm: 3500, aoePm: -2000 }, lvGainPm: 2500, vfxColor: 0xa0d8ff, desc: '단일 대상 피해 +35%, 범위 -20%.' },
  { id: 'sup_echo', name: '공명', rarity: 'rare', mods: { dmgPm: 800, cdPm: -800 }, lvGainPm: 2500, vfxColor: 0x9ffff0, desc: '피해 +8%, 쿨타임 -8%.' },
];

export const SUPPORT_GEM_BY_ID: Record<string, SupportGemDef> = Object.fromEntries(SUPPORT_GEMS.map((g) => [g.id, g]));

/** 잼 5레벨 성장: Lv.1→2 3개, 2→3 5개, 3→4 10개, 4→5 20개 (총 39개 소모) */
export const GEM_LEVEL_COST = [3, 5, 10, 20] as const;
export const GEM_MAX_LEVEL = 5;
export const GEM_LV_MULT_PM = 1500; // 메인 젬 레벨당 피해 +15%p

export function gemNeedForLevel(curLevel: number): number | null {
  if (curLevel >= GEM_MAX_LEVEL) return null;
  return GEM_LEVEL_COST[curLevel - 1];
}

/** 상점 판매 기본 잼 (골드) — 나머지 희귀·고급 잼은 드랍·거래소 전용 */
export const SHOP_GEMS: { kind: 'main' | 'support'; id: string; price: number }[] = [
  ...MAIN_GEMS.filter((g) => g.shopPrice).map((g) => ({ kind: 'main' as const, id: g.id, price: g.shopPrice as number })),
  ...SUPPORT_GEMS.filter((g) => g.shopPrice).map((g) => ({ kind: 'support' as const, id: g.id, price: g.shopPrice as number })),
];

export const SKILL_KEYS = ['Q', 'W', 'E', 'R'] as const;
export type SkillKey = (typeof SKILL_KEYS)[number];

// --------------------------------------------------------------------------- 사냥터 5곳
export type MobSpriteKey = 'goblin' | 'skeleton' | 'wolf' | 'golem';

export interface MapMobDef {
  key: MobSpriteKey;
  name: string;
  weight: number;
  tint?: number;
}

export interface MapDropRates {
  shardBp: number; // 스킨조각 (per kill)
  mainRareBp: number;
  mainEpicBp: number;
  supRareBp: number;
  supEpicBp: number;
  essenceBp: number;
}

export interface V3MapDef {
  id: string;
  name: string;
  tier: number;
  unlockLevel: number;
  bg: 'bg_meadow' | 'bg_mine' | 'bg_ice';
  tint: number;
  accent: string;
  mobCountMin: number;
  mobCountMax: number;
  mobs: MapMobDef[];
  mobHp: number;
  mobAtk: number;
  mobDfn: number;
  gold: number;
  xp: number;
  /** 고티어 사냥터: 물약 1개로 버티는 시간(초). 0 = 안전 지대 */
  potionSec: number;
  bossId?: string;
  /** v3.2 — 이 사냥터에 입장하려면 먼저 처치해야 하는 관문 보스 id (달빛 초원은 없음) */
  gateBossId?: string;
  /** v3.2 — 일반 사냥터 장비 드랍 확률(bp per kill) */
  gearBp: number;
  /** v3.2 — 잠긴 지역 카드에 표시할 해금 보상 미리보기 */
  preview: { gearTier: string; gem: string; boss: string };
  fishingSpot: { x: number; y: number };
  huntingSpot: { x: number; y: number };
  drop: MapDropRates;
  desc: string;
}

export const V3_MAPS: V3MapDef[] = [
  {
    id: 'meadow',
    name: '달빛 초원',
    tier: 1,
    unlockLevel: 1,
    bg: 'bg_meadow',
    tint: 0xffffff,
    accent: '#7fe0a0',
    mobCountMin: 10,
    mobCountMax: 14,
    mobs: [
      { key: 'goblin', name: '고블린 약탈자', weight: 60 },
      { key: 'wolf', name: '들늑대', weight: 40 },
    ],
    mobHp: 200,
    mobAtk: 16,
    mobDfn: 3,
    gold: 15,
    xp: 12,
    potionSec: 0,
    gearBp: 45,
    preview: { gearTier: 'T1 장비 (일반~희귀)', gem: '기본·희귀 스킬잼 (희귀 0.2%)', boss: '관문 보스 · 초원의 수호골렘 (Lv.8) → 붉은 폐광 해금' },
    fishingSpot: { x: 250, y: 660 },
    huntingSpot: { x: 1150, y: 250 },
    drop: { shardBp: 6, mainRareBp: 2, mainEpicBp: 1, supRareBp: 3, supEpicBp: 1, essenceBp: 100 },
    desc: '성문 앞 밝은 초원. 물약 없이도 안전한 1단계 사냥터.',
  },
  {
    id: 'mine',
    name: '붉은 폐광',
    tier: 2,
    unlockLevel: 8,
    bg: 'bg_mine',
    tint: 0xffffff,
    accent: '#ff9a6a',
    mobCountMin: 12,
    mobCountMax: 16,
    mobs: [
      { key: 'goblin', name: '폐광 고블린', weight: 45 },
      { key: 'skeleton', name: '광부 해골', weight: 35 },
      { key: 'golem', name: '룬 골렘', weight: 20 },
    ],
    mobHp: 1400,
    mobAtk: 52,
    mobDfn: 18,
    gold: 52,
    xp: 34,
    potionSec: 60,
    gateBossId: 'boss_gate_meadow',
    gearBp: 62,
    preview: { gearTier: 'T2 장비 (일반~희귀 우세)', gem: '희귀 스킬잼 드랍률 ↑ (0.3%)', boss: '관문 보스 · 폐광의 광부왕 (Lv.20) → 서리 신전 해금' },
    fishingSpot: { x: 220, y: 640 },
    huntingSpot: { x: 1160, y: 280 },
    drop: { shardBp: 8, mainRareBp: 3, mainEpicBp: 1, supRareBp: 4, supEpicBp: 2, essenceBp: 150 },
    desc: '붉은 수정이 박힌 어두운 폐광. 60초마다 회복 물약 1개를 소모한다.',
  },
  {
    id: 'ice',
    name: '서리 신전',
    tier: 3,
    unlockLevel: 20,
    bg: 'bg_ice',
    tint: 0xffffff,
    accent: '#7fd4f0',
    mobCountMin: 14,
    mobCountMax: 18,
    mobs: [
      { key: 'skeleton', name: '서리 해골기사', weight: 40 },
      { key: 'wolf', name: '서리 송곳니', weight: 30 },
      { key: 'golem', name: '얼음 골렘', weight: 30 },
    ],
    mobHp: 5200,
    mobAtk: 150,
    mobDfn: 55,
    gold: 170,
    xp: 110,
    potionSec: 45,
    bossId: 'boss_knight',
    gateBossId: 'boss_gate_mine',
    gearBp: 80,
    preview: { gearTier: 'T3 장비 (희귀~영웅)', gem: '희귀·영웅 스킬잼 드랍', boss: '관문 보스 · 심연의 마왕 기사 (Lv.35) → 심연 폐광 해금' },
    fishingSpot: { x: 240, y: 660 },
    huntingSpot: { x: 1170, y: 260 },
    drop: { shardBp: 10, mainRareBp: 4, mainEpicBp: 2, supRareBp: 5, supEpicBp: 2, essenceBp: 200 },
    desc: '푸른 얼음 신전. 45초마다 회복 물약 1개를 소모한다.',
  },
  {
    id: 'abyss_mine',
    name: '심연 폐광',
    tier: 4,
    unlockLevel: 35,
    bg: 'bg_mine',
    tint: 0xb08cff,
    accent: '#b08cff',
    mobCountMin: 16,
    mobCountMax: 20,
    mobs: [
      { key: 'skeleton', name: '심연 해골', weight: 35 },
      { key: 'golem', name: '흑요석 골렘', weight: 35 },
      { key: 'wolf', name: '심연 추적자', weight: 30 },
    ],
    mobHp: 19000,
    mobAtk: 420,
    mobDfn: 150,
    gold: 580,
    xp: 380,
    potionSec: 30,
    bossId: 'boss_dragon',
    gateBossId: 'boss_knight',
    gearBp: 98,
    preview: { gearTier: 'T4 장비 (영웅~전설)', gem: '영웅 스킬잼 드랍률 ↑', boss: '관문 보스 · 적흑의 화염 비룡 (Lv.55) → 서리 왕좌 해금' },
    fishingSpot: { x: 230, y: 650 },
    huntingSpot: { x: 1160, y: 270 },
    drop: { shardBp: 12, mainRareBp: 5, mainEpicBp: 2, supRareBp: 6, supEpicBp: 3, essenceBp: 250 },
    desc: '용암이 스며든 최심부 폐광. 30초마다 회복 물약 1개를 소모한다.',
  },
  {
    id: 'ice_throne',
    name: '서리 왕좌',
    tier: 5,
    unlockLevel: 55,
    bg: 'bg_ice',
    tint: 0xff8fa8,
    accent: '#ff8fa8',
    mobCountMin: 18,
    mobCountMax: 20,
    mobs: [
      { key: 'golem', name: '빙결 수호기사', weight: 40 },
      { key: 'skeleton', name: '왕좌의 망령', weight: 30 },
      { key: 'wolf', name: '서리 마수', weight: 30 },
    ],
    mobHp: 68000,
    mobAtk: 1100,
    mobDfn: 400,
    gold: 1950,
    xp: 1300,
    potionSec: 20,
    bossId: 'boss_lich',
    gateBossId: 'boss_dragon',
    gearBp: 118,
    preview: { gearTier: 'T5 장비 (전설 중심)', gem: '영웅 스킬잼·희귀 보조잼', boss: '최종 보스 · 냉기의 여왕 리치 (Lv.55)' },
    fishingSpot: { x: 240, y: 660 },
    huntingSpot: { x: 1180, y: 260 },
    drop: { shardBp: 15, mainRareBp: 6, mainEpicBp: 3, supRareBp: 7, supEpicBp: 3, essenceBp: 300 },
    desc: '얼어붙은 왕좌. 20초마다 회복 물약 1개를 소모하는 최고 난도.',
  },
];

export const MAP_BY_ID: Record<string, V3MapDef> = Object.fromEntries(V3_MAPS.map((m) => [m.id, m]));
export const SAFE_MAP_ID = 'meadow';

// --------------------------------------------------------------------------- 보스 3종
export type TelegraphShape = 'circle' | 'cone' | 'line';

export interface BossPatternDef {
  id: string;
  name: string;
  shape: TelegraphShape;
  /** 원형 반지름(px) / 부채꼴 반지름 / 직선 길이 */
  size: number;
  /** 부채꼴 각도(도) / 직선 폭 */
  angle: number;
  telegraphMs: number;
  recoverMs: number;
  /** 플레이어 최대 생명력 대비 피해 (%p × 100) */
  dmgPct: number;
  /** 시전 위치: 'player'(플레이어 발밑) | 'boss'(보스 주변) | 'aim'(보스→플레이어 방향) */
  target: 'player' | 'boss' | 'aim';
  hits?: number;
  enrage?: boolean;
}

export interface V3BossDef {
  id: string;
  name: string;
  subtitle: string;
  sprite: 'boss_knight' | 'boss_dragon' | 'boss_lich';
  mapId: string;
  unlockLevel: number;
  hp: number;
  dfn: number;
  gold: number;
  essence: number;
  /** 브레이크 게이지 최대치 */
  breakMax: number;
  /** 브레이크 지속(ms) */
  breakMs: number;
  breakTakenPm: number; // 브레이크 중 피해 배율 (15000 = +50%)
  title: string;
  gimmick: string;
  patterns: BossPatternDef[];
  /** 처치 확정 보상: 희귀 잼 1개(무작위) 등 */
  guaranteedRare: number;
  dropShard: number;
  accent: string;
  /** v3.2 — 처치 시 개방되는 다음 지역 id (관문 보스) */
  gateTo?: string;
  /** v3.2 — 관문 해금용 엘리트/보스 여부 */
  isGate?: boolean;
}

export const V3_BOSSES: V3BossDef[] = [
  // ── v3.2 관문 보스: 레벨은 도전 자격일 뿐, 직접 처치해야 다음 사냥터가 열린다 ──
  {
    id: 'boss_gate_meadow',
    name: '초원의 수호골렘',
    subtitle: '달빛 초원의 관문을 지키는 룬 골렘',
    sprite: 'boss_knight',
    mapId: 'meadow',
    unlockLevel: 8,
    hp: 26000,
    dfn: 10,
    gold: 9000,
    essence: 10,
    breakMax: 800,
    breakMs: 4000,
    breakTakenPm: 15000,
    title: '붉은 폐광의 문을 연 자',
    gimmick: '원형 강타와 부채꼴 돌진을 피하고 브레이크 타임에 폭딜하라.',
    patterns: [
      { id: 'gm_slam', name: '대지 강타', shape: 'circle', size: 140, angle: 0, telegraphMs: 1250, recoverMs: 950, dmgPct: 2000, target: 'player' },
      { id: 'gm_sweep', name: '룬 베기', shape: 'cone', size: 300, angle: 70, telegraphMs: 1100, recoverMs: 900, dmgPct: 2200, target: 'aim' },
      { id: 'gm_rush', name: '관문 돌진', shape: 'line', size: 420, angle: 95, telegraphMs: 950, recoverMs: 850, dmgPct: 1900, target: 'aim' },
    ],
    guaranteedRare: 1,
    dropShard: 1,
    accent: '#7fe0a0',
    gateTo: 'mine',
    isGate: true,
  },
  {
    id: 'boss_gate_mine',
    name: '폐광의 광부왕',
    subtitle: '붉은 수정에 물든 폐광의 지배자',
    sprite: 'boss_dragon',
    mapId: 'mine',
    unlockLevel: 20,
    hp: 170000,
    dfn: 42,
    gold: 26000,
    essence: 16,
    breakMax: 1000,
    breakMs: 4500,
    breakTakenPm: 15000,
    title: '서리 신전의 문을 연 자',
    gimmick: '붉은 수정 폭발과 부채꼴 참격이 번갈아 온다. 브레이크 게이지를 빠르게 채우자.',
    patterns: [
      { id: 'gn_blast', name: '수정 폭발', shape: 'circle', size: 160, angle: 0, telegraphMs: 1150, recoverMs: 850, dmgPct: 2100, target: 'player' },
      { id: 'gn_cleave', name: '곡괭이 휘두르기', shape: 'cone', size: 350, angle: 65, telegraphMs: 1100, recoverMs: 850, dmgPct: 2350, target: 'aim' },
      { id: 'gn_line', name: '갱도 돌파', shape: 'line', size: 470, angle: 105, telegraphMs: 980, recoverMs: 820, dmgPct: 2150, target: 'aim' },
    ],
    guaranteedRare: 1,
    dropShard: 2,
    accent: '#ff9a6a',
    gateTo: 'ice',
    isGate: true,
  },
  {
    id: 'boss_knight',
    name: '심연의 마왕 기사',
    subtitle: '붉은 뿔의 타락 기사',
    sprite: 'boss_knight',
    mapId: 'ice',
    unlockLevel: 35,
    hp: 620000,
    dfn: 110,
    gold: 42000,
    essence: 18,
    gateTo: 'abyss_mine',
    isGate: true,
    breakMax: 1000,
    breakMs: 4500,
    breakTakenPm: 15000,
    title: '심연 기사 격파자',
    gimmick: '붉은 원형 장판과 부채꼴 베기를 피하고 브레이크 타임에 폭딜하라.',
    patterns: [
      { id: 'k_slam', name: '심연의 강타', shape: 'circle', size: 150, angle: 0, telegraphMs: 1300, recoverMs: 900, dmgPct: 2200, target: 'player' },
      { id: 'k_cleave', name: '붉은 초승달', shape: 'cone', size: 330, angle: 70, telegraphMs: 1150, recoverMs: 850, dmgPct: 2600, target: 'aim' },
      { id: 'k_rush', name: '마왕의 돌진', shape: 'line', size: 460, angle: 100, telegraphMs: 950, recoverMs: 800, dmgPct: 2000, target: 'aim' },
    ],
    guaranteedRare: 1,
    dropShard: 2,
    accent: '#d9485f',
  },
  {
    id: 'boss_dragon',
    name: '적흑의 화염 비룡',
    subtitle: '폐광 깊은 곳의 주인',
    sprite: 'boss_dragon',
    mapId: 'abyss_mine',
    unlockLevel: 55,
    hp: 3200000,
    dfn: 300,
    gold: 240000,
    essence: 70,
    gateTo: 'ice_throne',
    isGate: true,
    breakMax: 1200,
    breakMs: 5000,
    breakTakenPm: 16000,
    title: '화염 비룡 사냥꾼',
    gimmick: '브레스 부채꼴과 연속 원형 폭발이 번갈아 온다. HP 30% 이하에서 빨라진다.',
    patterns: [
      { id: 'd_breath', name: '화염 브레스', shape: 'cone', size: 420, angle: 55, telegraphMs: 1250, recoverMs: 850, dmgPct: 2400, target: 'aim', enrage: true },
      { id: 'd_blast', name: '용암 폭발', shape: 'circle', size: 170, angle: 0, telegraphMs: 1100, recoverMs: 800, dmgPct: 2100, target: 'player', enrage: true },
      { id: 'd_sweep', name: '비룡의 꼬리', shape: 'line', size: 500, angle: 120, telegraphMs: 1000, recoverMs: 850, dmgPct: 2300, target: 'aim', enrage: true },
    ],
    guaranteedRare: 2,
    dropShard: 4,
    accent: '#ff7a3c',
  },
  {
    id: 'boss_lich',
    name: '냉기의 여왕 리치',
    subtitle: '서리 왕좌의 지배자',
    sprite: 'boss_lich',
    mapId: 'ice_throne',
    unlockLevel: 55,
    hp: 8000000,
    dfn: 600,
    gold: 900000,
    essence: 220,
    breakMax: 1500,
    breakMs: 5500,
    breakTakenPm: 17000,
    title: '냉기의 여왕을 넘은 자',
    gimmick: '여왕 주위 전방위 냉기 폭발과 부채꼴 서리 파동. 브레이크를 빠르게 쌓아야 한다.',
    patterns: [
      { id: 'l_nova', name: '서리 폭발', shape: 'circle', size: 210, angle: 0, telegraphMs: 1200, recoverMs: 800, dmgPct: 2300, target: 'player', enrage: true },
      { id: 'l_wave', name: '여왕의 냉기', shape: 'cone', size: 460, angle: 80, telegraphMs: 1100, recoverMs: 800, dmgPct: 2600, target: 'aim', enrage: true },
      { id: 'l_ring', name: '왕좌의 진노', shape: 'circle', size: 260, angle: 0, telegraphMs: 1400, recoverMs: 900, dmgPct: 2800, target: 'boss', enrage: true },
    ],
    guaranteedRare: 3,
    dropShard: 8,
    accent: '#7fd4f0',
  },
];

export const BOSS_V3_BY_ID: Record<string, V3BossDef> = Object.fromEntries(V3_BOSSES.map((b) => [b.id, b]));

// --------------------------------------------------------------------------- 생활 2종
export type LifeKind = 'fishing' | 'hunting';

export interface LifeSkillDef {
  id: LifeKind;
  name: string;
  icon: string;
  main: 'fish' | 'meat';
  mainName: string;
  desc: string;
}

export const LIFE_SKILLS: LifeSkillDef[] = [
  { id: 'fishing', name: '낚시', icon: '🎣', main: 'fish', mainName: '물고기', desc: '낚시터에서 제압 바를 맞춰 물고기를 잡는다.' },
  { id: 'hunting', name: '밀렵', icon: '🏹', main: 'meat', mainName: '사냥고기', desc: '밀렵 구역에서 약점을 정확히 찍어 사냥감을 얻는다.' },
];

export function lifeSkillDef(kind: LifeKind): LifeSkillDef {
  return LIFE_SKILLS.find((s) => s.id === kind) ?? LIFE_SKILLS[0];
}

export interface LifeRecipeDef {
  id: string;
  name: string;
  icon: string;
  out: { item: string; qty: number };
  gold: number;
  mats: Record<string, number>;
  desc: string;
}

export const LIFE_RECIPES: LifeRecipeDef[] = [
  { id: 'potion_hp', name: '회복 물약', icon: '🧪', out: { item: 'potion_hp', qty: 3 }, gold: 40, mats: { fish: 2, meat: 2 }, desc: '고티어 사냥터 유지·보스 회복에 쓰는 물약 3개. 물고기 2 + 사냥고기 2.' },
  { id: 'buff_atk', name: '공격의 비약', icon: '⚔', out: { item: 'buff_atk', qty: 1 }, gold: 220, mats: { fish: 3, meat: 1 }, desc: '10분간 공격력 +15%. 물고기 3 + 사냥고기 1.' },
  { id: 'buff_def', name: '수호의 비약', icon: '🛡', out: { item: 'buff_def', qty: 1 }, gold: 220, mats: { fish: 1, meat: 3 }, desc: '10분간 생명력·방어력 +15%. 물고기 1 + 사냥고기 3.' },
  { id: 'buff_haste', name: '신속의 비약', icon: '⚡', out: { item: 'buff_haste', qty: 1 }, gold: 320, mats: { fish: 2, meat: 2 }, desc: '10분간 공격속도 +12%. 물고기 2 + 사냥고기 2.' },
];

export const RECIPE_BY_ID: Record<string, LifeRecipeDef> = Object.fromEntries(LIFE_RECIPES.map((r) => [r.id, r]));

export const BUFF_MS = 10 * 60 * 1000;
export const BUFF_ATK_PM = 1500;
export const BUFF_DEF_PM = 1500;
export const BUFF_HASTE_PM = 1200;

// --------------------------------------------------------------------------- 아이템 카탈로그(거래소·인벤토리)
export type ItemKind = 'main' | 'support' | 'shard' | 'essence' | 'ticket_down' | 'ticket_guard' | 'potion_hp' | 'buff_atk' | 'buff_def' | 'buff_haste' | 'fish' | 'meat' | 'gear_stone';

export interface ItemDef {
  id: string;
  kind: ItemKind;
  name: string;
  basePrice: number;
  tradable: boolean;
  icon: string;
  desc: string;
}

const gemItems: ItemDef[] = [
  ...MAIN_GEMS.filter((g) => g.id !== 'ult_ashen').map((g) => ({
    id: `gem:${g.id}`,
    kind: 'main' as const,
    name: `스킬잼 · ${g.name}`,
    basePrice: g.rarity === 'basic' ? 400 : g.rarity === 'rare' ? 18000 : 65000,
    tradable: true,
    icon: '💠',
    desc: `${g.school === 'sword' ? '검술' : '마법'} 메인 스킬잼. 겹치면 잼 레벨업 재료.`,
  })),
  ...SUPPORT_GEMS.map((g) => ({
    id: `sup:${g.id}`,
    kind: 'support' as const,
    name: `보조잼 · ${g.name}`,
    basePrice: g.rarity === 'basic' ? 900 : g.rarity === 'rare' ? 14000 : 45000,
    tradable: true,
    icon: '🔹',
    desc: g.desc,
  })),
];

export const V3_ITEMS: ItemDef[] = [
  ...gemItems,
  { id: 'shard', kind: 'shard', name: '스킨조각', basePrice: 9500, tradable: true, icon: '🧩', desc: '10개 모으면 랜덤 스킨 소환권 1회. 사냥·생활 극악 확률 드랍.' },
  { id: 'essence', kind: 'essence', name: '심연 정수', basePrice: 280, tradable: true, icon: '🔮', desc: '캐릭터 슬롯 강화(6강 이상)와 회귀방지권 구매에 쓰이는 재화.' },
  { id: 'ticket_down', kind: 'ticket_down', name: '하락방지권', basePrice: 18000, tradable: true, icon: '🎫', desc: '6~10강 실패 시 1강 하락을 막아 준다.' },
  { id: 'ticket_guard', kind: 'ticket_guard', name: '회귀방지권', basePrice: 60000, tradable: true, icon: '🛡', desc: '11~100강 실패 시 직전 10단위 강으로의 회귀를 막는다. 주간 구매 제한.' },
  { id: 'potion_hp', kind: 'potion_hp', name: '회복 물약', basePrice: 180, tradable: true, icon: '🧪', desc: '고티어 사냥터 유지와 보스 회복에 쓰인다.' },
  { id: 'buff_atk', kind: 'buff_atk', name: '공격의 비약', basePrice: 1400, tradable: true, icon: '⚔', desc: '10분간 공격력 +15%.' },
  { id: 'buff_def', kind: 'buff_def', name: '수호의 비약', basePrice: 1400, tradable: true, icon: '🛡', desc: '10분간 생명력·방어력 +15%.' },
  { id: 'buff_haste', kind: 'buff_haste', name: '신속의 비약', basePrice: 1800, tradable: true, icon: '⚡', desc: '10분간 공격속도 +12%.' },
  { id: 'gear_stone', kind: 'gear_stone', name: '강화석', basePrice: 700, tradable: true, icon: '🔨', desc: '장비 강화·세공에 쓰이는 재화. 장비 분해와 사냥·균열로 얻는다.' },
  { id: 'fish', kind: 'fish', name: '물고기', basePrice: 60, tradable: true, icon: '🐟', desc: '낚시로 얻는 재료. 물약·비약 제작에 쓴다.' },
  { id: 'meat', kind: 'meat', name: '사냥고기', basePrice: 60, tradable: true, icon: '🍖', desc: '밀렵으로 얻는 재료. 물약·비약 제작에 쓴다.' },
];

export const ITEM_BY_ID: Record<string, ItemDef> = Object.fromEntries(V3_ITEMS.map((i) => [i.id, i]));

// --------------------------------------------------------------------------- 도감(수집) 영구 스펙업
export interface CollectionMission {
  id: string;
  name: string;
  desc: string;
  /** 영구 스탯 보너스 (bp): all = 전 스탯, atk = 공격력만 */
  bonusAllBp: number;
  bonusAtkBp: number;
}

export const COLLECTION_MISSIONS: CollectionMission[] = [
  { id: 'collect_4', name: '스킨 수집 4종', desc: '스킨을 4종 이상 보유', bonusAllBp: 300, bonusAtkBp: 0 },
  { id: 'collect_8', name: '스킨 수집 8종', desc: '스킨을 8종 이상 보유', bonusAllBp: 500, bonusAtkBp: 0 },
  { id: 'collect_12', name: '스킨 수집 12종', desc: '스킨을 12종 이상 보유', bonusAllBp: 700, bonusAtkBp: 0 },
  { id: 'collect_16', name: '스킨 도감 완성', desc: '16종 전부 보유', bonusAllBp: 1000, bonusAtkBp: 0 },
  { id: 'awaken_15', name: '15돌 각성 1종', desc: '한 스킨을 15돌까지 각성', bonusAtkBp: 800, bonusAllBp: 0 },
  { id: 'awaken_15_3', name: '15돌 각성 3종', desc: '세 스킨을 15돌까지 각성', bonusAllBp: 500, bonusAtkBp: 1200 },
  { id: 'slot_50', name: '캐릭터 슬롯 50강', desc: '슬롯 강화 50강 달성', bonusAllBp: 1000, bonusAtkBp: 0 },
  { id: 'slot_100', name: '캐릭터 슬롯 100강', desc: '슬롯 강화 100강 달성', bonusAllBp: 2000, bonusAtkBp: 0 },
  { id: 'gem_lv5_1', name: '스킬잼 Lv.5 1개', desc: '메인 스킬잼 하나를 Lv.5로 성장', bonusAllBp: 500, bonusAtkBp: 0 },
  { id: 'gem_lv5_5', name: '스킬잼 Lv.5 5개', desc: '메인 스킬잼 다섯 개를 Lv.5로 성장', bonusAllBp: 1000, bonusAtkBp: 300 },
];

/** 도감 상시 보너스: 보유 스킨 1종당 +50bp, 총 각성돌 1개당 +20bp */
export const COLLECT_BP_PER_SKIN = 50;
export const COLLECT_BP_PER_AWAKEN = 20;

// --------------------------------------------------------------------------- 가이드 퀘스트
export interface QuestDef {
  step: number;
  id: string;
  title: string;
  desc: string;
  metric: string; // state.quest.progress[metric]
  need: number;
  reward: { gold?: number; essence?: number; shards?: number; potion_hp?: number; buff_atk?: number; buff_def?: number; meat?: number; fish?: number; ticket_down?: number; ticket_guard?: number };
}

export const QUESTS: QuestDef[] = [
  { step: 1, id: 'q_kill10', title: '첫 사냥', desc: '몬스터 10마리 처치', metric: 'kills', need: 10, reward: { gold: 600, potion_hp: 3 } },
  { step: 2, id: 'q_stat', title: '기본 스탯 강화', desc: '캐릭터 스탯 1회 강화', metric: 'statEnh', need: 1, reward: { gold: 800 } },
  { step: 3, id: 'q_slot', title: '슬롯 강화', desc: '캐릭터 슬롯 강화 1회 시도', metric: 'slotTry', need: 1, reward: { gold: 1500, essence: 2 } },
  { step: 4, id: 'q_skill', title: '스킬 사용', desc: '스킬 5회 사용', metric: 'skillUse', need: 5, reward: { gold: 1200, potion_hp: 3 } },
  { step: 5, id: 'q_fish', title: '첫 낚시', desc: '낚시 손컨 성공 1회', metric: 'fishCatch', need: 1, reward: { buff_atk: 2, fish: 4 } },
  { step: 6, id: 'q_hunt', title: '첫 밀렵', desc: '밀렵 손컨 1회 완료', metric: 'huntLife', need: 1, reward: { buff_def: 2, meat: 4 } },
  { step: 7, id: 'q_gem', title: '잼 성장', desc: '잼 레벨업 1회', metric: 'gemLvUp', need: 1, reward: { shards: 2, gold: 3000 } },
  { step: 8, id: 'q_boss', title: '보스 격파', desc: '보스 1회 격파', metric: 'bossWin', need: 1, reward: { essence: 10, gold: 5000 } },
  { step: 9, id: 'q_summon', title: '스킨 소환', desc: '스킨 소환 1회', metric: 'summon', need: 1, reward: { gold: 8000, shards: 3 } },
  { step: 10, id: 'q_slot10', title: '슬롯 10강', desc: '캐릭터 슬롯 10강 달성', metric: 'slotLevel', need: 10, reward: { essence: 20, gold: 20000, ticket_down: 1 } },
];

// --------------------------------------------------------------------------- XP·레벨
export const MAX_LEVEL = 100;

export function xpNeed(level: number): number {
  const l = Math.max(1, Math.min(MAX_LEVEL - 1, level));
  return Math.round(150 * Math.pow(l, 2.55));
}

// --------------------------------------------------------------------------- 시즌 주간 키
export function weekKey(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // 월요일 시작
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, '0')}-${String(monday.getUTCDate()).padStart(2, '0')}`;
}

// --------------------------------------------------------------------------- 《심연의 폭주》 3분 도전 모드
export const RUSH_DURATION_MS = 180_000;
export const RUSH_ELITE_AT_MS = 60_000;
export const RUSH_WAVE_AT_MS = 110_000;
export const RUSH_BOSS_AT_MS = 140_000;
export const RUSH_BASE_GOLD = 8;

export interface RushAugmentDef {
  id: string;
  name: string;
  tag: string;
  /** 카드 한 줄 설명 (수치 명시) */
  desc: string;
  max: number;
}

/** 런 레벨업 3택1 증강 카드 풀 (12종) */
export const RUSH_AUGMENTS: RushAugmentDef[] = [
  { id: 'dmg', name: '마력 주입', tag: '공격', desc: '모든 피해 +15%', max: 8 },
  { id: 'cdm', name: '신속 시전', tag: '쿨감', desc: '스킬 재사용 대기 -12%', max: 6 },
  { id: 'aoe', name: '광역 확장', tag: '범위', desc: '스킬 범위 +20%', max: 6 },
  { id: 'aspd', name: '연속 베기', tag: '공속', desc: '기본 공격 속도 +15%', max: 6 },
  { id: 'crit', name: '급소 노림', tag: '치명', desc: '치명타 확률 +8%p', max: 6 },
  { id: 'critdmg', name: '일격 필살', tag: '치명', desc: '치명타 피해 +25%', max: 6 },
  { id: 'leech', name: '피의 갈증', tag: '흡혈', desc: '가한 피해의 +2%를 회복', max: 5 },
  { id: 'heal', name: '전장의 활력', tag: '회복', desc: '적 처치 시 최대 생명력 +1.5% 회복', max: 5 },
  { id: 'move', name: '질풍 발걸음', tag: '이동', desc: '이동 속도 +12%', max: 4 },
  { id: 'gold', name: '욕심쟁이', tag: '보상', desc: '골드 획득 +25%', max: 4 },
  { id: 'ultcd', name: '궁극기 공명', tag: '궁극', desc: '궁극기 재사용 대기 -18%', max: 4 },
  { id: 'breakdmg', name: '파쇄의 일격', tag: '브레이크', desc: '브레이크 게이지 피해 +30%', max: 4 },
  // ── v3.2 증강 확장 (12 → 26종): 스탯% 외 빌드 조합형 ──
  { id: 'chain', name: '연쇄 벼락', tag: '번개', desc: '모든 스킬 적중 시 주변 2마리에게 번개 연쇄 (피해 35%)', max: 4 },
  { id: 'burn', name: '화상 폭발', tag: '화염', desc: '적중한 적을 태우고, 불타는 적 처치 시 주변 폭발 (+30% 화상 피해)', max: 4 },
  { id: 'shatter', name: '빙결 파쇄', tag: '빙결', desc: '빙결·둔화된 적에게 주는 피해 +20%', max: 4 },
  { id: 'swordwave', name: '검기 폭풍', tag: '검술', desc: '검술 스킬 범위 2배, 피해 +10%', max: 1 },
  { id: 'bosshunter', name: '보스 사냥꾼', tag: '보스', desc: '보스·엘리트에게 주는 피해 +20%', max: 5 },
  { id: 'critchain', name: '치명 연쇄', tag: '치명', desc: '치명타 시 주변 적에게 30% 피해가 번진다', max: 4 },
  { id: 'cdengine', name: '쿨 회전', tag: '쿨감', desc: '스킬 시전 시 다른 스킬 쿨타임 -0.25초', max: 4 },
  { id: 'element', name: '원소 융합', tag: '속성', desc: '모든 속성 피해 +18%', max: 4 },
  { id: 'hp', name: '강철 육체', tag: '생존', desc: '최대 생명력 +12% (즉시 적용)', max: 5 },
  { id: 'shield', name: '수정 보호막', tag: '생존', desc: '8초마다 피격 1회 무효 + 최대 생명력 4% 회복', max: 3 },
  { id: 'drop', name: '행운의 손', tag: '보상', desc: '골드 +10%, 균열 장비 드랍 확률 +12%', max: 4 },
  { id: 'rage', name: '분노 폭발', tag: '공격', desc: '처치할 때마다 3초간 피해 +8% (최대 5중첩)', max: 4 },
  { id: 'first', name: '선제공격', tag: '공격', desc: '적중 시 15% 확률로 50% 피해 추가 타격', max: 4 },
  { id: 'execute', name: '단죄', tag: '처형', desc: '생명력 30% 이하의 적에게 주는 피해 +35%', max: 4 },
  { id: 'targets', name: '다중 타격', tag: '범위', desc: '모든 스킬 최대 타격 수 +3마리', max: 4 },
  { id: 'extrahit', name: '연속 참격', tag: '검술', desc: '참격·투사체 1회 추가 적중(+60% 피해) · 최대 타격 수 +1', max: 3 },
];
export const RUSH_AUGMENT_BY_ID: Record<string, RushAugmentDef> = Object.fromEntries(RUSH_AUGMENTS.map((a) => [a.id, a]));


// --------------------------------------------------------------------------- 《심연의 균열》 1~100단 (v3.2)
export const RIFT_MAX_STAGE = 100;
/** 3분 제한 */
export const RIFT_DURATION_MS = 180_000;
/** 균열 타임라인 — 0:25 엘리트 · 0:40 폭주 웨이브 · 0:55 보스 출현 → 보스 격파 시 클리어 */
export const RIFT_ELITE_AT_MS = 25_000;
export const RIFT_WAVE_AT_MS = 40_000;
export const RIFT_BOSS_AT_MS = 55_000;
/** 보스가 나오기 전 클리어는 불가능 — 서버 검증 하한(약간의 여유) */
export const RIFT_MIN_CLEAR_MS = 54_000;

export interface RiftStageScale {
  hpMul: number;
  dmgMul: number;
  goldMul: number;
  xpMul: number;
}

/** 단수 스케일링 — 몬스터 체력/공격력/보상 */
export function riftStageScale(stage: number): RiftStageScale {
  const s = Math.max(1, Math.min(RIFT_MAX_STAGE, Math.floor(stage)));
  const k = s - 1;
  const hpMul = 1 + 0.1 * k + 0.0008 * k * k;
  const dmgMul = 1 + 0.022 * k;
  const goldMul = 1 + 0.24 * k;
  const xpMul = 1 + 0.12 * k;
  return { hpMul: Math.round(hpMul * 1000) / 1000, dmgMul: Math.round(dmgMul * 1000) / 1000, goldMul: Math.round(goldMul * 1000) / 1000, xpMul: Math.round(xpMul * 1000) / 1000 };
}

/** NPC 고정 도전 기준 — 실제 유저 랭킹과 분리해서 표시한다 */
export const RIFT_NPC_RECORDS: { name: string; title: string; stage: number; clearMs: number }[] = [
  { name: '하나코', title: '아셴 렐름 운영 비서', stage: 5, clearMs: 163400 },
  { name: '리아', title: '견습 마검사', stage: 12, clearMs: 148300 },
  { name: '버건디 기사', title: '게임 채널의 수호자', stage: 25, clearMs: 131200 },
  { name: '철벽의 카일', title: '강철 갑주 수집가', stage: 40, clearMs: 119800 },
  { name: '심연의 추적자', title: '전설 장비 사냥꾼', stage: 60, clearMs: 104500 },
  { name: '서리 왕좌의 그림자', title: '최고 기록 보유자', stage: 80, clearMs: 92300 },
];

/** 클리어 타임 표기: 01:42.3 */
export function formatClearTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '—';
  const t = Math.max(0, Math.round(Number(ms)));
  const m = Math.floor(t / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const d = Math.floor((t % 1000) / 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}


// --------------------------------------------------------------------------- 우편함 공지 (v3.2)
export interface V3Notice {
  id: string;
  title: string;
  body: string;
  date: string;
  pinned: boolean;
}

export const V3_NOTICES: V3Notice[] = [
  {
    id: 'n_v32_open',
    title: '[업데이트] v3.2 정식 오픈 — 관문 해금 · 《심연의 균열》 1~100단 · 랜덤 옵션 장비',
    body: 'ASHEN REALM v3.2가 열렸습니다. 레벨은 도전 자격일 뿐 — 각 지역의 관문 보스를 직접 처치해야 다음 사냥터가 열립니다. 《심연의 균열》에서 3분 안에 보스를 격파해 클리어 타임을 기록하고, 단수에 비례해 희귀~전설 랜덤 옵션 장비를 파밍하세요!',
    date: '2026-12-19',
    pinned: true,
  },
  {
    id: 'n_gate_rule',
    title: '[안내] 관문 해금 규칙 — 달빛 초원 → 붉은 폐광 → 서리 신전 → 심연 폐광 → 서리 왕좌',
    body: '붉은 폐광(Lv.8)은 초원의 수호골렘, 서리 신전(Lv.20)은 폐광의 광부왕, 심연 폐광(Lv.35)은 심연의 마왕 기사, 서리 왕좌(Lv.55)는 적흑의 화염 비룡을 처치해야 열립니다. 실패해도 재화가 차감되거나 장비가 파괴되지 않으며, 남은 HP %·이전 도전 대비 피해량·생존 시간을 비교해 보여 드립니다.',
    date: '2026-12-19',
    pinned: false,
  },
  {
    id: 'n_rift_aug',
    title: '[안내] 《심연의 균열》 & 증강 카드 28종',
    body: '0:25 금테 엘리트 → 0:40 균열 웨이브 → 0:55 균열 보스. 3분 안에 격파하면 클리어 타임이 기록되고 이전 단수를 클리어하면 다음 단수가 열립니다. 한 판에 3~5회 레벨업하며 3택1 증강 카드(범위 +20% · 최대 타격 수 +3 · 연쇄 벼락 · 화상 폭발 · 빙결 파쇄 · 검기 폭풍 · 치명 연쇄 · 쿨 회전 등 28종)를 고르세요. 카드는 1·2·3 키, 렌롤은 R.',
    date: '2026-12-19',
    pinned: false,
  },
  {
    id: 'n_mail_settings',
    title: '[점검] 우편함 · 설정 메뉴가 추가되었습니다',
    body: '우상단 ✉️ 우편함에서 공지사항과 운영자 선물을 받고, ⚙️ 설정에서 사운드 볼륨·화면 흔들림·데미지 숫자 표시를 바꿀 수 있습니다. 문의·건의는 커뮤니티 게시판을 이용해 주세요.',
    date: '2026-12-19',
    pinned: false,
  },
];
