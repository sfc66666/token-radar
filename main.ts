// token-radar-01 entry: a token launch radar for Node 22, standard library only.
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores every
// protocol that records no token with the model in lib/model.ts, gives each a farm plan from
// lib/plan.ts, and writes the ranked board to /output/board.json. It writes the dashboard's dataset to
// /output/data.js, copies this repository's dashboard/ and screenshots/ to /output, and writes
// /output/dossier.json last, with the vendored make.fun library, so the scorer's rebuild from the same
// /output compares byte for byte.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Two runs on one snapshot write the same bytes: nothing here reads the clock, the environment's
// locale or a random source; the snapshot's as_of is the only date the model knows.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildBoard, buildRadar, dataScript, parseSnapshot, RadarError } from './lib/model.ts';
import { farmPlan } from './lib/plan.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's caps (reference/gate.json): the text cap shapes the dossier's bytes, the rest only refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 512 * 1024 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4 * 1024 * 1024 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** `--name <value>` or `--name=<value>` out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

/** Write one line to stderr and exit with `code`. */
function fail(code: number, message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(code);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(2, `no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

// 1. Read the sealed snapshot and refuse one that is not the shape the model scores.
let snapshot;
try {
  snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
} catch (err) {
  if (err instanceof RadarError) fail(2, err.message);
  throw err;
}

// 2. Score every protocol that records no token, plan its farm, rank by implied value.
const board = buildBoard(snapshot, farmPlan);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(1, `the model wrote a board the gate refuses: ${issue}`);
const radar = buildRadar(snapshot, board);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: snapshot.as_of, model: radar.model_version, rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

// 3. The dashboard: the page and its source, with no network address anywhere in it.
const pageFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
if (!pageFiles.includes('index.html') || !pageFiles.some((n) => n.endsWith('.css')) || !pageFiles.some((n) => n.endsWith('.js'))) {
  fail(1, `dashboard/ needs index.html, a .css file and a .js file; it holds ${pageFiles.join(', ') || 'nothing'}`);
}
let sourceBytes = 0;
for (const name of pageFiles) {
  if (!IMAGE_NAME.test(name)) fail(1, `dashboard/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
  const text = readFileSync(join(out, 'dashboard', name), 'utf8');
  if (/\bhttps?:\/\//.test(text)) fail(1, `dashboard/${name} names an http:// or https:// address: the page renders with no network`);
  sourceBytes += Buffer.byteLength(text, 'utf8');
}
if (sourceBytes > TEXT_MAX_BYTES) {
  process.stderr.write(`token radar: warning: dashboard/ is ${sourceBytes} bytes of source, over the ${TEXT_MAX_BYTES} the dossier shows whole\n`);
}

// 4. The screenshots: three or four whole images, the board, a detail view and a filtered view.
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) fail(1, `screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view`);
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) fail(1, `screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

// 5. The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }));

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored ` +
    `(${radar.counts.early} early, ${radar.counts.live} with a token set aside as reference)\n` +
    `token radar: top of the board: ${board
      .slice(0, 3)
      .map((r) => `${r.name} $${r.implied_value_usd.toLocaleString('en-US')}`)
      .join(', ')}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${pageFiles.length} files, ${sourceBytes} bytes of source), ` +
    `${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
