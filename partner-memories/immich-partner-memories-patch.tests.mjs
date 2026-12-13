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
  '/usr/src/app/server',
];

const serverDir = candidates.find((dir) =>
  existsSync(join(dir, 'dist/services/memory.service.js')),
);

if (!serverDir) {
  throw new Error('Could not locate the compiled Immich server directory.');
}

// Locate the compiled files being tested.
const memoryPath = join(serverDir, 'dist/services/memory.service.js');
const migrationPath = join(
  serverDir,
  'dist/schema/migrations/1787148183730-DeleteMismatchedMemoryAssets.js',
);

//////////////////////////////////////////////////////////////////////////////////////////
// Sanity check to make sure the files contain the expected patched code.
// This does NOT validate they actually work, just that they are there.

const memorySource = await readFile(memoryPath, 'utf8');
const migrationSource = await readFile(migrationPath, 'utf8');

assert.ok(
  memorySource.includes('getMyPartnerIds'),
  'Partner lookup import is missing.',
);

assert.ok(
  memorySource.includes('createOnThisDayMemories(owner.id, target, partnerIds)'),
  'Partner IDs are not passed into On This Day memory generation.',
);

assert.ok(
  memorySource.includes('getByDayOfYear([ownerId, ...partnerIds], target)'),
  'Partner IDs are not included in the On This Day asset query.',
);

assert.match(
  migrationSource,
  /export async function up\(db\)\s*\{\s*\}/,
  'Destructive migration has not been replaced with a no-op.',
);

assert.doesNotMatch(
  migrationSource,
  /DELETE\s+FROM\s+memory_asset/i,
  'Destructive memory_asset deletion is still present.',
);

console.log('[immich-partner-memories-tests] File content tests PASSED.');

//////////////////////////////////////////////////////////////////////////////////////////
// Validate the actual code paths. This should validate the changes actually work.

// Load the actual compiled Immich modules.
const { MemoryService } = await import(pathToFileURL(memoryPath).href);
const { MemoryType } = await import(
  pathToFileURL(join(serverDir, 'dist/enum.js')).href
);

// Create representative partner records.
function makePartner(sharedById, sharedWithId, options = {}) {
  return {
    sharedBy: options.hasSharedBy === false ? null : { id: sharedById },
    sharedWith: options.hasSharedWith === false ? null : { id: sharedWithId },
    sharedById,
    sharedWithId,
    inTimeline: options.inTimeline ?? true,
  };
}

// Add a bunch of mock test data I can use.

// Owner A has two valid incoming partners, including a duplicate.
// Other records should be excluded by getMyPartnerIds().
const partnersByOwner = {
  'owner-a': [
    makePartner('partner-a1', 'owner-a'),
    makePartner('partner-a2', 'owner-a'),
    makePartner('partner-a1', 'owner-a'),
    makePartner('outgoing-partner', 'some-other-user'),
    makePartner('missing-sender', 'owner-a', { hasSharedBy: false }),
    makePartner('missing-receiver', 'owner-a', { hasSharedWith: false }),
    makePartner('not-in-timeline', 'owner-a', { inTimeline: false }),
  ],
  'owner-b': [
    makePartner('disabled-partner', 'owner-b', { inTimeline: false }),
  ],
};

const users = [{ id: 'owner-a' }, { id: 'owner-b' }];

const partnerLookups = [];
const assetQueries = [];
const birthdayLookups = [];
const birthdayYearLookups = [];
const birthdayAssetLookups = [];
const memoryCreates = [];
const metadataWrites = [];
const errors = [];

const onThisDayAssets = [
  { id: 'asset-owner-a' },
  { id: 'asset-partner-a1' },
];

const birthdayAsset = { id: 'birthday-owner-a' };

// Mock repositories and dependencies used by the actual MemoryService methods.
const context = Object.assign(Object.create(MemoryService.prototype), {
  logger: {
    log() {},
    error(message) {
      errors.push(message);
    },
  },

  userRepository: {
    async getList(options) {
      assert.deepEqual(options, { withDeleted: false });
      return users;
    },
  },

  databaseRepository: {
    async withLock(_lock, callback) {
      return callback();
    },
  },

  systemMetadataRepository: {
    async get() {
      // Force the actual job to process all seven target dates.
      return {
        lastOnThisDayDate: '1970-01-01T00:00:00.000Z',
      };
    },
    async set(key, value) {
      metadataWrites.push({ key, value });
    },
  },

  partnerRepository: {
    async getAll(userId) {
      partnerLookups.push(userId);
      return partnersByOwner[userId] ?? [];
    },
  },

  assetRepository: {
    async getByDayOfYear(ownerIds, target) {
      assetQueries.push({
        ownerIds: [...ownerIds],
        target: target.toISO(),
      });

      if (ownerIds[0] === 'owner-a') {
        return [{ year: 2020, assets: onThisDayAssets }];
      }

      return [{ year: 2019, assets: [{ id: 'asset-owner-b' }] }];
    },
  },

  personRepository: {
    async forBirthdayMemories(ownerId, target) {
      birthdayLookups.push({ ownerId, target: target.toISO() });

      // Only owner A has a birthday memory.
      return ownerId === 'owner-a'
        ? [{
            personGroupId: 'person-a',
            name: 'Birthday Person',
            birthDate: { year: 1990, month: 4, day: 5 },
          }]
        : [];
    },
  },

  memoryRepository: {
    async create(memory, assetIds) {
      memoryCreates.push({
        memory,
        assetIds: [...assetIds],
      });
    },

    async getPersonBirthdayYears(ownerId, personGroupId, birthDate, until) {
      birthdayYearLookups.push({ ownerId, personGroupId, birthDate });
      return [2010];
    },

    async getPersonAssetsByDate(ownerId, personGroupId, date, limit) {
      birthdayAssetLookups.push({ ownerId, personGroupId, date, limit });
      return [birthdayAsset];
    },
  },
});

// Execute the actual On This Day job.
// This also executes the actual createOnThisDayMemories() and
// createBirthdayMemories() methods through the MemoryService prototype.
await context.onMemoriesCreate();

const EXPECTED_DATES = 7;
const EXPECTED_USERS = users.length;
const EXPECTED_CALLS = EXPECTED_DATES * EXPECTED_USERS;

// Make sure the job completed without swallowing any errors.
assert.deepEqual(errors, [], 'Memory generation logged unexpected errors.');

// Verify partner lookups happened once per user per target date.
assert.equal(
  partnerLookups.length,
  EXPECTED_CALLS,
  'Unexpected number of partner lookups.',
);

for (const user of users) {
  assert.equal(
    partnerLookups.filter((id) => id === user.id).length,
    EXPECTED_DATES,
    `Incorrect partner lookup count for ${user.id}.`,
  );
}

// Verify the actual asset queries contain exactly the expected owner IDs.
assert.equal(
  assetQueries.length,
  EXPECTED_CALLS,
  'Unexpected number of On This Day asset queries.',
);

const expectedOwnerIds = {
  'owner-a': ['owner-a', 'partner-a1', 'partner-a2'],
  'owner-b': ['owner-b'],
};

for (const query of assetQueries) {
  const ownerId = query.ownerIds[0];

  assert.deepEqual(
    query.ownerIds,
    expectedOwnerIds[ownerId],
    `Incorrect asset owners queried for ${ownerId}.`,
  );
}

// Verify birthday memory generation still runs for every user and date.
assert.equal(
  birthdayLookups.length,
  EXPECTED_CALLS,
  'Birthday memory generation was not called for every user and date.',
);

assert.equal(
  birthdayYearLookups.length,
  EXPECTED_DATES,
  'Birthday asset-year lookups were not performed as expected.',
);

assert.equal(
  birthdayAssetLookups.length,
  EXPECTED_DATES,
  'Birthday asset lookups were not performed as expected.',
);

// Verify birthday lookups use only the memory owner's assets.
for (const lookup of birthdayYearLookups) {
  assert.equal(lookup.ownerId, 'owner-a');
  assert.equal(lookup.personGroupId, 'person-a');
}

for (const lookup of birthdayAssetLookups) {
  assert.equal(lookup.ownerId, 'owner-a');
  assert.equal(lookup.personGroupId, 'person-a');
  assert.equal(lookup.limit, 5);
}

// Separate the actual memories created by the service.
const onThisDayCreates = memoryCreates.filter(
  ({ memory }) => memory.type === MemoryType.OnThisDay,
);

const birthdayCreates = memoryCreates.filter(
  ({ memory }) => memory.type === MemoryType.Birthday,
);

// Verify On This Day memories include both owner and partner assets.
assert.equal(
  onThisDayCreates.length,
  EXPECTED_CALLS,
  'Unexpected number of On This Day memories created.',
);

for (const { memory, assetIds } of onThisDayCreates) {
  if (memory.ownerId === 'owner-a') {
    assert.deepEqual(
      assetIds.sort(),
      ['asset-owner-a', 'asset-partner-a1'].sort(),
      'Owner A memory did not include the expected partner assets.',
    );
  } else {
    assert.equal(memory.ownerId, 'owner-b');

    assert.deepEqual(
      assetIds,
      ['asset-owner-b'],
      'Owner B memory did not preserve its own assets.',
    );
  }
}

// Verify birthday memories remain restricted to the owner's own assets.
assert.equal(
  birthdayCreates.length,
  EXPECTED_DATES,
  'Unexpected number of birthday memories created.',
);

for (const { memory, assetIds } of birthdayCreates) {
  assert.equal(memory.ownerId, 'owner-a');
  assert.equal(memory.data.personId, 'person-a');
  assert.equal(memory.data.personName, 'Birthday Person');

  assert.deepEqual(
    assetIds,
    ['birthday-owner-a'],
    'Birthday memory unexpectedly included partner assets.',
  );
}

// Verify the metadata state was advanced for each target date.
assert.equal(
  metadataWrites.length,
  EXPECTED_DATES,
  'Unexpected number of memory-state updates.',
);

console.log('[immich-partner-memories-tests] Memory generation tests PASSED.');

//////////////////////////////////////////////////////////////////////////////////////////
// Validate the DB migration does nothing.

// Test the actual compiled migration.
const migrationModule = await import(pathToFileURL(migrationPath).href);

assert.equal(
  typeof migrationModule.up,
  'function',
  'Migration does not export its up() function.',
);

// Any attempt to access the database object will fail this test.
let migrationDbAccessed = false;

const guardedDatabase = new Proxy({}, {
  get(_target, property) {
    migrationDbAccessed = true;
    throw new Error(`Migration unexpectedly accessed database property: ${String(property)}`);
  },
});

await migrationModule.up(guardedDatabase);

assert.equal(
  migrationDbAccessed,
  false,
  'Migration unexpectedly accessed the database.',
);

console.log('[immich-partner-memories-tests] Migration safety test PASSED.');
console.log('[immich-partner-memories-tests] All tests PASSED.');
