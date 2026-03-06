export type FanoPoint = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type FanoChannel =
  | 'awareness'
  | 'wisdom'
  | 'order'
  | 'belonging'
  | 'curiosity'
  | 'expression'
  | 'unity'
  | 'observation';

export interface EegBands {
  delta?: number;
  theta?: number;
  alpha?: number;
  beta?: number;
  gamma?: number;
}

export interface SensorFrame {
  timestampMs: number;
  heartRateBpm?: number;
  hrv?: number;
  gsr?: number;
  eeg?: EegBands;
}

export interface FanoState {
  timestampMs: number;
  channels: Record<FanoChannel, number>;
  vector: [number, number, number, number, number, number, number, number];
  dominantPoint: FanoPoint;
  confidence: number;
}

export type CalibrationProfileId = 'balanced.v1' | 'focus.v1' | 'recovery.v1';

interface CalibrationProfile {
  id: CalibrationProfileId;
  channelBias: Record<FanoChannel, number>;
  confidenceScale: number;
}

interface DerivedSignals {
  sympathetic: number;
  parasympathetic: number;
  cognitiveLoad: number;
  calmAttention: number;
  exploratory: number;
  integrative: number;
  restorative: number;
  theta: number;
  alpha: number;
  beta: number;
}

const CALIBRATION_PROFILES: Record<CalibrationProfileId, CalibrationProfile> = {
  'balanced.v1': {
    id: 'balanced.v1',
    channelBias: {
      awareness: 1,
      wisdom: 1,
      order: 1,
      belonging: 1,
      curiosity: 1,
      expression: 1,
      unity: 1,
      observation: 1,
    },
    confidenceScale: 8,
  },
  'focus.v1': {
    id: 'focus.v1',
    channelBias: {
      awareness: 1.05,
      wisdom: 1.2,
      order: 1.25,
      belonging: 0.9,
      curiosity: 0.95,
      expression: 1,
      unity: 0.9,
      observation: 1.15,
    },
    confidenceScale: 9,
  },
  'recovery.v1': {
    id: 'recovery.v1',
    channelBias: {
      awareness: 1,
      wisdom: 0.9,
      order: 0.9,
      belonging: 1.2,
      curiosity: 0.95,
      expression: 0.9,
      unity: 1.25,
      observation: 1.1,
    },
    confidenceScale: 7,
  },
};

const FANO_CHANNELS: FanoChannel[] = [
  'awareness',
  'wisdom',
  'order',
  'belonging',
  'curiosity',
  'expression',
  'unity',
  'observation',
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeHeartRate(heartRateBpm: number): number {
  return clamp01((heartRateBpm - 40) / 140);
}

function getEegValue(eeg: EegBands | undefined, key: keyof EegBands): number {
  const value = eeg?.[key];
  if (value === undefined) {
    return 0;
  }
  return clamp01(value);
}

function getTwoLargest(values: number[]): [number, number] {
  let largest = -Infinity;
  let secondLargest = -Infinity;
  for (const value of values) {
    if (value > largest) {
      secondLargest = largest;
      largest = value;
    } else if (value > secondLargest) {
      secondLargest = value;
    }
  }
  return [largest, secondLargest];
}

function deriveSignals(frame: SensorFrame): DerivedSignals {
  const hrv = frame.hrv === undefined ? 0.5 : clamp01(frame.hrv);
  const gsr = frame.gsr === undefined ? 0.5 : clamp01(frame.gsr);
  const hr = frame.heartRateBpm === undefined ? 0.5 : normalizeHeartRate(frame.heartRateBpm);

  const theta = getEegValue(frame.eeg, 'theta');
  const alpha = getEegValue(frame.eeg, 'alpha');
  const beta = getEegValue(frame.eeg, 'beta');
  const gamma = getEegValue(frame.eeg, 'gamma');
  const delta = getEegValue(frame.eeg, 'delta');

  const sympathetic = 0.5 * gsr + 0.5 * hr;
  const parasympathetic = hrv;
  const cognitiveLoad = 0.6 * beta + 0.4 * sympathetic;
  const calmAttention = 0.6 * alpha + 0.4 * parasympathetic;
  const exploratory = 0.7 * theta + 0.3 * (1 - sympathetic);
  const integrative = 0.7 * gamma + 0.3 * hrv;
  const restorative = 0.6 * delta + 0.4 * parasympathetic;

  return {
    sympathetic,
    parasympathetic,
    cognitiveLoad,
    calmAttention,
    exploratory,
    integrative,
    restorative,
    theta,
    alpha,
    beta,
  };
}

function computeRawChannels(signals: DerivedSignals): Record<FanoChannel, number> {
  return {
    awareness: 0.55 * signals.calmAttention + 0.45 * signals.alpha,
    wisdom: 0.65 * signals.cognitiveLoad + 0.35 * signals.integrative,
    order: 0.7 * (1 - signals.exploratory) + 0.3 * signals.cognitiveLoad,
    belonging: 0.7 * signals.parasympathetic + 0.3 * (1 - signals.sympathetic),
    curiosity: 0.8 * signals.exploratory + 0.2 * signals.theta,
    expression: 0.65 * signals.beta + 0.35 * signals.integrative,
    unity: 0.6 * signals.integrative + 0.4 * signals.parasympathetic,
    observation: 0.6 * signals.calmAttention + 0.4 * signals.restorative,
  };
}

function getCalibrationProfile(profileId: CalibrationProfileId): CalibrationProfile {
  return CALIBRATION_PROFILES[profileId];
}

export function listCalibrationProfiles(): CalibrationProfileId[] {
  return ['balanced.v1', 'focus.v1', 'recovery.v1'];
}

export function validateSensorFrame(frame: unknown): asserts frame is SensorFrame {
  if (typeof frame !== 'object' || frame === null) {
    throw new Error('Invalid sensor frame: expected object.');
  }

  const candidate = frame as Record<string, unknown>;

  if (!isFiniteNumber(candidate.timestampMs) || candidate.timestampMs < 0) {
    throw new Error('Invalid sensor frame timestampMs.');
  }

  if (candidate.heartRateBpm !== undefined) {
    if (!isFiniteNumber(candidate.heartRateBpm) || candidate.heartRateBpm <= 0) {
      throw new Error('Invalid heartRateBpm.');
    }
  }

  if (candidate.hrv !== undefined) {
    if (!isFiniteNumber(candidate.hrv)) {
      throw new Error('Invalid hrv.');
    }
  }

  if (candidate.gsr !== undefined) {
    if (!isFiniteNumber(candidate.gsr)) {
      throw new Error('Invalid gsr.');
    }
  }

  if (candidate.eeg !== undefined) {
    if (typeof candidate.eeg !== 'object' || candidate.eeg === null) {
      throw new Error('Invalid eeg object.');
    }

    const eeg = candidate.eeg as Record<string, unknown>;
    const eegKeys: (keyof EegBands)[] = ['delta', 'theta', 'alpha', 'beta', 'gamma'];
    for (const key of eegKeys) {
      const value = eeg[key];
      if (value !== undefined && !isFiniteNumber(value)) {
        throw new Error(`Invalid eeg.${key}.`);
      }
    }
  }
}

export function mapSensorFrameToFanoState(frame: SensorFrame): FanoState {
  validateSensorFrame(frame);

  return mapSensorFrameToFanoStateWithProfile(frame, 'balanced.v1');
}

export function mapSensorFrameToFanoStateWithProfile(
  frame: SensorFrame,
  profileId: CalibrationProfileId,
): FanoState {
  validateSensorFrame(frame);

  const signals = deriveSignals(frame);
  const profile = getCalibrationProfile(profileId);
  const rawChannels = computeRawChannels(signals);

  let sum = 0;
  for (const key of FANO_CHANNELS) {
    const biased = rawChannels[key] * profile.channelBias[key];
    rawChannels[key] = clamp01(biased) + 1e-6;
    sum += rawChannels[key];
  }

  const channels = {} as Record<FanoChannel, number>;
  for (const key of FANO_CHANNELS) {
    channels[key] = rawChannels[key] / sum;
  }

  const vector: FanoState['vector'] = [
    channels.awareness,
    channels.wisdom,
    channels.order,
    channels.belonging,
    channels.curiosity,
    channels.expression,
    channels.unity,
    channels.observation,
  ];

  let dominantIndex = 0;
  let dominantValue = vector[0];
  for (let i = 1; i < vector.length; i++) {
    if (vector[i] > dominantValue) {
      dominantValue = vector[i];
      dominantIndex = i;
    }
  }

  const [largest, secondLargest] = getTwoLargest(vector);
  const confidence = clamp01((largest - secondLargest) * profile.confidenceScale);

  return {
    timestampMs: frame.timestampMs,
    channels,
    vector,
    dominantPoint: (dominantIndex + 1) as FanoPoint,
    confidence,
  };
}
