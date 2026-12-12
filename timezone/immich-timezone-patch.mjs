/*
This patch fixes the regression from https://github.com/immich-app/immich/pull/23561 whereby the
default timezone was hardcoded to UTC and no longer respects the TZ environment variable. The patch
makes Immich fallback to local time again.

tl;dr Patches the metadata service to fallback to local time instead of UTC.
*/

console.log('[immich-timezone-patch] Applying patch...')

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Locate the compiled Immich server files we'll be patching.
const metadataPath = join(process.cwd(), 'server/dist/services/metadata.service.js');
let metadata = await readFile(metadataPath, 'utf8');

// Helper to count matches to ensure the expected Immich code is present _exactly_ once.
function countMatches(source, pattern) {
  return (source.match(pattern) ?? []).length;
}

// Match the conversion of timezone-less EXIF dates to UTC. We're going to remove this.
// https://github.com/immich-app/immich/blob/b6b4b80df113656bfa4872cab31c7319e89438a9/server/src/services/metadata.service.ts#L1048-L1051
const utcCoercionPattern =
  /if\s*\(dateTimeOriginal\s*&&\s*!dateTime\?\.hasZone\)\s*\{\s*dateTimeOriginal\s*=\s*dateTimeOriginal\.setZone\(['"]UTC['"],\s*\{\s*keepLocalTime:\s*true\s*\}\);\s*\}/g;

// Match the timezone-alignment statement. We're going to remove this too.
// https://github.com/immich-app/immich/blob/b6b4b80df113656bfa4872cab31c7319e89438a9/server/src/services/metadata.service.ts#L1053-L1054
const originalAlignmentPattern =
  /dateTimeOriginal\s*=\s*dateTimeOriginal\?\.setZone\(timeZone\s*\?\?\s*(['"])UTC\1\);?/g;

// Match the log statement immediately after the EXIF date has been resolved. Using this as an anchor point.
// https://github.com/immich-app/immich/blob/b6b4b80df113656bfa4872cab31c7319e89438a9/server/src/services/metadata.service.ts#L1074
const dateLogAnchor =
  /(^[ \t]*)this\.logger\.verbose\(`Found local date time \$\{localDateTime\.toISO\(\)\} for asset \$\{asset\.id\}: \$\{asset\.originalPath\}`\);/gm;

// Store the timezone offset inferred from the container's local timezone.
// But only if it doesn't already have an assignment.
const timezoneAssignment =
  "timeZone ??= `UTC${dateTimeOriginal.toFormat('ZZ')}`;";

// Detect if the patch is already applied and verify it's correct.
if (metadata.includes(timezoneAssignment)) {
  // Verify the original stuff was already removed.
  if (
    countMatches(metadata, utcCoercionPattern) !== 0 ||
    countMatches(metadata, originalAlignmentPattern) !== 0
  ) {
    throw new Error('Timezone marker exists but legacy UTC conversion remains; refusing to start.');
  }

  console.log('[immich-timezone-patch] Patch already applied. Nothing to do.');

// Otherwise, we can patch.
} else {
  // Remove the original UTC coercion block.
  const utcCoercionCount = countMatches(metadata, utcCoercionPattern);
  if (utcCoercionCount !== 1) {
    throw new Error(`UTC coercion block: expected exactly one match, found ${utcCoercionCount}`);
  }
  metadata = metadata.replace(utcCoercionPattern, '');

  // Remove the original timezone-alignment statement.
  const alignmentCount = countMatches(metadata, originalAlignmentPattern);
  if (alignmentCount !== 1) {
    throw new Error(`Timezone alignment: expected exactly one match, found ${alignmentCount}`);
  }
  metadata = metadata.replace(originalAlignmentPattern, '');

  // Verify there is exactly one safe insertion point.
  const anchorCount = countMatches(metadata, dateLogAnchor);
  if (anchorCount !== 1) {
    throw new Error(`Local date-time insertion point: expected exactly one match, found ${anchorCount}`);
  }

  // Add in the patched statement which infers offset from the container's local timezone.
  metadata = metadata.replace(
    dateLogAnchor,
    (line, indent) => `${indent}${timezoneAssignment}\n${line}`,
  );

  // Save the patched compiled service before Immich starts.
  await writeFile(metadataPath, metadata);
  console.log('[immich-timezone-patch] Patch applied successfully.');
}

