export type SyncBit = 0 | 1;

export interface Private7 {
  center: SyncBit;
  outer: [SyncBit, SyncBit, SyncBit, SyncBit, SyncBit, SyncBit];
}

export interface Public241 {
  center: SyncBit;
  pointer: number;
  ring: number[];
}

export type SyncStepStatus = 'commit' | 'fail';

export interface StepTraceRecordV1 {
  t: number;
  k: 0 | 1 | 2 | 3 | 4 | 5;
  p_before: number;
  p_after: number;
  pub_center_before: SyncBit;
  pub_ring_fingerprint: string;
  status: SyncStepStatus;
}

export interface StepResultV1 {
  status: SyncStepStatus;
  pA: number;
  pB: number;
  publicState: Public241;
  trace: StepTraceRecordV1;
}

export interface RoundResultV1 {
  status: 'complete' | 'fail';
  publicState: Public241;
  traces: StepTraceRecordV1[];
  failedAtK?: 0 | 1 | 2 | 3 | 4 | 5;
}

function isBit(value: number): value is SyncBit {
  return value === 0 || value === 1;
}

function normalize240(value: number): number {
  return ((value % 240) + 240) % 240;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

function nextCoprime240(start: number): number {
  let x = normalize240(start);
  if (x === 0) {
    x = 1;
  }
  for (let i = 0; i < 240; i++) {
    if (gcd(x, 240) === 1) {
      return x;
    }
    x = normalize240(x + 1);
    if (x === 0) {
      x = 1;
    }
  }
  throw new Error('Could not find coprime stride in Z_240.');
}

export function validatePublicRingField(ring: number[]): void {
  if (!Array.isArray(ring) || ring.length !== 240) {
    throw new Error('Invalid public ring: expected exactly 240 entries.');
  }
  for (const value of ring) {
    if (!Number.isInteger(value) || value < 0 || value > 255) {
      throw new Error(`Invalid public ring value=${String(value)}. Expected integer in [0,255].`);
    }
  }
}

export function validatePrivate7(priv: Private7): void {
  if (!isBit(priv.center)) {
    throw new Error('Invalid private centroid bit.');
  }
  if (!Array.isArray(priv.outer) || priv.outer.length !== 6) {
    throw new Error('Invalid private outer bits: expected 6 entries.');
  }
  for (const bit of priv.outer) {
    if (!isBit(bit)) {
      throw new Error(`Invalid private outer bit=${String(bit)}.`);
    }
  }
}

export function seedPointerV1(ring: number[], publicCenter: SyncBit): number {
  validatePublicRingField(ring);
  if (!isBit(publicCenter)) {
    throw new Error('Invalid public centroid bit.');
  }
  const sum = ring.reduce((acc, value) => acc + value, 0);
  return normalize240(sum + 241 * publicCenter);
}

export function residualBitV1(privateCenter: SyncBit, publicCenter: SyncBit): SyncBit {
  return (privateCenter ^ publicCenter) as SyncBit;
}

export function deriveDeltaV1(
  ring: number[],
  k: 0 | 1 | 2 | 3 | 4 | 5,
  lineBit: SyncBit,
  residual: SyncBit,
): number {
  validatePublicRingField(ring);
  const anchor = 40 * k;
  let windowSum = 0;
  for (let j = 0; j < 8; j++) {
    windowSum += ring[(anchor + j) % 240];
  }
  const s = normalize240(windowSum + 17 * k);
  const raw = normalize240(s + 29 * lineBit + 31 * residual);
  return nextCoprime240(raw);
}

export function turnPointerV1(
  pointer: number,
  ring: number[],
  k: 0 | 1 | 2 | 3 | 4 | 5,
  lineBit: SyncBit,
  residual: SyncBit,
): number {
  const delta = deriveDeltaV1(ring, k, lineBit, residual);
  return normalize240(pointer + delta);
}

export function ringFingerprintV1(ring: number[]): string {
  validatePublicRingField(ring);
  let hash = 2166136261 >>> 0;
  for (const value of ring) {
    hash ^= value;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function runTwoPartyStepV1(
  t: number,
  k: 0 | 1 | 2 | 3 | 4 | 5,
  a: Private7,
  b: Private7,
  pub: Public241,
): StepResultV1 {
  validatePrivate7(a);
  validatePrivate7(b);
  validatePublicRingField(pub.ring);
  if (!isBit(pub.center)) {
    throw new Error('Invalid public centroid bit.');
  }
  if (!Number.isInteger(pub.pointer) || pub.pointer < 0 || pub.pointer > 239) {
    throw new Error('Invalid public pointer.');
  }

  const pBefore = pub.pointer;
  const rA = residualBitV1(a.center, pub.center);
  const rB = residualBitV1(b.center, pub.center);

  const pA = turnPointerV1(pBefore, pub.ring, k, a.outer[k], rA);
  const pB = turnPointerV1(pBefore, pub.ring, k, b.outer[k], rB);

  const status: SyncStepStatus = pA === pB ? 'commit' : 'fail';
  const pAfter = status === 'commit' ? pA : pBefore;

  const trace: StepTraceRecordV1 = {
    t,
    k,
    p_before: pBefore,
    p_after: pAfter,
    pub_center_before: pub.center,
    pub_ring_fingerprint: ringFingerprintV1(pub.ring),
    status,
  };

  return {
    status,
    pA,
    pB,
    publicState: { ...pub, pointer: pAfter },
    trace,
  };
}

export function runTwoPartyRoundV1(
  a: Private7,
  b: Private7,
  pub: Public241,
  options: { startTick?: number } = {},
): RoundResultV1 {
  let current = { ...pub, ring: [...pub.ring] };
  const traces: StepTraceRecordV1[] = [];
  const startTick = options.startTick ?? Date.now();

  for (let i = 0; i < 6; i++) {
    const k = i as 0 | 1 | 2 | 3 | 4 | 5;
    const step = runTwoPartyStepV1(startTick + i, k, a, b, current);
    traces.push(step.trace);

    if (step.status === 'fail') {
      return {
        status: 'fail',
        publicState: step.publicState,
        traces,
        failedAtK: k,
      };
    }

    current = step.publicState;
  }

  return {
    status: 'complete',
    publicState: current,
    traces,
  };
}
