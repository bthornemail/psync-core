import { describe, expect, it } from 'vitest';
import {
  normalizePointer,
  runRound,
  step,
  type PrivateState,
  type ProjectionFn,
  type PublicState,
} from '../src/index';

const sharedProjection: ProjectionFn = ({ U, line, residual }) => U.p + line * 7 + residual * 3;

const aState: PrivateState = { c: 0, b: [1, 0, 1, 1, 0, 1] };
const bState: PrivateState = { c: 0, b: [1, 0, 1, 1, 0, 1] };
const startState: PublicState = { p: 0, k: 0, c_pub: 0 };

describe('psync engine', () => {
  it('is deterministic for same inputs', () => {
    const first = step(startState, aState, bState, sharedProjection);
    const second = step(startState, aState, bState, sharedProjection);

    expect(first).toEqual(second);
  });

  it('commits and increments cursor when projections match', () => {
    const result = step(startState, aState, bState, sharedProjection);

    expect(result.status).toBe('COMMIT');
    expect(result.publicState.k).toBe(1);
    expect(result.publicState.p).toBe(result.pPrimeA);
    expect(result.pPrimeA).toBe(result.pPrimeB);
  });

  it('fails without mutating public state when projections diverge', () => {
    const failProjection: ProjectionFn = ({ line }) => (line === 1 ? 10 : 20);
    const mismatchA: PrivateState = { c: 0, b: [1, 0, 0, 0, 0, 0] };
    const mismatchB: PrivateState = { c: 0, b: [0, 0, 0, 0, 0, 0] };
    const initial: PublicState = { p: 5, k: 0, c_pub: 0 };

    const result = step(initial, mismatchA, mismatchB, failProjection);

    expect(result.status).toBe('FAIL');
    expect(result.publicState).toEqual(initial);
    expect(result.pPrimeA).not.toBe(result.pPrimeB);
  });

  it('returns COMPLETE at terminal commit (k=5 -> 6)', () => {
    const terminal: PublicState = { p: 9, k: 5, c_pub: 0 };
    const result = step(terminal, aState, bState, sharedProjection);

    expect(result.status).toBe('COMPLETE');
    expect(result.publicState.k).toBe(6);
  });

  it('normalizes projection outputs into [0..239]', () => {
    const wrapProjection: ProjectionFn = () => -1;
    const result = step(startState, aState, bState, wrapProjection);

    expect(result.status).toBe('COMMIT');
    expect(result.publicState.p).toBe(239);
    expect(normalizePointer(481)).toBe(1);
  });

  it('does not expose private fields in step result', () => {
    const result = step(startState, aState, bState, sharedProjection);

    expect('privateA' in result).toBe(false);
    expect('privateB' in result).toBe(false);
    expect('lineA' in result).toBe(false);
    expect('lineB' in result).toBe(false);
  });

  it('runRound stops on first fail and keeps append-only trace', () => {
    const failAtK2: ProjectionFn = ({ U, line }) => {
      if (U.k < 2) {
        return 100;
      }
      return line === 1 ? 111 : 222;
    };

    const privateA: PrivateState = { c: 0, b: [0, 0, 1, 0, 0, 0] };
    const privateB: PrivateState = { c: 0, b: [0, 0, 0, 0, 0, 0] };

    const result = runRound({
      initialPublicState: startState,
      privateA,
      privateB,
      projection: failAtK2,
    });

    expect(result.status).toBe('FAIL');
    expect(result.trace.length).toBe(3);
    expect(result.publicState.k).toBe(2);
  });

  it('runRound computes next round state with receipt when provided', () => {
    const result = runRound({
      initialPublicState: startState,
      privateA: aState,
      privateB: bState,
      projection: sharedProjection,
      receipt: (pFinal) => (pFinal % 2 === 0 ? 0 : 1),
    });

    expect(result.status).toBe('COMPLETE');
    expect(result.trace.length).toBe(7);
    expect(result.publicState.k).toBe(6);
    expect(result.nextRoundState).toEqual({
      p: result.publicState.p,
      k: 0,
      c_pub: result.publicState.p % 2 === 0 ? 0 : 1,
    });
  });

  it('runRound keeps c_pub unchanged when receipt is omitted', () => {
    const initial: PublicState = { p: 11, k: 0, c_pub: 1 };
    const result = runRound({
      initialPublicState: initial,
      privateA: aState,
      privateB: bState,
      projection: sharedProjection,
    });

    expect(result.status).toBe('COMPLETE');
    expect(result.nextRoundState?.c_pub).toBe(1);
  });
});
