import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const packageScript = new URL('../scripts/package.mjs', import.meta.url);
const output = root => path.join(root, 'dist', 'tab-optimize.zip');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });

test('package bytes depend on the commit, not checkout times, settings, or local files', async t => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'tab-optimize-package-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const first = path.join(scratch, 'first');
  const second = path.join(scratch, 'second');
  await mkdir(first);
  git(first, 'init', '--quiet');
  for (const dir of ['scripts', 'background', 'popup', 'options', 'shared', 'icons']) {
    await mkdir(path.join(first, dir));
  }
  await cp(packageScript, path.join(first, 'scripts/package.mjs'));
  const files = {
    'LICENSE': 'notice from the commit',
    'manifest.json': '{ "manifest_version": 3 }',
    'background/background.js': '// original bytes',
    'popup/popup.html': '<p>popup</p>',
    'options/options.html': '<p>options</p>',
    'shared/core.js': 'export const original = true;',
    'icons/icon.png': 'fixture icon',
    'icons/.DS_Store': 'excluded metadata',
    'notes.txt': 'not part of extension',
  };
  for (const [name, body] of Object.entries(files)) await writeFile(path.join(first, name), body);
  git(first, 'add', '-f', '.');
  git(first, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
    '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'Package fixture');
  git(scratch, 'clone', '--quiet', '--config', 'core.autocrlf=true', first, second);

  await utimes(path.join(first, 'manifest.json'), 1_700_000_000, 1_700_000_000);
  await utimes(path.join(second, 'manifest.json'), 1_800_000_000, 1_800_000_000);
  await writeFile(path.join(second, 'shared/core.js'), 'dirty changes');
  await writeFile(path.join(second, 'icons/untracked.png'), 'untracked test data');

  for (const [cwd, TZ] of [[first, 'America/Chicago'], [second, 'Pacific/Auckland']]) {
    execFileSync(process.execPath, ['scripts/package.mjs'], { cwd, env: { ...process.env, TZ } });
  }
  const firstZip = await readFile(output(first));
  const secondZip = await readFile(output(second));
  assert.deepEqual(firstZip, secondZip);
  assert.equal(firstZip.subarray(0, 4).toString('hex'), '504b0304', 'must be a ZIP');
  for (const required of ['LICENSE', 'manifest.json', 'background/background.js', 'popup/popup.html',
    'options/options.html', 'shared/core.js', 'icons/icon.png', 'notice from the commit']) {
    assert.ok(firstZip.includes(required), `ZIP must include ${required}`);
  }
  for (const excluded of ['.DS_Store', 'notes.txt', 'untracked.png', 'dirty changes', 'scripts/package.mjs']) {
    assert.equal(secondZip.includes(excluded), false, `ZIP must exclude ${excluded}`);
  }
});
