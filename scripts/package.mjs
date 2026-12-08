import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const output = path.join(dist, 'tab-optimize.zip');
mkdirSync(dist, { recursive: true });
const scratch = mkdtempSync(path.join(dist, '.package-'));

try {
  const archive = path.join(scratch, 'tab-optimize.zip');
  // Use the commit tree and timestamp, not this checkout's files or mtimes.
  // Store without compression to avoid differences between zlib versions.
  execFileSync('git', [
    '-c', 'core.autocrlf=false', '-c', 'core.eol=lf',
    'archive', '--format=zip', '-0', `--output=${archive}`, 'HEAD', '--',
    'LICENSE', 'manifest.json', 'background', 'popup', 'options', 'shared', 'icons',
    ':(exclude,glob)**/.DS_Store',
  ], { cwd: root, env: { ...process.env, TZ: 'UTC' }, stdio: 'inherit' });
  renameSync(archive, output);
  console.log('Built dist/tab-optimize.zip from the checked-out commit.');
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
