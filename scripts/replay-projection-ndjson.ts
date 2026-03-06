import { readProjectionStepLogNdjson, replayEventLog, reduceProjectionPointerState } from '../src/index';

function usage(): never {
  console.error('usage: replay-projection-ndjson <path-to-ndjson>');
  process.exit(2);
}

const path = process.argv[2];
if (!path) {
  usage();
}

try {
  const log = readProjectionStepLogNdjson(path);
  const pointer = replayEventLog(log, null as number | null, (state, payload) =>
    reduceProjectionPointerState(state, payload),
  );
  console.log(`ok entries=${log.entries.length} pointer=${pointer ?? 'null'}`);
  process.exit(0);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`error ${message}`);
  process.exit(1);
}
