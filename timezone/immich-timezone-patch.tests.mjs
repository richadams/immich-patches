/*
This runs tests against the patched code to ensure it does what I expected it to do.
If there are failures, then it means the patch either didn't work, or didn't do what
I wanted it to do. In either case, that's bad.
*/

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Locate the compiled Immich server directory.
const candidates = [
  process.cwd(),
  join(process.cwd(), 'server'),
  join(process.cwd(), '..', 'server'),
];

const serverDir = candidates.find((dir) =>
  existsSync(join(dir, 'dist/services/metadata.service.js')),
);

if (!serverDir) {
  throw new Error('Could not locate the compiled Immich server directory.');
}

// Resolve dependencies using the server package, not the application root.
const require = createRequire(join(serverDir, 'package.json'));

const { ExifDateTime } = require('exiftool-vendored');
const { DateTime } = require('luxon');

// Import the actual compiled service for runtime tests.
const metadataPath = join(serverDir, 'dist/services/metadata.service.js');
const { MetadataService } = await import(
  pathToFileURL(metadataPath).href
);

//////////////////////////////////////////////////////////////////////////////////////////
// Sanity check to make sure the files contain the expected patched code.
// This does NOT validate they actually work, just that they are there.

const metadataSource = await readFile(metadataPath, 'utf8');
const timezoneAssignment = "timeZone = `UTC${dateTimeOriginal.toFormat('ZZ')}`;\n";

// Verify the inferred container timezone offset is recorded.
assert.equal(
  metadataSource.split(timezoneAssignment).length - 1,
  1,
  'Expected exactly one container timezone assignment.',
);

// Verify timezone-less EXIF dates are no longer forcibly converted to UTC.
const utcCoercionPattern =
  /if\s*\(dateTimeOriginal\s*&&\s*!dateTime\?\.hasZone\)\s*\{\s*dateTimeOriginal\s*=\s*dateTimeOriginal\.setZone\(['"]UTC['"],\s*\{\s*keepLocalTime:\s*true\s*\}\);\s*\}/g;

assert.equal(
  (metadataSource.match(utcCoercionPattern) ?? []).length,
  0,
  'Original UTC coercion of timezone-less EXIF dates is still present.',
);

// Verify the original timezone alignment no longer overrides the inferred timezone.
const originalAlignmentPattern =
  /dateTimeOriginal\s*=\s*dateTimeOriginal\?\.setZone\(timeZone\s*\?\?\s*(['"])UTC\1\);?/g;

assert.equal(
  (metadataSource.match(originalAlignmentPattern) ?? []).length,
  0,
  'Original timezone alignment is still present.',
);

// Verify the timezone assignment appears immediately before the local date-time log.
const insertionPattern =
  /^[ \t]*timeZone = `UTC\$\{dateTimeOriginal\.toFormat\('ZZ'\)\}`;\r?\n[ \t]*this\.logger\.verbose\(`Found local date time \$\{localDateTime\.toISO\(\)\} for asset \$\{asset\.id\}: \$\{asset\.originalPath\}`\);/gm;

assert.equal(
  (metadataSource.match(insertionPattern) ?? []).length,
  1,
  'Timezone assignment is not immediately before the expected date-time log.',
);

console.log('[immich-timezone-patch-tests] File content tests PASSED.');

//////////////////////////////////////////////////////////////////////////////////////////
// Validate the actual code paths.

// Mock data to use for the MetadataService getDates call.
const mockContext = {
  logger: {
    verbose: () => {},
    debug: () => {},
  },
};

const asset = {
  id: 'timezone-test',
  originalPath: '/test/timezone-test.jpg',
  fileCreatedAt: new Date('2025-01-01T00:00:00Z'),
};

const stats = {
  birthtimeMs: 0,
  mtime: new Date('2025-01-01T00:00:00Z'),
  mtimeMs: 1735689600000,
};

// Helper to convert an EXIF timestamp into the actual ExifDateTime object Immich expects.
function createExifTags(value) {
  const dateTime = ExifDateTime.fromEXIF(value);
  assert.ok(dateTime, `Could not parse EXIF timestamp: ${value}`);

  return { DateTimeOriginal: dateTime };
}

// Helper to execute Immich's actual getDates method.
function executeGetDates(exifValue) {
  const tags = createExifTags(exifValue);
  return MetadataService.prototype.getDates.call(mockContext, asset, tags, stats);
}

// Explicit timezone tests. These expected values are independent of server TZ.
// We expect them to always be interpreted as the embedded timezone.
const explicitTimezoneTests = [
  {
    name: 'photo_with_utc_minus_8',
    exif: '2025:01:15 12:30:00-08:00',
    expectedOffset: -480,
    expectedInstant: '2025-01-15T20:30:00.000Z',
    expectedTimezone: 'UTC-08:00',
  },
  {
    name: 'photo_with_utc',
    exif: '2025:01:15 12:30:00Z',
    expectedOffset: 0,
    expectedInstant: '2025-01-15T12:30:00.000Z',
    expectedTimezone: 'UTC+00:00',
  },
  {
    name: 'photo_with_utc_plus_5_30',
    exif: '2025:01:15 12:30:00+05:30',
    expectedOffset: 330,
    expectedInstant: '2025-01-15T07:00:00.000Z',
    expectedTimezone: 'UTC+05:30',
  },
];

// Photos without timezone metadata should use the server's configured TZ.
// If the patch was successful, these should match server local time.
// If the patch failed, these will come back as UTC.
const missingTimezoneTests = [
  {
    name: 'missing_tz_winter',
    exif: '2025:01:15 12:30:00',
    expectedLocalTime: '2025-01-15 12:30:00',
  },
  {
    name: 'mizzing_tz_summer',
    exif: '2025:07:15 12:30:00',
    expectedLocalTime: '2025-07-15 12:30:00',
  },
];


// Run the tests against a few different timezones just to be sure the logic
// is consistent and the patch didn't do something weird like hardcode one.
const serverTimezones = [
  'America/Los_Angeles',
  'UTC',
  'Europe/Berlin',
];

for (const serverTimezone of serverTimezones) {
  // Change the actual server timezone.
  process.env.TZ = serverTimezone;
  console.log(`[immich-timezone-patch-tests] Testing with TZ=${serverTimezone}`);

  // Explicit timezone metadata must override the server timezone.
  for (const test of explicitTimezoneTests) {
    const result = executeGetDates(test.exif);

    assert.equal(
      result.dateTimeOriginal.toISOString(),
      test.expectedInstant,
      `${test.name}: incorrect timestamp`,
    );

    assert.equal(
      result.timeZone,
      test.expectedTimezone,
      `${test.name}: incorrect timezone field`,
    );

    console.log(`[immich-timezone-patch-tests] TZ=${serverTimezone} ${test.name} PASSED.`);
  }

  // Missing timezone metadata must fall back to the server timezone.
  // That's what the patch is putting back.
  for (const test of missingTimezoneTests) {
    const result = executeGetDates(test.exif);

    const expected = DateTime.fromFormat(
      test.exif,
      'yyyy:MM:dd HH:mm:ss',
      { zone: serverTimezone },
    );

    assert.equal(
      result.dateTimeOriginal.getTime(),
      expected.toMillis(),
      `${test.name}: incorrect fallback timestamp`,
    );

    assert.equal(
      result.timeZone,
      `UTC${expected.toFormat('ZZ')}`,
      `${test.name}: incorrect fallback timezone`,
    );

    console.log(`[immich-timezone-patch-tests] TZ=${serverTimezone} ${test.name} PASSED.`);
  }
}

console.log('[immich-timezone-patch-tests] All tests PASSED.');
