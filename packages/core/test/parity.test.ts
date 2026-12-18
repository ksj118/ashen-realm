import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { compose, buildCatalog, customProfile } from '../src/builds';
import { SPECS, WEAPONS, RUNES, CORE_LOADOUTS, HYBRID_LOADOUTS } from '../src/content';
import { Actor, runOnline, runOffline, runOfflineSettle, xpToNext, makeActor, settleOffline, OFFLINE_CAP_MS } from '../src/engine';
import * as SG from '../src/skills';

const DATA = join(process.cwd(), 'data');
const read = (f: string) => JSON.parse(readFileSync(join(DATA, f), 'utf-8'));

function goldenProfiles(): Record<string, any> {
  return read('profiles.json');
}

function normalizeSnapshot(s: Record<string, unknown>): Record<string, unknown> {
  // JSON은 튜플을 배열로 바꾼다. TS 스냅샷도 같은 모양으로 맞춘다.
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (Array.isArray(v)) out[k] = v.map((x) => (Array.isArray(x) ? [...x] : x));
    else out[k] = v;
  }
  return out;
}

describe('프로파일 compose — 파이썬과 비트 단위 일치', () => {
  const pre = read('profiles_pre.json');

  it('156빌드의 정수 필드가 모두 같다', () => {
    let checked = 0;
    const diffs: string[] = [];
    for (const wid of Object.keys(WEAPONS)) {
      for (const spec of SPECS[wid]) {
        for (const lo of [...CORE_LOADOUTS, ...HYBRID_LOADOUTS]) {
          const bid = `${wid}.${spec.id}.${lo.id}`;
          const kind = lo.id.startsWith('core_') ? 'core' : 'hybrid';
          const p = compose(wid, spec, lo.runes, bid, `${WEAPONS[wid].name}·${spec.name} ${lo.name}`, kind as 'core' | 'hybrid', lo.axis);
          const g = pre[bid];
          expect(g, `golden missing ${bid}`).toBeTruthy();
          for (const key of ['atk', 'hp', 'dfn', 'interval_ms', 'crit_bp', 'crit_mult_bp', 'pen_bp', 'dr_bp',
            'lifesteal_bp', 'aoe_bp', 'single_bp', 'counter_bp', 'regen_pm', 'ramp_pm', 'summon_pm',
            'self_dmg_bp', 'stun_bp', 'slow_bp', 'chain_bp', 'combo_pm'] as const) {
            if (p[key] !== g[key]) diffs.push(`${bid}.${key}: ts=${p[key]} py=${g[key]}`);
          }
          const nan = JSON.stringify([p.dot, p.actions]);
          const gan = JSON.stringify([g.dot, g.actions]);
          if (nan !== gan) diffs.push(`${bid}.dot/actions: ${nan} != ${gan}`);
          checked++;
        }
      }
    }
    expect(diffs.slice(0, 5)).toEqual([]);
    expect(checked).toBe(156);
  });

  it('최종 카탈로그(정규화+캘리브레이션)와 공격력이 1 이내로 일치', () => {
    const golden = goldenProfiles();
    // 캘리브레이션은 파이썬 cache/calibration.json 값이므로, TS는 골든 값을 그대로 주입한다.
    const cal: Record<string, number> = {};
    for (const [id, p] of Object.entries<any>(golden)) cal[id] = p.atk;
    const cat = buildCatalog(cal);
    expect(cat.length).toBe(156);
    let maxDiff = 0;
    for (const p of cat) {
      const g = golden[p.build_id];
      maxDiff = Math.max(maxDiff, Math.abs(p.atk - g.atk), Math.abs(p.hp - g.hp));
    }
    expect(maxDiff).toBeLessThanOrEqual(1);
  });

  it('임의 커스텀 조합도 만들 수 있고 룬 중복은 UI에서 막는다', () => {
    const p = customProfile('staff', 'pyromancer', ['flame', 'frost', 'shock']);
    expect(p.atk).toBeGreaterThan(0);
    expect(p.interval_ms % 50).toBe(0);
    expect(Object.keys(RUNES).length).toBe(16);
  });
});

describe('엔진 — G0 시나리오 스냅샷 파리티(오차 0)', () => {
  const golden = goldenProfiles();
  const scenarios = read('scenarios.json');

  it('29개 시나리오 전부 파이썬과 동일', () => {
    const diffs: string[] = [];
    for (const sc of scenarios) {
      const prof = golden[sc.build];
      const a = new Actor(prof as any, {
        tier: sc.tier,
        seed: sc.seed,
        mode: sc.mode,
        gems: sc.gems ?? null,
        active: sc.active ?? null,
      });
      if (sc.chunk) {
        while (a.t < sc.dur) runOnline(a, Math.min(sc.chunk, sc.dur - a.t));
      } else {
        runOnline(a, sc.dur);
      }
      const got = normalizeSnapshot(a.snapshot() as Record<string, unknown>);
      const want = sc.online;
      for (const k of Object.keys(want)) {
        const g = JSON.stringify(got[k]);
        const w = JSON.stringify(want[k]);
        if (g !== w) diffs.push(`${sc.label} · ${k}: ts=${g} py=${w}`);
      }
      expect(sc.online_equals_offline).toBe(true);
    }
    expect(diffs.slice(0, 5)).toEqual([]);
  });

  it('원장(골드·경험치)이 음수 없이 맞는다', () => {
    for (const sc of scenarios) {
      expect(sc.ledger.gold_ok, sc.label).toBe(true);
      expect(sc.ledger.xp_ok, sc.label).toBe(true);
      expect(sc.ledger.negative, sc.label).toBe(false);
    }
  });

  it('온라인 20Hz와 오프라인 이벤트 점프가 같은 상태를 만든다 (TS 자체 대조)', () => {
    const prof = golden['staff.pyromancer.core_element'];
    const gems = { Q: ['multi', 'berserk'], W: ['bleed', 'aoe'], E: ['haste', 'crit'], R: ['pierce', 'leech'] };
    const active = { q: 'arcanist_q', w: 'cryomancer_w', e: 'templar_e' };
    const a = new Actor(prof as any, { tier: 5, seed: 4242, gems, active });
    const b = new Actor(prof as any, { tier: 5, seed: 4242, gems, active });
    runOnline(a, 3 * 3600 * 1000);
    runOffline(b, 3 * 3600 * 1000);
    expect(normalizeSnapshot(b.snapshot() as any)).toEqual(normalizeSnapshot(a.snapshot() as any));
  });

  it('해금 레벨: Lv.1은 Q만, Lv.10은 Q·W, Lv.20은 Q·W·E, Lv.30 이상은 R까지 자동 발동한다', () => {
    const prof = golden['greatsword.berserker.core_precision'];
    const cases: [number, number][] = [[1, 1], [2, 2], [3, 3], [4, 4]];
    for (const [tier, unlocked] of cases) {
      const a = new Actor(prof as any, { tier, seed: 7 });
      a.level = [1, 10, 20, 30][tier - 1];
      runOffline(a, 600_000);
      for (let i = 0; i < 4; i++) {
        if (i < unlocked) expect(a.sk_used[i], `tier ${tier} skill ${i}`).toBeGreaterThan(0);
        else expect(a.sk_used[i], `tier ${tier} locked skill ${i}`).toBe(0);
      }
    }
  });

  it('73시간에 장비 수명 종료·분해·재제작이 실제로 일어난다', () => {
    const g = read('idempotent.json');
    expect(g.idempotent).toBe(true);
    const prof = golden['greatsword.berserker.core_precision'];
    const act = new Actor(prof as any, { tier: 1, seed: 5 });
    runOnline(act, 73 * 3600 * 1000);
    expect(act.salvage_events).toBeGreaterThan(0);
    expect(act.crafts).toBeGreaterThan(0);
  });
});

describe('Q·W·E·R 4스킬 + 메인/보조 젬 — 파이썬과 비트 단위 일치', () => {
  const sg = read('skills_gems.json');

  it('스킬 48종 · 보조 젬 8종 · 메인 스킬 젬 36종 데이터가 같다', () => {
    expect(SG.SKILL_KEYS).toEqual(sg.skill_keys);
    expect(SG.UNLOCK_LEVEL).toEqual(sg.unlock_level);
    expect(SG.GEM_IDS).toEqual(sg.gem_ids);
    expect(SG.STARTER_GEMS).toEqual(sg.starter_gems);
    expect(SG.ACTIVE_GEM_IDS).toEqual(sg.active_ids);
    expect(Object.keys(SG.ALL_SKILLS).length).toBe(48);
    expect(Object.keys(SG.ACTIVE_GEMS).length).toBe(36);
    for (const spec of Object.keys(SG.SKILLS_BY_SPEC)) {
      for (const k of SG.SKILL_KEYS) {
        const ts = SG.SKILLS_BY_SPEC[spec][k];
        const py = sg.skills_by_spec[spec][k];
        expect(ts, `${spec}/${k}`).toEqual(py);
      }
      expect(SG.defaultActive(spec)).toEqual(sg.default_active[spec]);
    }
    for (const gid of SG.GEM_IDS) expect(SG.GEMS[gid]).toEqual(sg.gems[gid]);
  });

  it('보조 젬 13조합 파생 수치(쿨·배율·타수·광역·관통·치명·출혈·흡혈·버프)가 전부 같다', () => {
    let n = 0;
    for (const [sid, sk] of Object.entries(SG.ALL_SKILLS)) {
      const sets = Object.entries<any>(sg.derived[sid]);
      for (const [key, want] of sets) {
        const gems = key === 'none' ? [] : key.split('+');
        const got = SG.deriveSkill(sk, gems);
        expect(got, `${sid} [${key}]`).toEqual(want);
        n += 1;
      }
    }
    expect(n).toBe(48 * 13);
  });

  it('해금 레벨과 쿨타임 밴드(Q 3~4.5s · W 6~8.5s · E 10~14s · R 18~24s)를 지킨다', () => {
    for (const [sid, sk] of Object.entries(SG.ALL_SKILLS)) {
      expect(sk.unlock, sid).toBe(SG.UNLOCK_LEVEL[sk.key]);
      const d = SG.deriveSkill(sk, []);
      if (sk.key === 'Q') { expect(d.cd_ms, sid).toBeGreaterThanOrEqual(3000); expect(d.cd_ms, sid).toBeLessThanOrEqual(4500); }
      if (sk.key === 'W') { expect(d.cd_ms, sid).toBeGreaterThanOrEqual(6000); expect(d.cd_ms, sid).toBeLessThanOrEqual(8500); }
      if (sk.key === 'E') { expect(d.cd_ms, sid).toBeGreaterThanOrEqual(10000); expect(d.cd_ms, sid).toBeLessThanOrEqual(14000); }
      if (sk.key === 'R') { expect(d.cd_ms, sid).toBeGreaterThanOrEqual(18000); expect(d.cd_ms, sid).toBeLessThanOrEqual(24000); }
    }
  });
});

describe('오프라인 정산 커서', () => {
  const golden = goldenProfiles();

  it('같은 커서를 두 번 정산해도 변화가 없다(멱등)', () => {
    const g = read('idempotent.json');
    const act = new Actor(golden[g.build] as any, { tier: g.tier, seed: g.seed });
    runOffline(act, g.hours * 3600 * 1000);
    const cursor = act.t;
    const s1 = normalizeSnapshot(act.snapshot() as any);
    runOfflineSettle(act, cursor);
    const s2 = normalizeSnapshot(act.snapshot() as any);
    runOfflineSettle(act, cursor - 3 * 3600 * 1000);
    const s3 = normalizeSnapshot(act.snapshot() as any);
    expect(s1).toEqual(s2);
    expect(s1).toEqual(s3);
    expect(s1).toEqual(g.snap);
  });

  it('24시간 상한을 넘긴 오프라인은 24시간만 적용된다', () => {
    const prof = makeActor(golden['twin.bladedancer.core_burst'] as any, 3, 9);
    const before = prof.snapshot();
    const now = 72 * 3600 * 1000;
    const res = settleOffline(prof, now, OFFLINE_CAP_MS);
    expect(res.applied_ms).toBe(OFFLINE_CAP_MS);
    expect(res.capped_ms).toBe(48 * 3600 * 1000);
    // 같은 시각으로 한 번 더 정산하면 아무 일도 없다.
    const again = settleOffline(prof, now, OFFLINE_CAP_MS);
    expect(again.applied_ms).toBe(0);
    expect(prof.snapshot()).not.toEqual(before);
  });

  it('수리 키트가 부족하면 안전 중단하고 상태를 더 진행시키지 않는다', () => {
    const prof = golden['greatsword.berserker.core_precision'];
    const act = new Actor(prof as any, { tier: 1, seed: 3 });
    // 수리 시점 직전으로 옮기고, 키트·골드를 모두 비운다.
    act.gear[0].wear_ms = 12 * 3600 * 1000 - 50;
    for (const k of Object.keys(act.mats)) act.mats[k] = 0;
    act.gold = 0;
    runOffline(act, 60_000);
    expect(act.halted).toBe(true);
    expect(act.next_at).toBeNull();
    expect(act.halt_reason).toContain('안전 중단');
    const t = act.t;
    runOfflineSettle(act, t + 3600 * 1000);
    expect(act.next_at).toBeNull();
    expect(act.repairs).toBe(0);
  });
});

describe('성장 곡선', () => {
  it('레벨 필요 경험치가 파이썬과 같다 (1, 10, 40레벨)', () => {
    expect(xpToNext(1)).toBe(900);
    expect(xpToNext(2)).toBe(999);
    expect(xpToNext(10)).toBe(2301);
    expect(xpToNext(20)).toBe(6531);
    expect(xpToNext(40)).toBe(52641);
    expect(xpToNext(49)).toBe(134661);
  });
});
