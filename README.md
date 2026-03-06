# @psync/core

Framework-agnostic TypeScript core for:
- PSYNC round execution (`step`, `runRound`)
- PSYNC snapshot import/export + runtime validation
- Deterministic sensor-to-Fano state mapping
- Versioned state wire codecs for transport/storage
- Two-party projection sync contract (`private7 + public241 + fail-fast commit`)
- Signed append-only event logs with deterministic replay
- NDJSON and file I/O helpers for event-log interchange

User-focused walkthrough: `USER_GUIDE.md`.
Agent operations guide: `AGENTS.md`.

## Install

```bash
npm install
```

## Scripts

```bash
npm run typecheck
npm test
npm run quickstart
npm run cli:verify -- <path-to-log.ndjson>
npm run cli:replay-projection -- <path-to-projection-log.ndjson>
```

## Public API

`src/index.ts` exports:
- `types`: protocol and snapshot model types
- `engine`: PSYNC state machine and validators
- `projections`: default projection strategy
- `codec`: snapshot codec (`psync.snapshot.v1`)
- `state-mapper`: deterministic `SensorFrame -> FanoState`
- `state-codec`: wire codecs for sensor/fano payloads
- `projection-sync`: deterministic 6-step two-party projection contract
- `decentralized`: signed envelope/log/replay + NDJSON/file helpers
- `wave-compat`: Wave30/Wave31 adapter contract scaffolding

## Module Overview

### PSYNC protocol engine

Core files:
- `src/types.ts`
- `src/engine.ts`
- `src/projections.ts`
- `src/codec.ts`

Key constants:
- `PSYNC_P_SIZE = 240`
- `PSYNC_PRIVATE_BITS = 6`

Flow:
1. Validate public/private state
2. Compute projected pointers for both parties
3. `FAIL` when pointers diverge, otherwise `COMMIT`
4. At terminal cursor (`k=6`) return `COMPLETE`
5. Optional receipt computes next-round `c_pub`

### Sensor/Fano state layer

Core files:
- `src/state-mapper.ts`
- `src/state-codec.ts`

Models:
- `SensorFrame`: timestamped optional HR/HRV/GSR/EEG values
- `FanoState`: normalized 8-channel distribution + dominant point + confidence

Calibrations:
- `balanced.v1` (default)
- `focus.v1`
- `recovery.v1`

Wire formats:
- `psync.sensor-frame.v1`
- `psync.fano-state.v1`

Each wire payload includes:
- `schemaVersion: "1.0.0"`
- `createdAt: ISO-8601`
- `data: ...`

### Projection-sync layer

Core file:
- `src/projection-sync.ts`

Contract surface:
- `Private7` (`center + outer[6]`)
- `Public241` (`center + pointer + ring[240]`)
- deterministic delta derivation from public 240 field
- deterministic pointer turn
- two-party step commit iff `pA === pB`
- fail-fast on mismatch

Main APIs:
- `seedPointerV1`
- `deriveDeltaV1`
- `turnPointerV1`
- `runTwoPartyStepV1`
- `runTwoPartyRoundV1`

### Decentralized/event-log layer

Core file:
- `src/decentralized.ts`

Main APIs:
- signing + verification:
  - `createSignedEnvelopeV1`
  - `verifySignedEnvelopeV1`
- append-only logs:
  - `createEmptyEventLog`
  - `appendEnvelopeToLog`
  - `verifyEventLog`
  - `replayEventLog`
- convenience append:
  - `signAndAppendEnvelopeToLog`
- projection-step events:
  - `createProjectionStepEventV1`
  - `appendProjectionStepEventToLog`
  - `projectionStepEventsFromRound`
- NDJSON:
  - `exportEventLogNdjson` / `importEventLogNdjson`
  - `exportProjectionStepLogNdjson` / `importProjectionStepLogNdjson`
  - file helpers: `write*Ndjson` / `read*Ndjson`

### Wave compatibility layer (scaffold)

Core files:
- `src/wave-compat/types.ts`
- `src/wave-compat/index.ts`
- `src/wave-compat/README.md`

Status:
- contract-only adapter surfaces for future Wave30/Wave31 parity
- stable adapter IDs frozen
- runtime hooks intentionally throw `not implemented` until the adapter lane lands

## Usage Examples

### Run one PSYNC round

```ts
import { runRound, defaultProjection } from '@psync/core';

const result = runRound({
  initialPublicState: { p: 0, k: 0, c_pub: 0 },
  privateA: { c: 0, b: [1, 0, 1, 1, 0, 1] },
  privateB: { c: 0, b: [1, 0, 1, 1, 0, 1] },
  projection: defaultProjection,
});
```

### Export and import protocol snapshots

```ts
import { exportSnapshotJson, importSnapshotJson } from '@psync/core';

const json = exportSnapshotJson({
  receiptEnabled: true,
  status: 'RUNNING',
  publicState: { p: 12, k: 1, c_pub: 1 },
  privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
  privateB: { c: 1, b: [1, 0, 1, 0, 1, 0] },
  trace: [0, 12],
  nextRoundState: null,
});

const snapshot = importSnapshotJson(json);
```

### Map sensor frame to Fano state

```ts
import {
  mapSensorFrameToFanoState,
  mapSensorFrameToFanoStateWithProfile,
} from '@psync/core';

const baseline = mapSensorFrameToFanoState({
  timestampMs: Date.now(),
  heartRateBpm: 78,
  hrv: 0.55,
  gsr: 0.42,
  eeg: { alpha: 0.51, beta: 0.38, theta: 0.29, gamma: 0.19, delta: 0.15 },
});

const focus = mapSensorFrameToFanoStateWithProfile(
  {
    timestampMs: Date.now(),
    heartRateBpm: 78,
    hrv: 0.55,
    gsr: 0.42,
    eeg: { alpha: 0.51, beta: 0.38, theta: 0.29, gamma: 0.19, delta: 0.15 },
  },
  'focus.v1',
);
```

### Encode/decode state wire payloads

```ts
import {
  exportSensorFrameWireJson,
  importSensorFrameWireJson,
  exportFanoStateWireJson,
  importFanoStateWireJson,
} from '@psync/core';

const sensorJson = exportSensorFrameWireJson(
  { timestampMs: 1710000001111, heartRateBpm: 71, hrv: 0.61 },
  { createdAt: '2026-03-05T12:00:00.000Z' },
);
const sensorWire = importSensorFrameWireJson(sensorJson);

const fanoJson = exportFanoStateWireJson(
  {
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
  },
  { createdAt: '2026-03-05T12:00:00.000Z' },
);
const fanoWire = importFanoStateWireJson(fanoJson);
```

### Run two-party projection sync

```ts
import { runTwoPartyRoundV1, seedPointerV1 } from '@psync/core';

const ring = Array.from({ length: 240 }, (_, i) => i % 256);
const result = runTwoPartyRoundV1(
  { center: 1, outer: [1, 0, 1, 0, 1, 0] },
  { center: 1, outer: [1, 0, 1, 0, 1, 0] },
  { center: 1, pointer: seedPointerV1(ring, 1), ring },
);
```

### Signed NDJSON event-log replay

```ts
import {
  createEmptyEventLog,
  signAndAppendEnvelopeToLog,
  exportEventLogNdjson,
  importEventLogNdjson,
  replayEventLog,
} from '@psync/core';

let log = createEmptyEventLog<{ add: number }>();
log = signAndAppendEnvelopeToLog(log, {
  payload: { add: 2 },
  actorId: 'node-a',
  privateKeyPem: '<pem>',
}).log;

const ndjson = exportEventLogNdjson(log);
const imported = importEventLogNdjson<{ add: number }>(ndjson);
const total = replayEventLog(imported, 0, (state, payload) => state + payload.add);
```

## Validation Guarantees

`state-mapper`:
- Rejects malformed `SensorFrame` payloads
- Clamps optional numeric signal components to `[0,1]` where applicable
- Produces normalized channel distribution (`sum ~= 1`)
- Computes deterministic `dominantPoint` and bounded `confidence`

`state-codec`:
- Enforces wire `format`
- Enforces `schemaVersion === "1.0.0"`
- Enforces valid ISO `createdAt`
- Enforces `FanoState` normalization and dominant-point consistency

`codec`:
- Enforces snapshot format/version and shape
- Enforces cross-field invariants (`status`, `k`, `trace`, `nextRoundState`)

`projection-sync`:
- Enforces ring/bit/state bounds
- Deterministic commit/fail-fast transitions

`decentralized`:
- Enforces signature and payload hash validity
- Enforces strict `seq` + `prevHash` append chain
- Enforces deterministic replay only over verified logs

## Test Coverage

Test files:
- `test/engine.test.ts`
- `test/codec.test.ts`
- `test/state-mapper.test.ts`
- `test/state-codec.test.ts`
- `test/projection-sync.test.ts`
- `test/decentralized.test.ts`
- `test/cli.test.ts`

Golden fixtures for wire compatibility:
- `test/fixtures/sensor-frame-wire.v1.golden.json`
- `test/fixtures/fano-state-wire.v1.golden.json`

## Notes

- This package provides deterministic computational mappings and protocol state handling.
- Any higher-level interpretation (for example symbolic or metaphysical framing) should be implemented by consumers outside this core module.
