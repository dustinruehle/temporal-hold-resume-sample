import { ParseArgsConfig, parseArgs } from 'node:util';

export function args(options: ParseArgsConfig['options'] = {}) {
  return parseArgs({ args: process.argv.slice(2), options, allowPositionals: true });
}

export function main(fn: () => Promise<void>): void {
  fn().then(
    () => process.exit(0),
    (err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
