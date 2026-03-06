# PSYNC Core Module Structure

```
modules/psync-core/
  AGENTS.md
  package.json
  package-lock.json
  README.md
  STRUCTURE.md
  USER_GUIDE.md
  tsconfig.json
  examples/
    quickstart.ts
  scripts/
    verify-ndjson.ts
    replay-projection-ndjson.ts
  src/
    index.ts
    types.ts
    engine.ts
    projections.ts
    codec.ts
    state-mapper.ts
    state-codec.ts
    projection-sync.ts
    decentralized.ts
    wave-compat/
      index.ts
      types.ts
      README.md
  test/
    engine.test.ts
    codec.test.ts
    state-mapper.test.ts
    state-codec.test.ts
    projection-sync.test.ts
    decentralized.test.ts
    cli.test.ts
    wave-compat-parity.contract.test.ts
    fixtures/
      sensor-frame-wire.v1.golden.json
      fano-state-wire.v1.golden.json
      wave-compat/
        wave30-wave31-fixture-manifest.json
```

## Purpose

- `src/types.ts`: core PSYNC protocol types and snapshot model.
- `src/engine.ts`: deterministic PSYNC round engine and runtime validators.
- `src/projections.ts`: built-in projection strategy (`defaultProjection`).
- `src/codec.ts`: protocol snapshot import/export + invariant validation.
- `src/state-mapper.ts`: deterministic `SensorFrame -> FanoState` mapping with calibration profiles.
- `src/state-codec.ts`: versioned wire codecs for sensor/fano payloads.
- `src/projection-sync.ts`: two-party projection sync contract (`private7/public241`, deterministic turn, fail-fast commit).
- `src/decentralized.ts`: signed envelopes, append-only logs, replay reducers, NDJSON/file helpers.
- `src/wave-compat/*`: Wave30/Wave31 adapter contract scaffolding (no implementation yet).
- `scripts/*.ts`: CLI utilities for NDJSON verification and projection replay.
- `examples/quickstart.ts`: runnable end-to-end usage sample.
- `test/*.test.ts`: unit and integration tests across protocol, mapping, sync, decentralized logging, and CLI tools.
- `test/fixtures/*`: golden wire payload fixtures for compatibility checks.
- `test/fixtures/wave-compat/*`: pinned fixture references used by the adapter parity scaffold.
- `package.json`: module identity (`@psync/core`) and export entrypoint.
- `package-lock.json`: pinned dependency graph for reproducible local runs.
- `AGENTS.md`: agent-operational constraints, invariants, extension patterns.
- `USER_GUIDE.md`: user-facing practical guide.

## Consumption

The Vite app imports from `@psync/core` (resolved via alias in root configs).
