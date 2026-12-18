/** splitmix64 — 상태 64비트 정수 하나. 파이썬 구현과 비트 단위로 같다. */
import { BP } from './math';

const MASK64 = (1n << 64n) - 1n;

export class Rng {
  s: bigint;

  constructor(seed: number | bigint = 1) {
    this.s = BigInt(seed) & MASK64;
  }

  clone(): Rng {
    const r = new Rng(0);
    r.s = this.s;
    return r;
  }

  u64(): bigint {
    this.s = (this.s + 0x9e3779b97f4a7c15n) & MASK64;
    let z = this.s;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
    return z ^ (z >> 31n);
  }

  below(n: number): number {
    return Number(this.u64() % BigInt(n));
  }

  get state(): string {
    return this.s.toString();
  }

  set state(v: string) {
    this.s = BigInt(v) & MASK64;
  }
}

export function rngRoll(rng: Rng, chanceBp: number): boolean {
  if (chanceBp <= 0) return false;
  if (chanceBp >= BP) return true;
  return rng.below(BP) < chanceBp;
}

export function rngRange(rng: Rng, lo: number, hi: number): number {
  if (hi <= lo) return lo;
  return lo + rng.below(hi - lo + 1);
}
