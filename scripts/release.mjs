// Publish the built installer and its update metadata as one GitHub release (needs gh CLI).
// Usage: npm run dist && node scripts/release.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const v = pkg.version;
const dir = 'release';
const files = [`GeldFlow-Setup-${v}.exe`, `GeldFlow-Setup-${v}.exe.blockmap`, 'latest.yml'].map((f) => path.join(dir, f));
for (const f of files) if (!fs.existsSync(f)) throw new Error('missing ' + f);
const meta = fs.readFileSync(path.join(dir, 'latest.yml'), 'utf8');
if (!meta.includes(`version: ${v}`)) throw new Error('latest.yml is not for ' + v);
const size = fs.statSync(files[0]).size;
if (!meta.includes(`size: ${size}`)) throw new Error('latest.yml does not match the installer — rebuild with npm run dist');

const repo = 'whispmire/geldflow';
const gh = (...args) => execFileSync('gh', args, { stdio: 'inherit' });
let exists = true;
try { execFileSync('gh', ['release', 'view', 'v' + v, '-R', repo], { stdio: 'ignore' }); } catch { exists = false; }
if (exists) gh('release', 'upload', 'v' + v, ...files, '-R', repo, '--clobber');
else gh('release', 'create', 'v' + v, ...files, '-R', repo, '--title', `GeldFlow ${v}`, '--notes', process.env.NOTES || `GeldFlow ${v}`);
console.log('released', v);
