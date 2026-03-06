# AGENTS.md — Operational Guide For Coding Agents (`@psync/core`)

This file is the authoritative agent-facing guide for `/home/main/devops/psync-core`.

It explains what this codebase does today, how to use it safely, and how to extend it without breaking deterministic behavior or wire compatibility.

## 1) Project Purpose

`@psync/core` is a deterministic TypeScript core that currently provides four capability layers:

1. PSYNC protocol engine (`step`, `runRound`) with strict state validation.
2. Protocol snapshot codec (`psync.snapshot.v1`) with cross-field invariants.
3. Sensor-to-Fano state mapping with calibration profiles and state wire codecs.
4. Decentralized signed envelope/event-log primitives, including projection-step replay and NDJSON/file tooling.

The package is intended to be embedded by higher-level apps/services. It intentionally avoids transport orchestration, distributed consensus, and domain-specific policy.

## 2) Current Module Map

### `src/types.ts`
- Core PSYNC domain types/constants:
  - `PSYNC_P_SIZE = 240`
  - `PSYNC_PRIVATE_BITS = 6`
  - protocol states/results
  - snapshot model types

### `src/engine.ts`
- Deterministic protocol execution:
  - `normalizePointer`
  - `step`
  - `runRound`
- Runtime validators:
  - `validatePublicState`
  - `validatePrivateState`

### `src/projections.ts`
- Built-in projection:
  - `defaultProjection`

### `src/codec.ts`
- Protocol snapshot import/export:
  - `exportSnapshotJson`
  - `importSnapshotJson`
  - `validateSnapshot`
- Enforces snapshot invariants (`status`, `k`, `trace`, `nextRoundState` consistency).

### `src/state-mapper.ts`
- Deterministic mapping:
  - `SensorFrame -> FanoState`
- APIs:
  - `validateSensorFrame`
  - `mapSensorFrameToFanoState` (default `balanced.v1`)
  - `mapSensorFrameToFanoStateWithProfile`
  - `listCalibrationProfiles`
- Profiles:
  - `balanced.v1`
  - `focus.v1`
  - `recovery.v1`

### `src/state-codec.ts`
- Versioned state wire payload codecs:
  - `psync.sensor-frame.v1`
  - `psync.fano-state.v1`
- Payload envelope:
  - `schemaVersion: "1.0.0"`
  - `createdAt`
  - `data`

### `src/projection-sync.ts`
- Formalized two-party projection-sync contract implementation:
  - private `7` ring (`center + outer[6]`)
  - public `241` (`center + 240 pointer + 240 field`)
- APIs:
  - `seedPointerV1`
  - `residualBitV1`
  - `deriveDeltaV1` (derived from public 240 field)
  - `turnPointerV1`
  - `runTwoPartyStepV1` (commit/fail-fast)
  - `runTwoPartyRoundV1` (6-step round)

### `src/decentralized.ts`
- Signed envelope + append-only event log:
  - `createSignedEnvelopeV1`
  - `verifySignedEnvelopeV1`
  - `appendEnvelopeToLog`
  - `verifyEventLog`
  - `replayEventLog`
- PSYNC payload reducers:
  - `reducePsyncProjectionState`
  - `reduceProjectionPointerState`
- Projection-step events:
  - `PsyncProjectionStepEventV1`
  - `createProjectionStepEventV1`
  - `projectionStepEventsFromRound`
  - `appendProjectionStepEventToLog`
- NDJSON APIs:
  - `exportEventLogNdjson` / `importEventLogNdjson`
  - `exportProjectionStepLogNdjson` / `importProjectionStepLogNdjson`
  - file helpers: `read*`, `write*`

### `src/index.ts`
- Barrel export surface. Agents should import from package root unless intentionally editing internals.

## 3) CLI / Script Surface

`package.json` scripts:

- `npm run quickstart`
  - Runs `examples/quickstart.ts`.
- `npm run typecheck`
- `npm test`
- `npm run cli:verify -- <path>`
  - Validates signed NDJSON log.
- `npm run cli:replay-projection -- <path>`
  - Replays projection-step NDJSON and prints final pointer.

CLI files:
- `scripts/verify-ndjson.ts`
- `scripts/replay-projection-ndjson.ts`

## 4) Behavioral Guarantees

### Determinism
- Engine transitions are deterministic for identical inputs.
- Sensor mapping is deterministic.
- Envelope hashes/signatures depend on canonicalized payload and metadata.
- Replay is deterministic over validated append-only logs.

### Fail-Closed Validation
- Invalid shape/values throw explicit errors.
- Unsupported wire formats/schema versions are rejected.
- Signature/hash chain violations are rejected.
- Projection-step payload shape mismatch is rejected on import.

### Append-Only Integrity
- Event logs enforce:
  - strict `seq` monotonicity from 1..N
  - strict `prevHash` chaining
  - stable `envelopeHash == hash(canonicalEnvelope)`

## 5) Testing and Compatibility Assets

Tests:
- `test/engine.test.ts`
- `test/codec.test.ts`
- `test/state-mapper.test.ts`
- `test/state-codec.test.ts`
- `test/projection-sync.test.ts`
- `test/decentralized.test.ts`
- `test/cli.test.ts`

Golden fixtures:
- `test/fixtures/sensor-frame-wire.v1.golden.json`
- `test/fixtures/fano-state-wire.v1.golden.json`

Agent rule:
- If wire format changes intentionally, update fixture files and tests in the same PR.

## 6) Agent Operating Procedure

When making changes:

1. Read impacted modules + tests first.
2. Preserve deterministic behavior and explicit validation.
3. Keep format/schema versioning explicit.
4. Add/update tests before finalizing.
5. Run:
   - `npm run typecheck`
   - `npm test`
6. If adding transport/wire changes, include roundtrip + negative tests.

## 7) Safe Extension Patterns

### Add new payload/event types
- Keep the envelope format stable (`psync.envelope.v1`) unless contract break is intended.
- Add a typed payload interface in `decentralized.ts`.
- Add a reducer function for replay semantics.
- Add log append helper if workflow-specific.
- Add NDJSON roundtrip + malformed payload tests.

### Add new schema versions
- Prefer additive changes.
- Keep old importers working where feasible.
- Introduce explicit migration or parallel codec functions.
- Never silently reinterpret old payloads.

### Add calibration profiles
- Add profile constants in `state-mapper.ts`.
- Keep profile IDs versioned (`*.vN`).
- Add fixture comparison tests against baseline profile.

### Add projection-sync variants
- Keep v1 behavior intact; add v2 in parallel.
- Add per-version seed/delta/step functions and tests.
- Preserve fail-fast semantics unless intentionally revised.

## 8) Non-Goals (Current Repo Scope)

Not implemented here:
- P2P transport stack/gossip mesh
- key distribution/trust authority service
- conflict-resolution policy beyond append-chain validation
- distributed checkpoint/anti-entropy protocols

These should be layered on top of this core.

## 9) Interop Notes For Adjacent Repos

Likely adjacent projects:
- `/home/main/devops/port-matroid`
- `/home/main/devops/port-lattice`

This repo now supports compatible building blocks:
- signed canonical envelopes
- append-only NDJSON logs
- deterministic replay
- projection-step event stream export/import

Agents integrating with those repos should preserve:
- fail-closed parsing
- hash/signature verification before replay
- no implicit reordering/merging of unverified events

## 10) Quick References

- User guide: `USER_GUIDE.md`
- Architecture map: `STRUCTURE.md`
- Quick runnable demo: `examples/quickstart.ts`

---

If you are an agent modifying this repo, prefer small, validated, reversible changes with explicit tests. Determinism and verification integrity are higher priority than feature velocity.
