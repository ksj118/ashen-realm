/**
 * ASHEN REALM — 도메인 전투/채집 엔진 (sim/ashen/engine.py 1:1 이식)
 *
 * 원칙
 * - 모든 상태 전이는 `applyDueEvent()`로만 일어난다.
 * - 온라인 러너는 20Hz(50ms) 틱을 실제로 돌며 due 이벤트를 소비한다.
 * - 오프라인 러너는 다음 이벤트 시각으로 곧장 건너뛴다.
 * - 두 경로의 결과가 같아야 한다(게이트 1). 그래서 상태는 전부 정수다.
 *
 * 클라이언트 연출용 훅(onEvent)은 상태를 바꾸지 않는다 —
 * 골든 파리티 테스트가 훅 유무와 무관하게 같은 스냅샷을 확인한다.
 */
import { BP, PM, mulDiv, q50min, TICK_MS } from './math';
import { Rng, rngRoll } from './rng';
import * as C from './content';
import type { Profile } from './builds';
import {
  SKILL_KEYS,
  deriveSkill,
  normalizeActive,
  normalizeSupportGems,
  resolveLoadout,
  type ActiveGems,
  type DerivedSkill,
  type SkillDef,
  type SkillKey,
  type SupportGems,
} from './skills';

export type CombatEvent =
  | { type: 'spawn'; tier: number; packSize: number }
  | {
      type: 'hit';
      damage: number;
      crit: boolean;
      kind: string;
      targetHp: number;
      aoe: number;
      skill?: string;
      skillName?: string;
      vfx?: string;
      gems?: string[];
      hits?: number;
      dot?: string;
      buff?: string;
      ult?: boolean;
      /** 5단계 — Lv.50 각성 궁극기 발동 여부 · 추가 충격파 피해 */
      awakened?: boolean;
      shockwave?: number;
    }
  | { type: 'kill'; tier: number; gold: number; xp: number; drops: [string, number][] }
  | { type: 'playerHit'; damage: number; hp: number }
  | { type: 'potion'; hp: number }
  | { type: 'repair'; repairs: number; gold: number }
  | { type: 'salvage'; tier: number }
  | { type: 'craft'; tier: number; crafts: number }
  | { type: 'levelUp'; level: number }
  | { type: 'death'; deaths: number }
  | { type: 'halt'; reason: string }
  | { type: 'gather'; mat: string; qty: number };

export interface ActorHooks {
  onEvent?: (e: CombatEvent) => void;
}

export class Gear {
  tier: number;
  life_max: number;
  life_ms: number;
  wear_ms: number;

  constructor(tier: number) {
    this.tier = tier;
    this.life_max = C.GEAR[tier].life_ms;
    this.life_ms = this.life_max;
    this.wear_ms = 0;
  }

  asTuple(): [number, number, number] {
    return [this.tier, this.life_ms, this.wear_ms];
  }
}

export interface ActorOptions {
  tier?: number;
  seed?: number | bigint;
  mode?: 'combat' | 'gather';
  packSize?: number;
  startMats?: Record<string, number> | null;
  hooks?: ActorHooks;
  /** Q·W·E·R 각 스킬에 장착한 보조 젬(최대 2칸) */
  gems?: Record<string, string[]> | null;
  /** Q/W/E 슬롯의 메인 스킬 젬(Active Skill Gem) 교체 장착 상태 */
  active?: Partial<ActiveGems> | null;
}

export class Actor {
  mode: 'combat' | 'gather';
  prof: Profile;
  tier: number;
  st: { atk: number; hp: number; dfn: number };
  t = 0;
  rng: Rng;
  gold = 0;
  xp = 0;
  level: number;
  kills = 0;
  deaths = 0;
  mats: Record<string, number>;
  gear: Gear[];
  hp: number;
  hp_max: number;
  next_at: number | null = null;
  act_i = 0;
  pack: number[] = [];
  pack_size: number;
  mob: C.MobDef;
  mob_acc = 0;
  dots: Record<string, number> = {};
  pot_cd = 0;
  potions = 0;
  halted = false;
  halt_reason = '';
  repairs = 0;
  crafts = 0;
  salvage_events = 0;
  damage_dealt = 0;
  gather_units = 0;
  dot_remainder = 0;
  ramp_ms = 0;
  deaths_at: number[] = [];
  gold_out_repair = 0;
  gold_out_craft = 0;
  gold_out_potion = 0;
  herb_used = 0;
  max_potions: number | null = null;
  heal_scale_bp = BP;
  xp_gained = 0;
  hooks: ActorHooks;
  // Q·W·E·R 4스킬 + 메인 스킬 젬(active) + 보조 젬(gems)
  active_gems: ActiveGems;
  skill_gems: SupportGems;
  loadout: Record<SkillKey, SkillDef>;
  sk_cd: number[] = [0, 0, 0, 0];
  sk_used: number[] = [0, 0, 0, 0];
  buff_kind = '';
  buff_val = 0;
  buff_ms = 0;
  shield = 0;

  constructor(prof: Profile, opts: ActorOptions = {}) {
    const tier = opts.tier ?? 3;
    this.mode = opts.mode ?? 'combat';
    this.prof = prof;
    this.tier = tier;
    this.st = scaled(prof, tier);
    this.t = 0;
    this.rng = new Rng(opts.seed ?? 1);
    this.level = C.LEVEL_AT_TIER[tier];
    this.mats = {};
    for (const k of C.MATERIAL_IDS) this.mats[k] = 0;
    if (opts.startMats) for (const [k, v] of Object.entries(opts.startMats)) this.mats[k] = v;
    this.gear = [new Gear(tier)];
    this.hp_max = this.st.hp;
    this.hp = this.hp_max;
    this.pack_size = opts.packSize ?? 1;
    this.mob = C.MOBS[tier];
    this.hooks = opts.hooks ?? {};
    this.active_gems = normalizeActive(prof.spec, opts.active);
    this.skill_gems = normalizeSupportGems(opts.gems);
    this.loadout = resolveLoadout(prof.spec, this.active_gems);
    this.schedule(this.mode === 'combat' ? 1000 : 60_000);
  }

  private emit(e: CombatEvent): void {
    this.hooks.onEvent?.(e);
  }

  /** 지역 변경 등으로 다음 이벤트 시각을 다시 잡을 때 쓴다(연출용). */
  scheduleMs(delayMs: number): void {
    this.schedule(delayMs);
  }

  private schedule(delayMs: number): void {
    this.next_at = this.t + Math.max(TICK_MS, delayMs);
  }

  snapshot(): Record<string, unknown> {
    const mats = Object.entries(this.mats)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, v]);
    const dots = Object.entries(this.dots)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => [k, v]);
    return {
      t: this.t,
      rng: this.rng.state,
      gold: this.gold,
      xp: this.xp,
      level: this.level,
      kills: this.kills,
      deaths: this.deaths,
      mats,
      gear: this.gear.map((g) => g.asTuple()),
      hp: this.hp,
      hp_max: this.hp_max,
      next_at: this.next_at,
      act_i: this.act_i,
      pack: [...this.pack],
      mob_acc: this.mob_acc,
      dots,
      pot_cd: this.pot_cd,
      potions: this.potions,
      halted: this.halted,
      halt_reason: this.halt_reason,
      repairs: this.repairs,
      crafts: this.crafts,
      salvage: this.salvage_events,
      damage: this.damage_dealt,
      gather: this.gather_units,
      ramp: this.ramp_ms,
      gold_out_repair: this.gold_out_repair,
      gold_out_craft: this.gold_out_craft,
      gold_out_potion: this.gold_out_potion,
      xp_gained: this.xp_gained,
      sk_cd: [...this.sk_cd],
      sk_used: [...this.sk_used],
      buff: [this.buff_kind, this.buff_val, this.buff_ms],
      shield: this.shield,
    };
  }

  /** 단일 타격 피해(보조 젬이 반영된 스킬 der 가 있으면 스킬 보정 적용). */
  private hitCalc(multPm: number, der: DerivedSkill | null): { dmg: number; crit: boolean } {
    const p = this.prof;
    let atk = mulDiv(this.st.atk, multPm, PM);
    if (p.single_bp) atk = mulDiv(atk, BP + p.single_bp, BP);
    if (p.ramp_pm) atk = mulDiv(atk, PM + mulDiv(p.ramp_pm, Math.min(this.ramp_ms, 60_000), 60_000), PM);
    if (this.buff_ms > 0 && this.buff_kind === 'atk') atk = mulDiv(atk, PM + this.buff_val, PM);
    let penBp = p.pen_bp + (der ? der.pen_bp : 0);
    if (penBp > BP) penBp = BP;
    if (penBp < 0) penBp = 0;
    const defn = mulDiv(this.mob.dfn, PM - mulDiv(penBp, PM, BP), PM);
    let dmg = Math.max(1, atk - defn);
    dmg = mulDiv(dmg, 920 + this.rng.below(161), 1000);
    let critBp = p.crit_bp + (der ? der.crit_add_bp : 0);
    if (this.buff_ms > 0 && this.buff_kind === 'crit') critBp += this.buff_val;
    if (critBp > BP) critBp = BP;
    let crit = false;
    if (this.rng.below(BP) < critBp) {
      let cm = p.crit_mult_bp;
      if (der && der.crit_mult_pm !== PM) cm = mulDiv(cm, der.crit_mult_pm, PM);
      dmg = mulDiv(dmg, cm, BP);
      crit = true;
    }
    return { dmg, crit };
  }

  /** 단일 타격 피해(원문 _hit). kind: 'atk' | 'skill'(레거시 2.2배) */
  private hitDetailed(kind: string): { dmg: number; crit: boolean } {
    return this.hitCalc(kind === 'skill' ? 2200 : 1000, null);
  }

  /** 스킬 1회 발동의 총 피해(다단히트는 타당 계수로 분할). */
  private castDamage(der: DerivedSkill): { dmg: number; crit: boolean } {
    const hits = der.hits > 1 ? der.hits : 1;
    const per = mulDiv(der.mult_pm, 1, hits);
    let total = 0;
    let crit = false;
    for (let i = 0; i < hits; i++) {
      const r = this.hitCalc(per, der);
      total += r.dmg;
      if (r.crit) crit = true;
    }
    return { dmg: total, crit };
  }

  private applyDots(elapsedMs: number): number {
    const vals = Object.values(this.dots);
    if (vals.length === 0) return 0;
    const totalPps = vals.reduce((a, b) => a + b, 0);
    const num = totalPps * elapsedMs + this.dot_remainder;
    const dmg = Math.floor(num / 1000);
    this.dot_remainder = num - dmg * 1000;
    return dmg;
  }

  private wear(elapsedMs: number): void {
    let g = this.gear[0];
    g.life_ms = Math.max(0, g.life_ms - elapsedMs);
    g.wear_ms += elapsedMs;
    if (g.life_ms <= 0) {
      this.gearDestroyed();
      if (this.halted) return;
      g = this.gear[0];
    }
    const iv = C.GEAR[g.tier].repair_interval_ms;
    if (g.wear_ms >= iv) this.repair();
  }

  private repairCost(tier: number): { gold: number; mats: Record<string, number> } {
    const cost = mulDiv(C.GEAR[tier].craft_gold, C.REPAIR_COST_BP, BP);
    const gold = mulDiv(cost, C.REPAIR_GOLD_SHARE_BP, BP);
    return { gold, mats: { ...C.REPAIR_MATS[tier] } };
  }

  private repair(): void {
    const g = this.gear[0];
    const { gold, mats } = this.repairCost(g.tier);
    const lacksMat = Object.entries(mats).some(([k, v]) => (this.mats[k] ?? 0) < v);
    if (this.gold < gold || lacksMat) {
      this.halted = true;
      this.halt_reason = '수리 키트 부족 — 안전 중단';
      this.next_at = null;
      this.emit({ type: 'halt', reason: this.halt_reason });
      return;
    }
    this.gold -= gold;
    this.gold_out_repair += gold;
    for (const [k, v] of Object.entries(mats)) this.mats[k] -= v;
    g.wear_ms = 0;
    this.repairs += 1;
    this.emit({ type: 'repair', repairs: this.repairs, gold });
  }

  private gearDestroyed(): void {
    const g = this.gear[0];
    this.salvage_events += 1;
    for (const [k, v] of Object.entries(C.CRAFT_MATS[g.tier])) {
      this.mats[k] = (this.mats[k] ?? 0) + mulDiv(v, C.SALVAGE_REFUND_BP, BP);
    }
    this.emit({ type: 'salvage', tier: g.tier });
    const tier = this.tier;
    const cost = C.GEAR[tier].craft_gold;
    const mats = C.CRAFT_MATS[tier];
    const lacks = Object.entries(mats).some(([k, v]) => (this.mats[k] ?? 0) < v);
    if (this.gold < cost || lacks) {
      this.halted = true;
      this.halt_reason = '수명 종료·재제작 재료 부족 — 안전 중단';
      this.next_at = null;
      this.emit({ type: 'halt', reason: this.halt_reason });
      return;
    }
    this.gold -= cost;
    this.gold_out_craft += cost;
    for (const [k, v] of Object.entries(mats)) this.mats[k] -= v;
    this.gear[0] = new Gear(tier);
    this.crafts += 1;
    this.emit({ type: 'craft', tier, crafts: this.crafts });
  }

  private killRewards(): void {
    const m = this.mob;
    this.kills += 1;
    this.gold += m.gold;
    this.xp += m.xp;
    this.xp_gained += m.xp;
    const got: [string, number][] = [];
    for (const [mat, qty, chance] of m.drops) {
      if (rngRoll(this.rng, chance)) {
        this.mats[mat] = (this.mats[mat] ?? 0) + qty;
        got.push([mat, qty]);
      }
    }
    while (this.level < C.MAX_LEVEL && this.xp >= xpToNext(this.level)) {
      this.xp -= xpToNext(this.level);
      this.level += 1;
      this.emit({ type: 'levelUp', level: this.level });
    }
    this.emit({ type: 'kill', tier: this.tier, gold: m.gold, xp: m.xp, drops: got });
  }

  applyDueEvent(atMs: number): void {
    if (this.next_at === null || atMs !== this.next_at) {
      throw new Error(`event time mismatch ${atMs} != ${this.next_at}`);
    }
    this.t = atMs;
    if (this.mode === 'gather') {
      this.gatherStep(60_000);
      return;
    }
    const plan = this.prof.actions;
    const [kind, dur] = plan[this.act_i];
    this.combatStep(kind, dur);
  }

  private advanceAction(): void {
    const n = this.prof.actions.length;
    this.act_i = this.act_i + 1 >= n ? 1 : this.act_i + 1;
  }

  private gatherStep(dur: number): void {
    const tier = this.tier;
    const table: [string, number][] = Object.entries(C.MIX7).map(([k, v]) => [k, v * 10]);
    const total = table.reduce((a, [, w]) => a + w, 0);
    const roll = this.rng.below(total);
    let acc = 0;
    let pick = table[table.length - 1][0];
    for (const [mat, w] of table) {
      acc += w;
      if (roll < acc) {
        pick = mat;
        break;
      }
    }
    const perHour = C.GATHER_UNITS_H[tier];
    const base = Math.floor(perHour / 60);
    const rem = perHour - base * 60;
    let qty = base + (this.rng.below(60) < rem ? 1 : 0);
    qty = Math.max(1, qty);
    this.mats[pick] = (this.mats[pick] ?? 0) + qty;
    this.gather_units += qty;
    this.emit({ type: 'gather', mat: pick, qty });
    this.schedule(dur);
  }

  private spawn(): void {
    this.mob = C.MOBS[this.tier];
    this.pack = new Array(this.pack_size).fill(this.mob.hp);
    this.dots = {};
    this.dot_remainder = 0;
    this.emit({ type: 'spawn', tier: this.tier, packSize: this.pack_size });
  }

  private combatStep(kind: string, dur: number): void {
    const p = this.prof;
    // 0) 가속 버프가 켜져 있으면 이번 행동의 실효 시간이 줄어든다(50ms 격자).
    if (this.buff_ms > 0 && this.buff_kind === 'haste') {
      dur = q50min(mulDiv(dur, PM, PM + this.buff_val));
    }
    this.ramp_ms += dur;

    // 0-1) 스킬 쿨타임·버프 지속시간 진행
    for (let i = 0; i < 4; i++) {
      if (this.sk_cd[i] > 0) this.sk_cd[i] = Math.max(0, this.sk_cd[i] - dur);
    }
    if (this.buff_ms > 0) {
      this.buff_ms = Math.max(0, this.buff_ms - dur);
      if (this.buff_ms === 0) {
        this.buff_kind = '';
        this.buff_val = 0;
      }
    }

    // 1) 장비 수명/수리
    this.wear(dur);
    if (this.halted) return;

    // 2) 이동 = 새 대상 스폰
    if (kind === 'move') {
      this.spawn();
      this.act_i = 1;
      this.schedule(dur);
      return;
    }

    // 3) DOT
    const dotDmg = this.applyDots(dur);
    if (dotDmg && this.pack.length) {
      this.pack[0] -= dotDmg;
      this.damage_dealt += dotDmg;
    }

    // 4) 스킬/공격 — 해금된 스킬 중 쿨이 다 된 것을 우선순위(R>E>W>Q)로 자동 발동
    if (this.pack.length && this.pack[0] > 0) {
      let chosen = -1;
      for (const i of [3, 2, 1, 0]) {
        const sk = this.loadout[SKILL_KEYS[i]];
        if (this.level >= sk.unlock && this.sk_cd[i] === 0) {
          chosen = i;
          break;
        }
      }
      let der: DerivedSkill | null = null;
      let skDef: SkillDef | null = null;
      let skillKey: SkillKey | null = null;
      let dmg = 0;
      let crit = false;
      if (chosen >= 0) {
        skillKey = SKILL_KEYS[chosen];
        skDef = this.loadout[skillKey];
        der = deriveSkill(skDef, this.skill_gems[skillKey], this.level);
        this.sk_cd[chosen] = der.cd_ms;
        this.sk_used[chosen] += 1;
        const res = this.castDamage(der);
        dmg = res.dmg;
        crit = res.crit;
      } else {
        const res = this.hitDetailed(kind);
        dmg = res.dmg;
        crit = res.crit;
      }
      this.pack[0] -= dmg;
      this.damage_dealt += dmg;
      let splash = 0;
      let aoeBp = p.aoe_bp;
      if (der) aoeBp = Math.min(9000, p.aoe_bp + der.aoe_bp);
      if (aoeBp && this.pack.length > 1) {
        splash = mulDiv(dmg, aoeBp, BP);
        for (let i = 1; i < this.pack.length; i++) this.pack[i] -= splash;
        this.damage_dealt += splash * (this.pack.length - 1);
      }
      // 5단계 — Lv.50 각성 궁극기: 추가 충격파가 대상 전체를 한 번 더 때린다.
      let wave = 0;
      if (der && der.awakened && der.shockwave_pm) {
        wave = mulDiv(dmg, der.shockwave_pm, PM);
        for (let i = 0; i < this.pack.length; i++) this.pack[i] -= wave;
        this.damage_dealt += wave * this.pack.length;
      }
      const total = dmg + splash * Math.max(0, this.pack.length - 1);
      let leechBp = p.lifesteal_bp + (der ? der.leech_bp : 0);
      if (this.buff_ms > 0 && this.buff_kind === 'leech') leechBp += this.buff_val;
      if (leechBp) {
        const heal = mulDiv(mulDiv(total, leechBp, BP), this.heal_scale_bp, BP);
        if (heal) this.hp = Math.min(this.hp_max, this.hp + heal);
      }
      if (p.summon_pm) {
        const extra = mulDiv(dmg, p.summon_pm, PM);
        this.pack[0] -= extra;
        this.damage_dealt += extra;
      }
      for (const [dt, pps] of Object.entries(p.dot)) {
        const add = Math.max(1, mulDiv(this.st.atk, pps, 1_000_000));
        this.dots[dt] = Math.min((this.dots[dt] ?? 0) + add, add * 3);
      }
      if (der) {
        if (der.dot && der.dot_pm) {
          const add = Math.max(1, mulDiv(this.st.atk, der.dot_pm, PM));
          this.dots[der.dot] = Math.min((this.dots[der.dot] ?? 0) + add, add * 3);
        }
        if (der.heal_bp) {
          const heal = mulDiv(mulDiv(this.hp_max, der.heal_bp, BP), this.heal_scale_bp, BP);
          if (heal) this.hp = Math.min(this.hp_max, this.hp + heal);
        }
        if (der.shield_bp) {
          const sv = mulDiv(this.hp_max, der.shield_bp, BP);
          if (sv > this.shield) this.shield = sv;
        }
        if (der.buff) {
          this.buff_kind = der.buff;
          this.buff_val = der.buff_val;
          this.buff_ms = der.buff_ms;
        }
      }
      if (p.self_dmg_bp) this.hp -= mulDiv(this.hp_max, p.self_dmg_bp, BP * 100);
      this.emit({
        type: 'hit',
        damage: dmg,
        crit,
        kind: skillKey ?? kind,
        targetHp: this.pack[0],
        aoe: splash,
        ...(der && skDef && skillKey
          ? {
              skill: der.id,
              skillName: skDef.name,
              vfx: skDef.vfx,
              gems: [...der.gems],
              hits: der.hits,
              dot: der.dot,
              buff: der.buff,
              ult: skillKey === 'R',
              ...(der.awakened ? { awakened: true, shockwave: wave } : {}),
            }
          : {}),
      });
    }

    // 5) 처치
    while (this.pack.length && this.pack[0] <= 0) {
      this.killRewards();
      this.pack.shift();
      this.dots = {};
      this.dot_remainder = 0;
    }
    if (!this.pack.length) {
      this.act_i = 0;
      this.schedule(1000);
      return;
    }

    // 6) 몹 피해
    this.mob_acc += dur;
    const hits = Math.floor(this.mob_acc / this.mob.interval_ms);
    if (hits) {
      this.mob_acc -= hits * this.mob.interval_ms;
      let dmgIn: number;
      if (this.mob.dmg_pct) {
        const perHit = Math.max(1, mulDiv(this.hp_max, this.mob.dmg_pct, 10000));
        dmgIn = Math.max(1, hits * perHit - this.st.dfn);
      } else {
        dmgIn = Math.max(1, hits * this.mob.atk - this.st.dfn);
      }
      dmgIn = mulDiv(dmgIn, BP - p.dr_bp, BP);
      if (p.slow_bp) dmgIn = mulDiv(dmgIn, BP - mulDiv(p.slow_bp, 400, BP), BP);
      if (this.buff_ms > 0 && this.buff_kind === 'dr') dmgIn = mulDiv(dmgIn, BP - this.buff_val, BP);
      // 반격 태세: 받은 피해의 일부를 적에게 되돌린다
      if (this.buff_ms > 0 && this.buff_kind === 'counter' && this.pack.length) {
        const reflect = mulDiv(dmgIn, this.buff_val, BP);
        if (reflect) {
          this.pack[0] -= reflect;
          this.damage_dealt += reflect;
        }
      }
      // 방벽(보호막)이 먼저 흡수한다
      if (this.shield > 0) {
        const absorbed = Math.min(this.shield, dmgIn);
        this.shield -= absorbed;
        dmgIn -= absorbed;
      }
      this.hp -= dmgIn;
      this.emit({ type: 'playerHit', damage: dmgIn, hp: this.hp });
    }

    // 7) 재생·물약
    if (p.regen_pm) {
      const regen = mulDiv(mulDiv(this.hp_max, p.regen_pm, BP), dur, 1000);
      this.hp = Math.min(this.hp_max, this.hp + mulDiv(regen, this.heal_scale_bp, BP));
    }
    this.pot_cd = Math.max(0, this.pot_cd - dur);
    const potGold = C.POTION_GOLD[this.tier];
    const canPotion = this.max_potions === null || this.potions < this.max_potions;
    if (
      this.hp < mulDiv(this.hp_max, C.POTION_HP_TRIGGER_BP, BP) &&
      this.pot_cd === 0 &&
      canPotion &&
      this.gold >= potGold &&
      (this.mats.herb ?? 0) >= C.POTION_HERB
    ) {
      this.gold -= potGold;
      this.gold_out_potion += potGold;
      this.mats.herb -= C.POTION_HERB;
      this.herb_used += C.POTION_HERB;
      this.hp = Math.min(this.hp_max, this.hp + mulDiv(this.hp_max, C.POTION_HEAL_PM, 1000));
      this.potions += 1;
      this.pot_cd = C.POTION_COOLDOWN_MS;
      this.emit({ type: 'potion', hp: this.hp });
    }

    // 8) 사망
    if (this.hp <= 0) {
      this.deaths += 1;
      this.deaths_at.push(this.t);
      this.emit({ type: 'death', deaths: this.deaths });
      this.hp = this.hp_max;
      this.mob_acc = 0;
      this.dots = {};
      this.pack = [];
      this.act_i = 0;
      this.schedule(C.RESPAWN_MS);
      return;
    }

    this.advanceAction();
    this.schedule(dur);
  }

  /**
   * 수동 발동(클라이언트 연출용 로컬 코어 / 테스트 훅).
   * 해금 전(레벨 미달)·쿨다운·대상 없음이면 발동하지 않는다.
   * 자동/오프라인 권위 경로는 combatStep 이며 이 메서드는 화면 연출 전용이다.
   */
  manualCast(key: string): { ok: boolean; locked?: boolean; cooldown?: number; damage?: number; crit?: boolean; awakened?: boolean; shockwave?: number } {
    if (!(SKILL_KEYS as string[]).includes(key)) return { ok: false };
    const k = key as SkillKey;
    const idx = SKILL_KEYS.indexOf(k);
    if (this.mode !== 'combat' || this.halted) return { ok: false };
    const skDef = this.loadout[k];
    if (this.level < skDef.unlock) return { ok: false, locked: true };
    if (this.sk_cd[idx] > 0) return { ok: false, cooldown: this.sk_cd[idx] };
    if (!this.pack.length || this.pack[0] <= 0) return { ok: false };
    const der = deriveSkill(skDef, this.skill_gems[k], this.level);
    this.sk_cd[idx] = der.cd_ms;
    this.sk_used[idx] += 1;
    const { dmg, crit } = this.castDamage(der);
    this.pack[0] -= dmg;
    this.damage_dealt += dmg;
    let splash = 0;
    const aoeBp = Math.min(9000, this.prof.aoe_bp + der.aoe_bp);
    if (aoeBp && this.pack.length > 1) {
      splash = mulDiv(dmg, aoeBp, BP);
      for (let i = 1; i < this.pack.length; i++) this.pack[i] -= splash;
      this.damage_dealt += splash * (this.pack.length - 1);
    }
    // 5단계 — Lv.50 각성 궁극기: 추가 충격파
    let wave = 0;
    if (der.awakened && der.shockwave_pm) {
      wave = mulDiv(dmg, der.shockwave_pm, PM);
      for (let i = 0; i < this.pack.length; i++) this.pack[i] -= wave;
      this.damage_dealt += wave * this.pack.length;
    }
    const total = dmg + splash * Math.max(0, this.pack.length - 1);
    const p = this.prof;
    let leechBp = p.lifesteal_bp + der.leech_bp;
    if (this.buff_ms > 0 && this.buff_kind === 'leech') leechBp += this.buff_val;
    if (leechBp) {
      const heal = mulDiv(mulDiv(total, leechBp, BP), this.heal_scale_bp, BP);
      if (heal) this.hp = Math.min(this.hp_max, this.hp + heal);
    }
    if (p.summon_pm) {
      const extra = mulDiv(dmg, p.summon_pm, PM);
      this.pack[0] -= extra;
      this.damage_dealt += extra;
    }
    if (der.dot && der.dot_pm) {
      const add = Math.max(1, mulDiv(this.st.atk, der.dot_pm, PM));
      this.dots[der.dot] = Math.min((this.dots[der.dot] ?? 0) + add, add * 3);
    }
    if (der.heal_bp) {
      const heal = mulDiv(mulDiv(this.hp_max, der.heal_bp, BP), this.heal_scale_bp, BP);
      if (heal) this.hp = Math.min(this.hp_max, this.hp + heal);
    }
    if (der.shield_bp) {
      const sv = mulDiv(this.hp_max, der.shield_bp, BP);
      if (sv > this.shield) this.shield = sv;
    }
    if (der.buff) {
      this.buff_kind = der.buff;
      this.buff_val = der.buff_val;
      this.buff_ms = der.buff_ms;
    }
    this.emit({
      type: 'hit',
      damage: dmg,
      crit,
      kind: k,
      targetHp: this.pack[0],
      aoe: splash,
      skill: der.id,
      skillName: skDef.name,
      vfx: skDef.vfx,
      gems: [...der.gems],
      hits: der.hits,
      dot: der.dot,
      buff: der.buff,
      ult: k === 'R',
      ...(der.awakened ? { awakened: true, shockwave: wave } : {}),
    });
    while (this.pack.length && this.pack[0] <= 0) {
      this.killRewards();
      this.pack.shift();
      this.dots = {};
      this.dot_remainder = 0;
    }
    if (!this.pack.length) {
      this.act_i = 0;
      if (this.next_at !== null) this.schedule(1000);
    }
    return { ok: true, damage: dmg, crit, ...(der.awakened ? { awakened: true, shockwave: wave } : {}) };
  }
}

// ---------------------------------------------------------------------------
// 티어 스케일 / 성장
// ---------------------------------------------------------------------------
export function scaled(prof: Profile, tier: number): { atk: number; hp: number; dfn: number } {
  return {
    atk: Math.max(1, mulDiv(prof.atk, C.TIER_ATK_PM[tier], PM)),
    hp: Math.max(1, mulDiv(prof.hp, C.TIER_HP_PM[tier], PM)),
    dfn: Math.max(0, mulDiv(prof.dfn, C.TIER_DEF_PM[tier], PM)),
  };
}

export function xpToNext(level: number): number {
  let v = C.XP_BASE;
  for (let i = 0; i < level - 1; i++) v = mulDiv(v, C.XP_GROWTH_PM, PM);
  return v;
}

export function tierForLevel(level: number): number {
  let t = 1;
  for (const [lv, tt] of Object.entries(C.LEVEL_TIER)) {
    if (level >= Number(lv)) t = Math.max(t, tt);
  }
  return t;
}

// ---------------------------------------------------------------------------
// 러너 — 온라인(20Hz) / 오프라인(이벤트 점프) / 커서 정산
// ---------------------------------------------------------------------------
export function runOnline(act: Actor, durationMs: number, tickMs = TICK_MS): Actor {
  const target = act.t + durationMs;
  while (act.t < target) {
    act.t = Math.min(act.t + tickMs, target);
    while (act.next_at !== null && act.next_at <= act.t) act.applyDueEvent(act.next_at);
    if (act.next_at === null) {
      act.t = target;
      break;
    }
  }
  return act;
}

export function runOffline(act: Actor, durationMs: number): Actor {
  const target = act.t + durationMs;
  let guard = 0;
  while (act.next_at !== null && act.next_at <= target) {
    act.applyDueEvent(act.next_at);
    guard += 1;
    if (guard > 50_000_000) throw new Error('event loop runaway');
  }
  act.t = target;
  return act;
}

/** 정산 커서로 중복 정산을 막는 오프라인 정산. 이미 지난 창은 무시된다(멱등). */
export function runOfflineSettle(act: Actor, cursorMs: number): Actor {
  const delta = cursorMs - act.t;
  if (delta <= 0) return act;
  return runOffline(act, delta);
}

export const DEFAULT_KIT: Record<string, number> = { herb: 40, leather: 30, ore: 30, wood: 20, mana: 10, gem: 2 };

export function makeActor(
  prof: Profile,
  tier: number,
  seed: number | bigint,
  mode: 'combat' | 'gather' = 'combat',
  packSize = 1,
  hooks?: ActorHooks,
  gems?: Record<string, string[]> | null,
  active?: Partial<ActiveGems> | null,
): Actor {
  return new Actor(prof, { tier, seed, mode, packSize, startMats: DEFAULT_KIT, hooks, gems, active });
}

// ---------------------------------------------------------------------------
// 정산 커서(오프라인 24h 상한 · 멱등)
// ---------------------------------------------------------------------------
export interface SettleResult {
  applied_ms: number;
  capped_ms: number;
  snap: Record<string, unknown>;
}

export const OFFLINE_CAP_MS = 24 * 3600 * 1000;

/**
 * 마지막 저장 시각(last_seen_ms)에서 지금까지의 오프라인 정산.
 * - 24시간이 상한(1단계 확정: 24h·효율 100%)
 * - 커서가 과거면 아무 일도 일어나지 않는다(중복 정산 금지)
 */
export function settleOffline(act: Actor, nowMs: number, capMs = OFFLINE_CAP_MS): SettleResult {
  const rawDelta = nowMs - act.t;
  if (rawDelta <= 0) return { applied_ms: 0, capped_ms: 0, snap: act.snapshot() };
  const delta = Math.min(rawDelta, capMs);
  runOffline(act, delta);
  // 상한을 넘긴 구간은 보상 없이 건너뛴다(중복 정산 금지·잔여 진행 보존).
  const skipped = rawDelta - delta;
  if (skipped > 0) {
    act.t = nowMs;
    if (act.next_at !== null) act.next_at += skipped;
  }
  return { applied_ms: delta, capped_ms: skipped, snap: act.snapshot() };
}
