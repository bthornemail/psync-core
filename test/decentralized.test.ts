import { describe, expect, it } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  appendProjectionStepEventToLog,
  appendEnvelopeToLog,
  createProjectionStepEventV1,
  createEmptyEventLog,
  createSignedEnvelopeV1,
  exportEventLogNdjson,
  exportProjectionStepLogNdjson,
  importEventLogNdjson,
  importProjectionStepLogNdjson,
  projectionStepEventsFromRound,
  replayEventLog,
  reduceProjectionPointerState,
  reducePsyncProjectionState,
  runTwoPartyRoundV1,
  seedPointerV1,
  signAndAppendEnvelopeToLog,
  verifyEventLog,
  verifySignedEnvelopeV1,
  writeEventLogNdjson,
  writeProjectionStepLogNdjson,
  readEventLogNdjson,
  readProjectionStepLogNdjson,
  type AppendOnlyEventLog,
  type PsyncProjectionStepEventV1,
  type Private7,
  type PublicState,
  type Public241,
  type PsyncProjectionEventV1,
} from '../src/index';

function testKeyPair(): { privateKeyPem: string; publicKeyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  };
}

describe('decentralized sync primitives', () => {
  it('signs and verifies envelope', () => {
    const keys = testKeyPair();
    const envelope = createSignedEnvelopeV1({
      payload: { type: 'note', value: 'hello' },
      actorId: 'node-a',
      seq: 1,
      prevHash: null,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    });

    expect(() => verifySignedEnvelopeV1(envelope)).not.toThrow();
  });

  it('rejects tampered payload', () => {
    const keys = testKeyPair();
    const envelope = createSignedEnvelopeV1({
      payload: { type: 'counter', n: 1 },
      actorId: 'node-a',
      seq: 1,
      prevHash: null,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    });

    const tampered = {
      ...envelope,
      payload: { type: 'counter', n: 2 },
    };

    expect(() => verifySignedEnvelopeV1(tampered)).toThrowError('Envelope payload hash mismatch.');
  });

  it('appends envelopes with strict sequence/hash chain', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<{ n: number }>();

    const first = createSignedEnvelopeV1({
      payload: { n: 1 },
      actorId: 'node-a',
      seq: 1,
      prevHash: null,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    });

    log = appendEnvelopeToLog(log, first);
    const firstHash = log.entries[0].envelopeHash;

    const second = createSignedEnvelopeV1({
      payload: { n: 2 },
      actorId: 'node-a',
      seq: 2,
      prevHash: firstHash,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:01.000Z',
    });

    log = appendEnvelopeToLog(log, second);
    expect(log.entries).toHaveLength(2);
    expect(() => verifyEventLog(log)).not.toThrow();
  });

  it('replays deterministic state over append-only log', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<{ add: number }>();

    const first = createSignedEnvelopeV1({
      payload: { add: 2 },
      actorId: 'node-a',
      seq: 1,
      prevHash: null,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    });
    log = appendEnvelopeToLog(log, first);

    const second = createSignedEnvelopeV1({
      payload: { add: 5 },
      actorId: 'node-a',
      seq: 2,
      prevHash: log.entries[0].envelopeHash,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:01.000Z',
    });
    log = appendEnvelopeToLog(log, second);

    const result = replayEventLog(log, 10, (state, payload) => state + payload.add);
    expect(result).toBe(17);
  });

  it('replays psync round-result payloads to projected public state', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<PsyncProjectionEventV1>();

    const round1: PsyncProjectionEventV1 = {
      type: 'psync.round-result.v1',
      result: {
        status: 'COMPLETE',
        publicState: { p: 50, k: 6, c_pub: 0 },
        trace: [0, 10, 20, 30, 40, 45, 50],
        nextRoundState: { p: 50, k: 0, c_pub: 1 },
      },
    };

    const round2: PsyncProjectionEventV1 = {
      type: 'psync.round-result.v1',
      result: {
        status: 'FAIL',
        publicState: { p: 71, k: 2, c_pub: 1 },
        trace: [50, 61, 71],
      },
    };

    const first = createSignedEnvelopeV1({
      payload: round1,
      actorId: 'node-a',
      seq: 1,
      prevHash: null,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    });
    log = appendEnvelopeToLog(log, first);

    const second = createSignedEnvelopeV1({
      payload: round2,
      actorId: 'node-a',
      seq: 2,
      prevHash: log.entries[0].envelopeHash,
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:01.000Z',
    });
    log = appendEnvelopeToLog(log, second);

    const finalState = replayEventLog(log, null as PublicState | null, (state, payload) =>
      reducePsyncProjectionState(state, payload),
    );
    expect(finalState).toEqual({ p: 71, k: 2, c_pub: 1 });
  });

  it('signAndAppendEnvelopeToLog auto-derives seq/prevHash', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<{ n: number }>();

    const first = signAndAppendEnvelopeToLog(log, {
      payload: { n: 10 },
      actorId: 'node-a',
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    });
    log = first.log;

    const second = signAndAppendEnvelopeToLog(log, {
      payload: { n: 11 },
      actorId: 'node-a',
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:01.000Z',
    });
    log = second.log;

    expect(log.entries).toHaveLength(2);
    expect(log.entries[0].envelope.metadata.seq).toBe(1);
    expect(log.entries[1].envelope.metadata.seq).toBe(2);
    expect(log.entries[1].envelope.metadata.prevHash).toBe(log.entries[0].envelopeHash);
    expect(() => verifyEventLog(log)).not.toThrow();
  });

  it('appends and replays projection-step events from a two-party round', () => {
    const keys = testKeyPair();
    const ring = Array.from({ length: 240 }, (_, i) => i % 256);
    const a: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const b: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const pub: Public241 = { center: 1, pointer: seedPointerV1(ring, 1), ring };

    const round = runTwoPartyRoundV1(a, b, pub, { startTick: 1000 });
    expect(round.status).toBe('complete');

    const events = projectionStepEventsFromRound('round-001', round.traces);
    let log: AppendOnlyEventLog<PsyncProjectionStepEventV1> = createEmptyEventLog<PsyncProjectionStepEventV1>();

    for (let i = 0; i < events.length; i++) {
      const append = appendProjectionStepEventToLog(log, {
        roundId: events[i].roundId,
        step: events[i].step,
        actorId: 'node-a',
        privateKeyPem: keys.privateKeyPem,
        publicKeyPem: keys.publicKeyPem,
        createdAt: new Date(1710000000000 + i * 1000).toISOString(),
      });
      log = append.log;
    }

    expect(() => verifyEventLog(log)).not.toThrow();
    const pointer = replayEventLog(log, null as number | null, (state, payload) =>
      reduceProjectionPointerState(state, payload),
    );
    expect(pointer).toBe(round.publicState.pointer);
  });

  it('rejects invalid projection step event payloads', () => {
    expect(() =>
      createProjectionStepEventV1('round-x', {
        t: 1,
        k: 6 as 0,
        p_before: 0,
        p_after: 0,
        pub_center_before: 0,
        pub_ring_fingerprint: 'abcd1234',
        status: 'commit',
      }),
    ).toThrowError('Invalid projection step k=6.');
  });

  it('roundtrips generic event log NDJSON', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<{ v: number }>();
    log = signAndAppendEnvelopeToLog(log, {
      payload: { v: 1 },
      actorId: 'node-a',
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    }).log;
    log = signAndAppendEnvelopeToLog(log, {
      payload: { v: 2 },
      actorId: 'node-a',
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:01.000Z',
    }).log;

    const ndjson = exportEventLogNdjson(log);
    const imported = importEventLogNdjson<{ v: number }>(ndjson);
    expect(imported.entries).toHaveLength(2);
    expect(imported.entries[1].envelope.payload.v).toBe(2);
  });

  it('roundtrips projection-step NDJSON and replays pointer', () => {
    const keys = testKeyPair();
    const ring = Array.from({ length: 240 }, (_, i) => i % 256);
    const a: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const b: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const pub: Public241 = { center: 1, pointer: seedPointerV1(ring, 1), ring };
    const round = runTwoPartyRoundV1(a, b, pub, { startTick: 1000 });

    const events = projectionStepEventsFromRound('round-ndjson', round.traces);
    let log: AppendOnlyEventLog<PsyncProjectionStepEventV1> = createEmptyEventLog<PsyncProjectionStepEventV1>();
    for (let i = 0; i < events.length; i++) {
      log = appendProjectionStepEventToLog(log, {
        roundId: events[i].roundId,
        step: events[i].step,
        actorId: 'node-a',
        privateKeyPem: keys.privateKeyPem,
        publicKeyPem: keys.publicKeyPem,
        createdAt: new Date(1710000000000 + i * 1000).toISOString(),
      }).log;
    }

    const ndjson = exportProjectionStepLogNdjson(log);
    const imported = importProjectionStepLogNdjson(ndjson);
    const pointer = replayEventLog(imported, null as number | null, (state, payload) =>
      reduceProjectionPointerState(state, payload),
    );
    expect(pointer).toBe(round.publicState.pointer);
  });

  it('rejects malformed NDJSON', () => {
    const bad = '{"not":"an-entry"}\n';
    expect(() => importEventLogNdjson(bad)).toThrowError('Invalid NDJSON envelopeHash at line 1.');
  });

  it('writes and reads generic NDJSON log from file', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<{ v: number }>();
    log = signAndAppendEnvelopeToLog(log, {
      payload: { v: 3 },
      actorId: 'node-a',
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    }).log;

    const dir = mkdtempSync(join(tmpdir(), 'psync-core-'));
    const path = join(dir, 'generic.ndjson');
    try {
      writeEventLogNdjson(path, log);
      const readBack = readEventLogNdjson<{ v: number }>(path);
      expect(readBack.entries).toHaveLength(1);
      expect(readBack.entries[0].envelope.payload.v).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes and reads projection-step NDJSON log from file', () => {
    const keys = testKeyPair();
    const ring = Array.from({ length: 240 }, (_, i) => i % 256);
    const a: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const b: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const pub: Public241 = { center: 1, pointer: seedPointerV1(ring, 1), ring };
    const round = runTwoPartyRoundV1(a, b, pub, { startTick: 1000 });
    const events = projectionStepEventsFromRound('round-file', round.traces);
    let log: AppendOnlyEventLog<PsyncProjectionStepEventV1> = createEmptyEventLog<PsyncProjectionStepEventV1>();

    for (let i = 0; i < events.length; i++) {
      log = appendProjectionStepEventToLog(log, {
        roundId: events[i].roundId,
        step: events[i].step,
        actorId: 'node-a',
        privateKeyPem: keys.privateKeyPem,
        publicKeyPem: keys.publicKeyPem,
        createdAt: new Date(1710000000000 + i * 1000).toISOString(),
      }).log;
    }

    const dir = mkdtempSync(join(tmpdir(), 'psync-core-'));
    const path = join(dir, 'projection.ndjson');
    try {
      writeProjectionStepLogNdjson(path, log);
      const readBack = readProjectionStepLogNdjson(path);
      const pointer = replayEventLog(readBack, null as number | null, (state, payload) =>
        reduceProjectionPointerState(state, payload),
      );
      expect(pointer).toBe(round.publicState.pointer);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
