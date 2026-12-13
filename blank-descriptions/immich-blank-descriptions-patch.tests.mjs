/*
This runs tests against the patched code to ensure it does what I expected it to do.
If there are failures, then it means the patch either didn't work, or didn't do what
I wanted it to do. In either case, that's bad.
*/

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

// Import the actual compiled service for runtime tests.
const metadataPath = join(serverDir, 'dist/services/metadata.service.js');
const { MetadataService } = await import(
  pathToFileURL(metadataPath).href
);

const { AssetFileType, AssetType } = await import(
  pathToFileURL(join(serverDir, 'dist/enum.js')).href
);

//////////////////////////////////////////////////////////////////////////////////////////
// Sanity check to make sure the files contain the expected patched code.
// This does NOT validate they actually work, just that they are there.

const metadataSource = await readFile(metadataPath, 'utf8');

const patchedDescription =
  "description: String(exifTags.ImageDescription || '').trim() || String(exifTags.Description || '').trim(),";

const originalDescription =
  "description: String(exifTags.ImageDescription || exifTags.Description || '').trim(),";

assert.equal(
  metadataSource.split(patchedDescription).length - 1,
  1,
  'Expected exactly one patched description expression.',
);

assert.ok(
  !metadataSource.includes(originalDescription),
  'Original description selection is still present.',
);

console.log('[immich-blank-descriptions-patch-test] File content tests PASSED.');

//////////////////////////////////////////////////////////////////////////////////////////
// Validate the actual code paths. This should validate the changes actually work.

// Helper function to use mock data and check the responses,etc.
async function testDescriptionExtraction({
  name,
  mediaTags,
  sidecarTags,
  expected,
}) {
  const assetPath = '/mock/photo.jpg';
  const sidecarPath = `${assetPath}.xmp`;
  const timestamp = new Date('2024-01-15T12:00:00.000Z');

  const asset = {
    id: 'test-asset',
    ownerId: 'test-user',
    originalPath: assetPath,
    type: AssetType.Image,
    fileCreatedAt: timestamp,
    isEdited: false,
    width: null,
    height: null,
    files: [{
      type: AssetFileType.Sidecar,
      isEdited: false,
      path: sidecarPath,
    }],
  };

  const exifWrites = [];
  const tagReads = [];

  // Create a mock service context that inherits Immich's actual methods.
  const service = Object.assign(Object.create(MetadataService.prototype), {
    logger: {
      verbose() {},
      debug() {},
      log() {},
      error() {},
    },

    // Disable unrelated metadata extraction features.
    getConfig: async () => ({
      metadata: {
        faces: { import: false },
      },
      reverseGeocoding: {
        enabled: false,
      },
    }),

    // Return the test asset.
    assetJobRepository: {
      getForMetadataExtraction: async (id) => {
        assert.equal(id, asset.id);
        return asset;
      },
    },

    // Supply embedded EXIF and sidecar metadata separately.
    metadataRepository: {
      readTags: async (path) => {
        tagReads.push(path);

        if (path === assetPath) {
          return { ...mediaTags };
        }

        if (path === sidecarPath) {
          return sidecarTags === null ? null : { ...sidecarTags };
        }

        throw new Error(`Unexpected metadata read: ${path}`);
      },
    },

    // Supply minimal file information for date extraction.
    storageRepository: {
      stat: async () => ({
        mtime: timestamp,
        mtimeMs: timestamp.getTime(),
        birthtimeMs: timestamp.getTime(),
        size: 1234,
      }),
    },

    // Capture the actual EXIF data Immich prepares for persistence.
    assetRepository: {
      update: async () => {},
      upsertExif: async ({ exif }) => {
        exifWrites.push(exif);
      },
      upsertJobStatus: async () => {},
    },

    eventRepository: {
      emit: async () => {},
    },

    // Tag processing is unrelated to description selection.
    applyTagList: async () => {},
  });

  // Run Immich's actual metadata extraction method.
  await service.handleMetadataExtraction({
    id: asset.id,
    source: 'test',
  });

  // Verify both metadata sources were actually read.
  assert.deepEqual(
    tagReads.sort(),
    [assetPath, sidecarPath].sort(),
    `${name}: expected both embedded metadata and sidecar to be read.`,
  );

  // Verify Immich persisted exactly one EXIF result.
  assert.equal(
    exifWrites.length,
    1,
    `${name}: expected exactly one EXIF write.`,
  );

  // Verify the final description selected by Immich's actual code.
  assert.equal(
    exifWrites[0].description,
    expected,
    `${name}: incorrect extracted description.`,
  );
}

// Test the different combinations of embedded and sidecar descriptions.
const descriptionCases = [
  // This is the actual thing I'm trying to fix.
  {
    name: '31 spaces in embedded description',
    mediaTags: {
      ImageDescription: ' '.repeat(31),
    },
    sidecarTags: {
      Description: 'Description from sidecar',
    },
    expected: 'Description from sidecar',
  },
  {
    name: 'empty embedded description',
    mediaTags: {
      ImageDescription: '',
    },
    sidecarTags: {
      Description: 'Description from sidecar',
    },
    expected: 'Description from sidecar',
  },
  {
    name: 'missing embedded description',
    mediaTags: {},
    sidecarTags: {
      Description: 'Description from sidecar',
    },
    expected: 'Description from sidecar',
  },
  {
    name: 'meaningful embedded description',
    mediaTags: {
      ImageDescription: 'Description from embedded EXIF',
    },
    sidecarTags: {
      Description: 'Description from sidecar',
    },
    expected: 'Description from embedded EXIF',
  },
  {
    name: 'whitespace in both descriptions',
    mediaTags: {
      ImageDescription: ' '.repeat(31),
    },
    sidecarTags: {
      Description: '   ',
    },
    expected: '',
  },
  {
    name: 'no descriptions in either source',
    mediaTags: {},
    sidecarTags: null,
    expected: '',
  },
];

// Run all the test scenarios using our helper.
for (const testCase of descriptionCases) {
  await testDescriptionExtraction(testCase);
  console.log(`[immich-blank-descriptions-patch-test] ${testCase.name} PASSED.`);
}

console.log('[immich-blank-descriptions-patch-test] Runtime tests PASSED.');
console.log('[immich-blank-descriptions-patch-tests] All tests PASSED.');
