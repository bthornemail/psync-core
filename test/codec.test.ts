import { describe, expect, it } from 'vitest';
import { exportSnapshotJson, importSnapshotJson } from '../src/codec';

describe('psync snapshot codec', () => {
  it('exports then imports a valid snapshot', () => {
    const json = exportSnapshotJson({
      receiptEnabled: true,
      status: 'RUNNING',
      publicState: { p: 12, k: 1, c_pub: 1 },
      privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      privateB: { c: 1, b: [1, 0, 1, 0, 1, 0] },
      trace: [0, 12],
      nextRoundState: null,
    });

    const parsed = importSnapshotJson(json);

    expect(parsed.format).toBe('psync.snapshot.v1');
    expect(parsed.projectionId).toBe('default.v1');
    expect(parsed.status).toBe('RUNNING');
    expect(parsed.publicState.p).toBe(12);
  });

  it('supports custom projection ids', () => {
    const json = exportSnapshotJson(
      {
        receiptEnabled: false,
        status: 'IDLE',
        publicState: { p: 5, k: 0, c_pub: 0 },
        privateA: { c: 0, b: [0, 0, 0, 0, 0, 0] },
        privateB: { c: 0, b: [0, 0, 0, 0, 0, 0] },
        trace: [5],
        nextRoundState: null,
      },
      { projectionId: 'custom.hash.v2' },
    );

    const parsed = importSnapshotJson(json);
    expect(parsed.projectionId).toBe('custom.hash.v2');
  });

  it('rejects invalid snapshot payload', () => {
    const raw = JSON.stringify({
      format: 'psync.snapshot.v1',
      projectionId: 'default.v1',
      createdAt: 'not-a-date',
      receiptEnabled: false,
      status: 'IDLE',
      publicState: { p: 0, k: 0, c_pub: 0 },
      privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      privateB: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      trace: [0],
      nextRoundState: null,
    });

    expect(() => importSnapshotJson(raw)).toThrowError('Invalid createdAt timestamp.');
  });

  it('rejects malformed object shape with stable error', () => {
    const raw = JSON.stringify({
      format: 'psync.snapshot.v1',
      projectionId: 'default.v1',
      createdAt: new Date().toISOString(),
      receiptEnabled: false,
      status: 'IDLE',
      privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      privateB: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      trace: [0],
      nextRoundState: null,
    });

    expect(() => importSnapshotJson(raw)).toThrowError('Invalid public state: expected object.');
  });

  it('rejects protocol invariant mismatches for complete snapshots', () => {
    const raw = JSON.stringify({
      format: 'psync.snapshot.v1',
      projectionId: 'default.v1',
      createdAt: new Date().toISOString(),
      receiptEnabled: true,
      status: 'COMPLETE',
      publicState: { p: 12, k: 2, c_pub: 0 },
      privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      privateB: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      trace: [0, 12, 12],
      nextRoundState: null,
    });

    expect(() => importSnapshotJson(raw)).toThrowError('Invalid COMPLETE snapshot: expected k=6.');
  });

  it('rejects protocol invariant mismatches for trace length', () => {
    const raw = JSON.stringify({
      format: 'psync.snapshot.v1',
      projectionId: 'default.v1',
      createdAt: new Date().toISOString(),
      receiptEnabled: false,
      status: 'RUNNING',
      publicState: { p: 12, k: 2, c_pub: 1 },
      privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      privateB: { c: 0, b: [1, 0, 1, 0, 1, 0] },
      trace: [0, 12],
      nextRoundState: null,
    });

    expect(() => importSnapshotJson(raw)).toThrowError('Invalid trace length=2. Expected 3 for k=2.');
  });
});
