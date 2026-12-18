/**
 * 서버 런타임 — 캐릭터별 코어 Actor 와 진행 중인 보스 전투를 메모리에 두고,
 * DB 체크포인트(30초)·경제 트랜잭션 시점에 원자적으로 저장한다.
 * (MASTER_PLAN 6-2: 일반 공격은 DB 쓰기 금지, 보스·거래·제작은 즉시 트랜잭션)
 */
import type { Actor } from '../../../packages/core/src/engine';
import { runOnline } from '../../../packages/core/src/engine';
import { BossRuntime } from './boss';
import { hydrateActor, profileFor, saveActor, type CharRow } from './domain';
import type { Db } from './db';
import type { CombatEvent } from '../../../packages/core/src/engine';

export interface HuntSummary {
  ms: number;
  kills: number;
  killsDelta: number;
  deaths: number;
  goldGained: number;
  xpGained: number;
  level: number;
  gold: number;
  hp: number;
  hpMax: number;
  mats: Record<string, number>;
  halted: boolean;
  haltReason: string;
  tier: number;
  events: CombatEvent[];
}

interface Live {
  actor: Actor;
  lastAt: number;
  lastSave: number;
  boss?: BossRuntime;
}

export class Runtime {
  private live = new Map<string, Live>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private db: Db) {}

  private async char(characterId: string): Promise<CharRow> {
    const ch = await this.db.get<CharRow>('SELECT * FROM characters WHERE id = ?', characterId);
    if (!ch) throw new Error('character not found');
    return ch;
  }

  peek(characterId: string): Live | undefined {
    return this.live.get(characterId);
  }

  async get(characterId: string): Promise<Live> {
    let l = this.live.get(characterId);
    if (!l) {
      const ch = await this.char(characterId);
      l = { actor: await hydrateActor(this.db, ch), lastAt: Date.now(), lastSave: Date.now() };
      this.live.set(characterId, l);
    }
    return l;
  }

  async actor(characterId: string): Promise<Actor> {
    return (await this.get(characterId)).actor;
  }

  invalidate(characterId: string): void {
    this.live.delete(characterId);
  }

  /** 프로파일 변경(무기·전문화·룬·지역) — 런타임 Actor 를 다시 만든다. */
  async rebuild(characterId: string): Promise<Actor> {
    const prev = this.live.get(characterId);
    if (prev) await this.save(characterId);
    this.live.delete(characterId);
    return this.actor(characterId);
  }

  async save(characterId: string): Promise<void> {
    const l = this.live.get(characterId);
    if (!l) return;
    await saveActor(this.db, characterId, l.actor);
    l.lastSave = Date.now();
  }

  /** 클라이언트가 요청한 경과 ms 를 서버 벽시계로 상한해 진행시킨다(과거·미래 위조 방지). */
  async huntTick(characterId: string, requestedMs: number): Promise<HuntSummary> {
    const l = await this.get(characterId);
    const now = Date.now();
    const wall = now - l.lastAt;
    const use = Math.max(0, Math.min(requestedMs, wall + 400, 5000));
    l.lastAt = now;
    const a = l.actor;
    const before = { kills: a.kills, gold: a.gold, xp: a.xp, deaths: a.deaths };
    const events: CombatEvent[] = [];
    const prevHooks = a.hooks;
    a.hooks = { onEvent: (e) => events.push(e) };
    if (!a.halted && use > 0) runOnline(a, use);
    a.hooks = prevHooks;
    if (now - l.lastSave > 30_000) await this.save(characterId);
    return {
      ms: use,
      kills: a.kills,
      killsDelta: a.kills - before.kills,
      deaths: a.deaths,
      goldGained: a.gold - before.gold,
      xpGained: a.xp - before.xp,
      level: a.level,
      gold: Math.round(a.gold),
      hp: Math.round(a.hp),
      hpMax: a.hp_max,
      mats: { ...a.mats },
      halted: a.halted,
      haltReason: a.halt_reason,
      tier: a.tier,
      events: events.filter(
        (e) => e.type === 'kill' || e.type === 'hit' || e.type === 'playerHit' || e.type === 'levelUp' || e.type === 'halt' || e.type === 'death' || e.type === 'repair' || e.type === 'salvage' || e.type === 'potion' || e.type === 'spawn',
      ),
    };
  }

  async startBoss(characterId: string, bossId: string): Promise<BossRuntime> {
    const l = await this.get(characterId);
    if (l.boss && l.boss.phase !== 'won' && l.boss.phase !== 'lost') throw new Error('boss already running');
    const rt = new BossRuntime(l.actor, bossId);
    rt.setProfile(l.actor.prof);
    l.boss = rt;
    this.ensureTimer();
    return rt;
  }

  boss(characterId: string): BossRuntime | undefined {
    return this.live.get(characterId)?.boss;
  }

  endBoss(characterId: string): void {
    const l = this.live.get(characterId);
    if (l) l.boss = undefined;
  }

  private ensureTimer(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      let active = 0;
      for (const l of this.live.values()) {
        if (!l.boss) continue;
        active += 1;
        if (l.boss.phase === 'won' || l.boss.phase === 'lost') continue;
        l.boss.tick();
      }
      if (active === 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }, 50);
    this.timer.unref?.();
  }

  /** 프로파일 재계산(룬/무기 변경 후) */
  async reprofile(characterId: string): Promise<void> {
    const ch = await this.char(characterId);
    const l = await this.get(characterId);
    l.actor.prof = profileFor(ch);
  }
}
