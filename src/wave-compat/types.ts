export const PSYNCCORE_WAVE30_ADAPTER_ID = 'psynccore.wave30.adapter.v0';
export const PSYNCCORE_WAVE31_ADAPTER_ID = 'psynccore.wave31.adapter.v0';

export type HexDigest = `sha256:${string}`;

export interface WaveArtifactRefV0 {
  v: string;
  digest: HexDigest;
}

export interface Wave30UartDecodeRequestV0 {
  adapter_id: typeof PSYNCCORE_WAVE30_ADAPTER_ID;
  mode: 'esp32.v0' | 'esp32.crc8xor.v0';
  frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0';
  surface_ref: WaveArtifactRefV0;
  uart_bin: Uint8Array;
}

export interface Wave30UartPacketV0 {
  v: 'wave30.evidence_surface_uart_packet.esp32.v0';
  authority: 'advisory';
  t: string;
  packet_bytes: string;
  packet_hex: string;
  profile: 'esp32.uart.v0';
  uart_crc: 'none' | 'crc8-xor-v0';
  surface_digest: HexDigest;
  frame_digest: HexDigest;
  digest: HexDigest;
}

export interface Wave30EmitterFrameV0 {
  v: 'wave30.evidence_surface_emitter_frame.esp32.v0';
  authority: 'advisory';
  t: string;
  frame_ms: string;
  mode: 'leds240';
  profile: 'esp32.v0';
  ring_size: string;
  pointer: string[];
  on: string[];
  dim: string[];
  surface_digest: HexDigest;
  digest: HexDigest;
}

export interface Wave31HardwareDecodeReceiptV0 {
  v: 'wave31.hardware_decode_receipt.v0';
  authority: 'advisory';
  decode_profile_id: 'wave31.decode_profile.esp32_uart.v0';
  packet_stream_digest: HexDigest;
  surface_digest: HexDigest;
  uart_crc: 'none' | 'crc8-xor-v0';
  decode_ok: '0' | '1';
  packet_count: string;
  error_count: string;
  first_error_code: string;
  digest: HexDigest;
}

export interface Wave31FrameVerifyResultV0 {
  v: 'wave31.frame_verify_result.v0';
  authority: 'advisory';
  frame_verify_id: 'wave31.frame_verify.leds240.v0';
  frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0';
  frame_stream_digest: HexDigest;
  frame_count: string;
  surface_digest: HexDigest;
  verify_ok: '0' | '1';
  mismatch_count: string;
  first_mismatch_t: string;
  digest: HexDigest;
}

export interface Wave31VerifyResultBundleV0 {
  adapter_id: typeof PSYNCCORE_WAVE31_ADAPTER_ID;
  packets: Wave30UartPacketV0[];
  frames: Wave30EmitterFrameV0[];
  receipt: Wave31HardwareDecodeReceiptV0;
  verify: Wave31FrameVerifyResultV0;
}
