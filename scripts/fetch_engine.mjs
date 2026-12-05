// scripts/fetch_engine.mjs — fetch the vendored engine + map at setup time.
// Downloads from the project owner's wdb-bonk-bot repo at a PINNED commit and
// verifies sha256. Nothing proprietary is committed to this repo. Idempotent.
//
//   node scripts/fetch_engine.mjs            # fetch engine + parity oracle
//   node scripts/fetch_engine.mjs --refetch  # force re-download
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const VENDOR = path.join(ROOT, 'engine', 'vendor');
const REF = 'c5339e2f17609d1ec69cd4e2a26eaa9f89cdd367'; // pinned wdb-bonk-bot commit
const BASE = `https://raw.githubusercontent.com/Aethy-Niedlich/wdb-bonk-bot/${REF}`;

// sha256 of each vendored file at the pinned commit (verified locally at authoring time).
const FILES = [
  { src: 'sim/bonk/bonk-core.mjs',        dst: 'bonk-core.mjs',        sha: '8b74e9d1b2d6743384e877112bb003d678a6f11323446e5a47c9be01b1bf44d2', bytes: 909289 },
  { src: 'sim/bonk/Box2DModuleGlMod.js',  dst: 'Box2DModuleGlMod.js',  sha: '0f7645c88f53b51b731819c2f8ee3d9af5040c3c741371f8b1ff82c2074f3a83', bytes: 432463 },
  { src: 'sim/bonk/SafeTrig.js',          dst: 'SafeTrig.js',          sha: 'd1d09e414ba4c16bfb9ce8492f135bbc87b581c364a3b91019c4f93a18557b08', bytes: 989 },
  { src: 'sim/bonk/WDB_live_map.json',    dst: 'WDB_live_map.json',    sha: '0a03de57f8dc0b811cdc16ac03a33335268d99907a39b06f4155f09b4adb959b', bytes: 8047 },
];
// Parity oracle (the reference buildObs) — used only by gates, never imported by the bot.
const ORACLE = { src: 'sim/features.mjs', dst: '../reference_features.mjs', sha: null };

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const force = process.argv.includes('--refetch');

async function download(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  fs.mkdirSync(VENDOR, { recursive: true });
  const manifest = { ref: REF, fetchedAt: new Date().toISOString(), files: [] };
  for (const f of [...FILES, ORACLE]) {
    const out = path.join(VENDOR, f.dst);
    if (!force && fs.existsSync(out)) {
      const cur = sha256(fs.readFileSync(out));
      if (f.sha == null || cur === f.sha) {
        console.log(`= cached ${f.dst} (${cur.slice(0, 12)}…)`);
        manifest.files.push({ dst: f.dst, sha256: cur, bytes: fs.statSync(out).size });
        continue;
      }
      console.log(`! hash drift on cached ${f.dst}; re-fetching`);
    }
    const url = `${BASE}/${f.src}`;
    process.stdout.write(`↓ ${f.src} … `);
    const buf = await download(url);
    const got = sha256(buf);
    if (f.sha != null && got !== f.sha) {
      throw new Error(`sha256 mismatch for ${f.dst}\n  expected ${f.sha}\n  got      ${got}\nThe pinned commit may have changed; update fetch_engine.mjs deliberately.`);
    }
    if (f.bytes != null && buf.length !== f.bytes) {
      throw new Error(`byte size mismatch for ${f.dst}: expected ${f.bytes}, got ${buf.length}`);
    }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf);
    console.log(`ok ${buf.length} bytes (${got.slice(0, 12)}…)`);
    manifest.files.push({ dst: f.dst, sha256: got, bytes: buf.length });
  }
  fs.writeFileSync(path.join(VENDOR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log('\nEngine vendored to engine/vendor/. Parity oracle at engine/reference_features.mjs.');
  console.log('These files are gitignored and are NOT redistributed by this repository.');
}

main().catch((e) => { console.error('\nFETCH FAILED:', e.message); process.exit(1); });
