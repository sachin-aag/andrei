export type ElrEvalCliArgs = {
  dryRun: boolean;
  setup: boolean;
  syncGold: boolean;
  judge: boolean;
  calibrate: boolean;
  experiment: boolean;
  backfill: boolean;
  write: boolean;
  list: boolean;
};

export function parseElrEvalArgs(argv: string[]): ElrEvalCliArgs {
  const flags = {
    dryRun: false,
    setup: false,
    syncGold: false,
    judge: false,
    calibrate: false,
    experiment: false,
    backfill: false,
    write: false,
    list: false,
  };
  for (const arg of argv) {
    if (arg === "--") continue;
    switch (arg) {
      case "--dry-run":
        flags.dryRun = true;
        break;
      case "--setup":
        flags.setup = true;
        break;
      case "--sync-gold":
        flags.syncGold = true;
        break;
      case "--judge":
        flags.judge = true;
        break;
      case "--calibrate":
        flags.calibrate = true;
        break;
      case "--experiment":
        flags.experiment = true;
        break;
      case "--backfill":
        flags.backfill = true;
        break;
      case "--write":
        flags.write = true;
        break;
      case "--list":
        flags.list = true;
        break;
      default:
        if (arg.startsWith("-")) {
          throw new Error(`Unknown flag ${arg}`);
        }
    }
  }
  const live =
    flags.setup ||
    flags.syncGold ||
    flags.judge ||
    flags.calibrate ||
    flags.experiment ||
    flags.backfill ||
    flags.list;
  if (!live) flags.dryRun = true;
  return flags;
}

export function databaseHostFromUrl(url: string | undefined): string {
  if (!url?.trim()) return "(DATABASE_URL unset)";
  try {
    const parsed = new URL(url.replace(/^postgres:\/\//i, "postgresql://"));
    return parsed.hostname || "(unparseable host)";
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

export function looksLikeNeonHost(host: string): boolean {
  return host.endsWith(".neon.tech");
}
