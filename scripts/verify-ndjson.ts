import { readEventLogNdjson } from '../src/index';

function usage(): never {
  console.error('usage: verify-ndjson <path-to-ndjson>');
  process.exit(2);
}

const path = process.argv[2];
if (!path) {
  usage();
}

try {
  const log = readEventLogNdjson(path);
  console.log(`ok entries=${log.entries.length}`);
  process.exit(0);
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`error ${message}`);
  process.exit(1);
}
