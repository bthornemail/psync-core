# Wave Compatibility Layer (Contract-Only)

This folder defines adapter contracts for future interoperability with the Wave stack
without importing Wave semantics into `@psync/core` internals.

Status in this lane:
- contract/interfaces first
- `decodeWave30UartPacketsV0` implemented for `esp32.v0` and `esp32.crc8xor.v0`
- `verifyWave31ParityV0` implemented (host-side parity artifacts)

Frozen adapter IDs:
- `psynccore.wave30.adapter.v0`
- `psynccore.wave31.adapter.v0`

Scope:
- Decode/encode compatibility for `wave30.evidence_surface_uart_packet.esp32.v0`
- Emitter frame compatibility for `wave30.evidence_surface_emitter_frame.esp32.v0`
- Verification artifact compatibility for:
  - `wave31.hardware_decode_receipt.v0`
  - `wave31.frame_verify_result.v0`

Design rule:
- Wave ABIs remain authoritative in `metaverse-kit`.
- `psync-core` adds adapters only.
- No implicit coercion, no semantic reinterpretation.
