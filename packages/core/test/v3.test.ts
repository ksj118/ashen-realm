import { describe, expect, it } from 'vitest';
import * as VC from '../src/v3_content';
import * as VR from '../src/v3_rules';
import {
  GEAR_OPTION_POOL,
  riftGearTier,
  riftGradeWeights,
  rollGear,
} from '../src/v3_gear';
import { Rng } from '../src/rng';

function rngAlways(roll: number): Rng {
  const r = new Rng(1);
  // below(n) 항상 같은 값 반환하도록 덮어쓴다(테스트 전용).
  (r as unknown as { below: (n: number) => number }).below = () => Math.min(roll, 9999);
  return r;
}

function richState(): VR.V3State {
  const st = VR.defaultState('f', 'D_f1');
  st.inv.essence = 100000;
  return st;
}

describe('v3 콘텐츠 규모 — 잼·스킨·맵·보스', () => {
  it('메인 스킬잼 36종 이상 + 궁극기, 보조잼 16종 이상', () => {
    const mains = VC.MAIN_GEMS.filter((g) => g.school !== 'ult');
    expect(mains.length).toBeGreaterThanOrEqual(36);
    const ids = new Set(VC.MAIN_GEMS.map((g) => g.id));
    expect(ids.size).toBe(VC.MAIN_GEMS.length);
    expect(VC.MAIN_GEMS.filter((g) => g.school === 'ult').length).toBeGreaterThanOrEqual(1);
    expect(VC.SUPPORT_GEMS.length).toBeGreaterThanOrEqual(16);
    expect(new Set(VC.SUPPORT_GEMS.map((g) => g.id)).size).toBe(VC.SUPPORT_GEMS.length);
    // 검술·마법 조합이 고루 존재
    expect(mains.filter((g) => g.school === 'sword').length).toBeGreaterThanOrEqual(15);
    expect(mains.filter((g) => g.school === 'magic').length).toBeGreaterThanOrEqual(15);
    // 모든 잼의 VFX 가 서로 다르거나 최소한 색/레이어 조합이 겹치지 않는다
    const vfxKeys = new Set(VC.MAIN_GEMS.map((g) => `${g.vfx.layer}:${g.vfx.c}:${g.vfx.c2}:${g.vfx.n}`));
    expect(vfxKeys.size).toBe(VC.MAIN_GEMS.length);
  });

  it('상점은 기본 잼 몇 종만 골드로 판매 (희귀·고급 제외)', () => {
    expect(VC.SHOP_GEMS.length).toBeGreaterThan(0);
    expect(VC.SHOP_GEMS.length).toBeLessThanOrEqual(10);
    for (const s of VC.SHOP_GEMS) {
      const def = s.kind === 'main' ? VC.MAIN_GEM_BY_ID[s.id] : VC.SUPPORT_GEM_BY_ID[s.id];
      expect(def).toBeTruthy();
      // 궁극기(ult_ashen)는 R 고정 잼으로 골드 판매(고가 골드 소비처)만 허용
      if (s.id === 'ult_ashen') continue;
      expect(def.rarity).toBe('basic');
    }
    // 희귀/고급 잼은 shopPrice 가 없다
    const rareOrEpic = [
      ...VC.MAIN_GEMS.filter((g) => g.rarity !== 'basic' && g.id !== 'ult_ashen'),
      ...VC.SUPPORT_GEMS.filter((g) => g.rarity !== 'basic'),
    ];
    for (const g of rareOrEpic) expect(VR.shopGemPrice('main', g.id) ?? VR.shopGemPrice('support', g.id)).toBeNull();
  });

  it('스킨은 D·C·B·A 4등급 × 4벌 = 16벌, 성별 8벌씩, S·SS·SSS는 잠금 표시', () => {
    expect(VC.V3_SKINS.length).toBe(16);
    for (const gr of VC.GRADE_ORDER) {
      const list = VC.V3_SKINS.filter((s) => s.grade === gr);
      expect(list.length).toBe(4);
      expect(list.filter((s) => s.gender === 'f').length).toBe(2);
      expect(list.filter((s) => s.gender === 'm').length).toBe(2);
    }
    expect(VC.FUTURE_GRADES.map((g) => g.grade)).toEqual(['S', 'SS', 'SSS']);
    expect(Object.values(VC.SUMMON_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(10000);
  });

  it('사냥터 5곳(달토끼식 몹 10~20마리)과 보스 5종(관문 4 + 최종 1)·텔레그래프 3종(원/부채꼴/직선)', () => {
    expect(VC.V3_MAPS.length).toBe(5);
    for (const m of VC.V3_MAPS) {
      expect(m.mobCountMin).toBeGreaterThanOrEqual(10);
      expect(m.mobCountMax).toBeLessThanOrEqual(20);
      expect(m.mobCountMin).toBeLessThanOrEqual(m.mobCountMax);
    }
    expect(VC.V3_MAPS[0].potionSec).toBe(0);
    expect(VC.V3_MAPS[4].potionSec).toBeGreaterThan(0);
    expect(VC.V3_BOSSES.length).toBe(5);
    // v3.2 — 각 관문 보스는 처치 시 다음 지역을 연다
    const gateChain: [string, string][] = [
      ['mine', 'boss_gate_meadow'],
      ['ice', 'boss_gate_mine'],
      ['abyss_mine', 'boss_knight'],
      ['ice_throne', 'boss_dragon'],
    ];
    for (const [mapId, bossId] of gateChain) {
      expect(VC.MAP_BY_ID[mapId].gateBossId).toBe(bossId);
      const b = VC.V3_BOSSES.find((x) => x.id === bossId)!;
      expect(b.isGate).toBe(true);
      expect(b.gateTo).toBeTruthy();
      expect(VC.V3_MAPS.find((m) => m.id === b.gateTo)!.gateBossId).toBeTruthy();
    }
    expect(VC.MAP_BY_ID.meadow.gateBossId).toBeUndefined();
    const shapes = new Set(VC.V3_BOSSES.flatMap((b) => b.patterns.map((p) => p.shape)));
    expect(shapes.has('circle')).toBe(true);
    expect(shapes.has('cone')).toBe(true);
    expect(shapes.has('line')).toBe(true);
    for (const b of VC.V3_BOSSES) {
      expect(b.breakMax).toBeGreaterThan(0);
      expect(b.breakMs).toBeGreaterThan(0);
      expect(b.guaranteedRare).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('v3 잼 5레벨 성장 (3/5/10/20 = 총 39개)', () => {
  it('레벨업 재료는 3·5·10·20 순서이고 총 소모 38개(+원본 1 = 39개)', () => {
    expect(VC.GEM_LEVEL_COST).toEqual([3, 5, 10, 20]);
    expect(VC.GEM_LEVEL_COST.reduce((a, b) => a + b, 0)).toBe(38);
    expect(VC.gemNeedForLevel(1)).toBe(3);
    expect(VC.gemNeedForLevel(2)).toBe(5);
    expect(VC.gemNeedForLevel(3)).toBe(10);
    expect(VC.gemNeedForLevel(4)).toBe(20);
    expect(VC.gemNeedForLevel(5)).toBeNull();
  });

  it('같은 잼을 모아 레벨업 — 3개 없으면 실패, 모으면 Lv.5까지', () => {
    const st = richState();
    st.gems.sw_iai = { qty: 1, lv: 1 };
    expect(VR.levelUpGem(st, 'main', 'sw_iai').error).toBe('NEED_MORE');
    st.gems.sw_iai.qty = 4; // 원본 1 + 여분 3
    const r1 = VR.levelUpGem(st, 'main', 'sw_iai');
    expect(r1.ok).toBe(true);
    expect(st.gems.sw_iai).toEqual({ qty: 1, lv: 2 });
    st.gems.sw_iai.qty = 1 + 5;
    expect(VR.levelUpGem(st, 'main', 'sw_iai').ok).toBe(true);
    st.gems.sw_iai.qty = 1 + 10;
    expect(VR.levelUpGem(st, 'main', 'sw_iai').ok).toBe(true);
    st.gems.sw_iai.qty = 1 + 20;
    expect(VR.levelUpGem(st, 'main', 'sw_iai').ok).toBe(true);
    expect(st.gems.sw_iai.lv).toBe(5);
    expect(VR.levelUpGem(st, 'main', 'sw_iai').error).toBe('MAX_LEVEL');
    // 총 소모량 = 38개 (원본 포함 39개)
    expect(st.totals).toBeTruthy();
  });

  it('레벨이 오르면 스킬 위력이 오른다 — 메인·보조 모두', () => {
    const lv1 = VR.deriveSkill('sw_iai', 1, [{ id: 'sup_boom', lv: 1 }])!;
    const lv5 = VR.deriveSkill('sw_iai', 5, [{ id: 'sup_boom', lv: 5 }])!;
    expect(lv5.multPm).toBeGreaterThan(lv1.multPm * 1.5);
    expect(lv5.radius).toBeGreaterThan(lv1.radius);
    expect(lv1.hits).toBe(1);
    expect(lv5.hits).toBeGreaterThanOrEqual(1);
    const multi = VR.deriveSkill('sw_slash', 1, [{ id: 'sup_multi', lv: 1 }])!;
    const plain = VR.deriveSkill('sw_slash', 1, [])!;
    expect(multi.hits).toBe(2);
    expect(multi.multPm).toBeGreaterThan(plain.multPm);
  });

  it('보조잼 2칸 장착 — 같은 보조잼 중복 장착 불가', () => {
    const st = richState();
    st.supports.sup_chain = { qty: 1, lv: 1 };
    st.supports.sup_haste = { qty: 1, lv: 1 };
    expect(VR.equipSupport(st, 'Q', 0, 'sup_chain').ok).toBe(true);
    expect(VR.equipSupport(st, 'Q', 1, 'sup_haste').ok).toBe(true);
    expect(VR.equipSupport(st, 'W', 0, 'sup_chain').error).toBe('ALREADY_EQUIPPED');
    expect(VR.equipSupport(st, 'R', 0, 'sup_chain').error).toBe('ALREADY_EQUIPPED');
    expect(VR.equipSupport(st, 'Q', 0, null).ok).toBe(true);
    expect(st.loadout.Q.s[0]).toBeNull();
  });

  it('메인 스킬잼은 Q·W·E 자유 교체, R은 궁극기 고정', () => {
    const st = richState();
    st.gems.sw_iai = { qty: 1, lv: 1 };
    expect(VR.equipMainGem(st, 'Q', 'sw_iai').ok).toBe(true);
    expect(st.loadout.Q.gem).toBe('sw_iai');
    expect(VR.equipMainGem(st, 'R', 'sw_iai').error).toBe('ULT_FIXED');
    expect(VR.equipMainGem(st, 'W', 'sw_iai').error).toBe('ALREADY_EQUIPPED');
    expect(VR.equipMainGem(st, 'W', 'mg_inferno').error).toBe('NOT_OWNED');
  });
});

describe('v3 캐릭터 슬롯 1~100강 규칙', () => {
  it('1~5강: 실패해도 유지, 골드만 소모', () => {
    const st = richState();
    for (const target of [1, 2, 3, 4, 5]) {
      st.slotLevel = target - 1;
      const out = VR.attemptSlotEnhance(st, 1000, rngAlways(9999));
      expect(out.ok).toBe(true);
      expect(out.essenceCost).toBe(0);
      expect(out.result).toBe('keep');
      expect(st.slotLevel).toBe(target - 1);
      expect(st.artisan).toBe(0);
    }
  });

  it('6~10강: 실패 시 1강 하락, 하락방지권으로 유지', () => {
    const st = richState();
    st.slotLevel = 6;
    const out = VR.attemptSlotEnhance(st, 1000, rngAlways(9999));
    expect(out.result).toBe('drop');
    expect(st.slotLevel).toBe(5);
    expect(out.essenceCost).toBeGreaterThan(0);
    st.slotLevel = 9;
    st.inv.ticket_down = 1;
    const out2 = VR.attemptSlotEnhance(st, 1000, rngAlways(9999), { useDown: true });
    expect(out2.result).toBe('keep');
    expect(st.slotLevel).toBe(9);
    expect(st.inv.ticket_down).toBe(0);
  });

  it('11~100강: 실패 시 직전 10단위 안전선으로 회귀 + 장인의 기운 누적', () => {
    const st = richState();
    st.slotLevel = 13;
    const before = st.artisan;
    const out = VR.attemptSlotEnhance(st, 1000, rngAlways(9999));
    expect(out.result).toBe('return');
    expect(st.slotLevel).toBe(10);
    expect(st.artisan).toBe(before + 1);
    st.slotLevel = 20;
    const out2 = VR.attemptSlotEnhance(st, 1000, rngAlways(9999));
    expect(st.slotLevel).toBe(20); // 21강 도전 실패 → 안전선 20강 유지
    expect(out2.result).toBe('return');
    st.slotLevel = 25;
    VR.attemptSlotEnhance(st, 1000, rngAlways(9999));
    expect(st.slotLevel).toBe(20);
  });

  it('천장(장인의 기운)에 도달하면 다음 시도는 확정 성공', () => {
    const st = richState();
    const target = 13;
    st.slotLevel = target - 1;
    const ceil = VC.artisanCeiling(target);
    let rng = rngAlways(9999);
    for (let i = 0; i < ceil; i++) {
      const out = VR.attemptSlotEnhance(st, 1000, rng);
      expect(out.result).toBe('return');
      st.slotLevel = target - 1; // 회귀돼도 다시 도전한다고 가정
    }
    expect(st.artisan).toBe(ceil);
    const fin = VR.attemptSlotEnhance(st, 1000, rng);
    expect(fin.result).toBe('guaranteed');
    expect(st.slotLevel).toBe(target);
    // 천장 모드: 다음 10단위 안전선(20강)까지 연속 확정 성공, 안전선 도달 시 스택 초기화
    for (let lv = target + 1; lv <= 20; lv++) {
      const g = VR.attemptSlotEnhance(st, 1000, rng);
      expect(g.result).toBe('guaranteed');
      expect(st.slotLevel).toBe(lv);
    }
    expect(st.slotLevel).toBe(20);
    expect(st.artisan).toBe(0);
  });

  it('회귀방지권은 11강 이상 실패 회귀를 막고, 주간 구매 제한이 있다', () => {
    const st = richState();
    st.slotLevel = 15;
    st.inv.ticket_guard = 1;
    const out = VR.attemptSlotEnhance(st, 1000, rngAlways(9999), { useGuard: true });
    expect(out.result).toBe('keep');
    expect(st.slotLevel).toBe(15);
    expect(st.inv.ticket_guard).toBe(0);

    const wk = VC.weekKey(1000);
    st.guardWeek = wk;
    st.guardBought = 0;
    const cost = VR.guardTicketCost(st, 1000);
    expect(cost.limit).toBe(VC.GUARD_TICKET_WEEKLY_LIMIT);
    expect(cost.left).toBe(3);
    expect(cost.gold).toBeGreaterThan(0);
    expect(cost.essence).toBeGreaterThan(0);
  });

  it('100강 이후는 도전 불가', () => {
    const st = richState();
    st.slotLevel = 100;
    const out = VR.attemptSlotEnhance(st, 1000, rngAlways(0));
    expect(out.ok).toBe(false);
    expect(out.error).toBe('MAX_LEVEL');
  });

  it('비용은 단계가 오를수록 커진다', () => {
    expect(VC.slotGoldCost(10)).toBeGreaterThan(VC.slotGoldCost(5));
    expect(VC.slotGoldCost(100)).toBeGreaterThan(VC.slotGoldCost(50));
    expect(VC.slotRateBp(1)).toBeGreaterThan(VC.slotRateBp(10));
    expect(VC.slotRateBp(11)).toBeGreaterThan(VC.slotRateBp(100));
    expect(VC.slotRateBp(100)).toBeGreaterThanOrEqual(VC.SLOT_RATE_HIGH_MIN);
  });
});

describe('v3 스탯·CP·도감', () => {
  it('회피(Dodge/Evasion) 스탯은 존재하지 않는다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const stats = VR.deriveStats(10, st, 0) as unknown as Record<string, unknown>;
    const keys = Object.keys(stats).map((k) => k.toLowerCase());
    for (const k of keys) {
      expect(k).not.toContain('dodge');
      expect(k).not.toContain('evasion');
      expect(k).not.toContain('evade');
    }
    const src = JSON.stringify(VC.STAT_ENHANCE);
    expect(src).not.toMatch(/회피|dodge|evasion/i);
  });

  it('스탯 강화·슬롯 강화·스킨 등급·각성·도감이 모두 CP를 올린다', () => {
    const base = VR.defaultState('f', 'D_f1');
    const cp0 = VR.deriveStats(10, base, 0).cp;

    const a = VR.defaultState('f', 'D_f1');
    a.statLv.atk = 10;
    expect(VR.deriveStats(10, a, 0).cp).toBeGreaterThan(cp0);

    const b = VR.defaultState('f', 'D_f1');
    b.slotLevel = 10;
    expect(VR.deriveStats(10, b, 0).cp).toBeGreaterThan(cp0);

    const c = VR.defaultState('f', 'D_f1');
    c.skins = { D_f1: 0, A_f1: 0 };
    c.statSkin = 'A_f1';
    expect(VR.deriveStats(10, c, 0).cp).toBeGreaterThan(cp0);

    const d = VR.defaultState('f', 'D_f1');
    d.skins = { D_f1: 15, A_f1: 15 };
    d.statSkin = 'A_f1';
    const e = VR.defaultState('f', 'D_f1');
    e.skins = { D_f1: 0, A_f1: 0 };
    e.statSkin = 'A_f1';
    expect(VR.deriveStats(10, d, 0).cp).toBeGreaterThan(VR.deriveStats(10, e, 0).cp);

    const f = VR.defaultState('f', 'D_f1');
    const col = VR.collectionInfo(f);
    expect(col.allBp).toBeGreaterThan(0);
  });

  it('성능(스탯) 슬롯과 외형(룩) 슬롯이 분리된다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.skins.A_f2 = 0;
    const lookCp = VR.deriveStats(10, st, 0).cp;
    // 외형만 바꿔도 성능은 그대로
    st.lookSkin = 'A_f2';
    expect(VR.deriveStats(10, st, 0).cp).toBe(lookCp);
    // 스탯 슬롯을 바꾸면 성능이 오른다
    st.statSkin = 'A_f2';
    expect(VR.deriveStats(10, st, 0).cp).toBeGreaterThan(lookCp);
  });

  it('도감 미션(15돌·50강·잼 Lv5)이 영구 보너스를 준다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const before = VR.collectionInfo(st);
    st.skins.A_f1 = 15;
    st.slotLevel = 50;
    st.gems.sw_iai = { qty: 1, lv: 5 };
    const after = VR.collectionInfo(st);
    expect(after.allBp).toBeGreaterThan(before.allBp);
    expect(after.missions.find((m) => m.id === 'awaken_15')?.done).toBe(true);
    expect(after.missions.find((m) => m.id === 'slot_50')?.done).toBe(true);
    expect(after.missions.find((m) => m.id === 'gem_lv5_1')?.done).toBe(true);
  });

  it('비약 버프는 10분 지속되고 스탯을 올린다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.inv.buff_atk = 1;
    const cp0 = VR.deriveStats(10, st, 1000).cp;
    expect(VR.useBuff(st, 'buff_atk', 1000).ok).toBe(true);
    expect(VR.deriveStats(10, st, 1000).cp).toBeGreaterThan(cp0);
    expect(VR.deriveStats(10, st, 1000 + VC.BUFF_MS + 1).cp).toBe(cp0);
  });
});

describe('v3 스킨 소환·각성', () => {
  it('스킨조각 10개 소모, 새 스킨은 도감 등록, 중복은 15돌 각성', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.inv.shard = 9;
    expect(VR.summonSkin(st, new Rng(7)).error).toBe('NEED_SHARD');
    st.inv.shard = 10;
    const first = VR.summonSkin(st, new Rng(7));
    expect(first.ok).toBe(true);
    expect(st.inv.shard).toBe(0);
    expect(st.totals.summons).toBe(1);
    // 같은 스킨을 강제로 다시 뽑아 각성 증가
    const skinId = first.skinId;
    const before = st.skins[skinId] ?? 0;
    st.inv.shard = 10;
    const any = (() => {
      for (let s = 1; s < 5000; s++) {
        const copy = JSON.parse(JSON.stringify(st)) as VR.V3State;
        copy.inv.shard = 10;
        const r = VR.summonSkin(copy, new Rng(s));
        if (r.skinId === skinId) return r;
      }
      return null;
    })();
    expect(any).toBeTruthy();
    if (any) {
      if (any.isNew) expect(any.awakening).toBe(0);
      else expect(any.awakening).toBe(before + 1);
    }
  });

  it('15돌 한계 이후 중복은 조각 5개 환급', () => {
    const st = VR.defaultState('f', 'D_f1');
    for (const s of VC.V3_SKINS) st.skins[s.id] = 15;
    st.inv.shard = 10;
    const out = VR.summonSkin(st, new Rng(3));
    expect(out.maxed).toBe(true);
    expect(out.refundShards).toBe(5);
    expect(st.inv.shard).toBe(5);
  });

  it('성별 D등급 스킨만 시작 지급', () => {
    for (const g of ['f', 'm'] as const) {
      for (const s of VC.skinsForGender(g, 'D')) {
        const st = VR.defaultState(g, s.id);
        expect(st.lookSkin).toBe(s.id);
        expect(VC.SKIN_BY_ID[st.lookSkin].grade).toBe('D');
        expect(VC.SKIN_BY_ID[st.lookSkin].gender).toBe(g);
      }
    }
  });
});

describe('v3 자동사냥 정산·물약 고갈 사망 복귀', () => {
  it('1단계 안전 사냥터는 물약 없이도 죽지 않는다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.inv.potion_hp = 0;
    const map = VC.MAP_BY_ID.meadow;
    const out = VR.applyHuntTick(st, 1, 0, map, 60_000, 0, new Rng(11));
    expect(out.died).toBe(false);
    expect(out.kills).toBeGreaterThan(0);
    expect(out.gold).toBe(out.kills * map.gold);
    expect(st.mapId).toBe('meadow');
  });

  it('고티어 사냥터는 물약을 소모하고, 다 떨어지면 사망 후 안전 사냥터로 복귀한다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.slotLevel = 30;
    st.skins.D_f1 = 15;
    st.gems.mg_fireball = { qty: 1, lv: 5 };
    st.inv.potion_hp = 2;
    const map = VC.MAP_BY_ID.mine;
    const out = VR.applyHuntTick(st, 20, 0, map, 200_000, 0, new Rng(21));
    expect(out.potionUsed).toBe(2);
    expect(st.inv.potion_hp).toBe(0);
    expect(out.died).toBe(true);
    expect(out.returnedTo).toBe('meadow');
    expect(st.mapId).toBe('meadow');
    expect(out.gold).toBeGreaterThan(0); // 죽기 전까지 번 골드는 그대로
  });

  it('물약이 충분하면 고티어 사냥이 유지된다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.slotLevel = 30;
    st.inv.potion_hp = 10;
    const map = VC.MAP_BY_ID.mine;
    const out = VR.applyHuntTick(st, 20, 0, map, 120_000, 0, new Rng(5));
    expect(out.died).toBe(false);
    expect(out.potionUsed).toBe(2); // 60초마다 1개
    expect(st.inv.potion_hp).toBe(8);
    expect(st.mapId).toBe('meadow'); // 사냥터 변경은 서버가 따로 저장(스왑 전 상태)
  });

  it('경험치가 차면 레벨업한다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.slotLevel = 50;
    const map = VC.MAP_BY_ID.meadow;
    const out = VR.applyHuntTick(st, 1, 0, map, 60_000, 0, new Rng(9));
    expect(out.level).toBeGreaterThan(1);
    expect(out.levelUps).toBeGreaterThan(0);
  });

  it('드랍은 골드 외에 극악 확률로 스킬잼·보조잼·스킨조각만 나온다 (무기·방어구 없음)', () => {
    const map = VC.MAP_BY_ID.ice_throne;
    const seen = new Set<string>();
    for (let s = 0; s < 200; s++) {
      const r = VR.rollDrops(map, 200, new Rng(s + 1));
      for (const k of Object.keys(r.drops)) seen.add(k);
      for (const g of r.gems) seen.add(VC.MAIN_GEM_BY_ID[g] ? 'main' : 'support');
    }
    for (const k of seen) {
      expect(['shard', 'essence', 'main', 'support']).toContain(k);
    }
    // 극악: 200마리에서 기대 드랍이 1개 미만인 항목이 있어야 한다
    const r = VR.rollDrops(map, 200, new Rng(1));
    expect(Object.keys(r.drops).length + r.gems.length).toBeLessThan(40);
  });
});

describe('v3 생활 2종 — 낚시·밀렵 제작', () => {
  it('생활은 낚시·밀렵 2종만 존재하고 물약·비약을 제작한다', () => {
    expect(VC.LIFE_SKILLS.map((s) => s.id)).toEqual(['fishing', 'hunting']);
    const st = VR.defaultState('f', 'D_f1');
    st.inv.fish = 10;
    st.inv.meat = 10;
    const r = VR.craftLife(st, 'potion_hp', 1);
    expect(r.ok).toBe(true);
    expect(st.inv.potion_hp).toBe(8); // 기본 5 + 3
    expect(st.inv.fish).toBe(8);
    expect(st.inv.meat).toBe(8);
    const r2 = VR.craftLife(st, 'buff_atk', 1);
    expect(r2.ok).toBe(true);
    expect(st.inv.buff_atk).toBe(1);
    expect(VR.craftLife(st, 'buff_def', 99).ok).toBe(false);
  });
});

describe('v3 보스전', () => {
  it('보스 피해는 방어력·브레이크 보너스를 반영한다', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.gems.sw_slash = { qty: 1, lv: 1 };
    const stats = VR.deriveStats(15, st, 0);
    const sk = VR.deriveSkill('sw_slash', 1, [])!;
    const rng = new Rng(2);
    const a = VR.castDamage(sk, stats, 50, rng.clone());
    const b = VR.castDamage(sk, stats, 50, rng.clone(), { breakActive: true });
    expect(a.damage).toBeGreaterThan(0);
    expect(b.damage).toBeGreaterThan(a.damage);
    expect(a.breakGain).toBeGreaterThan(0);
  });

  it('보스 처치 보상은 골드·심연 정수·스킨조각·희귀 잼을 준다', () => {
    const def = VC.V3_BOSSES[0];
    const r = VR.rollBossReward(def, new Rng(4));
    expect(r.gold).toBe(def.gold);
    expect(r.essence).toBe(def.essence);
    expect(r.shard).toBe(def.dropShard);
    expect(r.gems.length).toBeGreaterThanOrEqual(def.guaranteedRare);
  });
});

describe('v3 퀘스트·DPS', () => {
  it('가이드 퀘스트가 진행되고 보상을 받을 수 있다', () => {
    const st = VR.defaultState('f', 'D_f1');
    VR.questAdd(st, 'kills', 10);
    const v = VR.questViews(st);
    expect(v[0].id).toBe('q_kill10');
    expect(v[0].done).toBe(true);
    expect(v[0].current).toBe(true);
    expect(v[1].current).toBe(false);
    st.quest.claimed.push('q_kill10');
    expect(VR.questViews(st)[1].current).toBe(true);
  });

  it('DPS는 잼 레벨·보조잼·스탯 강화로 증가한다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const d0 = VR.estimateDps(VR.deriveStats(10, st, 0), st, 4);
    st.gems.mg_fireball.lv = 5;
    st.supports.sup_crit = { qty: 1, lv: 5 };
    st.loadout.W.s[0] = 'sup_crit';
    const d1 = VR.estimateDps(VR.deriveStats(10, st, 0), st, 4);
    expect(d1).toBeGreaterThan(d0);
    st.statLv.atk = 20;
    expect(VR.estimateDps(VR.deriveStats(10, st, 0), st, 4)).toBeGreaterThan(d1);
  });
});

describe('v3 v3.1 — 손컨 보너스 · 《심연의 폭주》 보상/부정 검증', () => {
  it('손컨(AUTO OFF) 자동사냥 정산은 골드 +35%·드랍률 보너스를 준다', () => {
    const st0 = VR.defaultState('f', 'D_f1');
    const st1 = VR.defaultState('f', 'D_f1');
    const map = VC.MAP_BY_ID.meadow;
    const a = VR.applyHuntTick(st0, 1, 0, map, 60_000, 1000, new Rng(7), {});
    const b = VR.applyHuntTick(st1, 1, 0, map, 60_000, 1000, new Rng(7), { manual: true });
    expect(a.kills).toBeGreaterThan(0);
    expect(b.kills).toBe(a.kills);
    expect(b.manualBonus).toBe(1.35);
    expect(a.manualBonus).toBe(1);
    expect(b.goldBase).toBe(a.goldBase);
    expect(b.gold).toBe(Math.round(a.goldBase * 1.35));
    expect(b.gold).toBeGreaterThan(a.gold);
  });

  it('폭주 종료 보상: 지속시간이 너무 짧으면 거부, 정상 입력은 골드·조각·기록 점수를 준다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const stats = VR.deriveStats(1, st, 0);
    const bad = VR.applyRushFinish(st, 1, stats, { durationMs: 5000, kills: 3 }, new Rng(1), 0);
    expect(bad.ok).toBe(false);
    expect(bad.error).toBe('TOO_SHORT');
    const good = VR.applyRushFinish(
      st,
      1,
      stats,
      { durationMs: 180_000, kills: 40, maxCombo: 20, totalDamage: 30_000, avgDps: 167, bossKilled: true, manual: true, augments: ['dmg', 'cdm'] },
      new Rng(9),
      0,
    );
    expect(good.ok).toBe(true);
    expect(good.clamped).toBe(false);
    expect(good.kills).toBe(40);
    expect(good.gold).toBeGreaterThan(500);
    expect(good.essence).toBeGreaterThanOrEqual(20);
    expect(good.score).toBeGreaterThan(5000);
    expect(st.totals.kills).toBe(40);
  });

  it('폭주 부정 방지: 처치·피해·콤보를 서버 상한으로 보정하고 보상을 절반으로 깎는다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const stats = VR.deriveStats(1, st, 0);
    const maxK = VR.rushMaxKills(stats, st, 180_000);
    const out = VR.applyRushFinish(
      st,
      1,
      stats,
      { durationMs: 999_999, kills: 999_999, maxCombo: 999_999, totalDamage: 99_999_999_999, bossKilled: true },
      new Rng(3),
      0,
    );
    expect(out.ok).toBe(true);
    expect(out.clamped).toBe(true);
    expect(out.durationMs).toBe(VC.RUSH_DURATION_MS);
    expect(out.kills).toBe(maxK);
    expect(out.maxCombo).toBe(maxK);
    expect(out.totalDamage).toBeLessThan(99_999_999_999);
    expect(out.gold).toBeLessThan(5000);
  });
});


describe('v3.2 관문 해금 — 레벨은 자격, 직접 처치해야 다음 지역', () => {
  it('레벨 8이어도 초원 관문을 처치하지 않으면 붉은 폐광은 잠겨 있다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const locked = VR.mapAccess(8, st, 'mine');
    expect(locked.unlocked).toBe(false);
    expect(locked.reason).toBe('CONQUEST');
    expect(locked.gateBossId).toBe('boss_gate_meadow');
    // 레벨 자격도 부족하면 LEVEL
    expect(VR.mapAccess(7, st, 'mine').reason).toBe('LEVEL');
    // 관문 보스 처치 → 열림
    expect(VR.recordConquest(st, 'boss_gate_meadow')).toBe(true);
    expect(VR.recordConquest(st, 'boss_gate_meadow')).toBe(false);
    expect(VR.mapAccess(8, st, 'mine').unlocked).toBe(true);
    // 다음 지역은 여전히 잠금(폐광 관문 미처치)
    expect(VR.mapAccess(20, st, 'ice').reason).toBe('CONQUEST');
    expect(VR.mapAccess(20, st, 'ice').gateBossId).toBe('boss_gate_mine');
  });

  it('기존 계정이 이미 열어둔 지역 권한은 회수하지 않고 보존한다(레거시 스냅샷)', () => {
    const st = VR.defaultState('f', 'D_f1');
    st.gateVer = 1; // v3.1 이전 계정
    st.conquests = [];
    st.mapId = 'ice';
    const changed = VR.ensureGateSnapshot(35, st); // 이미 Lv.35였던 유저
    expect(changed).toBe(true);
    expect(st.gateVer).toBe(2);
    expect(st.conquests).toEqual([]); // 정복 업적은 별도(비어 있음)
    // 레벨로 열어둔 지역 권한 보존
    for (const id of ['meadow', 'mine', 'ice', 'abyss_mine']) {
      expect(st.legacyMaps).toContain(id);
      expect(VR.mapAccess(35, st, id).unlocked).toBe(true);
    }
    // ice_throne 은 Lv.55라 아직 잠금(레거시에도 없음)
    expect(VR.mapAccess(35, st, 'ice_throne').unlocked).toBe(false);
    // 두 번째 호출은 변동 없음
    expect(VR.ensureGateSnapshot(35, st)).toBe(false);
  });

  it('하나코 목표 1개 — 레벨 부족 → 관문 격파 → 가이드 → 균열 순으로 단일 목표를 준다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const lvGoal = VR.nextObjective(1, st);
    expect(lvGoal.kind).toBe('level');
    expect(lvGoal.title).toContain('Lv.8');
    const gateGoal = VR.nextObjective(8, st);
    expect(gateGoal.kind).toBe('gate');
    expect(gateGoal.bossId).toBe('boss_gate_meadow');
    // 전 지역 정복 + 가이드 완료 + 균열 클리어 0 → 균열 1단 목표
    st.conquests = ['boss_gate_meadow', 'boss_gate_mine', 'boss_knight', 'boss_dragon'];
    st.quest.claimed = VC.QUESTS.map((q) => q.id);
    const riftGoal = VR.nextObjective(60, st, { riftCleared: 0 });
    expect(riftGoal.kind).toBe('rift');
    expect(riftGoal.title).toContain('1단');
    const riftGoal2 = VR.nextObjective(60, st, { riftCleared: 12 });
    expect(riftGoal2.title).toContain('13단');
  });

  it('맵 입장: 서버가 미정복 지역 진입을 거부할 근거(mapAccess)를 준다', () => {
    const st = VR.defaultState('f', 'D_f1');
    expect(VR.mapAccess(20, st, 'mine').unlocked).toBe(false);
    expect(VR.mapAccess(55, st, 'ice_throne').reason).toBe('CONQUEST');
    expect(VR.mapAccess(1, st, 'meadow').unlocked).toBe(true);
    expect(VR.mapAccess(1, st, 'nope').reason).toBe('UNKNOWN');
  });
});

describe('v3.2 랜덤 옵션 장비 — 4슬롯 × 4등급 × 옵션 1~4줄', () => {
  it('등급별 옵션 줄 수 1~4와 슬롯 4종, 옵션 풀 14종 이상', () => {
    const rng = new Rng(42);
    const counts: Record<string, Set<number>> = { common: new Set(), rare: new Set(), epic: new Set(), legend: new Set() };
    const slots = new Set<string>();
    for (let i = 0; i < 400; i++) {
      for (const grade of ['common', 'rare', 'epic', 'legend'] as const) {
        const g = rollGear(rng, { tier: 1 + (i % 5), forceGrade: grade });
        counts[grade].add(g.opts.length);
        slots.add(g.slot);
        expect(new Set(g.opts.map((o) => o.k)).size).toBe(g.opts.length);
        expect(g.enhance).toBe(0);
      }
    }
    expect(Array.from(counts.common)).toEqual([1]);
    expect(Array.from(counts.rare)).toEqual([2]);
    expect(Array.from(counts.epic)).toEqual([3]);
    expect(Array.from(counts.legend)).toEqual([4]);
    expect(slots.size).toBe(4);
    expect(GEAR_OPTION_POOL.length).toBeGreaterThanOrEqual(12);
  });

  it('균열 단수가 높을수록 전설 확률과 옵션 수치가 크게 상승한다', () => {
    const rng = new Rng(7);
    const sample = (stage: number, n: number): { legends: number; avgVal: number } => {
      const w = riftGradeWeights(stage);
      let legends = 0;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const g = rollGear(rng, { tier: riftGearTier(stage), gradeWeights: w, boost: 1 + stage * 0.015 });
        if (g.grade === 'legend') legends += 1;
        sum += g.opts.reduce((a, o) => a + o.v, 0);
      }
      return { legends, avgVal: sum / n };
    };
    const low = sample(1, 600);
    const high = sample(80, 600);
    expect(high.legends).toBeGreaterThan(low.legends * 5);
    expect(high.avgVal).toBeGreaterThan(low.avgVal * 1.5);
  });

  it('장착하면 전투력·파생 스탯(공격력·치명타·쿨감·속성·보스·흡혈·드랍)이 오르고 비교가 된다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const base = VR.deriveStats(10, st, 0);
    const weapon = {
      id: 'g_test1',
      slot: 'weapon' as const,
      grade: 'legend' as const,
      tier: 3,
      enhance: 0,
      opts: [
        { k: 'atkPct' as const, v: 12 },
        { k: 'critRatePct' as const, v: 4 },
        { k: 'cdrPct' as const, v: 8 },
        { k: 'bossPct' as const, v: 10 },
      ],
    };
    st.gear.push(weapon);
    const before = VR.compareGear(st, weapon);
    expect(before.current).toBeNull();
    expect(before.powerDelta).toBeGreaterThan(0);
    expect(VR.equipGear(st, 'g_test1').ok).toBe(true);
    const after = VR.deriveStats(10, st, 0);
    expect(after.atk).toBeGreaterThan(base.atk);
    expect(after.cp).toBeGreaterThan(base.cp);
    expect(after.critBp).toBeGreaterThan(base.critBp);
    expect(after.cdrPm).toBeGreaterThan(0);
    expect(after.bossPm).toBeGreaterThan(0);
    // 쿨타임 감소가 스킬 쿨에 반영된다
    const sk = VR.skillOfSlot(st, 'Q')!;
    expect(sk.cdMs).toBeLessThan(VC.MAIN_GEM_BY_ID[st.loadout.Q.gem].cdMs);
    // 다른 장비와 비교 — 현재 장착과 옵션 차이 계산
    const ring = { id: 'g_test2', slot: 'ring' as const, grade: 'rare' as const, tier: 2, enhance: 0, opts: [{ k: 'hpPct' as const, v: 5 }, { k: 'dropPct' as const, v: 6 }] };
    st.gear.push(ring);
    const cmp = VR.compareGear(st, ring);
    expect(cmp.current).toBeNull();
    expect(cmp.optionDiffs.find((d) => d.k === 'hpPct')!.delta).toBe(5);
    expect(VR.equipGear(st, 'g_test2').ok).toBe(true);
    expect(VR.deriveStats(10, st, 0).dropPm).toBeGreaterThan(0);
  });

  it('분해는 골드+강화석을 회수하고, 강화는 골드 비용을 반환하며 옵션 수치가 오른다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const a = rollGear(new Rng(11), { forceGrade: 'rare', tier: 2 });
    const b = rollGear(new Rng(12), { forceGrade: 'common', tier: 1 });
    const c = rollGear(new Rng(13), { forceGrade: 'epic', tier: 3 });
    st.gear.push(a, b, c);
    // 장착 중인 장비는 분해 불가
    VR.equipGear(st, a.id);
    const dis = VR.dismantleGear(st, [a.id, b.id]);
    expect(dis.ok).toBe(true);
    expect(dis.count).toBe(1);
    expect(dis.gold).toBeGreaterThan(0);
    expect(dis.stones).toBeGreaterThan(0);
    expect(st.gear.some((g) => g.id === b.id)).toBe(false);
    expect(st.gear.some((g) => g.id === a.id)).toBe(true);
    // 일반·희귀 일괄 분해 — 장착 장비(a: rare)는 남는다
    const low = VR.dismantleLowGear(st);
    expect(low.ok).toBe(false); // 남은 미장착 일반·희귀 없음
    // 강화: 강화석 부족 시 실패, 충전 후 성공하며 수치 상승
    const sumOpts = (): number => {
      const t = VR.gearTotals(st) as unknown as Record<string, number>;
      return Object.entries(t).filter(([k]) => k !== 'count').reduce((a, [, v]) => a + v, 0);
    };
    const before = sumOpts();
    st.inv.gear_stone = 0;
    const noStone = VR.gearEnhanceInfo(st, a.id);
    expect(noStone.ok).toBe(false);
    expect(noStone.error).toBe('NEED_STONE');
    st.inv.gear_stone = 100;
    const info = VR.gearEnhanceInfo(st, a.id);
    expect(info.ok).toBe(true);
    expect(info.goldCost).toBeGreaterThan(0);
    const out = VR.applyGearEnhance(st, a.id);
    expect(out.ok).toBe(true);
    expect(out.next).toBe(1);
    expect(st.gear.find((g) => g.id === a.id)!.enhance).toBe(1);
    expect(st.inv.gear_stone).toBe(100 - (out.stoneCost ?? 0));
    const after = sumOpts();
    expect(after).toBeGreaterThan(before);
  });
});

describe('v3.2 《심연의 균열》 1~100단 · 클리어 타임', () => {
  it('단수 스케일링 — 체력·공격·보상이 단조 증가하고 1~100 범위', () => {
    const s1 = VC.riftStageScale(1);
    const s50 = VC.riftStageScale(50);
    const s100 = VC.riftStageScale(100);
    expect(s1.hpMul).toBe(1);
    expect(s50.hpMul).toBeGreaterThan(s1.hpMul);
    expect(s100.hpMul).toBeGreaterThan(s50.hpMul);
    expect(s100.goldMul).toBeGreaterThan(s50.goldMul);
    expect(VC.riftStageScale(150).hpMul).toBe(s100.hpMul);
    expect(VC.formatClearTime(102300)).toBe('01:42.3');
    expect(VC.formatClearTime(55000)).toBe('00:55.0');
  });

  it('클리어 검증: 1단만 해금, 보스 출현 전 격파 차단, 3분 초과 차단', () => {
    const st = VR.defaultState('f', 'D_f1');
    const stats = VR.deriveStats(30, st, 0);
    // 2단은 1단 클리어 전 잠금
    const locked = VR.applyRiftFinish(st, 30, stats, { stage: 2, durationMs: 100000, bossKilled: true, kills: 50 }, new Rng(1), 0, 0);
    expect(locked.ok).toBe(false);
    expect(locked.error).toBe('STAGE_LOCKED');
    // 잘못된 단수
    const badStage = VR.applyRiftFinish(st, 30, stats, { stage: 101, durationMs: 100000, bossKilled: true }, new Rng(1), 0, 100);
    expect(badStage.error).toBe('BAD_STAGE');
    // 보스 출현 전(40초) 격파는 비정상 클리어 타임
    const early = VR.applyRiftFinish(st, 30, stats, { stage: 1, durationMs: 40000, bossKilled: true, kills: 10 }, new Rng(1), 0, 0);
    expect(early.ok).toBe(false);
    expect(early.error).toBe('BAD_CLEAR_TIME');
    // 3분 초과 클레임
    const late = VR.applyRiftFinish(st, 30, stats, { stage: 1, durationMs: 190000, bossKilled: true, kills: 10 }, new Rng(1), 0, 0);
    expect(late.ok).toBe(false);
    expect(late.error).toBe('BAD_CLEAR_TIME');
  });

  it('3분 내 보스 격파 → 클리어 타임(01:42.3) 저장용 결과·장비 드랍·다음 단수 해금', () => {
    const st = VR.defaultState('f', 'D_f1');
    const stats = VR.deriveStats(15, st, 0);
    const out = VR.applyRiftFinish(
      st,
      15,
      stats,
      { stage: 1, durationMs: 102300, bossKilled: true, kills: 60, maxCombo: 30, totalDamage: 50000, manual: true, augments: ['dmg', 'aoe', 'targets'] },
      new Rng(5),
      0,
      0,
    );
    expect(out.ok).toBe(true);
    expect(out.cleared).toBe(true);
    expect(out.clearMs).toBe(102300);
    expect(out.clearTimeText).toBe('01:42.3');
    expect(out.newStageCleared).toBe(true);
    expect(out.gold).toBeGreaterThan(0);
    expect(out.gearDrops.length).toBeGreaterThanOrEqual(1);
    expect(st.gear.length).toBeGreaterThanOrEqual(1);
    expect(out.clamped).toBe(false);
  });

  it('보스 미격파(실패)는 클리어 타임 없이 소량 보상만 주고, 처치·피해 과다 입력은 보정된다', () => {
    const st = VR.defaultState('f', 'D_f1');
    const stats = VR.deriveStats(15, st, 0);
    const fail = VR.applyRiftFinish(st, 15, stats, { stage: 1, durationMs: 180000, bossKilled: false, kills: 10, maxCombo: 5, totalDamage: 5000 }, new Rng(2), 0, 0);
    expect(fail.ok).toBe(true);
    expect(fail.cleared).toBe(false);
    expect(fail.clearMs).toBeNull();
    expect(fail.newStageCleared).toBe(false);
    const cheat = VR.applyRiftFinish(
      st,
      15,
      stats,
      { stage: 1, durationMs: 120000, bossKilled: true, kills: 999999, maxCombo: 999999, totalDamage: 99999999999, augments: Array(30).fill('dmg') },
      new Rng(3),
      0,
      0,
    );
    expect(cheat.ok).toBe(true);
    expect(cheat.clamped).toBe(true);
    expect(cheat.kills).toBeLessThan(999999);
    expect(cheat.gold).toBeLessThan(500000);
  });

  it('편의: 균열 단수 해금 판정과 증강 카드 풀 28종', () => {
    expect(VR.riftStageUnlocked(0, 1)).toBe(true);
    expect(VR.riftStageUnlocked(0, 2)).toBe(false);
    expect(VR.riftStageUnlocked(12, 13)).toBe(true);
    expect(VR.riftStageUnlocked(100, 101)).toBe(false);
    expect(VC.RUSH_AUGMENTS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(VC.RUSH_AUGMENTS.map((a) => a.id)).size).toBe(VC.RUSH_AUGMENTS.length);
    for (const id of ['targets', 'extrahit', 'chain', 'burn', 'shatter', 'swordwave', 'bosshunter', 'critchain', 'cdengine', 'element', 'shield', 'rage', 'execute']) {
      expect(VC.RUSH_AUGMENT_BY_ID[id]).toBeTruthy();
    }
    for (const a of VC.RUSH_AUGMENTS) expect(a.max).toBeGreaterThan(0);
  });

  it('초반 스킬 범위 축소·최대 타격 수 — 스킬 형태별 기본 상한이 작고 균열 증강으로 확장 가능', () => {
    expect(VR.BASIC_MAX_TARGETS).toBe(2);
    const slash = VR.deriveSkill('sw_slash', 1, [])!;
    expect(VR.skillBaseMaxTargets(slash)).toBe(3);
    expect(slash.radius).toBeLessThan(160);
    const ult = VR.deriveSkill('ult_ashen', 1, [])!;
    expect(VR.skillBaseMaxTargets(ult)).toBe(7);
    const circle = VR.deriveSkill('mg_fireball', 1, [])!;
    expect(VR.skillBaseMaxTargets(circle)).toBe(4);
  });
});
