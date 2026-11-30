// Token Radar: the entrypoint. Reads the sealed snapshot, scores every pre-token protocol with the
// model in lib/model.ts, and writes the hand-in under the output directory:
//
//   board.json     the ranked board (the gate reads this)
//   data.js        the same board, shaped for the dashboard
//   dashboard/     this repository's dashboard, copied as it stands
//   screenshots/   this repository's screenshots, copied as they stand
//   dossier.json   the summary the judge reads, written last and built from the rest
//
// Run it the way the grader does, with the snapshot mounted at /input and the hand-in at /output.
// Outside that container: MAKEFUN_OUTPUT_DIR=<dir> node main.ts --input <snapshot.json|dir>.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));

// The dossier's caps, from the competition's reference gate: dashboard text is summarised up to
// 64 KiB, and at most four screenshots of at most 512 KiB each are carried.
const DOSSIER_TEXT_MAX = 65_536;
const DOSSIER_SHOTS = { max: 4, max_bytes: 524_288 };
const DOSSIER_DASHBOARD = { max_files: 400, max_bytes: 4_194_304 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** One --flag's value from the command line: `--flag value` or `--flag=value`, else the fallback. */
function flagValue(flag: string, fallback: string): string {
  const prefix = `--${flag}=`;
  for (let i = 0; i < process.argv.length; i++) {
    const a = process.argv[i]!;
    if (a === `--${flag}` && i + 1 < process.argv.length) return process.argv[i + 1]!;
    if (a.startsWith(prefix)) return a.slice(prefix.length);
  }
  return fallback;
}

/** Fail the run the way a person would want to read it: one line on stderr, exit 2 for bad input, 1 for a bad board. */
function die(message: string, code: number): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = flagValue('input', '/input');
const snapshotPath = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  die(`no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input`, 2);
}
const outDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) die(`the model wrote a board the gate refuses: ${issue}`, 1);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

/** Copy a flat directory of regular files, skipping dotfiles; returns the names copied. */
function copyFlat(fromDir: string, toDir: string): string[] {
  if (!existsSync(fromDir)) return [];
  mkdirSync(toDir, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(fromDir).sort()) {
    if (name.startsWith('.')) continue;
    const src = join(fromDir, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(toDir, name));
    names.push(name);
  }
  return names;
}

copyFlat(join(repoRoot, 'dashboard'), join(outDir, 'dashboard'));
const shots = copyFlat(join(repoRoot, 'screenshots'), join(outDir, 'screenshots'));
if (shots.length < 3) {
  die(`screenshots/ holds ${shots.length} image(s): hand in 3, the board, a detail view and a filtered view`, 1);
}
for (const name of shots) {
  if (!SHOT_NAME.test(name)) die(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`, 1);
}

// Written last on purpose: the scorer rebuilds the dossier from this same output and compares bytes.
const dossier = buildDossier(outDir, {
  text_max_bytes: DOSSIER_TEXT_MAX,
  screenshots: DOSSIER_SHOTS,
  dashboard: DOSSIER_DASHBOARD,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols scanned, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} pre-token ranked (${radar.early_size} beyond the watchlist), ${radar.set_aside_size} products set aside\n` +
    `token radar: wrote board.json, data.js, dashboard/, screenshots/ (${shots.length} images) and dossier.json under ${outDir}\n`,
);
