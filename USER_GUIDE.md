# User Guide: `@psync/core`

## Getting Started in 5 Minutes

1. Install dependencies:

```bash
npm install
```

2. Run the included example:

```js
npm run quickstart
```

3. Source file:
- `examples/quickstart.ts`

4. Expected result:
- a valid PSYNC round output (`FAIL` or `COMPLETE`)
- a normalized `FanoState` with `dominantPoint` and `confidence`
- two versioned JSON payloads:
  - `psync.sensor-frame.v1`
  - `psync.fano-state.v1`
- deterministic signed output-ready structures for transport/replay

## What This Library Is For

`@psync/core` is a deterministic TypeScript core for two jobs:

1. Running the PSYNC round protocol safely and repeatably.
2. Converting sensor inputs into a normalized 8-channel Fano state, then encoding that state in versioned wire formats.

Use it when you need:
- predictable protocol state transitions
- strict runtime validation on incoming/outgoing payloads
- stable JSON wire formats for transport and persistence

## What It Does

This package provides:
- PSYNC engine: `step`, `runRound`
- Snapshot codec: `exportSnapshotJson`, `importSnapshotJson`
- Sensor mapper: `mapSensorFrameToFanoState`, `mapSensorFrameToFanoStateWithProfile`
- Projection sync: `runTwoPartyStepV1`, `runTwoPartyRoundV1`
- State wire codecs:
  - `exportSensorFrameWireJson`, `importSensorFrameWireJson`
  - `exportFanoStateWireJson`, `importFanoStateWireJson`
- Signed event logs:
  - `createSignedEnvelopeV1`, `appendEnvelopeToLog`, `verifyEventLog`, `replayEventLog`
- NDJSON and files:
  - `exportEventLogNdjson`, `importEventLogNdjson`
  - `writeEventLogNdjson`, `readEventLogNdjson`
  - projection-step NDJSON variants

It also enforces:
- input shape checks
- value bounds
- invariants (trace consistency, normalization consistency, dominant point consistency)

## Quick Start

### 1. Install

```bash
npm install
```

### 2. Import

```ts
import {
  runRound,
  defaultProjection,
  mapSensorFrameToFanoState,
  exportSensorFrameWireJson,
} from '@psync/core';
```

## Core Concepts

### PSYNC protocol state

- `PublicState`: `{ p, k, c_pub }`
- `PrivateState`: `{ c, b }`
- `step(...)`: one protocol transition
- `runRound(...)`: executes until `FAIL` or `COMPLETE`

### Sensor mapping

- `SensorFrame`: optional physiological/signal values + required timestamp
- `FanoState`: normalized 8-channel distribution, dominant point (1..8), confidence (0..1)
- profiles:
  - `balanced.v1`
  - `focus.v1`
  - `recovery.v1`

### Wire formats

Sensor frame wire:
- `format: "psync.sensor-frame.v1"`

Fano state wire:
- `format: "psync.fano-state.v1"`

Both include:
- `payload.schemaVersion: "1.0.0"`
- `payload.createdAt: ISO timestamp`
- `payload.data: <typed payload>`

### Projection sync contract

- private side:
  - `Private7.center` + `Private7.outer[6]`
- public side:
  - `Public241.center` + `Public241.pointer` + `Public241.ring[240]`
- per-step:
  - deterministic turn from public ring derived delta
  - commit only when both peers derive same pointer
  - fail-fast on mismatch

## Common Workflows

### Workflow A: Run a protocol round

```ts
import { runRound, defaultProjection } from '@psync/core';

const result = runRound({
  initialPublicState: { p: 0, k: 0, c_pub: 0 },
  privateA: { c: 0, b: [1, 0, 1, 1, 0, 1] },
  privateB: { c: 0, b: [1, 0, 1, 1, 0, 1] },
  projection: defaultProjection,
});

if (result.status === 'FAIL') {
  // Handle mismatch
} else {
  // result.publicState is terminal for this round
  // result.nextRoundState can seed the next round
}
```

### Workflow B: Save/load protocol snapshots

```ts
import { exportSnapshotJson, importSnapshotJson } from '@psync/core';

const snapshotJson = exportSnapshotJson({
  receiptEnabled: true,
  status: 'RUNNING',
  publicState: { p: 12, k: 1, c_pub: 1 },
  privateA: { c: 0, b: [1, 0, 1, 0, 1, 0] },
  privateB: { c: 1, b: [1, 0, 1, 0, 1, 0] },
  trace: [0, 12],
  nextRoundState: null,
});

const snapshot = importSnapshotJson(snapshotJson);
```

### Workflow C: Map sensor input and serialize

```ts
import {
  mapSensorFrameToFanoStateWithProfile,
  exportSensorFrameWireJson,
  exportFanoStateWireJson,
} from '@psync/core';

const frame = {
  timestampMs: Date.now(),
  heartRateBpm: 82,
  hrv: 0.58,
  gsr: 0.41,
  eeg: { theta: 0.31, alpha: 0.52, beta: 0.36, gamma: 0.2, delta: 0.14 },
};

const fano = mapSensorFrameToFanoStateWithProfile(frame, 'focus.v1');

const frameWire = exportSensorFrameWireJson(frame);
const fanoWire = exportFanoStateWireJson(fano);
```

### Workflow D: Two-party projection round

```ts
import { runTwoPartyRoundV1, seedPointerV1 } from '@psync/core';

const ring = Array.from({ length: 240 }, (_, i) => i % 256);
const round = runTwoPartyRoundV1(
  { center: 1, outer: [1, 0, 1, 0, 1, 0] },
  { center: 1, outer: [1, 0, 1, 0, 1, 0] },
  { center: 1, pointer: seedPointerV1(ring, 1), ring },
);
```

### Workflow E: Signed log + NDJSON + replay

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

const raw = exportEventLogNdjson(log);
const imported = importEventLogNdjson<{ add: number }>(raw);
const total = replayEventLog(imported, 0, (s, p) => s + p.add);
```

## Choosing a Calibration Profile

- `balanced.v1`: default general behavior.
- `focus.v1`: biases toward order/wisdom/observation.
- `recovery.v1`: biases toward unity/belonging/observation.

If unsure, start with `balanced.v1` and compare outputs against fixtures.

## Validation and Errors

Expect explicit errors for:
- malformed JSON (`... JSON parse failed`)
- unsupported `format`
- unsupported `schemaVersion`
- invalid timestamps or invalid numeric ranges
- broken invariants (for example non-normalized vectors or dominant-point mismatch)

Treat these as hard failures and reject payloads upstream.

## Testing and Compatibility

Run:

```bash
npm run typecheck
npm test
npm run cli:verify -- <path-to-ndjson>
npm run cli:replay-projection -- <path-to-projection-ndjson>
```

Compatibility is protected by golden fixtures in:
- `test/fixtures/sensor-frame-wire.v1.golden.json`
- `test/fixtures/fano-state-wire.v1.golden.json`

Additional compatibility tests include:
- projection-sync contract vectors
- signed append-chain replay behavior
- CLI integration tests over temp NDJSON files

If wire format changes intentionally, update fixtures in the same PR and document the version change.

## Practical Recommendations

- Always validate imported wire data with the provided import functions.
- Always verify signed event logs before replay.
- Keep `createdAt` deterministic in tests by passing it explicitly.
- Keep wire schema changes versioned and additive when possible.
- Do not depend on undocumented internal functions from `src/*`; use exports from `src/index.ts`.
