import { describe, it, expect } from 'vitest';
import * as E from '../src/enhance';
import * as A from '../src/arcade';

describe('검 강화 표 — 확률 합 10000 · 구간 경계', () => {
  it('모든 행의 확률 합이 정확히 10000bp 다', () => {
    for (const row of E.ENHANCE_ROWS) {
      const sum = row.successBp + row.keepBp + row.dropBp + row.destroyBp;
      expect(sum, `+${row.level} 합계`).toBe(10000);
    }
  });

  it('+0~+4 는 성공 확정(안전 구간)이고 파괴가 없다', () => {
    for (let lv = 0; lv <= 4; lv++) {
      const row = E.enhanceRow(lv);
      expect(row).toBeTruthy();
      expect(row!.successBp).toBe(10000);
      expect(row!.destroyBp).toBe(0);
    }
  });

  it('+6~+9 는 하락만 있고 파괴는 없다', () => {
    for (let lv = 5; lv <= 8; lv++) {
      const row = E.enhanceRow(lv)!;
      expect(row.destroyBp).toBe(0);
      expect(row.dropBp).toBeGreaterThan(0);
      expect(row.successBp).toBeGreaterThan(0);
    }
  });

  it('+10 이상은 파괴 확률이 있고 단계가 오를수록 커진다', () => {
    let prev = 0;
    for (let lv = 9; lv <= 14; lv++) {
      const row = E.enhanceRow(lv)!;
      expect(row.destroyBp).toBeGreaterThan(prev);
      prev = row.destroyBp;
    }
    expect(E.enhanceRow(15)).toBeNull();
  });

  it('rollEnhance 가 모든 난수 구간에서 표와 일치한다', () => {
    for (let lv = 0; lv <= 14; lv++) {
      const row = E.enhanceRow(lv)!;
      const count: Record<string, number> = { success: 0, keep: 0, drop: 0, destroy: 0 };
      for (let r = 0; r < 10000; r += 1) count[E.rollEnhance(row, r)] += 1;
      expect(count.success).toBe(row.successBp);
      expect(count.keep).toBe(row.keepBp);
      expect(count.drop).toBe(row.dropBp);
      expect(count.destroy).toBe(row.destroyBp);
    }
  });

  it('강화 배수·아우라 단계·칭호가 단계에 맞게 오른다', () => {
    expect(E.enhanceAtkPm(0)).toBe(10000);
    expect(E.enhanceAtkPm(5)).toBe(11500);
    expect(E.enhanceAtkPm(10)).toBe(14000);
    expect(E.enhanceAtkPm(15)).toBe(17000);
    expect(E.auraTier(4).tier).toBe(0);
    expect(E.auraTier(5).tier).toBe(1);
    expect(E.auraTier(9).tier).toBe(1);
    expect(E.auraTier(10).tier).toBe(2);
    expect(E.auraTier(14).tier).toBe(2);
    expect(E.auraTier(15).tier).toBe(3);
    expect(E.enhanceTitle(9, '대검')).toBeNull();
    expect(E.enhanceTitle(10, '대검')).toBe('불꽃의 대검');
    expect(E.enhanceTitle(15, '대검')).toBe('심연의 대검');
  });

  it('파괴 환급은 단계가 높을수록 커지고, 슬롯 강화는 단조 증가한다', () => {
    expect(E.destroyRefund(10).shard).toBeGreaterThan(E.destroyRefund(5).shard);
    expect(E.destroyRefund(14).fabranium).toBe(4);
    let prevAtk = 10000;
    for (let lv = 1; lv <= E.SLOT_MAX; lv++) {
      const b = E.slotBonusPm('weapon', lv);
      expect(b.atkPm).toBeGreaterThanOrEqual(prevAtk);
      prevAtk = b.atkPm;
    }
    expect(E.slotRule('weapon', E.SLOT_MAX)).toBeNull();
    const rule = E.slotRule('armor', 0)!;
    expect(rule.gold).toBeGreaterThan(0);
    expect(rule.fabranium).toBe(0);
  });
});

describe('아케이드 손컨 — 채광 점수·낚시 시뮬레이션', () => {
  it('같은 seed 는 같은 계획을 만든다(서버·클라이언트 일치)', () => {
    const a = A.miningPlan(12345, 20, 1);
    const b = A.miningPlan(12345, 20, 1);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const f1 = A.fishingPlan(987, 20);
    const f2 = A.fishingPlan(987, 20);
    expect(JSON.stringify(f1)).toBe(JSON.stringify(f2));
  });

  it('완벽 입력은 이론 최대 점수(ratioBp 10000)를 넘지 않는다', () => {
    const plan = A.miningPlan(777, 30, 0);
    const hits = plan.targets.filter((t) => !t.fake).map((t) => ({ i: t.i, t: t.t }));
    const r = A.scoreMining(plan, hits);
    expect(r.ratioBp).toBe(10000);
    expect(r.score).toBe(A.mineScoreCap(plan.targets.filter((t) => !t.fake).length));
    expect(r.perfect).toBe(plan.targets.filter((t) => !t.fake).length);
  });

  it('가짜 약점을 때리면 감점되고, 중복 제출은 점수를 늘리지 않는다', () => {
    const plan = A.miningPlan(4242, 30, 0);
    const real = plan.targets.filter((t) => !t.fake);
    const fakes = plan.targets.filter((t) => t.fake);
    expect(fakes.length).toBeGreaterThan(0);
    const clean = A.scoreMining(plan, real.map((t) => ({ i: t.i, t: t.t })));
    const withFake = A.scoreMining(plan, [...real.map((t) => ({ i: t.i, t: t.t })), { i: fakes[0].i, t: fakes[0].t }]);
    expect(withFake.score).toBeLessThan(clean.score);
    expect(withFake.fakeHits).toBe(1);
    const dup = A.scoreMining(plan, real.flatMap((t) => [{ i: t.i, t: t.t }, { i: t.i, t: t.t }]));
    expect(dup.score).toBe(clean.score);
  });

  it('집중 채광 보상은 자동 대비 2~3배로 제한된다', () => {
    const plan = A.miningPlan(99, 1, 0);
    const real = plan.targets.filter((t) => !t.fake);
    const perfect = A.scoreMining(plan, real.map((t) => ({ i: t.i, t: t.t })));
    const sloppy = A.scoreMining(plan, real.map((t) => ({ i: t.i, t: t.t + (A.MINE.perfectMs + A.MINE.goodMs) / 2 })));
    const rp = A.mineReward(22, perfect);
    const rs = A.mineReward(22, sloppy);
    expect(rp.multBp).toBeGreaterThanOrEqual(2000);
    expect(rp.multBp).toBeLessThanOrEqual(3000);
    expect(rs.multBp).toBeGreaterThanOrEqual(2000);
    expect(rs.multBp).toBeLessThanOrEqual(3000);
    expect(rp.mainQty).toBeGreaterThan(rs.mainQty);
    expect(rp.fabranium).toBe(1);
    expect(rs.fabranium).toBe(0);
  });

  it('탐욕 정책 입력은 모든 난이도에서 제압률 100%에 도달해 포획하고, 시간 안에 끝난다', () => {
    for (const lv of [1, 5, 12, 20, 40]) {
      for (const seed of [1, 42, 999, 123456, 7, 77, 31415]) {
        const plan = A.fishingPlan(seed, lv);
        const inputs = A.autoFishInputs(plan);
        const sim = A.simulateFishing(plan, inputs);
        expect(sim.caught, `lv${lv} seed ${seed} ${plan.fishId} ratio ${sim.ratioBp}`).toBe(true);
        expect(sim.ratioBp).toBe(10000);
        expect(sim.ratioBp).toBeLessThanOrEqual(10000);
        expect(sim.breaks).toBe(0);
        expect(sim.reachedMs).toBeGreaterThan(0);
        expect(sim.reachedMs).toBeLessThanOrEqual(plan.durationMs);
      }
    }
  });

  it('입력이 없거나 제압률이 100%에 못 미치면 실패한다 (시간이 끝나도 포획 없음)', () => {
    const plan = A.fishingPlan(4242, 20);
    const sim = A.simulateFishing(plan, []);
    expect(sim.caught).toBe(false);
    expect(sim.ratioBp).toBeLessThan(A.FISHING.passBp);
    expect(sim.reachedMs).toBe(0);
    // 아무렇게나 누르고 있으면 장력이 끊기고 100%에 닿지 못한다
    const sloppy = A.simulateFishing(plan, [{ t: 0, hold: false }, { t: 100, hold: true }]);
    expect(sloppy.caught).toBe(false);
    expect(sloppy.ratioBp).toBeLessThan(10000);
    // 중간까지만 돌리면(capMs) 아직 포획 전 상태를 볼 수 있다
    const partial = A.simulateFishing(plan, A.autoFishInputs(plan), 2000);
    expect(partial.caught).toBe(false);
    expect(partial.ratioBp).toBeGreaterThan(0);
    expect(partial.ratioBp).toBeLessThan(10000);
  });

  it('어종별 난이도 5단계: 쉬움→전설로 안전 띠가 좁아지고 물고기가 빨라지며 보상이 커진다', () => {
    const order: A.FishDifficulty[] = ['EASY', 'NORMAL', 'HARD', 'EXTREME', 'LEGEND'];
    for (let i = 0; i < order.length; i++) {
      const m = A.FISH_DIFFICULTY[order[i]];
      expect(m.label).toBeTruthy();
      expect(A.FISH.some((f) => f.difficulty === order[i])).toBe(true);
      if (i > 0) {
        const prev = A.FISH_DIFFICULTY[order[i - 1]];
        expect(m.widthMul).toBeLessThan(prev.widthMul);
        expect(m.speedMul).toBeGreaterThan(prev.speedMul);
        expect(m.rewardBp).toBeGreaterThan(prev.rewardBp);
      }
    }
    // 쉬움 계열에는 붕어·은어가, 극악/전설에는 대어가 있다
    expect(A.FISH_BY_ID.crucian_carp.difficulty).toBe('EASY');
    expect(A.FISH_BY_ID.sweetfish.difficulty).toBe('EASY');
    expect(A.FISH_BY_ID.dragonscale_carp.difficulty).toBe('LEGEND');
    expect(A.FISH_BY_ID.legend_abyss.difficulty).toBe('LEGEND');
    // 레벨이 높으면 쉬움부터 전설까지 여러 난이도가 실제로 뽑힌다
    const seen = new Set<string>();
    for (let seed = 1; seed <= 120; seed++) seen.add(A.FISH_BY_ID[A.fishingPlan(seed, 20).fishId].difficulty);
    expect(seen.size).toBe(5);
  });

  it('같은 숙련도라도 난이도가 높은 어종이 보상이 크다', () => {
    const easy = A.FISH_BY_ID.crucian_carp;
    const legend = A.FISH_BY_ID.legend_abyss;
    const sim = { inZoneMs: 9000, totalMs: 10000, breaks: 0, ratioBp: 10000, caught: true, finalTension: 0.5, reachedMs: 10000, perfBp: 9000 };
    const re = A.fishReward(easy, sim, Math.round(easy.maxCm * 0.9));
    const rl = A.fishReward(legend, sim, Math.round(legend.maxCm * 0.9));
    expect(rl.fishQty).toBeGreaterThan(re.fishQty);
    expect(rl.xp).toBeGreaterThan(re.xp);
    expect(rl.rewardBp).toBeGreaterThan(re.rewardBp);
    expect(rl.fabranium).toBeGreaterThanOrEqual(re.fabranium);
  });

  it('물고기 크기는 어종 최소~최대 범위 안에 있고 제압률이 높을수록 크다', () => {
    const fish = A.FISH[3];
    const big = A.fishSize(fish, 10000, 7, 40);
    const small = A.fishSize(fish, 4000, 7, 40);
    expect(big).toBeLessThanOrEqual(fish.maxCm);
    expect(big).toBeGreaterThanOrEqual(fish.minCm);
    expect(big).toBeGreaterThan(small);
  });

  it('승급 단계는 5단계까지, 효율은 단계마다 +8%', () => {
    expect(A.promotionMilestone(0)).toBe(10);
    expect(A.promotionMilestone(4)).toBe(50);
    expect(A.promotionMilestone(5)).toBeNull();
    expect(A.promotionEfficiencyBp(0)).toBe(10000);
    expect(A.promotionEfficiencyBp(3)).toBe(12400);
  });
});
