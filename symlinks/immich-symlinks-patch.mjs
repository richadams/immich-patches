/*
This patch reverses https://github.com/immich-app/immich/pull/32614 and restores the
previous behavior of following symbolic links.
*/

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

console.log('[immich-symlinks-patch] Applying patch...');

// Locate the compiled Immich server file we'll be patching.
const serverDir = join(process.cwd(), 'server');
const repositoryPath = join(serverDir, 'dist/repositories/storage.repository.js');
let repository = await readFile(repositoryPath, 'utf8');

// Helper to basically do find/replace, but it requires exactly one match so that
// an unexpected server update won't silently patch the wrong code and cause mayhem.
function replaceExactly(source, original, replacement, label) {
  const count = source.split(original).length - 1;
  if (count !== 1) {
    throw new Error(`${label}: expected exactly one match, found ${count}`);
  }
  return source.replace(original, replacement);
}

////////////////////////////////////////////////////////////////////////////////////////////////////

// There's two bits to undo. The glob options, and the watcher config.

// The glob options we're going to remove.
const globOption = 'followSymbolicLinks: false,';

// The watcher options we're going to remove.
const watcherOption = 'followSymlinks: false,';
const patchedIgnored = 'ignored: (path, stats) => !!stats?.isSymbolicLink() || matchesIgnoredPath(path)';

// The replacement watcher ignore callback we'll swap in. This was what it was before.
const originalIgnored = 'ignored: (path) => matchesIgnoredPath(path)';

// Detect if already patched.
if (
  !repository.includes(globOption) &&
  !repository.includes(watcherOption) &&
  !repository.includes(patchedIgnored) &&
  repository.includes(originalIgnored)
) {
  console.log('[immich-symlinks-patch] Patch already applied. Nothing to do.');

// Otherwise, apply the patch.
} else {
  // Verify the expected original code exists.
  const globCount = repository.split(globOption).length - 1;
  if (globCount !== 2) {
    throw new Error(`Expected exactly two glob options, found ${globCount}.`);
  }

  // Remove the glob options (use replaceAll rather than helper since the helper
  // expects exactly one, and we have two).
  repository = repository.replaceAll(globOption, '');

  // Remove the watcher symlink option.
  repository = replaceExactly(
    repository,
    watcherOption,
    '',
    'Watcher followSymlinks option'
  );

  // Replace the watcher ignore callback with the original one.
  repository = replaceExactly(
    repository,
    patchedIgnored,
    originalIgnored,
    'Watcher ignored callback'
  );

  await writeFile(repositoryPath, repository);
  console.log('[immich-symlinks-patch] Patch applied successfully.');
}
