import { PSYNC_P_SIZE, type ProjectionFn } from './types';

export const defaultProjection: ProjectionFn = ({ U, line, residual }) => {
  const step = line === 1 ? 37 : 13;
  const direction = residual === 0 ? 1 : -1;
  return (U.p + step * (U.k + 1) * direction + PSYNC_P_SIZE) % PSYNC_P_SIZE;
};
