import { Container, Graphics, Text } from 'pixi.js';

interface Item {
  obj: Container;
  life: number;
  ttl: number;
  tick?: (o: Container, k: number, dt: number) => void;
}

export class FxLayer {
  container = new Container();
  private items: Item[] = [];

  addDamage(x: number, y: number, amount: number, crit: boolean): void {
    const t = new Text({
      text: crit ? `${amount}!` : `${amount}`,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: crit ? 30 : 22,
        fontWeight: '800',
        fill: crit ? 0xfbbf24 : 0xffffff,
        stroke: { color: 0x1e293b, width: 4 },
      },
    });
    t.anchor.set(0.5);
    t.position.set(x + (Math.random() * 26 - 13), y);
    this.container.addChild(t);
    this.items.push({
      obj: t,
      life: 0,
      ttl: crit ? 760 : 560,
      tick: (o, k, dt) => {
        o.y -= 0.055 * dt * (1 - k * 0.4);
        o.alpha = 1 - k * k;
        if (crit) o.scale.set(1 + 0.25 * Math.sin(k * Math.PI));
      },
    });
  }

  addText(x: number, y: number, text: string, color = 0x22d3ee, size = 22): void {
    const t = new Text({
      text,
      style: { fontFamily: 'system-ui, sans-serif', fontSize: size, fontWeight: '800', fill: color, stroke: { color: 0x0f172a, width: 4 } },
    });
    t.anchor.set(0.5);
    t.position.set(x, y);
    this.container.addChild(t);
    this.items.push({ obj: t, life: 0, ttl: 700, tick: (o, k, dt) => { o.y -= 0.09 * dt; o.alpha = 1 - k; } });
  }

  addSlash(x: number, y: number, dir: 1 | -1, color = 0xffffff, big = false): void {
    const g = new Graphics();
    const r = big ? 54 : 40;
    g.arc(0, 0, r, -Math.PI * 0.42, Math.PI * 0.42);
    g.stroke({ width: big ? 9 : 6, color, alpha: 0.95 });
    const c = new Container();
    c.addChild(g);
    c.position.set(x, y);
    c.scale.x = dir;
    c.rotation = dir > 0 ? -0.25 : 0.25;
    this.container.addChild(c);
    this.items.push({
      obj: c,
      life: 0,
      ttl: 190,
      tick: (o, k) => {
        o.alpha = 1 - k;
        o.scale.set(dir * (1 + k * 0.35), 1 + k * 0.35);
      },
    });
  }

  addSpark(x: number, y: number, count = 8, color = 0xffe08a): void {
    for (let i = 0; i < count; i++) {
      const g = new Graphics();
      const s = 2 + Math.random() * 3;
      g.rect(-s / 2, -s / 2, s, s).fill(color);
      const a = Math.random() * Math.PI * 2;
      const speed = 0.06 + Math.random() * 0.16;
      g.position.set(x, y);
      this.container.addChild(g);
      let vx = Math.cos(a) * speed;
      let vy = Math.sin(a) * speed - 0.08;
      this.items.push({
        obj: g,
        life: 0,
        ttl: 320 + Math.random() * 220,
        tick: (o, k, dt) => {
          o.x += vx * dt;
          o.y += vy * dt;
          vy += 0.00035 * dt;
          vx *= 0.995;
          o.alpha = 1 - k;
        },
      });
    }
  }

  addRing(x: number, y: number, color = 0xef4444, radius = 120): void {
    const g = new Graphics();
    g.circle(0, 0, radius).stroke({ width: 5, color, alpha: 0.9 });
    g.position.set(x, y);
    this.container.addChild(g);
    this.items.push({
      obj: g,
      life: 0,
      ttl: 420,
      tick: (o, k) => {
        o.alpha = 1 - k;
        o.scale.set(0.6 + k * 0.8);
      },
    });
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.life += dt;
      const k = Math.min(1, it.life / it.ttl);
      it.tick?.(it.obj, k, dt);
      if (it.life >= it.ttl) {
        it.obj.destroy({ children: true });
        this.items.splice(i, 1);
      }
    }
  }

  clear(): void {
    for (const it of this.items) it.obj.destroy({ children: true });
    this.items = [];
  }
}
