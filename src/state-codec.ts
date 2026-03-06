import { type FanoState, type SensorFrame, validateSensorFrame } from './state-mapper';

const FANO_CHANNEL_KEYS = [
  'awareness',
  'wisdom',
  'order',
  'belonging',
  'curiosity',
  'expression',
  'unity',
  'observation',
] as const;

export interface SensorFrameWireV1 {
  format: 'psync.sensor-frame.v1';
  payload: {
    schemaVersion: '1.0.0';
    createdAt: string;
    data: SensorFrame;
  };
}

export interface FanoStateWireV1 {
  format: 'psync.fano-state.v1';
  payload: {
    schemaVersion: '1.0.0';
    createdAt: string;
    data: FanoState;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validatePayloadMeta(payload: unknown, kind: 'sensor frame' | 'fano state'): asserts payload is {
  schemaVersion: '1.0.0';
  createdAt: string;
  data: unknown;
} {
  if (!isRecord(payload)) {
    throw new Error(`Invalid ${kind} wire payload: expected object.`);
  }

  if (payload.schemaVersion !== '1.0.0') {
    throw new Error(`Unsupported ${kind} wire schemaVersion=${String(payload.schemaVersion)}.`);
  }

  if (typeof payload.createdAt !== 'string' || Number.isNaN(Date.parse(payload.createdAt))) {
    throw new Error(`Invalid ${kind} wire createdAt.`);
  }
}

function validateFanoState(value: unknown): asserts value is FanoState {
  if (!isRecord(value)) {
    throw new Error('Invalid fano state: expected object.');
  }

  const timestampMs = value.timestampMs;
  const dominantPoint = value.dominantPoint;
  const confidence = value.confidence;
  const vector = value.vector;
  const channels = value.channels;

  if (!isFiniteNumber(timestampMs) || timestampMs < 0) {
    throw new Error('Invalid fano state timestampMs.');
  }

  if (!isFiniteNumber(dominantPoint) || !Number.isInteger(dominantPoint) || dominantPoint < 1 || dominantPoint > 8) {
    throw new Error('Invalid fano state dominantPoint.');
  }

  if (!isFiniteNumber(confidence) || confidence < 0 || confidence > 1) {
    throw new Error('Invalid fano state confidence.');
  }

  if (!Array.isArray(vector) || vector.length !== 8) {
    throw new Error('Invalid fano state vector.');
  }

  let vectorSum = 0;
  for (const entry of vector) {
    if (!isFiniteNumber(entry) || entry < 0 || entry > 1) {
      throw new Error('Invalid fano state vector entry.');
    }
    vectorSum += entry;
  }
  if (Math.abs(vectorSum - 1) > 1e-6) {
    throw new Error('Invalid fano state vector normalization.');
  }

  if (!isRecord(channels)) {
    throw new Error('Invalid fano state channels.');
  }

  let channelSum = 0;
  for (const key of FANO_CHANNEL_KEYS) {
    const channelValue = channels[key];
    if (!isFiniteNumber(channelValue) || channelValue < 0 || channelValue > 1) {
      throw new Error(`Invalid fano state channel ${key}.`);
    }
    channelSum += channelValue;
  }

  if (Math.abs(channelSum - 1) > 1e-6) {
    throw new Error('Invalid fano state channel normalization.');
  }

  const dominantIndex = dominantPoint - 1;
  let maxIndex = 0;
  for (let i = 1; i < vector.length; i++) {
    if (vector[i] > vector[maxIndex]) {
      maxIndex = i;
    }
  }
  if (maxIndex !== dominantIndex) {
    throw new Error('Invalid fano state dominantPoint mismatch.');
  }
}

export function validateSensorFrameWireV1(value: unknown): asserts value is SensorFrameWireV1 {
  if (!isRecord(value)) {
    throw new Error('Invalid sensor frame wire: expected object.');
  }
  if (value.format !== 'psync.sensor-frame.v1') {
    throw new Error(`Unsupported sensor frame wire format=${String(value.format)}.`);
  }
  validatePayloadMeta(value.payload, 'sensor frame');
  validateSensorFrame(value.payload.data);
}

export function validateFanoStateWireV1(value: unknown): asserts value is FanoStateWireV1 {
  if (!isRecord(value)) {
    throw new Error('Invalid fano state wire: expected object.');
  }
  if (value.format !== 'psync.fano-state.v1') {
    throw new Error(`Unsupported fano state wire format=${String(value.format)}.`);
  }
  validatePayloadMeta(value.payload, 'fano state');
  validateFanoState(value.payload.data);
}

export function exportSensorFrameWireJson(
  data: SensorFrame,
  options: { createdAt?: string; schemaVersion?: '1.0.0' } = {},
): string {
  validateSensorFrame(data);
  const wire: SensorFrameWireV1 = {
    format: 'psync.sensor-frame.v1',
    payload: {
      schemaVersion: options.schemaVersion ?? '1.0.0',
      createdAt: options.createdAt ?? new Date().toISOString(),
      data,
    },
  };
  validateSensorFrameWireV1(wire);
  return `${JSON.stringify(wire, null, 2)}\n`;
}

export function importSensorFrameWireJson(raw: string): SensorFrameWireV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Sensor frame wire JSON parse failed.');
  }
  validateSensorFrameWireV1(parsed);
  return parsed;
}

export function exportFanoStateWireJson(
  data: FanoState,
  options: { createdAt?: string; schemaVersion?: '1.0.0' } = {},
): string {
  validateFanoState(data);
  const wire: FanoStateWireV1 = {
    format: 'psync.fano-state.v1',
    payload: {
      schemaVersion: options.schemaVersion ?? '1.0.0',
      createdAt: options.createdAt ?? new Date().toISOString(),
      data,
    },
  };
  validateFanoStateWireV1(wire);
  return `${JSON.stringify(wire, null, 2)}\n`;
}

export function importFanoStateWireJson(raw: string): FanoStateWireV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Fano state wire JSON parse failed.');
  }
  validateFanoStateWireV1(parsed);
  return parsed;
}
