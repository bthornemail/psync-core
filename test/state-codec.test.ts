import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  exportFanoStateWireJson,
  exportSensorFrameWireJson,
  importFanoStateWireJson,
  importSensorFrameWireJson,
} from '../src/index';

describe('state wire codec', () => {
  const sensorFixturePath = new URL('./fixtures/sensor-frame-wire.v1.golden.json', import.meta.url);
  const fanoFixturePath = new URL('./fixtures/fano-state-wire.v1.golden.json', import.meta.url);

  const fixedCreatedAt = '2026-03-05T12:00:00.000Z';

  it('roundtrips sensor frame wire payload', () => {
    const json = exportSensorFrameWireJson({
      timestampMs: 1710000001111,
      heartRateBpm: 71,
      hrv: 0.61,
      eeg: { alpha: 0.57, beta: 0.24 },
    }, { createdAt: fixedCreatedAt });

    const parsed = importSensorFrameWireJson(json);
    expect(parsed.format).toBe('psync.sensor-frame.v1');
    expect(parsed.payload.schemaVersion).toBe('1.0.0');
    expect(parsed.payload.createdAt).toBe(fixedCreatedAt);
    expect(parsed.payload.data.timestampMs).toBe(1710000001111);
  });

  it('roundtrips fano state wire payload', () => {
    const json = exportFanoStateWireJson({
      timestampMs: 1710000002222,
      channels: {
        awareness: 0.125,
        wisdom: 0.125,
        order: 0.125,
        belonging: 0.125,
        curiosity: 0.125,
        expression: 0.125,
        unity: 0.125,
        observation: 0.125,
      },
      vector: [0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125],
      dominantPoint: 1,
      confidence: 0,
    }, { createdAt: fixedCreatedAt });
    const parsed = importFanoStateWireJson(json);
    expect(parsed.format).toBe('psync.fano-state.v1');
    expect(parsed.payload.schemaVersion).toBe('1.0.0');
    expect(parsed.payload.createdAt).toBe(fixedCreatedAt);
    expect(parsed.payload.data.dominantPoint).toBe(1);
  });

  it('rejects unsupported sensor frame wire format', () => {
    const raw = JSON.stringify({
      format: 'psync.sensor-frame.v0',
      payload: { timestampMs: 1 },
    });
    expect(() => importSensorFrameWireJson(raw)).toThrowError(
      'Unsupported sensor frame wire format=psync.sensor-frame.v0.',
    );
  });

  it('rejects unsupported schema version', () => {
    const raw = JSON.stringify({
      format: 'psync.sensor-frame.v1',
      payload: {
        schemaVersion: '0.9.0',
        createdAt: fixedCreatedAt,
        data: { timestampMs: 1 },
      },
    });
    expect(() => importSensorFrameWireJson(raw)).toThrowError(
      'Unsupported sensor frame wire schemaVersion=0.9.0.',
    );
  });

  it('rejects malformed fano state payload invariants', () => {
    const raw = JSON.stringify({
      format: 'psync.fano-state.v1',
      payload: {
        schemaVersion: '1.0.0',
        createdAt: fixedCreatedAt,
        data: {
          timestampMs: 1,
          channels: {
            awareness: 0.5,
            wisdom: 0.1,
            order: 0.1,
            belonging: 0.1,
            curiosity: 0.1,
            expression: 0.05,
            unity: 0.03,
            observation: 0.02,
          },
          vector: [0.5, 0.1, 0.1, 0.1, 0.1, 0.05, 0.03, 0.02],
          dominantPoint: 2,
          confidence: 0.9,
        },
      },
    });
    expect(() => importFanoStateWireJson(raw)).toThrowError('Invalid fano state dominantPoint mismatch.');
  });

  it('matches sensor frame golden fixture', () => {
    const expected = readFileSync(sensorFixturePath, 'utf8');
    const actual = exportSensorFrameWireJson({
      timestampMs: 1710000001111,
      heartRateBpm: 71,
      hrv: 0.61,
      eeg: { alpha: 0.57, beta: 0.24 },
    }, { createdAt: fixedCreatedAt });
    expect(actual).toBe(expected);
  });

  it('matches fano state golden fixture', () => {
    const expected = readFileSync(fanoFixturePath, 'utf8');
    const actual = exportFanoStateWireJson({
      timestampMs: 1710000002222,
      channels: {
        awareness: 0.125,
        wisdom: 0.125,
        order: 0.125,
        belonging: 0.125,
        curiosity: 0.125,
        expression: 0.125,
        unity: 0.125,
        observation: 0.125,
      },
      vector: [0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125],
      dominantPoint: 1,
      confidence: 0,
    }, { createdAt: fixedCreatedAt });
    expect(actual).toBe(expected);
  });
});
