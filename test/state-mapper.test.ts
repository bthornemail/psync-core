import { describe, expect, it } from 'vitest';
import {
  listCalibrationProfiles,
  mapSensorFrameToFanoState,
  mapSensorFrameToFanoStateWithProfile,
  validateSensorFrame,
  type SensorFrame,
} from '../src/index';

const calibrationFixture: SensorFrame = {
  timestampMs: 1710000000000,
  heartRateBpm: 92,
  hrv: 0.44,
  gsr: 0.66,
  eeg: {
    theta: 0.37,
    alpha: 0.49,
    beta: 0.63,
    gamma: 0.41,
    delta: 0.22,
  },
};

describe('state mapper', () => {
  it('validates sensor frame shape', () => {
    expect(() =>
      validateSensorFrame({
        timestampMs: Date.now(),
        heartRateBpm: 72,
        hrv: 0.62,
        gsr: 0.41,
        eeg: { alpha: 0.6, beta: 0.3 },
      }),
    ).not.toThrow();
  });

  it('rejects malformed frame', () => {
    expect(() => validateSensorFrame({ timestampMs: -1 })).toThrowError('Invalid sensor frame timestampMs.');
    expect(() => validateSensorFrame({ timestampMs: 1, eeg: 'bad' })).toThrowError('Invalid eeg object.');
  });

  it('maps deterministically for identical input', () => {
    const frame: SensorFrame = {
      timestampMs: 1710000000000,
      heartRateBpm: 75,
      hrv: 0.68,
      gsr: 0.35,
      eeg: {
        theta: 0.33,
        alpha: 0.58,
        beta: 0.27,
        gamma: 0.17,
        delta: 0.22,
      },
    };

    const first = mapSensorFrameToFanoState(frame);
    const second = mapSensorFrameToFanoState(frame);
    expect(first).toEqual(second);
  });

  it('normalizes channels to a unit distribution', () => {
    const state = mapSensorFrameToFanoState({
      timestampMs: 1,
      heartRateBpm: 90,
      hrv: 0.5,
      gsr: 0.5,
      eeg: { alpha: 0.5, beta: 0.5 },
    });

    const sum = Object.values(state.channels).reduce((acc, value) => acc + value, 0);
    expect(sum).toBeCloseTo(1, 10);
    expect(state.vector.length).toBe(8);
    expect(state.dominantPoint).toBeGreaterThanOrEqual(1);
    expect(state.dominantPoint).toBeLessThanOrEqual(8);
    expect(state.confidence).toBeGreaterThanOrEqual(0);
    expect(state.confidence).toBeLessThanOrEqual(1);
  });

  it('uses safe defaults when optional measurements are missing', () => {
    const state = mapSensorFrameToFanoState({ timestampMs: 42 });
    const sum = Object.values(state.channels).reduce((acc, value) => acc + value, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('exposes stable calibration profile ids', () => {
    expect(listCalibrationProfiles()).toEqual(['balanced.v1', 'focus.v1', 'recovery.v1']);
  });

  it('focus profile increases order weighting compared with balanced', () => {
    const balanced = mapSensorFrameToFanoStateWithProfile(calibrationFixture, 'balanced.v1');
    const focus = mapSensorFrameToFanoStateWithProfile(calibrationFixture, 'focus.v1');

    expect(focus.channels.order).toBeGreaterThan(balanced.channels.order);
  });

  it('recovery profile increases unity and belonging compared with balanced', () => {
    const balanced = mapSensorFrameToFanoStateWithProfile(calibrationFixture, 'balanced.v1');
    const recovery = mapSensorFrameToFanoStateWithProfile(calibrationFixture, 'recovery.v1');

    expect(recovery.channels.unity).toBeGreaterThan(balanced.channels.unity);
    expect(recovery.channels.belonging).toBeGreaterThan(balanced.channels.belonging);
  });
});
