import {
  PSYNC_P_SIZE,
  PSYNC_PRIVATE_BITS,
  type Bit,
  type Cursor,
  type PrivateState,
  type ProjectionFn,
  type PublicState,
  type RunRoundParams,
  type RunRoundResult,
  type StepResult,
} from './types';

export function normalizePointer(value: number): number {
  return ((value % PSYNC_P_SIZE) + PSYNC_P_SIZE) % PSYNC_P_SIZE;
}

export function isBit(value: number): value is Bit {
  return value === 0 || value === 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function validatePublicState(state: unknown): asserts state is PublicState {
  if (!isRecord(state)) {
    throw new Error('Invalid public state: expected object.');
  }

  const p = state.p;
  const k = state.k;
  const cPub = state.c_pub;

  if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p >= PSYNC_P_SIZE) {
    throw new Error(`Invalid pointer p=${String(p)}. Expected integer in [0, ${PSYNC_P_SIZE - 1}].`);
  }

  if (typeof k !== 'number' || !Number.isInteger(k) || k < 0 || k > PSYNC_PRIVATE_BITS) {
    throw new Error(`Invalid cursor k=${String(k)}. Expected integer in [0, ${PSYNC_PRIVATE_BITS}].`);
  }

  if (typeof cPub !== 'number' || !isBit(cPub)) {
    throw new Error(`Invalid public centroid bit c_pub=${String(cPub)}.`);
  }
}

export function validatePrivateState(state: unknown): asserts state is PrivateState {
  if (!isRecord(state)) {
    throw new Error('Invalid private state: expected object.');
  }

  if (!Array.isArray(state.b)) {
    throw new Error('Invalid private bits: expected array.');
  }

  const c = state.c;
  const b = state.b;

  if (typeof c !== 'number' || !isBit(c)) {
    throw new Error(`Invalid private centroid bit c=${String(c)}.`);
  }

  if (b.length !== PSYNC_PRIVATE_BITS) {
    throw new Error(`Invalid private bits length=${b.length}. Expected ${PSYNC_PRIVATE_BITS}.`);
  }

  for (const bit of b) {
    if (!isBit(bit)) {
      throw new Error(`Invalid private bit value=${bit}.`);
    }
  }
}

function xorBit(a: Bit, b: Bit): Bit {
  return (a ^ b) as Bit;
}

function clonePublicState(state: PublicState): PublicState {
  return { ...state };
}

export function step(
  U: PublicState,
  a: PrivateState,
  b: PrivateState,
  projection: ProjectionFn,
): StepResult {
  validatePublicState(U);
  validatePrivateState(a);
  validatePrivateState(b);

  if (U.k === PSYNC_PRIVATE_BITS) {
    return {
      status: 'COMPLETE',
      publicState: clonePublicState(U),
      pPrimeA: U.p,
      pPrimeB: U.p,
    };
  }

  const lineA = a.b[U.k];
  const residualA = xorBit(a.c, U.c_pub);
  const lineB = b.b[U.k];
  const residualB = xorBit(b.c, U.c_pub);

  const pPrimeA = normalizePointer(projection({ U, line: lineA, residual: residualA }));
  const pPrimeB = normalizePointer(projection({ U, line: lineB, residual: residualB }));

  if (pPrimeA !== pPrimeB) {
    return {
      status: 'FAIL',
      publicState: clonePublicState(U),
      pPrimeA,
      pPrimeB,
    };
  }

  const nextK = (U.k + 1) as Cursor;
  const nextState: PublicState = {
    p: pPrimeA,
    k: nextK,
    c_pub: U.c_pub,
  };

  return {
    status: nextK === PSYNC_PRIVATE_BITS ? 'COMPLETE' : 'COMMIT',
    publicState: nextState,
    pPrimeA,
    pPrimeB,
  };
}

export function runRound({
  initialPublicState,
  privateA,
  privateB,
  projection,
  receipt,
}: RunRoundParams): RunRoundResult {
  validatePublicState(initialPublicState);
  validatePrivateState(privateA);
  validatePrivateState(privateB);

  const trace: number[] = [initialPublicState.p];
  let current = clonePublicState(initialPublicState);

  while (true) {
    const hadPendingStep = current.k < PSYNC_PRIVATE_BITS;
    const result = step(current, privateA, privateB, projection);

    if (result.status === 'FAIL') {
      return {
        status: 'FAIL',
        publicState: result.publicState,
        trace,
      };
    }

    current = result.publicState;

    if (hadPendingStep) {
      trace.push(current.p);
    }

    if (result.status === 'COMMIT') {
      continue;
    }

    const nextCPub = receipt ? receipt(current.p) : current.c_pub;
    if (!isBit(nextCPub)) {
      throw new Error(`Invalid receipt centroid bit c_pub=${String(nextCPub)}.`);
    }

    const nextRoundState: PublicState = {
      p: current.p,
      k: 0,
      c_pub: nextCPub,
    };

    return {
      status: 'COMPLETE',
      publicState: current,
      trace,
      nextRoundState,
    };
  }
}
