import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PSYNCCORE_WAVE30_ADAPTER_ID,
  PSYNCCORE_WAVE31_ADAPTER_ID,
  decodeWave30UartPacketsV0,
  verifyWave31ParityV0,
} from '../src/index';

interface FixtureManifest {
  v: string;
  refs: string[];
}

const repoRoot = resolve(new URL('..', import.meta.url).pathname);
const manifestPath = resolve(repoRoot, 'test/fixtures/wave-compat/wave30-wave31-fixture-manifest.json');

function readFixtureManifest(): FixtureManifest {
  const raw = readFileSync(manifestPath, 'utf8');
  return JSON.parse(raw) as FixtureManifest;
}

function readNdjson(path: string): unknown[] {
  const raw = readFileSync(path, 'utf8');
  const lines = raw.trim().split('\n').filter((line) => line.length > 0);
  return lines.map((line) => JSON.parse(line) as unknown);
}

function fixturePathFromManifest(manifest: FixtureManifest, suffix: string): string {
  const rel = manifest.refs.find((x) => x.endsWith(suffix));
  if (!rel) {
    throw new Error(`missing fixture suffix in manifest: ${suffix}`);
  }
  return resolve(repoRoot, rel);
}

function loadSurfaceRef(manifest: FixtureManifest): { v: string; digest: `sha256:${string}` } {
  const surfacePath = fixturePathFromManifest(manifest, 'evidence-surface.chords.v0.json');
  const surface = JSON.parse(readFileSync(surfacePath, 'utf8')) as { v: string; digest: string };
  return { v: surface.v, digest: surface.digest as `sha256:${string}` };
}

describe('wave-compat contract scaffold', () => {
  it('pins stable adapter ids', () => {
    expect(PSYNCCORE_WAVE30_ADAPTER_ID).toBe('psynccore.wave30.adapter.v0');
    expect(PSYNCCORE_WAVE31_ADAPTER_ID).toBe('psynccore.wave31.adapter.v0');
  });

  it('tracks wave fixture references for parity corpus alignment', () => {
    const manifest = readFixtureManifest();
    expect(manifest.v).toBe('psynccore.wave-compat.fixture-manifest.v0');
    expect(manifest.refs.length).toBeGreaterThan(0);

    for (const relPath of manifest.refs) {
      const absPath = resolve(repoRoot, relPath);
      expect(existsSync(absPath), `missing fixture reference: ${relPath}`).toBe(true);
    }
  });

  it('decodes wave30 uart bin to canonical packet records (golden parity)', () => {
    const manifest = readFixtureManifest();
    const binPath = fixturePathFromManifest(manifest, 'evidence-surface.uart.esp32.v0.bin');
    const ndjsonPath = fixturePathFromManifest(manifest, 'evidence-surface.uart.esp32.v0.ndjson');

    const uartBin = new Uint8Array(readFileSync(binPath));
    const expectedRows = readNdjson(ndjsonPath);
    const surfaceRef = loadSurfaceRef(manifest);

    const rows = decodeWave30UartPacketsV0({
      adapter_id: PSYNCCORE_WAVE30_ADAPTER_ID,
      mode: 'esp32.v0',
      frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0',
      surface_ref: surfaceRef,
      uart_bin: uartBin,
    });

    expect(rows).toEqual(expectedRows);
  });

  it('verifies wave31 parity artifacts against golden receipt and verify result', () => {
    const manifest = readFixtureManifest();
    const binPath = fixturePathFromManifest(manifest, 'evidence-surface.uart.esp32.v0.bin');
    const goldenReceiptPath = fixturePathFromManifest(manifest, 'hardware-decode-receipt.v0.json');
    const goldenVerifyPath = fixturePathFromManifest(manifest, 'frame-verify-result.v0.json');

    const uartBin = new Uint8Array(readFileSync(binPath));
    const surfaceRef = loadSurfaceRef(manifest);
    const goldenReceipt = JSON.parse(readFileSync(goldenReceiptPath, 'utf8')) as unknown;
    const goldenVerify = JSON.parse(readFileSync(goldenVerifyPath, 'utf8')) as unknown;

    const result = verifyWave31ParityV0({
      adapter_id: PSYNCCORE_WAVE30_ADAPTER_ID,
      mode: 'esp32.v0',
      frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0',
      surface_ref: surfaceRef,
      uart_bin: uartBin,
    });

    expect(result.adapter_id).toBe('psynccore.wave31.adapter.v0');
    expect(result.receipt).toEqual(goldenReceipt);
    expect(result.verify).toEqual(goldenVerify);
  });

  it('rejects wave31 must-reject bins in decode and verify paths', () => {
    const manifest = readFixtureManifest();
    const surfaceRef = loadSurfaceRef(manifest);
    const cases: Array<{ suffix: string; mode: 'esp32.v0' | 'esp32.crc8xor.v0'; marker: string }> = [
      { suffix: 'bad-header.bin', mode: 'esp32.v0', marker: 'version byte mismatch' },
      { suffix: 'truncated.bin', mode: 'esp32.v0', marker: 'packet framing mismatch' },
      { suffix: 'trailing-garbage.bin', mode: 'esp32.v0', marker: 'packet framing mismatch' },
      { suffix: 'wrong-length.bin', mode: 'esp32.v0', marker: 'packet framing mismatch' },
      { suffix: 'reordered.bin', mode: 'esp32.v0', marker: 't mismatch' },
      { suffix: 'crc-mismatch.bin', mode: 'esp32.crc8xor.v0', marker: 'crc mismatch' },
    ];

    for (const c of cases) {
      const binPath = fixturePathFromManifest(manifest, c.suffix);
      const uartBin = new Uint8Array(readFileSync(binPath));

      expect(() =>
        decodeWave30UartPacketsV0({
          adapter_id: PSYNCCORE_WAVE30_ADAPTER_ID,
          mode: c.mode,
          frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0',
          surface_ref: surfaceRef,
          uart_bin: uartBin,
        }),
      ).toThrow(c.marker);

      expect(() =>
        verifyWave31ParityV0({
          adapter_id: PSYNCCORE_WAVE30_ADAPTER_ID,
          mode: c.mode,
          frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0',
          surface_ref: surfaceRef,
          uart_bin: uartBin,
        }),
      ).toThrow(c.marker);
    }
  });
});
