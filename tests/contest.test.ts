import { describe, expect, it } from 'vitest';
import { contestOdds } from '../src/engine/agents/perception';
import { DEFAULT_CONFIG } from '../src/engine';

describe('contienda de Tullock y defensa mutua', () => {
  const g = DEFAULT_CONFIG.contest.contestExponent;

  it('fuerzas iguales → 50 %', () => {
    expect(contestOdds(1, 1, g)).toBeCloseTo(0.5, 12);
  });

  it('es monótona en el poder de ataque y de defensa', () => {
    expect(contestOdds(2, 1, g)).toBeGreaterThan(contestOdds(1.5, 1, g));
    expect(contestOdds(1, 2, g)).toBeLessThan(contestOdds(1, 1.5, g));
  });

  it('con n defensores iguales P = 1 / (1 + (1 + n·h)^γ)', () => {
    const h = DEFAULT_CONFIG.contest.helperPowerFactor;
    for (let n = 0; n <= 4; n++) {
      const D = 1 + n * h;
      expect(contestOdds(1, D, g)).toBeCloseTo(1 / (1 + Math.pow(D, g)), 12);
    }
  });

  it('existe un número de defensores n* a partir del cual robar a un igual no compensa', () => {
    const c = DEFAULT_CONFIG.contest;
    const loot = 20 * c.lootFraction * (1 - c.deadweightLoss) * DEFAULT_CONFIG.body.digestEfficiency; // botín típico en energía
    const ev = (n: number) => {
      const P = contestOdds(1, 1 + n * c.helperPowerFactor, g);
      return P * loot - c.strikeCost - (1 - P) * c.injuryScale * 0.5 * c.injuryEnergyCost;
    };
    expect(ev(0)).toBeGreaterThan(0); // contra un aislado con reservas, robar paga
    let nStar = -1;
    for (let n = 0; n <= 10; n++) if (ev(n) < 0) {
      nStar = n;
      break;
    }
    expect(nStar).toBeGreaterThan(0);
    expect(nStar).toBeLessThanOrEqual(6);
  });
});
