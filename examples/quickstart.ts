import {
  runRound,
  defaultProjection,
  mapSensorFrameToFanoStateWithProfile,
  exportSensorFrameWireJson,
  exportFanoStateWireJson,
} from '../src/index';

const round = runRound({
  initialPublicState: { p: 0, k: 0, c_pub: 0 },
  privateA: { c: 0, b: [1, 0, 1, 1, 0, 1] },
  privateB: { c: 0, b: [1, 0, 1, 1, 0, 1] },
  projection: defaultProjection,
});

const frame = {
  timestampMs: Date.now(),
  heartRateBpm: 80,
  hrv: 0.56,
  gsr: 0.4,
  eeg: { theta: 0.3, alpha: 0.5, beta: 0.35, gamma: 0.2, delta: 0.15 },
};

const fano = mapSensorFrameToFanoStateWithProfile(frame, 'balanced.v1');
const sensorWire = exportSensorFrameWireJson(frame);
const fanoWire = exportFanoStateWireJson(fano);

console.log('Round status:', round.status);
console.log('Round trace:', round.trace);
console.log('Dominant point:', fano.dominantPoint, 'confidence:', fano.confidence);
console.log('Sensor wire:', sensorWire);
console.log('Fano wire:', fanoWire);
