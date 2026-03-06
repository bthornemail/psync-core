import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { PublicState, RunRoundResult } from './types';
import type { StepTraceRecordV1 } from './projection-sync';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface EnvelopeMetadataV1 {
  schemaVersion: '1.0.0';
  createdAt: string;
  actorId: string;
  seq: number;
  prevHash: string | null;
}

export interface SignedEnvelopeV1<TPayload = unknown> {
  format: 'psync.envelope.v1';
  metadata: EnvelopeMetadataV1;
  payload: TPayload;
  payloadHash: string;
  publicKeyPem: string;
  signature: string;
}

export interface AppendOnlyEventLog<TPayload = unknown> {
  format: 'psync.event-log.v1';
  entries: Array<{
    envelopeHash: string;
    envelope: SignedEnvelopeV1<TPayload>;
  }>;
}

export interface EventLogNdjsonLine<TPayload = unknown> {
  envelopeHash: string;
  envelope: SignedEnvelopeV1<TPayload>;
}

export interface SignEnvelopeParams<TPayload> {
  payload: TPayload;
  actorId: string;
  seq: number;
  prevHash: string | null;
  privateKeyPem: string;
  publicKeyPem?: string;
  createdAt?: string;
}

export interface PsyncProjectionEventV1 {
  type: 'psync.round-result.v1';
  result: RunRoundResult;
}

export interface PsyncProjectionStepEventV1 {
  type: 'psync.projection-step.v1';
  roundId: string;
  step: StepTraceRecordV1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isJsonValue(value: unknown): value is JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isJsonValue);
  }
  if (isRecord(value)) {
    return Object.values(value).every(isJsonValue);
  }
  return false;
}

function canonicalize(value: JsonValue): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Non-finite numbers are not canonicalizable.');
    }
    return Number.isInteger(value) ? String(value) : JSON.stringify(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalize(value[key] as JsonValue)}`).join(',')}}`;
}

function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

function toBase64Url(value: Buffer): string {
  return value.toString('base64url');
}

function fromBase64Url(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

function toCanonicalJsonValue(value: unknown): JsonValue {
  if (!isJsonValue(value)) {
    throw new Error('Invalid payload: expected JSON value.');
  }
  return value;
}

function canonicalSigningBody<TPayload>(
  metadata: EnvelopeMetadataV1,
  payloadHash: string,
  payload: TPayload,
): string {
  return canonicalize(toCanonicalJsonValue({
    format: 'psync.envelope.v1',
    metadata,
    payloadHash,
    payload,
  }));
}

function canonicalEnvelope<TPayload>(envelope: SignedEnvelopeV1<TPayload>): string {
  return canonicalize(toCanonicalJsonValue(envelope));
}

export function computeEnvelopeHash<TPayload>(envelope: SignedEnvelopeV1<TPayload>): string {
  return sha256Hex(canonicalEnvelope(envelope));
}

export function createSignedEnvelopeV1<TPayload>({
  payload,
  actorId,
  seq,
  prevHash,
  privateKeyPem,
  publicKeyPem,
  createdAt,
}: SignEnvelopeParams<TPayload>): SignedEnvelopeV1<TPayload> {
  toCanonicalJsonValue(payload);
  if (!Number.isInteger(seq) || seq < 1) {
    throw new Error('Invalid seq: expected integer >= 1.');
  }
  if (typeof actorId !== 'string' || actorId.trim() === '') {
    throw new Error('Invalid actorId.');
  }
  if (prevHash !== null && (typeof prevHash !== 'string' || !/^[a-f0-9]{64}$/.test(prevHash))) {
    throw new Error('Invalid prevHash.');
  }

  const metadata: EnvelopeMetadataV1 = {
    schemaVersion: '1.0.0',
    createdAt: createdAt ?? new Date().toISOString(),
    actorId,
    seq,
    prevHash,
  };

  if (Number.isNaN(Date.parse(metadata.createdAt))) {
    throw new Error('Invalid createdAt timestamp.');
  }

  const payloadHash = sha256Hex(canonicalize(toCanonicalJsonValue(payload)));
  const body = canonicalSigningBody(metadata, payloadHash, payload);
  const privateKey = createPrivateKey(privateKeyPem);
  const resolvedPublicKeyPem = publicKeyPem ?? createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString();

  const signature = toBase64Url(sign(null, Buffer.from(body, 'utf8'), privateKey));

  return {
    format: 'psync.envelope.v1',
    metadata,
    payload,
    payloadHash,
    publicKeyPem: resolvedPublicKeyPem,
    signature,
  };
}

export function validateSignedEnvelopeV1<TPayload = unknown>(
  envelope: unknown,
): asserts envelope is SignedEnvelopeV1<TPayload> {
  if (!isRecord(envelope)) {
    throw new Error('Invalid envelope: expected object.');
  }
  if (envelope.format !== 'psync.envelope.v1') {
    throw new Error(`Unsupported envelope format=${String(envelope.format)}.`);
  }
  if (!isRecord(envelope.metadata)) {
    throw new Error('Invalid envelope metadata.');
  }

  const metadata = envelope.metadata as Record<string, unknown>;
  if (metadata.schemaVersion !== '1.0.0') {
    throw new Error(`Unsupported envelope schemaVersion=${String(metadata.schemaVersion)}.`);
  }
  if (typeof metadata.createdAt !== 'string' || Number.isNaN(Date.parse(metadata.createdAt))) {
    throw new Error('Invalid envelope createdAt.');
  }
  if (typeof metadata.actorId !== 'string' || metadata.actorId.trim() === '') {
    throw new Error('Invalid envelope actorId.');
  }
  if (!Number.isInteger(metadata.seq) || (metadata.seq as number) < 1) {
    throw new Error('Invalid envelope seq.');
  }
  if (metadata.prevHash !== null && (typeof metadata.prevHash !== 'string' || !/^[a-f0-9]{64}$/.test(metadata.prevHash))) {
    throw new Error('Invalid envelope prevHash.');
  }
  if (!isJsonValue(envelope.payload)) {
    throw new Error('Invalid envelope payload: expected JSON value.');
  }
  if (typeof envelope.payloadHash !== 'string' || !/^[a-f0-9]{64}$/.test(envelope.payloadHash)) {
    throw new Error('Invalid envelope payloadHash.');
  }
  if (typeof envelope.publicKeyPem !== 'string' || envelope.publicKeyPem.trim() === '') {
    throw new Error('Invalid envelope publicKeyPem.');
  }
  if (typeof envelope.signature !== 'string' || envelope.signature.trim() === '') {
    throw new Error('Invalid envelope signature.');
  }
}

export function verifySignedEnvelopeV1<TPayload = unknown>(
  envelope: SignedEnvelopeV1<TPayload>,
): void {
  validateSignedEnvelopeV1(envelope);

  const expectedPayloadHash = sha256Hex(canonicalize(toCanonicalJsonValue(envelope.payload)));
  if (expectedPayloadHash !== envelope.payloadHash) {
    throw new Error('Envelope payload hash mismatch.');
  }

  const body = canonicalSigningBody(envelope.metadata, envelope.payloadHash, envelope.payload);
  const publicKey = createPublicKey(envelope.publicKeyPem);
  const ok = verify(null, Buffer.from(body, 'utf8'), publicKey, fromBase64Url(envelope.signature));
  if (!ok) {
    throw new Error('Envelope signature verification failed.');
  }
}

export function createEmptyEventLog<TPayload = unknown>(): AppendOnlyEventLog<TPayload> {
  return {
    format: 'psync.event-log.v1',
    entries: [],
  };
}

export function appendEnvelopeToLog<TPayload>(
  log: AppendOnlyEventLog<TPayload>,
  envelope: SignedEnvelopeV1<TPayload>,
): AppendOnlyEventLog<TPayload> {
  if (log.format !== 'psync.event-log.v1') {
    throw new Error(`Unsupported event log format=${log.format}.`);
  }
  verifySignedEnvelopeV1(envelope);

  const nextSeq = log.entries.length + 1;
  if (envelope.metadata.seq !== nextSeq) {
    throw new Error(`Invalid envelope seq=${envelope.metadata.seq}. Expected ${nextSeq}.`);
  }

  const prev = log.entries[log.entries.length - 1];
  const expectedPrevHash = prev ? prev.envelopeHash : null;
  if (envelope.metadata.prevHash !== expectedPrevHash) {
    throw new Error('Invalid envelope prevHash chain.');
  }

  const envelopeHash = computeEnvelopeHash(envelope);
  return {
    format: 'psync.event-log.v1',
    entries: [...log.entries, { envelopeHash, envelope }],
  };
}

export function verifyEventLog<TPayload>(log: AppendOnlyEventLog<TPayload>): void {
  if (log.format !== 'psync.event-log.v1') {
    throw new Error(`Unsupported event log format=${log.format}.`);
  }
  let prevHash: string | null = null;
  for (let i = 0; i < log.entries.length; i++) {
    const expectedSeq = i + 1;
    const { envelope, envelopeHash } = log.entries[i];
    verifySignedEnvelopeV1(envelope);
    if (envelope.metadata.seq !== expectedSeq) {
      throw new Error(`Invalid log seq at index=${i}.`);
    }
    if (envelope.metadata.prevHash !== prevHash) {
      throw new Error(`Invalid log prevHash at index=${i}.`);
    }
    const recomputed = computeEnvelopeHash(envelope);
    if (recomputed !== envelopeHash) {
      throw new Error(`Invalid log envelopeHash at index=${i}.`);
    }
    prevHash = envelopeHash;
  }
}

export function exportEventLogNdjson<TPayload>(log: AppendOnlyEventLog<TPayload>): string {
  verifyEventLog(log);
  const lines = log.entries.map((entry) => JSON.stringify(entry));
  return `${lines.join('\n')}${lines.length > 0 ? '\n' : ''}`;
}

export function importEventLogNdjson<TPayload = unknown>(raw: string): AppendOnlyEventLog<TPayload> {
  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const entries: Array<EventLogNdjsonLine<TPayload>> = [];

  for (let i = 0; i < lines.length; i++) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(lines[i]);
    } catch {
      throw new Error(`NDJSON parse failed at line ${i + 1}.`);
    }
    if (!isRecord(parsed)) {
      throw new Error(`Invalid NDJSON record at line ${i + 1}: expected object.`);
    }
    if (typeof parsed.envelopeHash !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.envelopeHash)) {
      throw new Error(`Invalid NDJSON envelopeHash at line ${i + 1}.`);
    }
    entries.push({
      envelopeHash: parsed.envelopeHash,
      envelope: parsed.envelope as SignedEnvelopeV1<TPayload>,
    });
  }

  const log: AppendOnlyEventLog<TPayload> = {
    format: 'psync.event-log.v1',
    entries,
  };
  verifyEventLog(log);
  return log;
}

export function writeEventLogNdjson<TPayload>(path: string, log: AppendOnlyEventLog<TPayload>): void {
  const raw = exportEventLogNdjson(log);
  writeFileSync(path, raw, 'utf8');
}

export function readEventLogNdjson<TPayload = unknown>(path: string): AppendOnlyEventLog<TPayload> {
  const raw = readFileSync(path, 'utf8');
  return importEventLogNdjson<TPayload>(raw);
}

export function replayEventLog<TPayload, TState>(
  log: AppendOnlyEventLog<TPayload>,
  initialState: TState,
  reducer: (state: TState, payload: TPayload, envelope: SignedEnvelopeV1<TPayload>) => TState,
): TState {
  verifyEventLog(log);
  let state = initialState;
  for (const { envelope } of log.entries) {
    state = reducer(state, envelope.payload, envelope);
  }
  return state;
}

export function signAndAppendEnvelopeToLog<TPayload>(
  log: AppendOnlyEventLog<TPayload>,
  params: {
    payload: TPayload;
    actorId: string;
    privateKeyPem: string;
    publicKeyPem?: string;
    createdAt?: string;
  },
): {
  log: AppendOnlyEventLog<TPayload>;
  envelope: SignedEnvelopeV1<TPayload>;
  envelopeHash: string;
} {
  const seq = log.entries.length + 1;
  const prevHash = log.entries.length === 0 ? null : log.entries[log.entries.length - 1].envelopeHash;
  const envelope = createSignedEnvelopeV1({
    payload: params.payload,
    actorId: params.actorId,
    seq,
    prevHash,
    privateKeyPem: params.privateKeyPem,
    publicKeyPem: params.publicKeyPem,
    createdAt: params.createdAt,
  });
  const nextLog = appendEnvelopeToLog(log, envelope);
  const envelopeHash = nextLog.entries[nextLog.entries.length - 1].envelopeHash;
  return { log: nextLog, envelope, envelopeHash };
}

export function createProjectionStepEventV1(roundId: string, step: StepTraceRecordV1): PsyncProjectionStepEventV1 {
  if (typeof roundId !== 'string' || roundId.trim() === '') {
    throw new Error('Invalid roundId.');
  }
  if (step.k < 0 || step.k > 5) {
    throw new Error(`Invalid projection step k=${String(step.k)}.`);
  }
  if (step.status !== 'commit' && step.status !== 'fail') {
    throw new Error(`Invalid projection step status=${String(step.status)}.`);
  }
  if (!Number.isInteger(step.p_before) || step.p_before < 0 || step.p_before > 239) {
    throw new Error('Invalid projection step p_before.');
  }
  if (!Number.isInteger(step.p_after) || step.p_after < 0 || step.p_after > 239) {
    throw new Error('Invalid projection step p_after.');
  }
  return {
    type: 'psync.projection-step.v1',
    roundId,
    step,
  };
}

export function appendProjectionStepEventToLog(
  log: AppendOnlyEventLog<PsyncProjectionStepEventV1>,
  params: {
    roundId: string;
    step: StepTraceRecordV1;
    actorId: string;
    privateKeyPem: string;
    publicKeyPem?: string;
    createdAt?: string;
  },
): {
  log: AppendOnlyEventLog<PsyncProjectionStepEventV1>;
  envelope: SignedEnvelopeV1<PsyncProjectionStepEventV1>;
  envelopeHash: string;
} {
  const payload = createProjectionStepEventV1(params.roundId, params.step);
  return signAndAppendEnvelopeToLog(log, {
    payload,
    actorId: params.actorId,
    privateKeyPem: params.privateKeyPem,
    publicKeyPem: params.publicKeyPem,
    createdAt: params.createdAt,
  });
}

export function projectionStepEventsFromRound(
  roundId: string,
  traces: StepTraceRecordV1[],
): PsyncProjectionStepEventV1[] {
  return traces.map((step) => createProjectionStepEventV1(roundId, step));
}

export function exportProjectionStepLogNdjson(log: AppendOnlyEventLog<PsyncProjectionStepEventV1>): string {
  return exportEventLogNdjson(log);
}

export function importProjectionStepLogNdjson(raw: string): AppendOnlyEventLog<PsyncProjectionStepEventV1> {
  const log = importEventLogNdjson<PsyncProjectionStepEventV1>(raw);
  for (const entry of log.entries) {
    const payload = entry.envelope.payload;
    if (!isRecord(payload) || payload.type !== 'psync.projection-step.v1') {
      throw new Error('NDJSON payload type mismatch: expected psync.projection-step.v1.');
    }
  }
  return log;
}

export function writeProjectionStepLogNdjson(path: string, log: AppendOnlyEventLog<PsyncProjectionStepEventV1>): void {
  const raw = exportProjectionStepLogNdjson(log);
  writeFileSync(path, raw, 'utf8');
}

export function readProjectionStepLogNdjson(path: string): AppendOnlyEventLog<PsyncProjectionStepEventV1> {
  const raw = readFileSync(path, 'utf8');
  return importProjectionStepLogNdjson(raw);
}

export function reducePsyncProjectionState(
  state: PublicState | null,
  payload: PsyncProjectionEventV1,
): PublicState | null {
  if (payload.type !== 'psync.round-result.v1') {
    throw new Error(`Unsupported projection payload type=${(payload as { type: string }).type}.`);
  }
  if (payload.result.status === 'FAIL') {
    return payload.result.publicState;
  }
  return payload.result.nextRoundState ?? payload.result.publicState;
}

export function reduceProjectionPointerState(
  state: number | null,
  payload: PsyncProjectionStepEventV1,
): number {
  if (payload.type !== 'psync.projection-step.v1') {
    throw new Error(`Unsupported projection step payload type=${(payload as { type: string }).type}.`);
  }
  if (state === null) {
    return payload.step.p_after;
  }
  return payload.step.p_after;
}
