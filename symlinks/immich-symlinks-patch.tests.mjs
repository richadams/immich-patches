/*
This runs tests against the patched code to ensure it does what I expected it to do.
If there are failures, then it means the patch either didn't work, or didn't do
what I wanted it to do. In either case, that's bad.
*/

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

// Locate the compiled Immich server directory.
const candidates = [
  process.cwd(),
  join(process.cwd(), 'server'),
  join(process.cwd(), '..', 'server'),
];

const serverDir = candidates.find((dir) =>
  existsSync(join(dir, 'dist/repositories/storage.repository.js')),
);

if (!serverDir) {
  throw new Error('Could not locate the compiled Immich server directory.');
}

// Import the actual compiled repository for runtime tests.
const repositoryPath = join(serverDir, 'dist/repositories/storage.repository.js');
const { StorageRepository } = await import(pathToFileURL(repositoryPath).href);

//////////////////////////////////////////////////////////////////////////////////////////
// Sanity check to make sure the files contain the expected patched code.
// This does NOT validate they actually work, just that they are there.

const repositorySource = await (await import('node:fs/promises')).readFile(repositoryPath, 'utf8');

assert.doesNotMatch(
  repositorySource,
  /\bfollowSymbolicLinks\s*:\s*false\b/,
  'The glob symlink-following restriction is still present.',
);

assert.doesNotMatch(
  repositorySource,
  /\bfollowSymlinks\s*:\s*false\b/,
  'The watcher symlink-following restriction is still present.',
);

assert.ok(
  repositorySource.includes('ignored: (path) => matchesIgnoredPath(path)'),
  'The watcher still has the symlink-specific ignored callback.',
);

console.log('[immich-symlinks-patch-tests] File content tests PASSED.');

//////////////////////////////////////////////////////////////////////////////////////////
// Validate the actual code paths using real directories and symbolic links.

const testDirectory = await mkdtemp(join(tmpdir(), 'immich-symlinks-test-'));
const libraryDirectory = join(testDirectory, 'library');
const externalDirectory = join(testDirectory, 'external');
const symlinkDirectory = join(libraryDirectory, 'linked');

const regularFile = join(libraryDirectory, 'regular.jpg');
const linkedFile = join(externalDirectory, 'linked.jpg');

const repository = new StorageRepository({
  setContext() {},
});

// Helper function to verify a file was returned, including when returned through
// a symlink. realpath confirms that the result points to the expected physical file.
async function assertFileFound({ name, paths, expectedPath, operation }) {
  const matches = paths.filter((filePath) => basename(filePath) === name);

  assert.equal(
    matches.length,
    1,
    `${operation}: expected exactly one result for ${name}, found ${matches.length}.`,
  );

  assert.equal(
    await realpath(matches[0]),
    await realpath(expectedPath),
    `${operation}: ${name} does not resolve to the expected file.`,
  );
}

// Helper to prevent watcher tests from hanging indefinitely.
function withTimeout(promise, milliseconds, message) {
  let timeout;

  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(message)), milliseconds);
    }),
  ]).finally(() => clearTimeout(timeout));
}

// Helper to create a promise that can be resolved or rejected by an event callback.
function createDeferred() {
  let resolve;
  let reject;

  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

try {
  // Set up a library directory and an external directory.
  await mkdir(libraryDirectory, { recursive: true });
  await mkdir(externalDirectory, { recursive: true });

  // Create one regular file and one file accessible only through the symlink.
  await writeFile(regularFile, 'regular file');
  await writeFile(linkedFile, 'linked file');

  // Link a directory outside the library into the library.
  await symlink(externalDirectory, symlinkDirectory, 'dir');

  // Create an instance of Immich's actual repository implementation.
  const storage = repository;

  ////////////////////////////////////////////////////////////////////////////////////////
  // Test crawl(): it should follow directory symlinks.

  const crawledFiles = await storage.crawl({
    pathsToCrawl: [libraryDirectory],
    exclusionPatterns: [],
    includeHidden: false,
  });

  assert.equal(
    crawledFiles.length,
    2,
    `crawl(): expected two files, found ${crawledFiles.length}.`,
  );

  await assertFileFound({
    name: 'regular.jpg',
    paths: crawledFiles,
    expectedPath: regularFile,
    operation: 'crawl()',
  });

  await assertFileFound({
    name: 'linked.jpg',
    paths: crawledFiles,
    expectedPath: linkedFile,
    operation: 'crawl()',
  });

  console.log('[immich-symlinks-patch-tests] crawl() symlink test PASSED.');

  ////////////////////////////////////////////////////////////////////////////////////////
  // Test walk(): it should follow directory symlinks while streaming batches.

  const walkedFiles = [];

  for await (const batch of storage.walk({
    pathsToCrawl: [libraryDirectory],
    exclusionPatterns: [],
    includeHidden: false,
    take: 10,
  })) {
    walkedFiles.push(...batch);
  }

  assert.equal(
    walkedFiles.length,
    2,
    `walk(): expected two files, found ${walkedFiles.length}.`,
  );

  await assertFileFound({
    name: 'regular.jpg',
    paths: walkedFiles,
    expectedPath: regularFile,
    operation: 'walk()',
  });

  await assertFileFound({
    name: 'linked.jpg',
    paths: walkedFiles,
    expectedPath: linkedFile,
    operation: 'walk()',
  });

  console.log('[immich-symlinks-patch-tests] walk() symlink test PASSED.');

  ////////////////////////////////////////////////////////////////////////////////////////
  // Test watch(): it should detect new files created inside a symlinked directory.

  const watchedFileName = 'watched.jpg';
  const watchedFile = join(externalDirectory, watchedFileName);

  const ready = createDeferred();
  const added = createDeferred();

  // Start watching the library directory, suppressing initial file events.
  const closeWatcher = storage.watch(
    [libraryDirectory],
    {
      ignored: [],
      ignoreInitial: true,
    },
    {
      onReady: () => ready.resolve(),
      onAdd: (filePath) => {
        if (basename(filePath) === watchedFileName) {
          added.resolve(filePath);
        }
      },
      onError: (error) => {
        ready.reject(error);
        added.reject(error);
      },
    },
  );

  try {
    // Attach timeouts immediately so watcher errors cannot cause unhandled rejections.
    const readyPromise = withTimeout(
      ready.promise,
      15_000,
      'watch(): timed out waiting for the watcher to become ready.',
    );

    const addedPromise = withTimeout(
      added.promise,
      15_000,
      'watch(): did not detect a file created inside the symlinked directory.',
    );

    await readyPromise;

    // Create a new file in the external directory after watching has started.
    await writeFile(watchedFile, 'new linked file');

    const addedPath = await addedPromise;

    assert.equal(
      basename(addedPath),
      watchedFileName,
      'watch(): unexpected file reported by the watcher.',
    );

    assert.equal(
      await realpath(addedPath),
      await realpath(watchedFile),
      'watch(): reported file does not resolve to the expected symlink target.',
    );
  } finally {
    await closeWatcher();
  }

  console.log('[immich-symlinks-patch-tests] watch() symlink test PASSED.');
} finally {
  // Remove the temporary directories and symlink.
  await rm(testDirectory, { recursive: true, force: true });
}

console.log('[immich-symlinks-patch-tests] All tests PASSED.');
