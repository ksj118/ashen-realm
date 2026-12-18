/**
 * 2단계 VFX — 무기별 검기·화살·화염구·번개·성스러운 충격파·골드 드롭.
 * 전부 PixiJS Graphics 파티클로 그린다(텍스처 추가 로딩 없음).
 */
import { Container, Graphics, Text, Sprite, Texture } from 'pixi.js';

interface Item {
  obj: Container;
  life: number;
  ttl: number;
  tick: (o: Container, k: number, dt: number) => void;
}

export class Fx2 {
  container = new Container();
  private back = new Container();
  private front = new Container();
  private items: Item[] = [];
  private timers: { at: number; fn: () => void }[] = [];
  private clock = 0;

  constructor() {
    this.container.addChild(this.back, this.front);
  }

  /** ms 뒤에 한 번 실행되는 연출 예약(연타 팝업 0.08초 간격 등). */
  later(ms: number, fn: () => void): void {
    this.timers.push({ at: this.clock + ms, fn });
  }

  private push(obj: Container, ttl: number, tick: Item['tick'], layer: 'back' | 'front' = 'front'): void {
    // Pixi v8: 컨테이너의 blendMode 는 자식 렌더에 전파되지 않는다 → 자식 Graphics 에 직접 적용
    if (obj.blendMode === 'add') {
      obj.blendMode = 'normal';
      const mark = (n: Container): void => {
        for (const ch of n.children) {
          if (ch instanceof Graphics) ch.blendMode = 'add';
          if (ch instanceof Container) mark(ch);
        }
      };
      mark(obj);
    }
    (layer === 'back' ? this.back : this.front).addChild(obj);
    this.items.push({ obj, life: 0, ttl, tick });
  }

  // ------------------------------------------------------------- 데미지 숫자
  addDamage(x: number, y: number, amount: number, crit: boolean): void {
    const t = new Text({
      text: `${amount}`,
      style: {
        fontFamily: '"Black Han Sans", "Pretendard", system-ui, sans-serif',
        fontSize: crit ? 40 : 26,
        fontWeight: '900',
        fill: crit ? 0xffd166 : 0xffffff,
        stroke: { color: crit ? 0x7c2d12 : 0x1e293b, width: crit ? 7 : 5 },
        dropShadow: { color: 0x000000, alpha: 0.45, blur: 4, distance: 3, angle: Math.PI / 2 },
      },
    });
    t.anchor.set(0.5);
    t.position.set(x + (Math.random() * 30 - 15), y);
    t.scale.set(crit ? 1.35 : 1);
    this.push(t, crit ? 820 : 600, (o, k, dt) => {
      o.y -= 0.06 * dt * (1 - k * 0.35);
      o.alpha = 1 - k * k;
      if (crit) o.scale.set(1.35 + 0.3 * Math.sin(k * Math.PI));
    });
    if (crit) {
      const label = new Text({
        text: 'CRITICAL!',
        style: {
          fontFamily: '"Black Han Sans", "Pretendard", system-ui, sans-serif',
          fontSize: 30,
          fontWeight: '900',
          fill: 0xffb020,
          stroke: { color: 0x4a1d00, width: 8 },
        },
      });
      label.anchor.set(0.5);
      label.position.set(x, y - 46);
      this.push(label, 760, (o, k, dt) => {
        o.y -= 0.045 * dt;
        o.alpha = 1 - Math.max(0, k - 0.5) * 2;
        o.scale.set(1 + 0.12 * Math.sin(k * 9));
      });
    }
  }

  addText(x: number, y: number, text: string, color = 0x22d3ee, size = 22): void {
    const t = new Text({
      text,
      style: { fontFamily: 'system-ui, sans-serif', fontSize: size, fontWeight: '800', fill: color, stroke: { color: 0x0f172a, width: 5 } },
    });
    t.anchor.set(0.5);
    t.position.set(x, y);
    this.push(t, 780, (o, k, dt) => {
      o.y -= 0.09 * dt;
      o.alpha = 1 - k;
    });
  }

  // ------------------------------------------------------------- 근접 검기
  /** 무기별 검기 호(arc) — 두꺼운 초승달 + 흰 심 + 잔광 파편 */
  addArc(x: number, y: number, dir: 1 | -1, color = 0x9be7ff, size = 1, rotation = 0): void {
    const c = new Container();
    // 바깥 잔광 3겹
    for (let i = 0; i < 3; i++) {
      const g = new Graphics();
      const r = (58 - i * 8) * size;
      g.arc(0, 0, r, -Math.PI * 0.58, Math.PI * 0.58);
      g.stroke({ width: (17 - i * 4) * size, color, alpha: 0.13 + i * 0.16 });
      c.addChild(g);
    }
    // 흰 심 — 칼날이 지나간 자리
    const core = new Graphics();
    core.arc(0, 0, 56 * size, -Math.PI * 0.52, Math.PI * 0.52);
    core.stroke({ width: 5 * size, color: 0xffffff, alpha: 0.95 });
    c.addChild(core);
    // 호를 따라 튀는 잔광 파편
    for (let i = 0; i < 10; i++) {
      const g = new Graphics();
      const s = 2 + Math.random() * 3.5;
      g.circle(0, 0, s).fill({ color: i % 3 === 0 ? 0xffffff : color, alpha: 0.9 });
      const a = -Math.PI * 0.55 + (i / 9) * Math.PI * 1.1;
      g.position.set(Math.cos(a) * 56 * size, Math.sin(a) * 56 * size);
      c.addChild(g);
    }
    c.position.set(x, y);
    c.scale.x = dir;
    c.rotation = rotation;
    c.blendMode = 'add';
    this.push(c, 300, (o, k) => {
      o.alpha = (1 - k) * (1 - k * 0.35);
      o.scale.set(dir * (1 + k * 0.7) * size, (1 + k * 0.7) * size);
      o.rotation = rotation + dir * k * 0.25;
    });
  }

  /** 대형 검기 — 화면을 크게 가로지르는 두꺼운 참격(화려한 스킬용) */
  addBigSlash(x: number, y: number, color = 0xa5e8ff, size = 1.4, angle = -0.5, dir: 1 | -1 = 1): void {
    const c = new Container();
    for (let i = 0; i < 4; i++) {
      const g = new Graphics();
      g.arc(0, 0, (86 - i * 9) * size, -Math.PI * 0.62, Math.PI * 0.62);
      g.stroke({ width: (26 - i * 5) * size, color, alpha: 0.1 + i * 0.17 });
      c.addChild(g);
    }
    const core = new Graphics();
    core.arc(0, 0, 82 * size, -Math.PI * 0.56, Math.PI * 0.56);
    core.stroke({ width: 6.5 * size, color: 0xffffff, alpha: 0.98 });
    c.addChild(core);
    // 참격 끝에서 뻗어나가는 가느다란 잔선
    for (let i = 0; i < 5; i++) {
      const t = new Graphics();
      const a = (Math.random() - 0.5) * 1.7;
      const r0 = 40 * size;
      const r1 = (110 + Math.random() * 60) * size;
      t.moveTo(Math.cos(a) * r0, Math.sin(a) * r0).lineTo(Math.cos(a) * r1, Math.sin(a) * r1).stroke({ width: 2.5 * size, color, alpha: 0.65 });
      c.addChild(t);
    }
    c.position.set(x, y);
    c.scale.x = dir;
    c.rotation = angle;
    c.blendMode = 'add';
    this.push(c, 340, (o, k) => {
      o.alpha = 1 - k;
      o.scale.set(dir * (0.55 + k * 1.05) * size, (0.55 + k * 1.05) * size);
      o.rotation = angle + dir * (k - 0.5) * 0.5;
    });
  }

  /** 쌍검·쌍단검 — X자 두 줄 참격 */
  addCrossSlash(x: number, y: number, color = 0xd8b4fe, size = 1.2): void {
    this.addBigSlash(x - 6, y - 8, color, size, -0.75, 1);
    this.later(70, () => this.addBigSlash(x + 6, y + 8, 0xffffff, size * 0.85, 0.75, 1));
    this.later(120, () => this.addSpark(x, y, 14, color));
  }

  /** 회전 참격 링 — 8방향 칼날이 몸 주위를 돌며 사방을 벤다 */
  addSpinRing(x: number, y: number, color = 0xa5e8ff, scale = 1): void {
    const c = new Container();
    const ring = new Graphics();
    ring.ellipse(0, 0, 96, 38).stroke({ width: 7, color, alpha: 0.5 });
    ring.ellipse(0, 0, 72, 28).stroke({ width: 2, color: 0xffffff, alpha: 0.7 });
    c.addChild(ring);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const blade = new Graphics();
      blade.arc(0, 0, 62, -0.55, 0.55).stroke({ width: 9, color: i % 2 ? color : 0xffffff, alpha: 0.95 });
      blade.rotation = a;
      blade.position.set(Math.cos(a) * 34, Math.sin(a) * 20);
      c.addChild(blade);
    }
    c.position.set(x, y + 40);
    c.scale.set(scale);
    c.blendMode = 'add';
    this.push(c, 520, (o, k) => {
      o.rotation += 0.32;
      const s = scale * (0.55 + Math.min(1, k * 3) * 0.55);
      o.scale.set(s, s * 0.72);
      o.alpha = k < 0.7 ? 1 : (1 - k) / 0.3;
    });
    this.addDustRing(x, y + 48, color, 0.9 * scale);
  }

  /** 대지 강타 — 균열·파편·먼지가 터지는 둔기/파괴 계열 */
  addGroundSlam(x: number, y: number, color = 0xffd8a8, scale = 1): void {
    this.addShockwave(x, y, color, 260 * scale);
    this.addShockwave(x, y, 0xffffff, 170 * scale);
    const crack = new Graphics();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.random() * 0.2;
      let r = 12 * scale;
      let px = Math.cos(a) * r;
      let py = Math.sin(a) * r * 0.32;
      crack.moveTo(px, py);
      for (let s = 0; s < 3; s++) {
        r += (16 + Math.random() * 22) * scale;
        px = Math.cos(a + (Math.random() - 0.5) * 0.35) * r;
        py = Math.sin(a + (Math.random() - 0.5) * 0.35) * r * 0.32;
        crack.lineTo(px, py);
      }
    }
    crack.stroke({ width: 3.4, color: 0xfff1c4, alpha: 0.9 });
    crack.position.set(x, y);
    this.push(crack, 560, (o, k) => {
      o.alpha = k < 0.55 ? 1 : (1 - k) / 0.45;
      o.scale.set(0.6 + Math.min(1, k * 4) * 0.5);
    });
    this.addDebris(x, y, 0x8b7355, Math.round(14 * scale), scale);
    this.addDustRing(x, y, 0xd8c8a8, scale * 1.2);
    this.addSpark(x, y, Math.round(16 * scale), color);
  }

  /** 돌·뼈 파편 — 중력을 받아 튀었다 떨어진다 */
  addDebris(x: number, y: number, color = 0x8b7355, count = 12, scale = 1): void {
    for (let i = 0; i < count; i++) {
      const g = new Graphics();
      const s = (3 + Math.random() * 6) * scale;
      g.poly([-s, s * 0.6, -s * 0.3, -s * 0.8, s * 0.8, -s * 0.4, s * 0.5, s * 0.8]);
      g.fill({ color: i % 4 === 0 ? 0xcbb89a : color });
      g.position.set(x + (Math.random() * 30 - 15), y);
      let vx = (Math.random() - 0.5) * 0.36;
      let vy = -0.24 - Math.random() * 0.34;
      const spin = (Math.random() - 0.5) * 0.02;
      this.push(g, 700 + Math.random() * 420, (o, k, dt) => {
        o.x += vx * dt;
        o.y += vy * dt;
        vy += 0.0012 * dt;
        vx *= 0.997;
        o.rotation += spin * dt;
        o.alpha = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
      }, 'back');
    }
  }

  /** 먼지 고리 — 지면을 따라 퍼지는 흙먼지 */
  addDustRing(x: number, y: number, color = 0xd8c8a8, scale = 1): void {
    for (let i = 0; i < 2; i++) {
      const g = new Graphics();
      g.ellipse(0, 0, 46, 14).fill({ color, alpha: 0.2 - i * 0.07 });
      g.ellipse(0, 0, 46, 14).stroke({ width: 3, color, alpha: 0.35 - i * 0.1 });
      g.position.set(x, y + 2);
      this.push(g, 520 + i * 140, (o, k) => {
        const s = (0.5 + k * 2.4) * scale;
        o.scale.set(s, s * 0.5);
        o.alpha = (1 - k) * (0.4 - i * 0.12);
      }, 'back');
    }
    for (let i = 0; i < 8; i++) {
      const g = new Graphics();
      g.circle(0, 0, 4 + Math.random() * 5).fill({ color, alpha: 0.22 });
      g.position.set(x + (Math.random() * 90 - 45), y - Math.random() * 8);
      this.push(g, 620 + Math.random() * 300, (o, k, dt) => {
        o.y -= 0.012 * dt;
        o.x += (Math.random() - 0.5) * 0.02 * dt;
        o.alpha = (1 - k) * 0.3;
        o.scale.set(1 + k * 1.6);
      }, 'back');
    }
  }

  /** 하얀 히트 플래시 — 맞은 자리에 터지는 8갈래 별빛 섬광 */
  addImpactFlash(x: number, y: number, color = 0xffffff, scale = 1): void {
    const c = new Container();
    const star = new Graphics();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const len = (i % 2 === 0 ? 42 : 22) * scale;
      star.moveTo(0, 0).lineTo(Math.cos(a) * len, Math.sin(a) * len).stroke({ width: (i % 2 === 0 ? 5 : 3) * scale, color: 0xffffff, alpha: 0.95 });
    }
    c.addChild(star);
    const core = new Graphics();
    core.circle(0, 0, 15 * scale).fill({ color: 0xffffff, alpha: 0.98 });
    core.circle(0, 0, 24 * scale).fill({ color, alpha: 0.35 });
    c.addChild(core);
    c.position.set(x, y);
    c.blendMode = 'add';
    this.push(c, 190, (o, k) => {
      const s = 0.6 + k * 1.1;
      o.scale.set(s);
      o.alpha = (1 - k) * (1 - k * 0.4);
    });
  }

  /** 활시위 스냅 + 화살 발사 궤적 (궁수) — 줄이 튕겨나가고 화살이 잔상을 끌며 날아간다 */
  addArrowShot(x1: number, y1: number, x2: number, y2: number, color = 0xa7f3d0, big = false): void {
    // 활(활시위 포함) — 발사 직후 살짝 튕기는 모션
    const bow = new Graphics();
    bow.arc(0, 0, big ? 34 : 26, -Math.PI * 0.5, Math.PI * 0.5).stroke({ width: 4, color: 0xd9c08a, alpha: 0.95 });
    bow.moveTo(0, -(big ? 34 : 26)).lineTo(-6, 0).lineTo(0, big ? 34 : 26).stroke({ width: 1.6, color: 0xfff4d0, alpha: 0.8 });
    bow.position.set(x1, y1);
    this.push(bow, 220, (o, k) => {
      o.alpha = 1 - k;
      o.x = x1 - k * 10;
      o.scale.set(1 + k * 0.25, 1 - k * 0.35);
    });
    // 스냅 잔선
    const snap = new Graphics();
    snap.moveTo(x1, y1 - (big ? 34 : 26)).lineTo(x1 + 20, y1).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
    snap.moveTo(x1, y1 + (big ? 34 : 26)).lineTo(x1 + 20, y1).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
    this.push(snap, 160, (o, k) => {
      o.alpha = 1 - k;
    });
    // 화살 — 촉 + 깃 + 잔상 다발
    const arrow = new Graphics();
    arrow.moveTo(-26, 0).lineTo(6, 0).stroke({ width: 3, color: 0xf7e7b8, alpha: 1 });
    arrow.moveTo(6, 0).lineTo(-2, -6).lineTo(-2, 6).closePath().fill(color);
    arrow.moveTo(-26, 0).lineTo(-34, -7).stroke({ width: 3, color: 0xffffff, alpha: 0.85 });
    arrow.moveTo(-26, 0).lineTo(-34, 7).stroke({ width: 3, color: 0xffffff, alpha: 0.85 });
    const ang = Math.atan2(y2 - y1, x2 - x1);
    arrow.rotation = ang;
    this.push(arrow, 190, (o, k) => {
      o.position.set(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k - Math.sin(k * Math.PI) * (big ? 8 : 20));
      o.alpha = k > 0.9 ? (1 - k) * 10 : 1;
    });
    for (let i = 0; i < 4; i++) {
      const trail = new Graphics();
      trail.moveTo(-18, 0).lineTo(2, 0).stroke({ width: 3, color, alpha: 0.55 - i * 0.1 });
      trail.rotation = ang;
      this.push(trail, 200 + i * 30, (o, k) => {
        const kk = Math.max(0, k - i * 0.09);
        o.position.set(x1 + (x2 - x1) * kk, y1 + (y2 - y1) * kk - Math.sin(kk * Math.PI) * (big ? 8 : 20));
        o.alpha = (1 - kk) * (0.5 - i * 0.08);
      }, 'back');
    }
  }

  /** 빙결 창 — 얼음 결정이 날아가 박히고 서리 파편이 터진다 */
  addIceSpear(x1: number, y1: number, x2: number, y2: number, color = 0x67e8f9): void {
    const spear = new Graphics();
    spear.poly([18, 0, 0, -8, -22, -4, -30, 0, -22, 4, 0, 8]);
    spear.fill({ color: 0xe0fbff, alpha: 0.95 });
    spear.poly([18, 0, 0, -8, -22, -4, -30, 0, -22, 4, 0, 8]).stroke({ width: 2, color, alpha: 0.95 });
    spear.poly([10, 0, -6, -4, -14, 0, -6, 4]).fill({ color, alpha: 0.8 });
    const ang = Math.atan2(y2 - y1, x2 - x1);
    spear.rotation = ang;
    this.push(spear, 230, (o, k) => {
      o.position.set(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k);
      o.alpha = k > 0.9 ? (1 - k) * 10 : 1;
    });
    for (let i = 0; i < 5; i++) {
      const shard = new Graphics();
      shard.poly([0, -5, 4, 0, 0, 5, -4, 0]).fill({ color, alpha: 0.7 });
      shard.position.set(x1 + (x2 - x1) * (i / 6), y1 + (y2 - y1) * (i / 6));
      this.push(shard, 220, (o, k) => {
        o.alpha = (1 - k) * 0.8;
        o.scale.set(1 - k * 0.6);
      }, 'back');
    }
    this.later(150, () => {
      this.addImpactFlash(x2, y2, 0xbdf3ff, 0.9);
      this.addSpark(x2, y2, 16, 0x9ff0ff);
      for (let i = 0; i < 7; i++) {
        const g = new Graphics();
        const s = 3 + Math.random() * 5;
        g.poly([0, -s, s * 0.5, 0, 0, s, -s * 0.5, 0]).fill({ color: 0xd6fbff, alpha: 0.9 });
        g.position.set(x2, y2);
        let vx = (Math.random() - 0.5) * 0.3;
        let vy = -0.12 - Math.random() * 0.2;
        this.push(g, 460, (o, k, dt) => {
          o.x += vx * dt;
          o.y += vy * dt;
          vy += 0.0011 * dt;
          o.alpha = 1 - k;
          o.rotation += 0.02 * dt;
        });
      }
    });
  }

  /** 마법진 소환 탄환 — 문양에서 빛의 탄이 나선으로 솟아 날아간다 */
  addMagicBolt(x1: number, y1: number, x2: number, y2: number, color = 0xc084fc, count = 3): void {
    this.addRuneCircle(x1, y1 + 26, color);
    for (let i = 0; i < count; i++) {
      this.later(i * 90, () => {
        const c = new Container();
        const glow = new Graphics();
        glow.circle(0, 0, 18).fill({ color, alpha: 0.24 });
        const core = new Graphics();
        core.circle(0, 0, 8).fill({ color: 0xffffff, alpha: 0.98 });
        core.circle(0, 0, 12).stroke({ width: 2, color, alpha: 0.9 });
        c.addChild(glow, core);
        c.blendMode = 'add';
        const bend = (i - (count - 1) / 2) * 34;
        this.push(c, 330, (o, k) => {
          const x = x1 + (x2 - x1) * k;
          const y = y1 + (y2 - y1) * k - Math.sin(k * Math.PI) * 46 + Math.sin(k * Math.PI * 2) * bend * 0.4;
          o.position.set(x, y);
          o.alpha = k > 0.92 ? (1 - k) * 12 : 1;
          o.scale.set(1 + Math.sin(k * Math.PI * 4) * 0.12);
        });
      });
    }
    this.later(count * 90 + 60, () => {
      this.addImpactFlash(x2, y2, color, 1.1);
      this.addExplosion(x2, y2, color, 1.1);
    });
  }

  /** 방사형 속도선 — 궁극기 임팩트 순간 화면 밖으로 뻗는 선 */
  addRadialLines(x: number, y: number, color = 0xffffff, count = 16, scale = 1): void {
    const c = new Container();
    const g = new Graphics();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.1;
      const r0 = (60 + Math.random() * 40) * scale;
      const r1 = (280 + Math.random() * 200) * scale;
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.62).lineTo(Math.cos(a) * r1, Math.sin(a) * r1 * 0.62).stroke({ width: 2 + Math.random() * 3, color, alpha: 0.5 + Math.random() * 0.4 });
    }
    c.addChild(g);
    c.position.set(x, y);
    c.blendMode = 'add';
    this.push(c, 380, (o, k) => {
      o.alpha = (1 - k) * 0.9;
      o.scale.set(0.7 + k * 0.6);
    });
  }

  /** 소환진 — 어둠의 문양에서 기둥과 그림자가 솟는다 */
  addSummonRift(x: number, y: number, color = 0xa3e635): void {
    this.addRuneCircle(x, y + 60, color);
    const portal = new Graphics();
    portal.ellipse(0, 0, 92, 30).fill({ color: 0x120a1c, alpha: 0.85 });
    portal.ellipse(0, 0, 92, 30).stroke({ width: 4, color, alpha: 0.9 });
    portal.position.set(x, y + 62);
    this.push(portal, 700, (o, k) => {
      o.scale.set(0.6 + Math.min(1, k * 3) * 0.5, 1);
      o.alpha = k > 0.75 ? (1 - k) / 0.25 : 1;
    }, 'back');
    for (let i = 0; i < 6; i++) {
      this.later(i * 60, () => {
        const g = new Graphics();
        g.roundRect(-5, -90, 10, 90, 5).fill({ color, alpha: 0.5 });
        g.position.set(x + (Math.random() * 150 - 75), y + 60);
        this.push(g, 520, (o, k) => {
          o.scale.y = 1 + k * 1.2;
          o.alpha = (1 - k) * 0.7;
        });
        this.addSpark(x + (Math.random() * 150 - 75), y, 4, color);
      });
    }
  }

  addSpark(x: number, y: number, count = 8, color = 0xffe08a): void {
    for (let i = 0; i < count; i++) {
      const g = new Graphics();
      const s = 2 + Math.random() * 4;
      g.rect(-s / 2, -s / 2, s, s).fill(color);
      g.position.set(x, y);
      const a = Math.random() * Math.PI * 2;
      const speed = 0.07 + Math.random() * 0.2;
      let vx = Math.cos(a) * speed;
      let vy = Math.sin(a) * speed - 0.1;
      this.push(g, 300 + Math.random() * 260, (o, k, dt) => {
        o.x += vx * dt;
        o.y += vy * dt;
        vy += 0.0004 * dt;
        vx *= 0.995;
        o.alpha = 1 - k;
      });
    }
  }

  // ------------------------------------------------------------- 원거리/마법
  addArrow(x1: number, y1: number, x2: number, y2: number, color = 0xa7f3d0): void {
    const trail = new Graphics();
    trail.moveTo(x1, y1).lineTo(x2, y2).stroke({ width: 3, color, alpha: 0.5 });
    this.push(trail, 220, (o, k) => {
      o.alpha = (1 - k) * 0.7;
    }, 'back');
    const arrow = new Graphics();
    arrow.moveTo(-16, 0).lineTo(8, 0).stroke({ width: 4, color, alpha: 1 });
    arrow.moveTo(8, 0).lineTo(0, -5).lineTo(0, 5).closePath().fill(color);
    const ang = Math.atan2(y2 - y1, x2 - x1);
    this.push(arrow, 220, (o, k) => {
      o.position.set(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k - Math.sin(k * Math.PI) * 26);
      o.alpha = 1 - Math.max(0, k - 0.85) * 6;
      void ang;
    });
  }

  addProjectile(x1: number, y1: number, x2: number, y2: number, color = 0xff7a18, radius = 12): void {
    const c = new Container();
    const glow = new Graphics();
    glow.circle(0, 0, radius * 2.2).fill({ color, alpha: 0.22 });
    const core = new Graphics();
    core.circle(0, 0, radius).fill({ color: 0xfff1c2 });
    core.circle(0, 0, radius * 0.72).fill({ color });
    c.addChild(glow, core);
    this.push(c, 340, (o, k) => {
      o.position.set(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k);
      const s = 1 + Math.sin(k * Math.PI * 3) * 0.12;
      o.scale.set(s);
      if (Math.random() < 0.4) {
        const p = new Graphics();
        p.circle(0, 0, 2 + Math.random() * 3).fill({ color, alpha: 0.8 });
        p.position.set(o.x + (Math.random() * 18 - 9), o.y + (Math.random() * 18 - 9));
        this.push(p, 260, (q, kk) => {
          q.alpha = 1 - kk;
          q.y -= 0.02 * 16;
        }, 'back');
      }
    });
  }

  addExplosion(x: number, y: number, color = 0xff8a1f, scale = 1): void {
    const ring = new Graphics();
    ring.circle(0, 0, 40).stroke({ width: 8, color: 0xfff0b0, alpha: 0.95 });
    ring.position.set(x, y);
    this.push(ring, 340, (o, k) => {
      o.alpha = 1 - k;
      o.scale.set((0.4 + k * 1.9) * scale);
    });
    this.addSpark(x, y, Math.round(20 * scale), color);
    const flash = new Graphics();
    flash.circle(0, 0, 26).fill({ color: 0xffffff, alpha: 0.95 });
    flash.position.set(x, y);
    this.push(flash, 150, (o, k) => {
      o.alpha = 1 - k;
      o.scale.set(1 + k * 2.4);
    });
  }

  addLightning(x: number, y: number, color = 0xc4b5fd): void {
    const c = new Container();
    for (let s = 0; s < 2; s++) {
      const g = new Graphics();
      let px = x + (Math.random() * 30 - 15);
      let py = 0;
      g.moveTo(x, py);
      while (py < y) {
        py += 20 + Math.random() * 26;
        px += Math.random() * 24 - 12;
        g.lineTo(px, Math.min(py, y));
      }
      g.stroke({ width: s === 1 ? 8 : 3, color: s === 1 ? color : 0xffffff, alpha: s === 1 ? 0.45 : 0.95 });
      c.addChild(g);
    }
    this.push(c, 260, (o, k) => {
      o.alpha = 1 - k;
    });
    this.addSpark(x, y, 12, color);
  }

  addShockwave(x: number, y: number, color = 0xffe6a8, radius = 150): void {
    for (let i = 0; i < 2; i++) {
      const g = new Graphics();
      g.ellipse(0, 0, 40, 13).stroke({ width: 6 - i * 2, color, alpha: 0.9 - i * 0.3 });
      g.position.set(x, y);
      this.push(g, 420 + i * 90, (o, k) => {
        const s = 0.4 + k * (radius / 40);
        o.scale.set(s, s * 0.9);
        o.alpha = (1 - k) * (0.9 - i * 0.25);
      });
    }
    this.addSpark(x, y, 10, color);
  }

  addHolynova(x: number, y: number): void {
    const g = new Graphics();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.moveTo(0, 0).lineTo(Math.cos(a) * 70, Math.sin(a) * 34).stroke({ width: 4, color: 0xfff6cf, alpha: 0.85 });
    }
    g.position.set(x, y);
    this.push(g, 380, (o, k) => {
      o.alpha = 1 - k;
      o.scale.set(0.5 + k * 1.8);
    });
    this.addSpark(x, y, 18, 0xfff2b8);
  }

  addCoinBurst(x: number, y: number, count = 5): void {
    for (let i = 0; i < count; i++) {
      const g = new Graphics();
      g.circle(0, 0, 5).fill(0xfbbf24);
      g.circle(0, 0, 5).stroke({ width: 1.5, color: 0x92400e, alpha: 0.9 });
      g.position.set(x + (Math.random() * 40 - 20), y);
      let vx = (Math.random() - 0.5) * 0.12;
      let vy = -0.18 - Math.random() * 0.12;
      this.push(g, 900 + Math.random() * 300, (o, k, dt) => {
        o.x += vx * dt;
        o.y += vy * dt;
        vy += 0.0009 * dt;
        if (o.y > y + 6) {
          o.y = y + 6;
          vy = 0;
          vx = 0;
        }
        o.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      });
    }
  }

  addRuneCircle(x: number, y: number, color = 0xc084fc): void {
    const c = new Container();
    const ring = new Graphics();
    ring.ellipse(0, 0, 70, 26).stroke({ width: 3, color, alpha: 0.9 });
    ring.ellipse(0, 0, 52, 19).stroke({ width: 2, color, alpha: 0.7 });
    c.addChild(ring);
    for (let i = 0; i < 8; i++) {
      const s = new Graphics();
      const a = (i / 8) * Math.PI * 2;
      s.rect(-3, -3, 6, 6).fill({ color: 0xf5d0fe, alpha: 0.95 });
      s.position.set(Math.cos(a) * 70, Math.sin(a) * 26);
      c.addChild(s);
    }
    c.position.set(x, y);
    this.push(c, 700, (o, k) => {
      o.rotation += 0.02;
      o.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      o.scale.set(0.7 + Math.min(1, k * 4) * 0.3);
    }, 'back');
  }

  /** 전리품 아이콘(재료)이 튀는 연출 */
  lootPop(x: number, y: number, tex: Texture | null, label: string): void {
    if (!tex) return;
    const s = new Sprite(tex);
    s.anchor.set(0.5);
    s.width = 30;
    s.height = 30;
    s.position.set(x + (Math.random() * 36 - 18), y);
    let vy = -0.22;
    this.push(s, 900, (o, k, dt) => {
      o.y += vy * dt;
      vy += 0.001 * dt;
      o.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      void label;
    });
  }

  /** E2E·디버그 — 현재 살아 있는 연출 개수 */
  get alive(): number {
    return this.items.length;
  }

  update(dt: number): void {
    this.clock += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at <= this.clock) {
        const fn = this.timers[i].fn;
        this.timers.splice(i, 1);
        fn();
      }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life += dt;
      const k = Math.min(1, it.life / it.ttl);
      it.tick(it.obj, k, dt);
      if (it.life >= it.ttl) {
        it.obj.destroy({ children: true });
        this.items.splice(i, 1);
      }
    }
  }

  clear(): void {
    for (const it of this.items) it.obj.destroy({ children: true });
    this.items = [];
    this.timers = [];
  }

  // ------------------------------------------------------------- 4스킬 · 궁극기 연출
  /** 잔상 — 반투명 실루엣이 살짝 뒤로 밀리며 사라진다 */
  addAfterimage(x: number, y: number, color = 0x9be7ff, ox = -34, oy = -6): void {
    const g = new Graphics();
    g.roundRect(-20, -92, 40, 96, 16).fill({ color, alpha: 0.42 });
    g.circle(0, -102, 16).fill({ color: 0xffffff, alpha: 0.34 });
    g.position.set(x, y);
    g.blendMode = 'add';
    this.push(g, 220, (o, k) => {
      o.x = x + ox * k;
      o.y = y + oy * k;
      o.alpha = 1 - k;
      o.scale.set(1 - 0.12 * k, 1 + 0.06 * k);
    }, 'back');
  }

  /** 검기 폭발 — 여러 방향의 참격 호가 시차를 두고 터진다(궁극기·연타용) */
  addSlashVolley(x: number, y: number, color = 0x9be7ff, count = 5, size = 1.2, spread = 34, interval = 60): void {
    for (let i = 0; i < count; i++) {
      this.later(i * interval, () => {
        const rot = (i / count) * Math.PI * 2 + 0.4;
        const ox = Math.cos(rot) * spread;
        const oy = Math.sin(rot) * spread * 0.55;
        this.addArc(x + ox * 0.4, y + oy * 0.4, 1, color, size, rot * 0.35);
        if (i % 2 === 0) this.addSpark(x + ox, y + oy, 6, 0xffffff);
      });
    }
  }

  /** 낙하 운석 — 위에서 떨어져 착지점에서 폭발 */
  addMeteor(x: number, y: number, color = 0xff7a18, scale = 1): void {
    const c = new Container();
    const tail = new Graphics();
    tail.moveTo(0, 0).lineTo(-26, -150).stroke({ width: 10, color: 0xffe2a8, alpha: 0.85 });
    tail.moveTo(0, 0).lineTo(-18, -110).stroke({ width: 5, color: 0xffffff, alpha: 0.9 });
    const core = new Graphics();
    core.circle(0, 0, 20).fill({ color });
    core.circle(0, 0, 11).fill({ color: 0xfff3c4 });
    c.addChild(tail, core);
    c.blendMode = 'add';
    const sx = x + 70;
    const sy = y - 250;
    this.push(c, 300, (o, k) => {
      o.position.set(sx + (x - sx) * k, sy + (y - sy) * k);
      o.alpha = Math.min(1, k * 4);
      o.scale.set((0.8 + 0.5 * k) * scale);
    });
    this.later(290, () => {
      this.addExplosion(x, y, color, 2.1 * scale);
      this.addShockwave(x, y + 60, color, 230 * scale);
      this.addSpark(x, y, 28, 0xffd27a);
    });
  }

  /** 화살 폭풍 — 하늘에서 화살이 쏟아진다 */
  addArrowRain(x: number, y: number, color = 0x86efac, count = 9, spread = 170): void {
    for (let i = 0; i < count; i++) {
      this.later(i * 55, () => {
        const tx = x + (Math.random() - 0.5) * spread;
        const ty = y + (Math.random() - 0.5) * 90;
        this.addArrow(tx + 50, ty - 260, tx, ty, color);
        this.addSpark(tx, ty, 3, 0xffffff);
      });
    }
    this.later(count * 55 + 40, () => this.addExplosion(x, y, color, 1.6));
  }

  /** 번개 폭풍 — 여러 줄기가 연달아 내리친다 */
  addLightningStorm(x: number, y: number, color = 0xc4b5fd, count = 4): void {
    for (let i = 0; i < count; i++) {
      this.later(i * 70, () => {
        const tx = x + (Math.random() - 0.5) * 150;
        this.addLightning(tx, y + 30, color);
        this.addExplosion(tx, y, color, 0.9);
      });
    }
  }

  /** 대지 파쇄 — 겹겹의 충격파와 방사형 균열 */
  addQuake(x: number, y: number, color = 0xffd8a8, scale = 1): void {
    this.addShockwave(x, y, color, 240 * scale);
    this.addShockwave(x, y, 0xffffff, 160 * scale);
    const g = new Graphics();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      g.moveTo(0, 0).lineTo(Math.cos(a) * 120 * scale, Math.sin(a) * 46 * scale).stroke({ width: 4, color, alpha: 0.85 });
    }
    g.position.set(x, y);
    this.push(g, 460, (o, k) => {
      o.alpha = 1 - k;
      o.scale.set(0.4 + k * 1.1);
    });
    this.addSpark(x, y, 26, color);
  }

  /** 궁극기 무기군별 대형 연출 */
  addUltimateBurst(x: number, y: number, color = 0xff8a5c, vfx = 'slash', scale = 1, awakened = false): void {
    // 공통: 큰 충격파 + 폭발
    this.addShockwave(x, y + 80, awakened ? 0xffd166 : color, 280 * scale);
    this.addExplosion(x, y, color, 1.7 * scale);
    switch (vfx) {
      case 'meteor':
        this.addMeteor(x - 20, y, color, 1.2);
        this.addMeteor(x + 70, y + 20, 0xffb020, 0.9);
        break;
      case 'ice_storm':
        this.addLightningStorm(x, y, 0x67e8f9, 4);
        this.addHolynova(x, y);
        break;
      case 'void_lightning':
        this.addLightningStorm(x, y, color, 5);
        this.addRuneCircle(x, y + 110, color);
        break;
      case 'arrow_rain':
        this.addArrowRain(x, y, color, 10, 190);
        break;
      case 'pierce_beam':
        this.addArrow(x - 340, y - 24, x + 10, y, 0xffffff);
        this.addArrow(x - 340, y, x + 10, y, color);
        this.addArrow(x - 340, y + 24, x + 10, y, color);
        this.addSlashVolley(x, y, color, 3, 1.5, 60, 50);
        break;
      case 'bladestorm':
      case 'bloodstorm':
      case 'execute':
      case 'slash':
        this.addSlashVolley(x, y, color, 7, 1.5, 72, 55);
        this.addSlashVolley(x, y, 0xffffff, 4, 1.1, 40, 70);
        break;
      case 'quake':
        this.addQuake(x, y + 110, color, 1.25);
        break;
      case 'holy_nova':
        this.addHolynova(x, y);
        this.addHolynova(x, y + 20);
        break;
      case 'summon_rift':
        this.addRuneCircle(x, y + 110, color);
        this.addLightningStorm(x, y, color, 3);
        break;
      default:
        this.addSlashVolley(x, y, color, 5, 1.3, 54, 60);
    }
    this.addSpark(x, y, awakened ? 48 : 34, awakened ? 0xffe08a : 0xffffff);
  }

  /** 5단계 — 각성 궁극기 전용 노바: 황금·심연 이중 고리 + 상승 광기둥 + 별 파편 */
  addAwakenedNova(x: number, y: number, color = 0xb18cff): void {
    const pillar = new Graphics();
    pillar.roundRect(-34, -260, 68, 260, 30).fill({ color: 0xffd166, alpha: 0.16 });
    pillar.roundRect(-17, -260, 34, 260, 17).fill({ color: 0xfff3c4, alpha: 0.24 });
    pillar.position.set(x, y + 50);
    pillar.blendMode = 'add';
    this.push(pillar, 640, (o, k) => {
      o.alpha = (1 - k) * (1 - k);
      o.scale.set(1.25 - 0.3 * k, 0.55 + 0.7 * k);
    });
    for (let i = 0; i < 2; i++) {
      const g = new Graphics();
      g.circle(0, 0, 52).stroke({ width: 7 - i * 2, color: i === 0 ? 0xffd166 : color, alpha: 0.9 });
      g.circle(0, 0, 30).stroke({ width: 3, color: 0xffffff, alpha: 0.5 });
      g.position.set(x, y);
      g.blendMode = 'add';
      this.push(g, 430 + i * 130, (o, k) => {
        o.scale.set(0.35 + k * 2.3 + i * 0.35);
        o.alpha = (1 - k) * 0.95;
      });
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const star = new Graphics();
      star.rect(-2.5, -2.5, 5, 5).fill({ color: i % 2 ? 0xffd166 : 0xe9d5ff, alpha: 0.95 });
      star.position.set(x, y);
      const sp = 0.14 + Math.random() * 0.1;
      this.push(star, 560 + Math.random() * 260, (o, k, dt) => {
        o.x += Math.cos(a) * sp * dt;
        o.y += Math.sin(a) * sp * dt * 0.7 - 0.02 * dt;
        o.alpha = 1 - k;
        o.rotation += 0.02 * dt;
      });
    }
    this.addText(x, y - 96, '각성 궁극기 · 2차 파동', 0xffd166, 18);
  }

  /** 상태이상 표식(출혈·화상·냉기·중독) — 적 위에 반복적으로 튀는 입자 */
  addStatusTick(x: number, y: number, type: string): void {
    const color = type === 'bleed' ? 0xef4444 : type === 'burn' ? 0xfb923c : type === 'frost' ? 0x67e8f9 : type === 'poison' ? 0x84cc16 : 0xf472b6;
    const g = new Graphics();
    if (type === 'bleed' || type === 'poison') {
      g.circle(0, 0, 5).fill({ color, alpha: 0.95 });
      g.moveTo(-3, 3).lineTo(0, 12).lineTo(3, 3).closePath().fill({ color, alpha: 0.8 });
    } else {
      g.rect(-3, -9, 6, 18).fill({ color, alpha: 0.9 });
    }
    g.position.set(x + (Math.random() * 80 - 40), y + (Math.random() * 40 - 20));
    this.push(g, 520, (o, k) => {
      o.y -= 0.05 * 16 * (1 - k * 0.4);
      o.alpha = 1 - k;
      o.scale.set(1 + 0.3 * Math.sin(k * Math.PI));
    });
  }
}
