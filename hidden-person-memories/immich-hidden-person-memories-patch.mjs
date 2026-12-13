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

// Markers for where I'll be patching.
const searchMethodMarker = 'search(ownerId, dto) {';
const personAssetsMethodMarker = 'personAssets(ownerId, personGroupId) {';
const assetJoinMarker = ".whereRef('memory_asset.memoriesId', '=', 'memory.id')";
const assetOrderMarker = ".orderBy('asset.fileCreatedAt', 'asc')";
const deletedAtMarker = ".where('asset.deletedAt', 'is', null)";

// Locate the search method so we don't accidentally match another query.
const searchMethodIndex = repository.indexOf(searchMethodMarker);
if (
  searchMethodIndex === -1 ||
  repository.indexOf(searchMethodMarker, searchMethodIndex + 1) !== -1
) {
  throw new Error('Expected exactly one memory search method.');
}

// Use the next method as the end boundary.
const nextMethodIndex = repository.indexOf(
  personAssetsMethodMarker,
  searchMethodIndex + searchMethodMarker.length,
);
if (nextMethodIndex === -1) {
  throw new Error('Could not locate the end of the memory search method.');
}

const searchMethod = repository.slice(searchMethodIndex, nextMethodIndex);

// Sanity check: Should only be one asset query within search().
const assetJoinIndexInMethod = searchMethod.indexOf(assetJoinMarker);
if (
  assetJoinIndexInMethod === -1 ||
  searchMethod.indexOf(assetJoinMarker, assetJoinIndexInMethod + 1) !== -1
) {
  throw new Error('Expected exactly one memory asset query in search().');
}

// Sanity check: Locate the asset ordering clause within that query.
const assetOrderIndexInMethod = searchMethod.indexOf(
  assetOrderMarker,
  assetJoinIndexInMethod + assetJoinMarker.length,
);
if (
  assetOrderIndexInMethod === -1 ||
  searchMethod.indexOf(assetOrderMarker, assetOrderIndexInMethod + 1) !== -1
) {
  throw new Error('Expected exactly one memory asset ordering clause in search().');
}

// Convert the positions back to offsets in the full file.
const assetJoinIndex = searchMethodIndex + assetJoinIndexInMethod;
const assetOrderIndex = searchMethodIndex + assetOrderIndexInMethod;

// Find the filter within the memory asset query.
const filterStart = repository.indexOf('.where((eb) =>', assetJoinIndex + assetJoinMarker.length);
const orderLineStart = repository.lastIndexOf('\n', assetOrderIndex) + 1;

// If the filter is already gone. Verify the expected query structure remains.
if (filterStart === -1 || filterStart >= orderLineStart) {
  const deletedAtIndex = repository.lastIndexOf(deletedAtMarker, orderLineStart);

  if (
    deletedAtIndex < assetJoinIndex ||
    repository.slice(deletedAtIndex + deletedAtMarker.length, orderLineStart).trim() !== ''
  ) {
    throw new Error('Unexpected source state; refusing to start.');
  }

  console.log('[immich-hidden-person-memories-patch] Patch already applied. Nothing to do.');

// Otherwise, let's patch!
} else {
  const filterLineStart = repository.lastIndexOf('\n', filterStart) + 1;
  const hiddenPersonFilter = repository.slice(filterLineStart, orderLineStart);

  // Verify that this is the expected filter before removing it.
  const expectedFragments = [
    ".selectFrom('asset_face')",
    ".innerJoin('person'",
    ".whereRef('asset_face.assetId', '=', 'asset.id')",
    ".where('person.isHidden', '=', true)",
  ];

  if (!expectedFragments.every((fragment) => hiddenPersonFilter.includes(fragment))) {
    throw new Error('Found unexpected filter; refusing to patch.');
  }

  // If we get to here, we're good to patch.
  repository = replaceExactly(
    repository,
    hiddenPersonFilter,
    '',
    'Memory repository hidden person filter',
  );

  await writeFile(repositoryPath, repository);
  console.log('[immich-hidden-person-memories-patch] Patch applied successfully.');
}
