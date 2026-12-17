/*
This patch reverses https://github.com/immich-app/immich/pull/20877 and restores the
previous behavior of including assets associated with hidden people in memories.
*/

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

console.log('[immich-hidden-person-memories-patch] Applying patch...');

// Locate the compiled Immich server file we'll be patching.
const serverDir = join(process.cwd(), 'server');
const repositoryPath = join(serverDir, 'dist/repositories/memory.repository.js');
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

// v4 changed from .val to .lit as part of the postgres updates. This supports both.
const literalMethod = repository.includes('.lit(1).as(\'one\')') ? 'lit' : 'val';

// The specific part of the query we're going to remove.
const hiddenPersonFilter = `.where((eb) => eb.not(eb.exists(eb
            .selectFrom('asset_face')
            .innerJoin('person', (join) => join
            .onRef('person.personGroupId', '=', 'asset_face.personGroupId')
            .onRef('person.ownerId', '=', 'asset.ownerId'))
            .select((eb) => eb.${literalMethod}(1).as('one'))
            .whereRef('asset_face.assetId', '=', 'asset.id')
            .where('person.isHidden', '=', true))))`;

// Detect if already patched.
if (!repository.includes(hiddenPersonFilter)) {
  // Verify there's no 'person.isHidden' anywhere in the file.
  // If the filter updates in future to not match above, I want to know.
  if (repository.includes("person.isHidden")) {
    throw new Error('Hidden person filter still exists, but patch trigger did not match; refusing to start.');
  }

  console.log('[immich-blank-descriptions-patch] Patch already applied. Nothing to do.');

// Otherwise, apply the patch.
} else {
  repository = replaceExactly(
    repository,
    hiddenPersonFilter,
    '',
    'Memory repository hidden-person filter',
  );

  await writeFile(repositoryPath, repository);
  console.log('[immich-hidden-person-memories-patch] Patch applied successfully.');
}
