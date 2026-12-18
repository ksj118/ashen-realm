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
  /** 무기별 검기 호(arc) */
  addArc(x: number, y: number, dir: 1 | -1, color = 0x9be7ff, size = 1, rotation = 0): void {
    const c = new Container();
    for (let i = 0; i < 3; i++) {
      const g = new Graphics();
      const r = (52 - i * 9) * size;
      g.arc(0, 0, r, -Math.PI * 0.55, Math.PI * 0.55);
      g.stroke({ width: (10 - i * 3) * size, color, alpha: 0.9 - i * 0.25 });
      c.addChild(g);
    }
    // 호 끝의 빛 입자
    for (let i = 0; i < 6; i++) {
      const g = new Graphics();
      const s = 2 + Math.random() * 3;
      g.circle(0, 0, s).fill({ color, alpha: 0.9 });
      const a = -Math.PI * 0.5 + Math.random() * Math.PI;
      g.position.set(Math.cos(a) * 46 * size, Math.sin(a) * 46 * size);
      c.addChild(g);
    }
    c.position.set(x, y);
    c.scale.x = dir;
    c.rotation = rotation;
    this.push(c, 260, (o, k) => {
      o.alpha = 1 - k;
      o.scale.set(dir * (1 + k * 0.55) * size, (1 + k * 0.55) * size);
    });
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
