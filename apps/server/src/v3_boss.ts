/**
 * ASHEN REALM v3 — 보스 손컨 전투 (서버 권위)
 *
 * - 보스 패턴은 바닥 텔레그래프(원/부채꼴/직선)로 예고되고, 임팩트 순간의 플레이어 좌표로 명중을 판정한다.
 * - 플레이어는 move / attack / Q·W·E·R / potion 만 보낸다. 피해·브레이크 게이지·보상은 서버가 계산.
 * - 회피(Dodge) 스탯·기능은 없다 — 위치 이동으로 장판을 피한다.
 * - 브레이크(그로기) 게이지가 가득 차면 보스가 무력화되고 그동안 주는 피해가 커진다.
 */
import { randomUUID } from 'node:crypto';
import { Rng } from '../../../packages/core/src/rng';
import {
  BOSS_V3_BY_ID,
  SKILL_KEYS,
  type BossPatternDef,
  type SkillKey,
  type TelegraphShape,
  type V3BossDef,
} from '../../../packages/core/src/v3_content';
import {
  addGemToState,
  basicIntervalMs,
  castDamage,
  questAdd,
  rollBossReward,
  skillOfSlot,
  type DerivedStats,
  type V3State,
} from '../../../packages/core/src/v3_rules';

export const WORLD_W = 1400;
export const WORLD_H = 820;
export const BOSS_POS = { x: 700, y: 250 };

export interface TelegraphView {
  shape: TelegraphShape;
  x: number;
  y: number;
  size: number;
  angle: number;
  /** 부채꼴/직선 방향(라디안) */
  dir: number;
  totalMs: number;
  leftMs: number;
  pattern: string;
}

export interface BossLogEntry {
  t: number;
  kind: 'telegraph' | 'impact' | 'hit' | 'break' | 'breakEnd' | 'skill' | 'potion' | 'enrage' | 'win' | 'lose';
  text: string;
  damage?: number;
  crit?: boolean;
  avoided?: boolean;
  skill?: string;
}

export class V3BossRuntime {
  fightId = randomUUID();
  def: V3BossDef;
  st: V3State;
  stats: DerivedStats;
  hp: number;
  hpMax: number;
  dfn: number;
  breakGauge = 0;
  breakMax: number;
  breakMs: number;
  breakLeft = 0;
  phase: 'telegraph' | 'recover' | 'break' | 'won' | 'lost' = 'telegraph';
  patternIndex = 0;
  pattern: BossPatternDef;
  telegraph: TelegraphView | null = null;
  recoverLeft = 0;
  player = { x: 700, y: 600, r: 24 };
  playerHp: number;
  playerHpMax: number;
  cds: Record<SkillKey, number> = { Q: 0, W: 0, E: 0, R: 0 };
  attackCd = 0;
  hitsTaken = 0;
  avoided = 0;
  breaks = 0;
  enraged = false;
  potionsUsed = 0;
  startedAt: number;
  lastTickAt: number;
  rng: Rng;
  rewarded = false;
  /** v3.2 — 패배 기록·비교 화면 1회 처리 플래그 */
  lostLogged = false;
  rewardPreview: { gold: number; essence: number; shard: number } | null = null;
  log: BossLogEntry[] = [];
  private lastImpactAt = 0;
  private lastImpactResult: 'hit' | 'avoid' | '' = '';
  private lastImpactDamage = 0;

  constructor(st: V3State, stats: DerivedStats, def: V3BossDef, seed = Date.now(), now = Date.now()) {
    this.def = def;
    this.st = st;
    this.stats = stats;
    this.hpMax = def.hp;
    this.hp = def.hp;
    this.dfn = def.dfn;
    this.breakMax = def.breakMax;
    this.breakMs = def.breakMs;
    this.playerHpMax = stats.hpMax;
    this.playerHp = stats.hpMax;
    this.rng = new Rng(seed);
    this.pattern = def.patterns[0];
    this.startedAt = now;
    this.lastTickAt = now;
    this.beginTelegraph(now);
  }

  private push(kind: BossLogEntry['kind'], text: string, extra: Partial<BossLogEntry> = {}): void {
    this.log.push({ t: Date.now() - this.startedAt, kind, text, ...extra });
    if (this.log.length > 30) this.log.splice(0, this.log.length - 30);
  }

  private beginTelegraph(now: number): void {
    const patterns = this.def.patterns;
    const p = patterns[this.patternIndex % patterns.length];
    this.patternIndex += 1;
    this.pattern = p;
    this.phase = 'telegraph';
    this.recoverLeft = 0;
    const fast = this.enraged && p.enrage ? 0.8 : 1;
    const totalMs = Math.round(p.telegraphMs * fast);
    let x = this.player.x;
    let y = this.player.y;
    let dir = 0;
    let angle = 0;
    let size = p.size;
    if (p.shape === 'circle') {
      if (p.target === 'boss') {
        x = BOSS_POS.x;
        y = BOSS_POS.y;
      } else {
        x = this.player.x;
        y = this.player.y;
      }
    } else {
      // cone / line : 보스 위치에서 플레이어 방향으로
      x = BOSS_POS.x;
      y = BOSS_POS.y;
      dir = Math.atan2(this.player.y - BOSS_POS.y, this.player.x - BOSS_POS.x);
      angle = p.angle;
    }
    size = Math.round(size * (this.enraged && p.enrage ? 1.1 : 1));
    this.telegraph = { shape: p.shape, x, y, size, angle, dir, totalMs, leftMs: totalMs, pattern: p.name };
    this.push('telegraph', `${p.name} — ${p.shape === 'circle' ? '원형' : p.shape === 'cone' ? '부채꼴' : '직선'} 장판!`);
  }

  private insideTelegraph(t: TelegraphView): boolean {
    const px = this.player.x;
    const py = this.player.y;
    const pr = this.player.r;
    if (t.shape === 'circle') {
      const dx = px - t.x;
      const dy = py - t.y;
      return Math.hypot(dx, dy) <= t.size + pr;
    }
    const dx = px - t.x;
    const dy = py - t.y;
    const dist = Math.hypot(dx, dy);
    if (t.shape === 'cone') {
      if (dist > t.size + pr) return false;
      const ang = Math.atan2(dy, dx);
      let diff = Math.abs(ang - t.dir);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      const half = ((t.angle * Math.PI) / 180) / 2;
      // 가까우면(보스 몸통) 무조건 부채꼴 안
      const halfEff = dist <= pr ? Math.PI : half + Math.asin(Math.min(1, pr / Math.max(1, dist)));
      return diff <= halfEff;
    }
    // line: 보스에서 dir 방향으로 length=size, 폭=angle(px)
    const along = dx * Math.cos(t.dir) + dy * Math.sin(t.dir);
    if (along < -pr || along > t.size + pr) return false;
    const perp = Math.abs(-dx * Math.sin(t.dir) + dy * Math.cos(t.dir));
    return perp <= t.angle / 2 + pr;
  }

  private resolveImpact(now: number): void {
    const t = this.telegraph;
    if (!t) return;
    const hit = this.insideTelegraph(t);
    this.lastImpactAt = now;
    if (hit) {
      const p = this.pattern;
      let dmg = Math.round((this.playerHpMax * p.dmgPct) / 10000);
      if (this.enraged && p.enrage) dmg = Math.round(dmg * 1.25);
      dmg = Math.max(1, dmg - Math.round(this.stats.dfn * 1.5));
      this.playerHp = Math.max(0, this.playerHp - dmg);
      this.hitsTaken += 1;
      this.lastImpactResult = 'hit';
      this.lastImpactDamage = dmg;
      this.push('impact', `${p.name} 명중! -${dmg}`, { damage: dmg });
      if (this.playerHp <= 0) {
        this.setLost();
        return;
      }
    } else {
      this.avoided += 1;
      this.lastImpactResult = 'avoid';
      this.lastImpactDamage = 0;
      this.push('impact', `${this.pattern.name} 회피!`, { avoided: true });
    }
    this.telegraph = null;
    this.phase = 'recover';
    this.recoverLeft = Math.round(this.pattern.recoverMs * (this.enraged && this.pattern.enrage ? 0.8 : 1));
  }

  private setWon(): void {
    this.phase = 'won';
    this.telegraph = null;
    this.push('win', `${this.def.name} 격파!`);
  }

  private setLost(): void {
    this.phase = 'lost';
    this.telegraph = null;
    this.push('lose', '쓰러졌다… 물약과 장비를 정비해 다시 도전하라.');
  }

  private checkEnrage(): void {
    if (!this.enraged && this.hp <= this.hpMax * 0.3 && this.hp > 0) {
      this.enraged = true;
      this.push('enrage', '보스가 폭주한다! 패턴이 빨라진다.');
    }
  }

  /** 서버 시계 기준 진행 */
  tick(now = Date.now()): void {
    let left = now - this.lastTickAt;
    this.lastTickAt = now;
    if (left <= 0) return;
    left = Math.min(1000, left);
    // 실시간 타이머(스킬 쿨·공격 쿨)는 실제 경과로 줄인다
    for (const k of SKILL_KEYS) this.cds[k] = Math.max(0, this.cds[k] - left);
    this.attackCd = Math.max(0, this.attackCd - left);
    if (this.phase === 'won' || this.phase === 'lost') return;

    let dt = left;
    while (dt > 0 && (this.phase as string) !== 'won' && (this.phase as string) !== 'lost') {
      const step = Math.min(dt, 100);
      dt -= step;
      if (this.breakLeft > 0) {
        this.breakLeft = Math.max(0, this.breakLeft - step);
        if (this.breakLeft === 0) {
          this.breakGauge = 0;
          this.push('breakEnd', '보스가 정신을 차린다.');
          this.beginTelegraph(now);
        }
        continue;
      }
      // 브레이크 게이지 서서히 감소
      this.breakGauge = Math.max(0, this.breakGauge - step * 0.0015);
      if (this.phase === 'telegraph' && this.telegraph) {
        this.telegraph.leftMs = Math.max(0, this.telegraph.leftMs - step);
        if (this.telegraph.leftMs <= 0) this.resolveImpact(now);
      } else if (this.phase === 'recover') {
        this.recoverLeft = Math.max(0, this.recoverLeft - step);
        if (this.recoverLeft <= 0) this.beginTelegraph(now);
      }
    }
  }

  move(x: number, y: number): void {
    if (this.phase === 'won' || this.phase === 'lost') return;
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
    this.player.x = Math.max(40, Math.min(WORLD_W - 40, Math.round(nx)));
    this.player.y = Math.max(90, Math.min(WORLD_H - 40, Math.round(ny)));
  }

  potion(): { ok: boolean; error?: string; hp?: number } {
    if (this.phase === 'won' || this.phase === 'lost') return { ok: false, error: 'ENDED' };
    if ((this.st.inv.potion_hp ?? 0) < 1) return { ok: false, error: 'NO_POTION' };
    this.st.inv.potion_hp -= 1;
    this.potionsUsed += 1;
    const heal = Math.round(this.playerHpMax * 0.4);
    const before = this.playerHp;
    this.playerHp = Math.min(this.playerHpMax, this.playerHp + heal);
    this.push('potion', `회복 물약 사용 (+${this.playerHp - before})`);
    return { ok: true, hp: this.playerHp };
  }

  private addBreak(gain: number, now: number): void {
    if (this.breakLeft > 0 || this.phase === 'won' || this.phase === 'lost') return;
    this.breakGauge = Math.min(this.breakMax, this.breakGauge + gain);
    if (this.breakGauge >= this.breakMax && this.phase !== 'break') {
      this.breakGauge = this.breakMax;
      this.phase = 'break';
      this.breakLeft = this.breakMs;
      this.telegraph = null;
      this.breaks += 1;
      this.push('break', 'BRREAK! 보스가 무력화됐다 — 지금 폭딜하라!');
      void now;
    }
  }

  /** 기본 공격 */
  attack(now = Date.now()): { ok: boolean; error?: string; damage?: number; crit?: boolean } {
    if (this.phase === 'won' || this.phase === 'lost') return { ok: false, error: 'ENDED' };
    if (this.attackCd > 0) return { ok: false, error: 'COOLDOWN' };
    const atk = this.stats.atk;
    let dmg = Math.max(1, Math.round((atk * 5000) / 10000) - this.dfn);
    dmg = Math.round(dmg * (0.92 + this.rng.below(161) / 1000));
    let crit = false;
    if (this.rng.below(10000) < this.stats.critBp) {
      dmg = Math.round((dmg * this.stats.critMultBp) / 10000);
      crit = true;
    }
    if (this.stats.bossPm) dmg = Math.round((dmg * (10000 + this.stats.bossPm)) / 10000);
    if (this.breakLeft > 0) dmg = Math.round((dmg * (10000 + this.def.breakTakenPm)) / 10000);
    this.hp = Math.max(0, this.hp - dmg);
    if (this.stats.leechBp > 0) this.playerHp = Math.min(this.playerHpMax, this.playerHp + Math.round((dmg * this.stats.leechBp) / 10000));
    this.attackCd = basicIntervalMs(this.stats);
    this.addBreak(4, now);
    this.push('hit', `기본 공격 -${dmg}${crit ? ' 치명!' : ''}`, { damage: dmg, crit });
    this.afterDamage();
    return { ok: true, damage: dmg, crit };
  }

  /** Q·W·E·R 스킬 */
  useSkill(key: SkillKey, now = Date.now()): { ok: boolean; error?: string; damage?: number; crit?: boolean; breakGain?: number; healed?: number } {
    if (this.phase === 'won' || this.phase === 'lost') return { ok: false, error: 'ENDED' };
    const skill = skillOfSlot(this.st, key);
    if (!skill) return { ok: false, error: 'NO_SKILL' };
    if (this.cds[key] > 0) return { ok: false, error: 'COOLDOWN' };
    const breakActive = this.breakLeft > 0;
    const out = castDamage(skill, this.stats, this.dfn, this.rng, {
      breakActive,
      targetHpPct: (this.hp / this.hpMax) * 100,
      isBoss: true,
    });
    this.hp = Math.max(0, this.hp - out.damage);
    this.cds[key] = skill.cdMs;
    this.attackCd = Math.max(this.attackCd, 200);
    if (out.selfDamage > 0) this.playerHp = Math.max(1, this.playerHp - out.selfDamage);
    if (out.healed > 0) this.playerHp = Math.min(this.playerHpMax, this.playerHp + out.healed);
    const totalLeech = skill.leechBp + (this.stats.leechBp ?? 0);
    if (totalLeech > 0) this.playerHp = Math.min(this.playerHpMax, this.playerHp + Math.round((out.damage * totalLeech) / 10000));
    this.addBreak(out.breakGain, now);
    questAdd(this.st, 'skillUse', 1);
    this.push('skill', `${skill.name} -${out.damage}${out.crit ? ' 치명!' : ''}${breakActive ? ' (브레이크!)' : ''}`, {
      damage: out.damage,
      crit: out.crit,
      skill: skill.id,
    });
    this.afterDamage();
    return { ok: true, damage: out.damage, crit: out.crit, breakGain: out.breakGain, healed: out.healed };
  }

  private afterDamage(): void {
    if (this.hp <= 0 && this.phase !== 'won') {
      this.setWon();
      return;
    }
    this.checkEnrage();
  }

  /** 승리 보상(1회). 서버가 st·characters gold 를 갱신한다. */
  grantReward(now = Date.now()): { gold: number; essence: number; shard: number; gems: string[] } | null {
    if (this.phase !== 'won' || this.rewarded) return null;
    this.rewarded = true;
    const r = rollBossReward(this.def, this.rng);
    // 보스전은 전부 손컨(이동·스킬·브레이크)이므로 반격 보상 골드 +35%
    const gold = Math.round(r.gold * 1.35);
    this.st.inv.essence = (this.st.inv.essence ?? 0) + r.essence;
    this.st.inv.shard = (this.st.inv.shard ?? 0) + r.shard;
    for (const g of r.gems) addGemToState(this.st, g, 1);
    void now;
    return { ...r, gold };
  }

  state(now = Date.now()) {
    this.tick(now);
    const t = this.telegraph;
    return {
      fightId: this.fightId,
      boss: {
        id: this.def.id,
        name: this.def.name,
        subtitle: this.def.subtitle,
        sprite: this.def.sprite,
        unlockLevel: this.def.unlockLevel,
        title: this.def.title,
        gimmick: this.def.gimmick,
      },
      hp: this.hp,
      hpMax: this.hpMax,
      dfn: this.dfn,
      enraged: this.enraged,
      breakGauge: Math.round(this.breakGauge),
      breakMax: this.breakMax,
      breakLeft: this.breakLeft,
      breakMs: this.breakMs,
      phase: this.phase,
      pattern: this.pattern.name,
      telegraph: t
        ? { shape: t.shape, x: t.x, y: t.y, size: t.size, angle: t.angle, dir: t.dir, totalMs: t.totalMs, leftMs: Math.round(t.leftMs), pattern: t.pattern }
        : null,
      recoverLeft: Math.round(this.recoverLeft),
      player: { x: this.player.x, y: this.player.y, hp: this.playerHp, hpMax: this.playerHpMax },
      potions: this.st.inv.potion_hp ?? 0,
      cds: { Q: Math.round(this.cds.Q), W: Math.round(this.cds.W), E: Math.round(this.cds.E), R: Math.round(this.cds.R) },
      attackCd: Math.round(this.attackCd),
      hitsTaken: this.hitsTaken,
      avoided: this.avoided,
      breaks: this.breaks,
      potionsUsed: this.potionsUsed,
      durationMs: now - this.startedAt,
      remainingPct: Math.round((this.hp / Math.max(1, this.hpMax)) * 1000) / 10,
      damagePct: Math.round((1 - this.hp / Math.max(1, this.hpMax)) * 1000) / 10,
      end: this.phase === 'won' ? 'win' : this.phase === 'lost' ? 'lose' : null,
      log: this.log.slice(-10),
      world: { w: WORLD_W, h: WORLD_H, bossX: BOSS_POS.x, bossY: BOSS_POS.y },
    };
  }
}

export function bossRuntimeFor(id: string): V3BossDef | undefined {
  return BOSS_V3_BY_ID[id];
}
