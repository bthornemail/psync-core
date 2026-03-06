import { validatePrivateState, validatePublicState } from './engine';
import {
  DEFAULT_PROJECTION_ID,
  PSYNC_P_SIZE,
  PSYNC_PRIVATE_BITS,
  type ExportableSnapshotV1,
  type ProtocolSnapshotV1,
  type SessionStatus,
} from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isSessionStatus(value: unknown): value is SessionStatus {
  return value === 'IDLE' || value === 'RUNNING' || value === 'FAIL' || value === 'COMPLETE';
}

function validateTrace(trace: unknown): asserts trace is number[] {
  if (!Array.isArray(trace)) {
    throw new Error('Invalid trace: expected array.');
  }

  for (const p of trace) {
    if (!Number.isInteger(p) || p < 0 || p >= PSYNC_P_SIZE) {
      throw new Error(`Invalid trace pointer value=${String(p)}.`);
    }
  }
}

function validateProtocolInvariant(snapshot: ProtocolSnapshotV1): void {
  if (snapshot.trace.length === 0) {
    throw new Error('Invalid trace: expected at least one pointer.');
  }

  const expectedTraceLength = snapshot.publicState.k + 1;
  if (snapshot.trace.length !== expectedTraceLength) {
    throw new Error(
      `Invalid trace length=${snapshot.trace.length}. Expected ${expectedTraceLength} for k=${snapshot.publicState.k}.`,
    );
  }

  if (snapshot.trace[snapshot.trace.length - 1] !== snapshot.publicState.p) {
    throw new Error('Invalid trace: final pointer must equal publicState.p.');
  }

  if (snapshot.status === 'RUNNING' && snapshot.nextRoundState !== null) {
    throw new Error('Invalid RUNNING snapshot: nextRoundState must be null.');
  }

  if (snapshot.status === 'FAIL' && snapshot.nextRoundState !== null) {
    throw new Error('Invalid FAIL snapshot: nextRoundState must be null.');
  }

  if (snapshot.status === 'COMPLETE') {
    if (snapshot.publicState.k !== PSYNC_PRIVATE_BITS) {
      throw new Error(`Invalid COMPLETE snapshot: expected k=${PSYNC_PRIVATE_BITS}.`);
    }
    if (snapshot.nextRoundState === null) {
      throw new Error('Invalid COMPLETE snapshot: nextRoundState is required.');
    }
    if (snapshot.nextRoundState.k !== 0) {
      throw new Error('Invalid COMPLETE snapshot: nextRoundState.k must be 0.');
    }
  }

  if (snapshot.status === 'IDLE') {
    if (snapshot.publicState.k !== 0) {
      throw new Error('Invalid IDLE snapshot: publicState.k must be 0.');
    }
    if (snapshot.nextRoundState !== null) {
      throw new Error('Invalid IDLE snapshot: nextRoundState must be null.');
    }
  }
}

export function validateSnapshot(snapshot: unknown): asserts snapshot is ProtocolSnapshotV1 {
  if (!isRecord(snapshot)) {
    throw new Error('Invalid snapshot: expected object root.');
  }

  if (snapshot.format !== 'psync.snapshot.v1') {
    throw new Error(`Unsupported snapshot format=${snapshot.format}.`);
  }

  if (typeof snapshot.projectionId !== 'string' || snapshot.projectionId.trim() === '') {
    throw new Error('Invalid projectionId: expected non-empty string.');
  }

  if (!isSessionStatus(snapshot.status)) {
    throw new Error(`Invalid status=${String(snapshot.status)}.`);
  }

  if (typeof snapshot.createdAt !== 'string' || Number.isNaN(Date.parse(snapshot.createdAt))) {
    throw new Error('Invalid createdAt timestamp.');
  }

  if (typeof snapshot.receiptEnabled !== 'boolean') {
    throw new Error('Invalid receiptEnabled flag.');
  }

  validatePublicState(snapshot.publicState);
  validatePrivateState(snapshot.privateA);
  validatePrivateState(snapshot.privateB);
  validateTrace(snapshot.trace);

  if (snapshot.nextRoundState !== null) {
    validatePublicState(snapshot.nextRoundState);
  }

  validateProtocolInvariant(snapshot as unknown as ProtocolSnapshotV1);
}

export function exportSnapshotJson(
  snapshot: ExportableSnapshotV1,
  options: { projectionId?: string; createdAt?: string } = {},
): string {
  const normalized: ProtocolSnapshotV1 = {
    ...snapshot,
    format: 'psync.snapshot.v1',
    projectionId: options.projectionId ?? DEFAULT_PROJECTION_ID,
    createdAt: options.createdAt ?? new Date().toISOString(),
  };

  validateSnapshot(normalized);
  return `${JSON.stringify(normalized, null, 2)}\n`;
}

export function importSnapshotJson(raw: string): ProtocolSnapshotV1 {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Snapshot JSON parse failed.');
  }

  validateSnapshot(parsed);
  return parsed;
}
