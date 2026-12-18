/**
 * 손컨 보스 — 서버 권위 전투.
 *
 * 클라이언트는 '의도'(공격/Q/W/E/R/회피/가드)만 보내고, 예고 시각·피해·회피 무적·
 * 쿨다운·해금 레벨·보조 젬 효과·보상은 전부 서버가 계산한다(MASTER_PLAN 6-4).
 *
 * 3단계: 보스 10종(content_v3.BOSSES_V3) — 보스별 패턴 2~3개, 다단히트(hits),
 * 지속 피해(dot_bp), 30% 이하 폭주(enrage)를 지원한다.
 * 4단계(Q·W·E·R 확장): Q·W·E 는 메인 스킬 젬(자유 교체), R 은 전문화 고유 궁극기(고정).
 *  각 슬롯은 보조 젬 2칸의 효과(연타·광역·가속·출혈·파쇄·치명·흡혈·폭주)를 서버가 적용하고,
 *  해금 레벨(Lv.1/10/20/30) 미달이면 거부한다. R 은 보스 예고를 0.6초 늦춰 '무력화'한다.
 */
import * as C from '../../../packages/core/src/content';
import * as V3 from '../../../packages/core/src/content_v3';
import * as SG from '../../../packages/core/src/skills';
import { DODGE_COOLDOWN_MS, DODGE_INVULN_MS, GUARD_REDUCTION_BP } from '../../../packages/core/src/combat';
import { Rng } from '../../../packages/core/src/rng';
import { mulDiv, q50min, BP, PM } from '../../../packages/core/src/math';
import { scaled, type Actor } from '../../../packages/core/src/engine';
import type { Profile } from '../../../packages/core/src/builds';

export interface BossDefView {
  id: string;
  name: string;
  sprite: string;
  tint: number;
  tier: number;
  region: string;
  unlockLevel: number;
  klass: V3.BossClass;
  hp: number;
  dfn: number;
  gold: number;
  dmgMulBp: number;
  mats: Record<string, number>;
  runeshard: number;
  title?: string;
  blueprint?: string;
  gimmick: string;
  target: { auto: [number, number]; manual: [number, number] };
  patterns: V3.BossPatternV3[];
}

export const BOSS_DEFS: Record<string, BossDefView> = Object.fromEntries(
  V3.BOSSES_V3.map((b) => {
    const st = V3.bossStats(b);
    return [
      b.id,
      {
        id: b.id,
        name: b.name,
        sprite: b.sprite,
        tint: b.tint,
        tier: b.tier,
        region: b.region,
        unlockLevel: b.unlockLevel,
        klass: b.klass,
        hp: st.hp,
        dfn: st.dfn,
        gold: st.gold,
        dmgMulBp: b.dmgMul_bp ?? 10000,
        mats: b.mats,
        runeshard: b.runeshard,
        title: b.title,
        blueprint: b.blueprint,
        gimmick: b.gimmick,
        target: b.target,
        patterns: b.patterns,
      } satisfies BossDefView,
    ];
  }),
);

export type BossEvent =
  | { type: 'telegraph'; pattern: string; area: string; telegraphMs: number; at: number }
  | { type: 'impact'; area: string; result: 'hit' | 'dodge' | 'guard'; damage: number; playerHp: number; at: number; hits: number }
  | {
      type: 'playerHit';
      damage: number;
      crit: boolean;
      bossHp: number;
      at: number;
      skill?: string;
      skillName?: string;
      vfx?: string;
      gems?: string[];
      hits?: number;
      ult?: boolean;
      /** 5단계 — Lv.50 각성 궁극기 발동 여부 · 추가 충격파 피해 */
      awakened?: boolean;
      shockwave?: number;
    }
  | { type: 'enrage'; at: number }
  | { type: 'end'; result: 'win' | 'lose'; at: number };

export type BossPhase = 'telegraph' | 'recover' | 'won' | 'lost';

export interface AttackResult {
  ok: boolean;
  damage: number;
  crit: boolean;
  locked?: boolean;
  reason?: string;
}

export class BossRuntime {
  fightId = crypto.randomUUID();
  def: BossDefView;
  hp: number;
  hpMax: number;
  playerHp: number;
  playerHpMax: number;
  phase: BossPhase = 'telegraph';
  patternIndex = 0;
  pattern: V3.BossPatternV3;
  telegraphLeft = 0;
  recoverLeft = 0;
  dodgeLeft = 0;
  dodgeCd = 0;
  attackCd = 0;
  /** Q·W·E·R 쿨다운(ms) — [Q, W, E, R] */
  skillCds: number[] = [0, 0, 0, 0];
  guarding = false;
  hitsTaken = 0;
  dodges = 0;
  dotLeft = 0;
  dotDps = 0;
  enraged = false;
  staggered = 0;
  startedAt = Date.now();
  clock = 0;
  events: BossEvent[] = [];
  private rng: Rng;
  private dfn: number;
  private profile: Profile | null = null;
  private actorRef: Actor;
  private seq = 0;
  private lastTick = Date.now();
  private pendingRefund: { damage: number; at: number } | null = null;
  // Q·W·E·R + 보조 젬 상태
  private playerLevel: number;
  private loadout: Record<SG.SkillKey, SG.SkillDef>;
  private supportGems: Record<string, string[]>;
  private buffKind = '';
  private buffVal = 0;
  private buffMs = 0;
  private shield = 0;

  constructor(actor: Actor, bossId: string, seed = Date.now()) {
    const def = BOSS_DEFS[bossId];
    if (!def) throw new Error('unknown boss');
    this.def = def;
    this.hpMax = def.hp;
    this.hp = def.hp;
    const st = scaled(actor.prof, def.tier);
    this.playerHpMax = st.hp;
    this.playerHp = st.hp;
    this.dfn = st.dfn;
    this.pattern = def.patterns[0];
    this.rng = new Rng(seed);
    this.actorRef = actor;
    this.playerLevel = actor.level;
    this.loadout = SG.resolveLoadout(actor.prof.spec, actor.active_gems);
    this.supportGems = actor.skill_gems;
    this.beginTelegraph();
  }

  setProfile(p: Profile): void {
    this.profile = p;
    this.loadout = SG.resolveLoadout(p.spec, this.actorRef.active_gems);
  }

  private beginTelegraph(): void {
    const patterns = this.def.patterns;
    const p = patterns[this.patternIndex % patterns.length];
    this.patternIndex += 1;
    this.pattern = p;
    this.pendingRefund = null;
    this.phase = 'telegraph';
    const fast = p.enrage && this.enraged ? 0.78 : 1;
    this.telegraphLeft = Math.round(p.telegraph_ms * fast);
    this.emit({ type: 'telegraph', pattern: p.name, area: p.area, telegraphMs: this.telegraphLeft, at: Date.now() });
  }

  private emit(e: BossEvent): void {
    this.events.push(e);
    if (this.events.length > 80) this.events.splice(0, this.events.length - 80);
  }

  /** 서버 시계로 진행(요청이 없어도 setInterval 로 돈다) */
  tick(): void {
    const now = Date.now();
    const dt = Math.min(250, now - this.lastTick);
    this.lastTick = now;
    if (dt <= 0) return;
    this.clock += dt;
    this.dodgeLeft = Math.max(0, this.dodgeLeft - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    for (let i = 0; i < 4; i++) this.skillCds[i] = Math.max(0, this.skillCds[i] - dt);
    if (this.buffMs > 0) {
      this.buffMs = Math.max(0, this.buffMs - dt);
      if (this.buffMs === 0) {
        this.buffKind = '';
        this.buffVal = 0;
      }
    }
    if (this.dotLeft > 0) {
      const dmg = Math.min(this.dotLeft, Math.round((this.dotDps * dt) / 1000));
      this.dotLeft -= dmg;
      this.playerHp = Math.max(0, this.playerHp - dmg);
      if (this.playerHp <= 0 && this.phase !== 'won') {
        this.phase = 'lost';
        this.emit({ type: 'end', result: 'lose', at: now });
        return;
      }
    }
    if (this.phase === 'telegraph') {
      this.telegraphLeft -= dt;
      if (this.telegraphLeft <= 0) this.resolvePattern();
    } else if (this.phase === 'recover') {
      this.recoverLeft -= dt;
      if (this.recoverLeft <= 0) this.beginTelegraph();
    }
  }

  /** 보스 → 플레이어 피해. 회피(무적) 0, 가드 65% 감소. */
  private resolvePattern(): void {
    const state = this.dodgeLeft > 0 ? 'dodging' : this.guarding ? 'guarding' : 'open';
    const hits = Math.max(1, this.pattern.hits ?? 1);
    if (state === 'dodging') {
      this.dodges += 1;
      this.emit({ type: 'impact', area: this.pattern.area, result: 'dodge', damage: 0, playerHp: this.playerHp, at: Date.now(), hits });
    } else {
      const perHit = Math.max(1, mulDiv(this.playerHpMax, this.pattern.damage_pct, 10000));
      const scaledHit = Math.max(1, mulDiv(perHit, this.def.dmgMulBp, 10000));
      let one = Math.max(1, scaledHit - this.dfn);
      one = mulDiv(one, BP - this.actorRef.prof.dr_bp, BP);
      if (state === 'guarding') one = mulDiv(one, BP - GUARD_REDUCTION_BP, BP);
      let dmg = one * hits;
      // 철벽/성에 등 피해 감소 버프
      if (this.buffMs > 0 && this.buffKind === 'dr') dmg = mulDiv(dmg, BP - this.buffVal, BP);
      // 반격 태세: 받은 피해의 일부를 보스에게 되돌린다
      if (this.buffMs > 0 && this.buffKind === 'counter') {
        const reflect = mulDiv(dmg, this.buffVal, BP);
        this.hp = Math.max(0, this.hp - reflect);
        if (this.hp <= 0) {
          this.phase = 'won';
          this.emit({ type: 'end', result: 'win', at: Date.now() });
          return;
        }
      }
      // 방벽(보호막)이 먼저 흡수
      if (this.shield > 0) {
        const absorbed = Math.min(this.shield, dmg);
        this.shield -= absorbed;
        dmg -= absorbed;
      }
      this.playerHp = Math.max(0, this.playerHp - dmg);
      this.hitsTaken += state === 'guarding' ? 0 : 1;
      this.pendingRefund = state === 'guarding' ? null : { damage: dmg, at: Date.now() };
      if (this.pattern.dot_bp && state !== 'guarding') {
        this.dotDps = mulDiv(mulDiv(this.playerHpMax, this.pattern.dot_bp, BP), this.def.dmgMulBp, 10000); // 초당 피해
        this.dotLeft = this.dotDps * 4; // 4초
      }
      this.emit({ type: 'impact', area: this.pattern.area, result: state === 'guarding' ? 'guard' : 'hit', damage: dmg, playerHp: this.playerHp, at: Date.now(), hits });
      if (this.playerHp <= 0) {
        this.phase = 'lost';
        this.emit({ type: 'end', result: 'lose', at: Date.now() });
        return;
      }
    }
    if (!this.enraged && this.hp <= this.hpMax * 0.3) {
      this.enraged = true;
      this.emit({ type: 'enrage', at: Date.now() });
    }
    this.phase = 'recover';
    this.recoverLeft = 1200;
  }

  /**
   * 회피 — 지연 보정.
   * 저사양·모바일 브라우저(또는 터치)에서는 예고를 보고 누른 회피 입력이 서버에
   * 수백 ms 늦게 도착할 수 있다. 직전 타격(후딜 구간 600ms 이내)에 한해 한 번만 되돌린다.
   */
  dodge(): boolean {
    if (this.dodgeCd > 0 || this.phase === 'won' || this.phase === 'lost') return false;
    this.dodgeLeft = DODGE_INVULN_MS;
    this.dodgeCd = DODGE_COOLDOWN_MS;
    const now = Date.now();
    const lateWindow = this.phase === 'recover' ? 600 : 120;
    if (this.pendingRefund && now - this.pendingRefund.at <= lateWindow) {
      this.playerHp = Math.min(this.playerHpMax, this.playerHp + this.pendingRefund.damage);
      if (this.hitsTaken > 0) this.hitsTaken -= 1;
      this.dodges += 1;
      this.pendingRefund = null;
      this.emit({ type: 'impact', area: this.pattern.area, result: 'dodge', damage: 0, playerHp: this.playerHp, at: now, hits: 1 });
    }
    return true;
  }

  setGuard(on: boolean): void {
    this.guarding = on;
  }

  private atkBuff(atk: number): number {
    if (this.buffMs > 0 && this.buffKind === 'atk') return mulDiv(atk, PM + this.buffVal, PM);
    return atk;
  }

  private critBpOf(prof: Profile, extra = 0): number {
    let cb = prof.crit_bp + extra;
    if (this.buffMs > 0 && this.buffKind === 'crit') cb += this.buffVal;
    return Math.min(BP, cb);
  }

  private hasteAttackCd(ms: number): number {
    if (this.buffMs > 0 && this.buffKind === 'haste') return q50min(mulDiv(ms, PM, PM + this.buffVal));
    return ms;
  }

  /** 플레이어 → 보스 타격. kind: 'atk' | 'skill'(=Q 레거시) | 'Q' | 'W' | 'E' | 'R' */
  attack(kind: string): AttackResult {
    if (this.phase === 'won' || this.phase === 'lost') return { ok: false, damage: 0, crit: false };
    const prof = this.profile ?? this.actorRef.prof;
    if (kind === 'atk') {
      if (this.attackCd > 0) return { ok: false, damage: 0, crit: false, reason: 'COOLDOWN' };
      const res = playerHit(prof, this.def.tier, this.def.dfn, this.rng, 'atk');
      const dmg = this.atkBuff(res.damage);
      this.hp = Math.max(0, this.hp - dmg);
      this.attackCd = this.hasteAttackCd(prof.interval_ms);
      this.emit({ type: 'playerHit', damage: dmg, crit: res.crit, bossHp: this.hp, at: Date.now() });
      this.afterDamage();
      return { ok: true, damage: dmg, crit: res.crit };
    }
    const key = (kind === 'skill' ? 'Q' : kind).toUpperCase() as SG.SkillKey;
    if (!(SG.SKILL_KEYS as string[]).includes(key)) return { ok: false, damage: 0, crit: false, reason: 'BAD_SKILL' };
    const idx = SG.SKILL_KEYS.indexOf(key);
    const sk = this.loadout[key];
    if (this.playerLevel < sk.unlock) {
      return { ok: false, damage: 0, crit: false, locked: true, reason: 'LOCKED_LEVEL' };
    }
    if (this.skillCds[idx] > 0) return { ok: false, damage: 0, crit: false, reason: 'COOLDOWN' };

    const der = SG.deriveSkill(sk, this.supportGems[key] ?? [], this.playerLevel);
    const hits = der.hits > 1 ? der.hits : 1;
    const per = mulDiv(der.mult_pm, 1, hits);
    const stAtk = Math.max(1, mulDiv(prof.atk, C.TIER_ATK_PM[this.def.tier], PM));
    let total = 0;
    let crit = false;
    for (let h = 0; h < hits; h++) {
      let atk = mulDiv(stAtk, per, PM);
      if (prof.single_bp) atk = mulDiv(atk, BP + prof.single_bp, BP);
      atk = this.atkBuff(atk);
      const penBp = Math.min(BP, Math.max(0, prof.pen_bp + der.pen_bp));
      const defn = mulDiv(this.def.dfn, PM - mulDiv(penBp, PM, BP), PM);
      let dmg = Math.max(1, atk - defn);
      dmg = mulDiv(dmg, 920 + this.rng.below(161), 1000);
      if (this.rng.below(BP) < this.critBpOf(prof, der.crit_add_bp)) {
        let cm = prof.crit_mult_bp;
        if (der.crit_mult_pm !== PM) cm = mulDiv(cm, der.crit_mult_pm, PM);
        dmg = mulDiv(dmg, cm, BP);
        crit = true;
      }
      total += dmg;
    }
    // 5단계 — Lv.50 각성 궁극기: 배율 +15%p 에 이어 추가 충격파(피해의 40%)가 한 번 더 터진다.
    let shockwave = 0;
    if (der.awakened && der.shockwave_pm) {
      shockwave = mulDiv(total, der.shockwave_pm, PM);
      total += shockwave;
    }
    this.hp = Math.max(0, this.hp - total);
    this.skillCds[idx] = der.cd_ms;
    this.attackCd = 260;
    // 회복·보호막·버프·흡혈
    if (der.heal_bp) this.playerHp = Math.min(this.playerHpMax, this.playerHp + mulDiv(this.playerHpMax, der.heal_bp, BP));
    if (der.leech_bp) this.playerHp = Math.min(this.playerHpMax, this.playerHp + mulDiv(total, der.leech_bp, BP));
    if (der.shield_bp) this.shield = Math.max(this.shield, mulDiv(this.playerHpMax, der.shield_bp, BP));
    if (der.buff) {
      this.buffKind = der.buff;
      this.buffVal = der.buff_val;
      this.buffMs = der.buff_ms;
    }
    // R 궁극기: 보스 무력화 — 예고 중이면 예고를 0.6초 늦춘다(최대 예고 시간까지).
    if (key === 'R' && this.phase === 'telegraph') {
      const fast = this.pattern.enrage && this.enraged ? 0.78 : 1;
      const cap = Math.round(this.pattern.telegraph_ms * fast);
      const next = Math.min(cap, Math.max(0, this.telegraphLeft) + 600);
      if (next > this.telegraphLeft) {
        this.telegraphLeft = next;
        this.staggered += 1;
      }
    }
    this.emit({
      type: 'playerHit',
      damage: total,
      crit,
      bossHp: this.hp,
      at: Date.now(),
      skill: der.id,
      skillName: sk.name,
      vfx: sk.vfx,
      gems: [...der.gems],
      hits: der.hits,
      ult: key === 'R',
      ...(der.awakened ? { awakened: true, shockwave } : {}),
    });
    this.afterDamage();
    return { ok: true, damage: total, crit };
  }

  private afterDamage(): void {
    if (this.hp <= 0) {
      this.phase = 'won';
      this.emit({ type: 'end', result: 'win', at: Date.now() });
    } else if (!this.enraged && this.hp <= this.hpMax * 0.3) {
      this.enraged = true;
      this.emit({ type: 'enrage', at: Date.now() });
    }
  }

  state() {
    return {
      fightId: this.fightId,
      boss: { id: this.def.id, name: this.def.name, sprite: this.def.sprite, tint: this.def.tint, klass: this.def.klass },
      hp: this.hp,
      hpMax: this.hpMax,
      playerHp: this.playerHp,
      playerHpMax: this.playerHpMax,
      phase: this.phase,
      pattern: this.phase === 'telegraph' || this.phase === 'recover' ? this.pattern.name : '',
      area: this.pattern.area,
      telegraphLeft: Math.max(0, Math.round(this.telegraphLeft)),
      telegraphMs: this.pattern.telegraph_ms,
      dodgeCd: Math.round(this.dodgeCd),
      dodgeLeft: Math.round(this.dodgeLeft),
      attackCd: Math.round(this.attackCd),
      skillCd: Math.round(this.skillCds[0]),
      skillCds: {
        Q: Math.round(this.skillCds[0]),
        W: Math.round(this.skillCds[1]),
        E: Math.round(this.skillCds[2]),
        R: Math.round(this.skillCds[3]),
      },
      unlocked: {
        Q: this.playerLevel >= this.loadout.Q.unlock,
        W: this.playerLevel >= this.loadout.W.unlock,
        E: this.playerLevel >= this.loadout.E.unlock,
        R: this.playerLevel >= this.loadout.R.unlock,
      },
      buff: { kind: this.buffKind, val: this.buffVal, ms: Math.round(this.buffMs) },
      shield: this.shield,
      level: this.playerLevel,
      /** 5단계 — Lv.50 달성 시 R 궁극기가 각성 궁극기로 진화 */
      awakened: this.playerLevel >= SG.AWAKEN_LEVEL,
      awakenedUltimate: this.playerLevel >= SG.AWAKEN_LEVEL ? this.loadout.R.name : null,
      guard: this.guarding,
      guarding: this.guarding,
      hitsTaken: this.hitsTaken,
      dodges: this.dodges,
      enraged: this.enraged,
      staggered: this.staggered,
      dotLeft: this.dotLeft,
      durationMs: Date.now() - this.startedAt,
      end: this.phase === 'won' ? 'win' : this.phase === 'lost' ? 'lose' : null,
      seq: ++this.seq,
    };
  }

  drainEvents(): BossEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** 보상(승리 시 1회). 서버가 계산한 값만 지급한다. */
  reward(): { gold: number; mats: Record<string, number> } {
    const mats: Record<string, number> = { ...this.def.mats };
    if (this.def.runeshard) mats.runeshard = (mats.runeshard ?? 0) + this.def.runeshard;
    return { gold: this.def.gold, mats };
  }
}

/** 플레이어 → 보스 기본 타격. engine.hitCalc(기본)과 같은 식. */
export function playerHit(
  prof: Profile,
  tier: number,
  bossDfn: number,
  rng: Rng,
  kind: 'atk' | 'skill',
): { damage: number; crit: boolean } {
  const stAtk = Math.max(1, mulDiv(prof.atk, C.TIER_ATK_PM[tier], PM));
  const mult = kind === 'skill' ? 2200 : 1000;
  let atk = mulDiv(stAtk, mult, PM);
  if (prof.single_bp) atk = mulDiv(atk, BP + prof.single_bp, BP);
  const penBp = Math.min(BP, Math.max(0, prof.pen_bp));
  const defn = mulDiv(bossDfn, PM - mulDiv(penBp, PM, BP), PM);
  let dmg = Math.max(1, atk - defn);
  dmg = mulDiv(dmg, 920 + rng.below(161), 1000);
  let crit = false;
  if (rng.below(BP) < prof.crit_bp) {
    dmg = mulDiv(dmg, prof.crit_mult_bp, BP);
    crit = true;
  }
  return { damage: dmg, crit };
}
