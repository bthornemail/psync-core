import { describe, expect, it } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import {
  appendProjectionStepEventToLog,
  createEmptyEventLog,
  projectionStepEventsFromRound,
  runTwoPartyRoundV1,
  seedPointerV1,
  signAndAppendEnvelopeToLog,
  writeEventLogNdjson,
  writeProjectionStepLogNdjson,
  type AppendOnlyEventLog,
  type Private7,
  type PsyncProjectionStepEventV1,
  type Public241,
} from '../src/index';

const repoRoot = resolve(new URL('..', import.meta.url).pathname);

function testKeyPair(): { privateKeyPem: string; publicKeyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  };
}

function runCli(scriptPath: string, argPath: string): { status: number | null; stdout: string; stderr: string } {
  const proc = spawnSync(process.execPath, ['--import', 'tsx', scriptPath, argPath], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  return {
    status: proc.status,
    stdout: proc.stdout,
    stderr: proc.stderr,
  };
}

describe('cli scripts', () => {
  it('verify-ndjson validates a generic signed log file', () => {
    const keys = testKeyPair();
    let log = createEmptyEventLog<{ v: number }>();
    log = signAndAppendEnvelopeToLog(log, {
      payload: { v: 1 },
      actorId: 'node-a',
      privateKeyPem: keys.privateKeyPem,
      publicKeyPem: keys.publicKeyPem,
      createdAt: '2026-03-05T12:00:00.000Z',
    }).log;

    const dir = mkdtempSync(join(tmpdir(), 'psync-cli-'));
    const path = join(dir, 'generic.ndjson');
    try {
      writeEventLogNdjson(path, log);
      const result = runCli('scripts/verify-ndjson.ts', path);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('ok entries=1');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('replay-projection-ndjson returns final pointer', () => {
    const keys = testKeyPair();
    const ring = Array.from({ length: 240 }, (_, i) => i % 256);
    const a: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const b: Private7 = { center: 1, outer: [1, 0, 1, 0, 1, 0] };
    const pub: Public241 = { center: 1, pointer: seedPointerV1(ring, 1), ring };
    const round = runTwoPartyRoundV1(a, b, pub, { startTick: 1000 });
    const events = projectionStepEventsFromRound('round-cli', round.traces);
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

    const dir = mkdtempSync(join(tmpdir(), 'psync-cli-'));
    const path = join(dir, 'projection.ndjson');
    try {
      writeProjectionStepLogNdjson(path, log);
      const result = runCli('scripts/replay-projection-ndjson.ts', path);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`pointer=${round.publicState.pointer}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
