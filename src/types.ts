export const PSYNC_P_SIZE = 240;
export const PSYNC_PRIVATE_BITS = 6;
export const DEFAULT_PROJECTION_ID = 'default.v1';

export type Bit = 0 | 1;
export type Pointer = number;
export type Cursor = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type PrivateBits = [Bit, Bit, Bit, Bit, Bit, Bit];

export interface PublicState {
  p: Pointer;
  k: Cursor;
  c_pub: Bit;
}

export interface PrivateState {
  c: Bit;
  b: PrivateBits;
}

export interface RoundContext {
  U: PublicState;
  line: Bit;
  residual: Bit;
}

export type ProjectionFn = (ctx: RoundContext) => number;
export type ReceiptFn = (pFinal: number) => Bit;

export type StepStatus = 'COMMIT' | 'FAIL' | 'COMPLETE';

export interface StepResult {
  status: StepStatus;
  publicState: PublicState;
  pPrimeA: number;
  pPrimeB: number;
}

export interface RunRoundParams {
  initialPublicState: PublicState;
  privateA: PrivateState;
  privateB: PrivateState;
  projection: ProjectionFn;
  receipt?: ReceiptFn;
}

export interface RunRoundResult {
  status: 'COMPLETE' | 'FAIL';
  publicState: PublicState;
  trace: number[];
  nextRoundState?: PublicState;
}

export type SessionStatus = 'IDLE' | 'RUNNING' | 'FAIL' | 'COMPLETE';

export interface ProtocolSnapshotV1 {
  format: 'psync.snapshot.v1';
  projectionId: string;
  createdAt: string;
  receiptEnabled: boolean;
  status: SessionStatus;
  publicState: PublicState;
  privateA: PrivateState;
  privateB: PrivateState;
  trace: number[];
  nextRoundState: PublicState | null;
}

export type ExportableSnapshotV1 = Omit<ProtocolSnapshotV1, 'format' | 'projectionId' | 'createdAt'>;
