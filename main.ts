// AURORA POSTAL — Sky Lantern Courier (Node 22, standard library only).
// An archipelago mail run in a cream-and-crimson floatplane: choose fuel or a spare crate at the
// briefing, take off from the water between the lantern buoys, drop glowing crates onto village
// pads through real wind, climb for the golden rings if the tanks allow, then bring her home to
// runway 01 through the windshear and sign the log. Three routes unlock in order and each changes
// the light and the weather — the Dawn Run before sunrise, the Aurora Express from noon over the
// coral lagoon through sunset to the aurora above the sea fog, and the Volcano Final in ridge sink
// and gusts. One simulation flies a real position on the chart in metres, so the drop predictor,
// the postal chart, the cockpit PAPI, the fuel projection and the landing grader all read the same
// numbers. C or V cycles three cameras over that one state — the scene cameras the route
// chooses, a true chase camera behind the wing that you can simply fly from, and the full
// cockpit. The game itself is this directory's game/ folder — plain static files a desktop browser
// loads offline (game/index.html plus ES modules under game/src/, every pixel drawn in Canvas 2D
// code, every sound synthesized with WebAudio, no library and no network request). This program
// hands the entry in: it copies game/ and screenshots/ from beside this file to /output and writes
// /output/dossier.json, the summary the judge reads, with the vendored make.fun library. The four
// screenshots are real renders of the game's own ?shot= scenes at 1280x480 — lagoon (the cover:
// noon over the coral lagoon, the game's only top-down camera), flight (a sunset delivery with the
// ring-or-route decision in the world), cockpit (the instrument seat on approach) and touchdown
// (the rollout on runway 01 under the aurora, log signed, the whole flight settled on one card).
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });

// The scorer's own caps (reference/gate.json): only text_max_bytes shapes the bytes; the others refuse an entry the
// scorer would refuse (more than 4 screenshots or one over 256 KiB; more than 993 files in game/ or 48 MiB of game
// files, in all, or a path under game/ over 1000 bytes: game/ counts beside /output's own 1000-entry cap, its
// screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
// ---- AURORA POSTAL delivery preflight, written for this entry --------------------------
// The vendored refusal report further down knows the scorer's generic rules, but it has no
// idea which four moments this particular game is supposed to show a judge. That knowledge
// lives here instead: the route a lantern parcel takes, in the order a player flies it.
const LANTERN_ROUTE = [
  { order: 1, scene: 'lagoon', moment: 'noon over the coral lagoon, the cover' },
  { order: 2, scene: 'flight', moment: 'a sunset delivery, ring or route home' },
  { order: 3, scene: 'cockpit', moment: 'the instrument seat on approach' },
  { order: 4, scene: 'touchdown', moment: 'the rollout on runway 01, the log signed' },
] as const;

function parcelWeight(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kib = bytes / 1024;
  return kib < 1024 ? `${kib.toFixed(1)} KiB` : `${(kib / 1024).toFixed(2)} MiB`;
}

function countGameFiles(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = countGameFiles(child);
      files += nested.files;
      bytes += nested.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += lstatSync(child).size;
    }
  }
  return { files, bytes };
}

/**
 * Checks that the copied output really tells this game's story before the dossier is built.
 * Each stop on the lantern route needs exactly one screenshot named `<order>-<scene>` with a
 * picture extension, holding some bytes and no more than the scorer allows per image. Returns
 * the list of problems found, empty when the parcel is ready to fly; it never throws, so a
 * good run keeps its existing behaviour and only gains the summary line printed by the caller.
 */
function preflightLanternRoute(dir: string, perImageCap: number): string[] {
  const problems: string[] = [];
  const shotsDir = join(dir, 'screenshots');
  let present: string[] = [];
  try {
    present = readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort();
  } catch {
    return [`screenshots/ could not be read, so none of the ${LANTERN_ROUTE.length} lantern-route scenes can be checked`];
  }
  for (const stop of LANTERN_ROUTE) {
    const stem = `${stop.order}-${stop.scene}`;
    const matches = present.filter((name) => name.replace(/\.[^.]+$/, '') === stem);
    if (matches.length === 0) {
      problems.push(`scene ${stop.order} (${stop.scene}: ${stop.moment}) is missing — expected screenshots/${stem}.jpg or .png`);
      continue;
    }
    if (matches.length > 1) {
      problems.push(`scene ${stop.order} (${stop.scene}) has ${matches.length} files (${matches.join(', ')}); keep exactly one`);
    }
    for (const name of matches) {
      if (!/\.(jpg|jpeg|png)$/i.test(name)) {
        problems.push(`screenshots/${name} is not a .jpg or .png picture of the ${stop.scene} scene`);
        continue;
      }
      const size = lstatSync(join(shotsDir, name)).size;
      if (size === 0) problems.push(`screenshots/${name} is empty, so the ${stop.scene} scene would reach the judge as a blank frame`);
      else if (size > perImageCap) problems.push(`screenshots/${name} weighs ${parcelWeight(size)}, over the ${parcelWeight(perImageCap)} limit for one screenshot`);
    }
  }
  const knownStems = new Set(LANTERN_ROUTE.map((stop) => `${stop.order}-${stop.scene}`));
  for (const name of present) {
    if (!knownStems.has(name.replace(/\.[^.]+$/, ''))) {
      problems.push(`screenshots/${name} is not one of the four lantern-route scenes (${[...knownStems].join(', ')})`);
    }
  }
  return problems;
}

const routeProblems = preflightLanternRoute(out, caps.screenshots?.max_bytes ?? 262144);
if (routeProblems.length > 0) {
  console.error(`AURORA POSTAL preflight: the lantern route is not ready (${routeProblems.length} problem${routeProblems.length === 1 ? '' : 's'}):`);
  for (const problem of routeProblems) console.error(`  - ${problem}`);
} else {
  const cargo = countGameFiles(join(out, 'game'));
  const stops = LANTERN_ROUTE.map((stop) => stop.scene).join(' -> ');
  console.log(`AURORA POSTAL delivery: ${LANTERN_ROUTE.length} scenes checked (${stops}), game carries ${cargo.files} files at ${parcelWeight(cargo.bytes)}, dossier next.`);
}

try {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, caps),
  );
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print every one, each path with the cap it is over, and exit 1. The
  // grader keeps a run's output from you, so a local run (above) is where you read this before you submit.
  console.error(refusalReport(out, 'game', caps, err));
  process.exitCode = 1;
}

// ---- dossier refusals: this block is the same in every make.fun game and app kit's main.ts ----

/**
 * Every refusal buildDossier would make of `dir` under `caps`, one line each, where buildDossier itself stops at the
 * first: a cap (`dossier cap:`) with the path over it and what was measured, a count or bytes, or another rule a file
 * breaks (`dossier:`). `root` is the directory the kit hands in, game or app. It reads only directory listings and
 * each screenshot's first 8 bytes.
 */
function dossierRefusals(dir: string, root: 'game' | 'app', caps: DossierCaps): string[] {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const cap = (k: 'max_files' | 'max_bytes' | 'path_max_bytes'): number | undefined => (caps as unknown as Record<string, number | undefined>)[`${root}_${k}`];
  const isDirectory = (path: string): boolean => {
    try {
      return lstatSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const listing = (path: string, shown: string) => {
    try {
      return readdirSync(path, { withFileTypes: true });
    } catch {
      found.push(`dossier: ${shown} cannot be read`);
      return [];
    }
  };

  // The tree, walked as buildDossier walks it: every file, directory and link is an entry, and the files' sizes are summed.
  const treeDir = join(dir, root);
  const maxEntries = cap('max_files') ?? Infinity;
  const maxTreeBytes = cap('max_bytes') ?? Infinity;
  const maxPathBytes = cap('path_max_bytes') ?? GAME_PATH_MAX_BYTES;
  if (!isDirectory(treeDir)) found.push(`dossier: ${root}/ is missing or not a directory (it is a directory of static files, its index.html at its root)`);
  else {
    const files: { path: string; bytes: number }[] = [];
    const directories: string[] = [];
    const longPaths: string[] = [];
    // The entries in each directory at the tree's root, at any depth: where a count over the cap comes from.
    const under = new Map<string, number>();
    let entries = 0;
    const stack = [''];
    while (stack.length > 0) {
      const rel = stack.pop()!;
      for (const e of listing(rel === '' ? treeDir : join(treeDir, rel), rel === '' ? `${root}/` : `${root}/${rel}/`)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > maxPathBytes) longPaths.push(`dossier cap: ${root}/${path} is a path of ${n(pathBytes)} bytes (max ${n(maxPathBytes)})`);
        entries++;
        const top = path.split('/')[0]!;
        const st = lstatSync(join(treeDir, path));
        if (st.isDirectory()) {
          directories.push(path);
          stack.push(path);
        } else if (st.isFile()) files.push({ path, bytes: st.size });
        else found.push(`dossier: ${root}/${path} is a symbolic link or special file (${root}/ holds plain files and directories only)`);
        if (rel !== '') under.set(top, (under.get(top) ?? 0) + 1);
      }
    }
    found.push(...longPaths.slice(0, 5));
    if (longPaths.length > 5) found.push(`dossier cap: ... and ${n(longPaths.length - 5)} more paths under ${root}/ over ${n(maxPathBytes)} bytes`);
    if (entries > maxEntries) {
      const most = [...under].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([top, count]) => `${root}/${top}/ (${n(count)})`);
      found.push(`dossier cap: ${root}/ has ${n(entries)} files and directories (max ${n(maxEntries)})${most.length > 0 ? `; the most in ${most.join(', ')}` : ''}`);
    }
    const total = files.reduce((sum, f) => sum + f.bytes, 0);
    if (total > maxTreeBytes) {
      const largest = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 3).map((f) => `${root}/${f.path} (${n(f.bytes)} bytes)`);
      found.push(`dossier cap: ${root}/'s files come to ${n(total)} bytes (max ${n(maxTreeBytes)}); the largest: ${largest.join(', ')}`);
    }
    const index = files.find((f) => f.path === 'index.html');
    if (directories.includes('index.html')) found.push(`dossier: ${root}/index.html is a directory, not the page`);
    else if (index === undefined) found.push(`dossier: ${root}/index.html is missing (the page a browser opens, at ${root}/'s root)`);
    else if (index.bytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: ${root}/index.html is ${n(index.bytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }

  // screenshots/: its plain files whose names do not start with '.', in name order, as buildDossier reads them.
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDirectory(shotsDir)) found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  else {
    const shots = listing(shotsDir, 'screenshots/')
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${n(shots.length)} files (max ${n(maxShots)}): ${shots.join(', ')}`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      const bytes = lstatSync(path).size;
      if (bytes > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(bytes)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images: keep a file such as shots.json beside it)`);
      }
    }
  }
  return found;
}

/** What main.ts prints on stderr when buildDossier refuses: every refusal dossierRefusals finds, then buildDossier's own words. */
function refusalReport(dir: string, root: 'game' | 'app', caps: DossierCaps, err: Error): string {
  let found: string[] = [];
  try {
    found = dossierRefusals(dir, root, caps);
  } catch {
    // A file that went away mid-walk: buildDossier's own words below still name what it refused.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
