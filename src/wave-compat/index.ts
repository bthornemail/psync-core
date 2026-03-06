import { createHash } from 'node:crypto';
import type {
  HexDigest,
  Wave30EmitterFrameV0,
  Wave30UartDecodeRequestV0,
  Wave30UartPacketV0,
  Wave31VerifyResultBundleV0,
} from './types';

export * from './types';

const RING_SIZE = 240;
const UART_PACKET_BYTES = 67;
const UART_CRC_ID = 'crc8-xor-v0';
const SHA_RE = /^sha256:[0-9a-f]{64}$/;

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function canonicalJson(value: unknown): string {
  return `${stableStringify(value)}\n`;
}

function shaPref(input: string): HexDigest {
  const digest = `sha256:${createHash('sha256').update(input, 'utf8').digest('hex')}`;
  if (!SHA_RE.test(digest)) {
    throw new Error('internal digest generation failure');
  }
  return digest as HexDigest;
}

function maskToIdxArray(maskBuf: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i < RING_SIZE; i++) {
    const bi = Math.floor(i / 8);
    const bit = i % 8;
    if ((maskBuf[bi] & (1 << bit)) !== 0) {
      out.push(String(i));
    }
  }
  return out;
}

function decodePacketChunk(
  chunk: Uint8Array,
  uartCrc: 'none' | typeof UART_CRC_ID,
  packetIndex: number,
): { t: number; frameMs: number; pointer: number; onMask: Uint8Array; dimMask: Uint8Array } {
  const wantBytes = UART_PACKET_BYTES + (uartCrc === UART_CRC_ID ? 1 : 0);
  if (chunk.length !== wantBytes) {
    throw new Error(`wave-compat uart packet[${packetIndex}] length mismatch`);
  }
  if (chunk[0] !== 0x30) {
    throw new Error(`wave-compat uart packet[${packetIndex}] version byte mismatch`);
  }
  if (chunk[1] !== 0x01) {
    throw new Error(`wave-compat uart packet[${packetIndex}] profile byte mismatch`);
  }

  if (uartCrc === UART_CRC_ID) {
    let crc = 0;
    for (let i = 0; i < UART_PACKET_BYTES; i++) {
      crc ^= chunk[i];
    }
    if (chunk[UART_PACKET_BYTES] !== crc) {
      throw new Error(`wave-compat uart packet[${packetIndex}] crc mismatch`);
    }
  }

  const t = ((chunk[2] ?? 0) << 8) | (chunk[3] ?? 0);
  const frameMs = ((chunk[4] ?? 0) << 8) | (chunk[5] ?? 0);
  const pointer = chunk[6] ?? 0xff;
  if (pointer !== 0xff && (pointer < 0 || pointer >= RING_SIZE)) {
    throw new Error(`wave-compat uart packet[${packetIndex}] pointer out of range`);
  }
  const onMask = chunk.slice(7, 37);
  const dimMask = chunk.slice(37, 67);
  return { t, frameMs, pointer, onMask, dimMask };
}

function buildEmitterFrameFromDecoded(
  surfaceDigest: HexDigest,
  decoded: { t: number; frameMs: number; pointer: number; onMask: Uint8Array; dimMask: Uint8Array },
): Wave30EmitterFrameV0 {
  const body: Omit<Wave30EmitterFrameV0, 'digest'> = {
    authority: 'advisory',
    dim: maskToIdxArray(decoded.dimMask),
    frame_ms: String(decoded.frameMs),
    mode: 'leds240',
    on: maskToIdxArray(decoded.onMask),
    pointer: decoded.pointer === 0xff ? [] : [String(decoded.pointer)],
    profile: 'esp32.v0',
    ring_size: String(RING_SIZE),
    surface_digest: surfaceDigest,
    t: String(decoded.t),
    v: 'wave30.evidence_surface_emitter_frame.esp32.v0',
  };
  return { ...body, digest: shaPref(canonicalJson(body)) };
}

function ndjsonDigest(rows: unknown[]): HexDigest {
  return shaPref(rows.map((row) => canonicalJson(row)).join(''));
}

function assertHexDigest(value: string, ctx: string): HexDigest {
  if (!SHA_RE.test(value)) {
    throw new Error(`${ctx} invalid digest`);
  }
  return value as HexDigest;
}

function decodePacketsAndFrames(request: Wave30UartDecodeRequestV0): {
  packets: Wave30UartPacketV0[];
  frames: Wave30EmitterFrameV0[];
  surfaceDigest: HexDigest;
  uartCrc: 'none' | typeof UART_CRC_ID;
} {
  if (request.adapter_id !== 'psynccore.wave30.adapter.v0') {
    throw new Error('wave-compat adapter_id mismatch');
  }
  if (request.frame_type !== 'wave30.evidence_surface_emitter_frame.esp32.v0') {
    throw new Error('wave-compat frame_type mismatch');
  }
  const uartCrc: 'none' | typeof UART_CRC_ID = request.mode === 'esp32.crc8xor.v0' ? UART_CRC_ID : 'none';
  const packetBytes = UART_PACKET_BYTES + (uartCrc === UART_CRC_ID ? 1 : 0);
  if (request.uart_bin.length === 0) {
    throw new Error('wave-compat uart stream is empty');
  }
  if (request.uart_bin.length % packetBytes !== 0) {
    throw new Error('wave-compat uart packet framing mismatch');
  }

  const rows: Wave30UartPacketV0[] = [];
  const frames: Wave30EmitterFrameV0[] = [];
  const surfaceDigest = assertHexDigest(request.surface_ref.digest, 'wave-compat surface_ref.digest');
  const packetCount = request.uart_bin.length / packetBytes;

  for (let i = 0; i < packetCount; i++) {
    const chunk = request.uart_bin.slice(i * packetBytes, (i + 1) * packetBytes);
    const decoded = decodePacketChunk(chunk, uartCrc, i);
    if (decoded.t !== i) {
      throw new Error(`wave-compat uart packet[${i}] t mismatch`);
    }
    const emitterFrame = buildEmitterFrameFromDecoded(surfaceDigest, decoded);
    frames.push(emitterFrame);
    const packetHex = Buffer.from(chunk).toString('hex');
    const body: Omit<Wave30UartPacketV0, 'digest'> = {
      authority: 'advisory',
      frame_digest: emitterFrame.digest,
      packet_bytes: String(packetBytes),
      packet_hex: packetHex,
      profile: 'esp32.uart.v0',
      surface_digest: surfaceDigest,
      t: String(decoded.t),
      uart_crc: uartCrc,
      v: 'wave30.evidence_surface_uart_packet.esp32.v0',
    };
    rows.push({ ...body, digest: shaPref(canonicalJson(body)) });
  }
  return { packets: rows, frames, surfaceDigest, uartCrc };
}

export function decodeWave30UartPacketsV0(request: Wave30UartDecodeRequestV0): Wave30UartPacketV0[] {
  return decodePacketsAndFrames(request).packets;
}

export function verifyWave31ParityV0(request: Wave30UartDecodeRequestV0): Wave31VerifyResultBundleV0 {
  const { packets, frames, surfaceDigest, uartCrc } = decodePacketsAndFrames(request);

  const receiptBody = {
    authority: 'advisory' as const,
    decode_ok: '1' as const,
    decode_profile_id: 'wave31.decode_profile.esp32_uart.v0' as const,
    error_count: '0',
    first_error_code: 'none',
    packet_count: String(packets.length),
    packet_stream_digest: ndjsonDigest(packets),
    surface_digest: surfaceDigest,
    uart_crc: uartCrc,
    v: 'wave31.hardware_decode_receipt.v0' as const,
  };
  const receipt = { ...receiptBody, digest: shaPref(canonicalJson(receiptBody)) };

  const verifyBody = {
    authority: 'advisory' as const,
    first_mismatch_t: 'none',
    frame_count: String(frames.length),
    frame_stream_digest: ndjsonDigest(frames),
    frame_type: 'wave30.evidence_surface_emitter_frame.esp32.v0' as const,
    frame_verify_id: 'wave31.frame_verify.leds240.v0' as const,
    mismatch_count: '0',
    surface_digest: surfaceDigest,
    v: 'wave31.frame_verify_result.v0' as const,
    verify_ok: '1' as const,
  };
  const verify = { ...verifyBody, digest: shaPref(canonicalJson(verifyBody)) };

  return {
    adapter_id: 'psynccore.wave31.adapter.v0',
    packets,
    frames,
    receipt,
    verify,
  };
}
