/*
This patch fixes description fallback when an EXIF ImageDescription contains
only whitespace, preventing it from taking precedence over a valid XMP sidecar
Description.

tl;dr Trim each description candidate _before_ falling back to the next one.
*/

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

console.log('[immich-blank-descriptions-patch] Applying patch...');

// Locate the compiled Immich server file we'll be patching.
const serverDir = join(process.cwd(), 'server');
const metadataPath = join(serverDir, 'dist/services/metadata.service.js');

// Helper to find and replace text, requiring exactly one match.
function replaceExactly(source, original, replacement, label) {
  const count = source.split(original).length - 1;
  if (count !== 1) {
    throw new Error(`${label}: expected exactly one match, found ${count}`);
  }
  return source.replace(original, replacement);
}

// Read the compiled metadata service.
let metadata = await readFile(metadataPath, 'utf8');

////////////////////////////////////////////////////////////////////////////////////////////////////

// Original description selection, which trims only after choosing a value.
const originalDescription =
  "description: String(exifTags.ImageDescription || exifTags.Description || '').trim(),";

// Patched version. Trims each candidate independently so whitespace-only values trigger fallback.
const patchedDescription =
  "description: String(exifTags.ImageDescription || '').trim() || String(exifTags.Description || '').trim(),";

// Detect if already patched.
if (metadata.includes(patchedDescription)) {
  // Verify the original expression is no longer present.
  if (metadata.includes(originalDescription)) {
    throw new Error('Original code still exists; refusing to start.');
  }

  // Verify the patched expression exists exactly once (i.e. a single split)
  const count = metadata.split(patchedDescription).length - 1;
  if (count !== 1) {
    throw new Error(`Expected exactly one occurrence of patched code, found ${count}`);
  }

  console.log('[immich-blank-descriptions-patch] Patch already applied. Nothing to do.');

// Otherwise, apply the patch.
} else {
  metadata = replaceExactly(
    metadata,
    originalDescription,
    patchedDescription,
    'Description fallback',
  );

  // Save the patched compiled service.
  await writeFile(metadataPath, metadata);

  console.log('[immich-blank-descriptions-patch] Patch applied successfully.');
}
