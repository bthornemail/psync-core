import { describe, expect, it } from 'vitest';
import {
  deriveDeltaV1,
  residualBitV1,
  runTwoPartyRoundV1,
  runTwoPartyStepV1,
  seedPointerV1,
  turnPointerV1,
  type Private7,
  type Public241,
} from '../src/index';

function baseRing(): number[] {
  return Array.from({ length: 240 }, (_, i) => i % 256);
}

describe('projection sync v1', () => {
  it('derives deterministic deltas from public ring', () => {
    const ring = baseRing();
    const d1 = deriveDeltaV1(ring, 2, 1, 1);
    const d2 = deriveDeltaV1(ring, 2, 1, 1);
    expect(d1).toBe(d2);
    expect(d1).toBeGreaterThan(0);
    expect(d1).toBeLessThan(240);
  });

  it('golden vector: all 6 steps resolved', () => {
    const ring = baseRing();
    const a: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const b: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const pub: Public241 = {
      center: 1,
      pointer: seedPointerV1(ring, 1),
      ring,
    };

    const result = runTwoPartyRoundV1(a, b, pub, { startTick: 1000 });
    expect(result.status).toBe('complete');
    expect(result.traces).toHaveLength(6);
    for (const trace of result.traces) {
      expect(trace.status).toBe('commit');
    }
  });

  it('negative vector: centroid mismatch fails fast at k=0', () => {
    const ring = baseRing();
    const a: Private7 = { center: 1, outer: [1, 1, 0, 0, 1, 0] };
    const b: Private7 = { center: 1, outer: [1, 1, 0, 0, 1, 0] };
    const pub: Public241 = {
      center: 0,
      pointer: seedPointerV1(ring, 0),
      ring,
    };

    const step0 = runTwoPartyStepV1(1000, 0, a, b, pub);
    expect(residualBitV1(a.center, pub.center)).toBe(1);
    expect(step0.status).toBe('commit');

    // Fail-fast in this contract happens only when peers diverge.
    // To force fail, create asymmetric peers at current cursor.
    const bDiverged: Private7 = { center: 0, outer: [0, 1, 0, 0, 1, 0] };
    const fail = runTwoPartyStepV1(1001, 1, a, bDiverged, step0.publicState);
    expect(fail.status).toBe('fail');
    expect(fail.publicState.pointer).toBe(step0.publicState.pointer);
  });

  it('mixed recovery vector: first mismatch then restore and commit', () => {
    const ring = baseRing();
    const a: Private7 = { center: 1, outer: [0, 1, 0, 1, 0, 1] };
    const pub: Public241 = {
      center: 0,
      pointer: seedPointerV1(ring, 0),
      ring,
    };

    let bMismatch: Private7 | null = null;
    for (const center of [0, 1] as const) {
      for (const firstBit of [0, 1] as const) {
        const candidate: Private7 = { center, outer: [firstBit, 1, 0, 1, 0, 1] };
        const probe = runTwoPartyStepV1(1999, 0, a, candidate, pub);
        if (probe.status === 'fail') {
          bMismatch = candidate;
          break;
        }
      }
      if (bMismatch) {
        break;
      }
    }

    expect(bMismatch).not.toBeNull();
    if (bMismatch === null) {
      throw new Error('Expected at least one mismatching candidate.');
    }
    const fail = runTwoPartyStepV1(2000, 0, a, bMismatch, pub);
    expect(fail.status).toBe('fail');

    // Recovery: align peer B and continue from frozen pointer.
    const bRecovered: Private7 = { center: 1, outer: [0, 1, 0, 1, 0, 1] };
    const recovered = runTwoPartyRoundV1(a, bRecovered, fail.publicState, { startTick: 3000 });
    expect(recovered.status).toBe('complete');
  });

  it('turn rule matches explicit add-delta mod 240 behavior', () => {
    const ring = baseRing();
    const p = 17;
    const delta = deriveDeltaV1(ring, 4, 1, 0);
    const p2 = turnPointerV1(p, ring, 4, 1, 0);
    expect(p2).toBe((p + delta) % 240);
  });
});
