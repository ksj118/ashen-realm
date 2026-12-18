import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { Actor, runOnline, runOffline } from '../src/engine';
import * as SG from '../src/skills';

const DATA = join(process.cwd(), 'data');
const read = (f: string) => JSON.parse(readFileSync(join(DATA, f), 'utf-8'));
const PY_SCRIPT = resolve(__dirname, '../../../sim/ashen/awakening_check.py');

function normalizeSnapshot(s: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(s)) {
    if (Array.isArray(v)) out[k] = v.map((x) => (Array.isArray(x) ? [...x] : x));
    else out[k] = v;
  }
  return out;
}

describe('5단계 — Lv.50 R 궁극기 각성(AWAKENED)', () => {
  const golden = read('profiles.json');
  const py = JSON.parse(
    execFileSync('python3', [PY_SCRIPT], { encoding: 'utf-8', maxBuffer: 32 * 1024 * 1024 }),
  ) as {
    derive49: Record<string, Record<string, unknown>>;
    derive50: Record<string, Record<string, unknown>>;
    runs: Record<string, Record<string, unknown>>;
  };

  it('deriveSkill: R만 Lv.50에서 배율 +150%p · 충격파 40%(shockwave_pm 400)가 붙는다', () => {
    for (const spec of Object.keys(SG.SKILLS_BY_SPEC)) {
      const r = SG.SKILLS_BY_SPEC[spec].R;
      const d49 = SG.deriveSkill(r, [], 49);
      const d50 = SG.deriveSkill(r, [], 50);
      expect(d49.awakened).toBeUndefined();
      expect(d49.shockwave_pm).toBeUndefined();
      expect(d50.awakened).toBe(true);
      expect(d50.shockwave_pm).toBe(SG.AWAKEN_SHOCKWAVE_PM);
      expect(d50.mult_pm).toBe(d49.mult_pm + SG.AWAKEN_MULT_ADD_PM);
      // Q/W/E 는 Lv.50이어도 각성하지 않는다
      for (const k of ['Q', 'W', 'E'] as const) {
        const d = SG.deriveSkill(SG.SKILLS_BY_SPEC[spec][k], [], 50);
        expect(d.awakened).toBeUndefined();
        expect(d.mult_pm).toBe(SG.deriveSkill(SG.SKILLS_BY_SPEC[spec][k], [], 49).mult_pm);
      }
    }
  });

  it('deriveSkill Lv.49/50 결과가 파이썬 derive_skill과 비트 단위로 같다 (12전문화)', () => {
    for (const spec of Object.keys(SG.SKILLS_BY_SPEC)) {
      const r = SG.SKILLS_BY_SPEC[spec].R;
      const ts49 = JSON.parse(JSON.stringify(SG.deriveSkill(r, [], 49)));
      const ts50 = JSON.parse(JSON.stringify(SG.deriveSkill(r, [], 50)));
      expect(ts49, `${spec} lv49`).toEqual(py.derive49[spec]);
      expect(ts50, `${spec} lv50`).toEqual(py.derive50[spec]);
    }
  });

  it('엔진 런(온라인·오프라인, Lv.50·Lv.40)이 파이썬 엔진과 스냅샷까지 같다', () => {
    const prof = golden['greatsword.berserker.core_precision'];
    const mk = (level: number, seed: number, pack: number, gems: Record<string, string[]> | null = null) => {
      const a = new Actor(prof as any, { tier: 5, seed, packSize: pack, gems });
      a.level = level;
      return a;
    };
    for (const [label, offline] of [
      ['lv50_online', false],
      ['lv50_offline', true],
      ['lv40_online', false],
    ] as [string, boolean][]) {
      const level = label.startsWith('lv50') ? 50 : 40;
      const a = mk(level, 777, 3);
      if (offline) runOffline(a, 120_000);
      else runOnline(a, 120_000);
      const got = normalizeSnapshot(a.snapshot() as Record<string, unknown>);
      const want = py.runs[label];
      const diffs: string[] = [];
      for (const key of Object.keys(want)) {
        const g = key === 'rng' ? String(got[key]) : JSON.stringify(got[key]);
        const w = key === 'rng' ? String(want[key]) : JSON.stringify(want[key]);
        if (g !== w) diffs.push(`${label}.${key}: ts=${g} py=${w}`);
      }
      expect(diffs).toEqual([]);
    }
    const g = mk(50, 4242, 3, { Q: ['multi', 'berserk'], W: ['bleed', 'aoe'], E: ['haste', 'crit'], R: ['pierce', 'leech'] });
    runOnline(g, 90_000);
    {
      const got = normalizeSnapshot(g.snapshot() as Record<string, unknown>);
      const want = py.runs.lv50_online_gems;
      const diffs: string[] = [];
      for (const key of Object.keys(want)) {
        const gv = key === 'rng' ? String(got[key]) : JSON.stringify(got[key]);
        const wv = key === 'rng' ? String(want[key]) : JSON.stringify(want[key]);
        if (gv !== wv) diffs.push(`gems.${key}: ts=${gv} py=${wv}`);
      }
      expect(diffs).toEqual([]);
    }
  });

  it('Lv.50 런은 Lv.40보다 R 사용·피해가 커진다 (각성 체감)', () => {
    const p50 = py.runs.lv50_online;
    const p40 = py.runs.lv40_online;
    expect(Number(p50.damage)).toBeGreaterThan(Number(p40.damage));
    expect(Number((p50.sk_used as number[])[3])).toBeGreaterThan(0);
  });

  it('manualCast(R): Lv.50만 awakened·shockwave(적 1마리당 40%)를 반환한다', () => {
    const prof = golden['greatsword.berserker.core_precision'];
    const a = new Actor(prof as any, { tier: 5, seed: 11, packSize: 3 });
    a.level = 50;
    runOnline(a, 1005); // 첫 몹 스폰까지 진행(수동 캐스트는 대상이 있어야 한다)
    const r50 = a.manualCast('R');
    expect(r50.ok).toBe(true);
    expect(r50.awakened).toBe(true);
    expect(r50.shockwave).toBe(Math.floor((r50.damage as number) * 0.4 + 0.5));
    const q = a.manualCast('Q');
    expect(q.awakened).toBeUndefined();

    const b = new Actor(prof as any, { tier: 5, seed: 11, packSize: 3 });
    b.level = 49;
    runOnline(b, 1005);
    const r49 = b.manualCast('R');
    expect(r49.ok).toBe(true);
    expect(r49.awakened).toBeUndefined();
    expect(r49.shockwave).toBeUndefined();
    // 각성 배율(+150%p / 5600→5750) + 충격파 40% → R 피해가 확실히 커진다
    expect(r50.damage as number).toBeGreaterThan(r49.damage as number);
  });
});
