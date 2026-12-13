/*
This runs tests against the patched code to ensure it does what I expected it to do.
If there are failures, then it means the patch either didn't work, or didn't do
what I wanted it to do. In either case, that's bad.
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
  existsSync(join(dir, 'dist/repositories/memory.repository.js')),
);

if (!serverDir) {
  throw new Error('Could not locate the compiled Immich server directory.');
}

// Import the actual compiled repository for runtime tests.
const repositoryPath = join(serverDir, 'dist/repositories/memory.repository.js');
const { MemoryRepository } = await import(pathToFileURL(repositoryPath).href);

// Resolve dependencies using the server package, not the application root.
const serverRequire = createRequire(repositoryPath);
const kyselyPath = serverRequire.resolve('kysely');
const { Kysely, PostgresDialect } = await import(pathToFileURL(kyselyPath).href);

//////////////////////////////////////////////////////////////////////////////////////////
// Sanity check to make sure the files contain the expected patched code.
// This does NOT validate they actually work, just that they are there.

const servicePath = join(serverDir, 'dist/services/memory.service.js');
const repositorySource = await readFile(repositoryPath, 'utf8');
const serviceSource = await readFile(servicePath, 'utf8');

const hiddenPersonFilter = ".where('person.isHidden', '=', true)";
const emptyAssetsFilter = ".filter((memory) => memory.assets && memory.assets.length > 0)";

assert.ok(
  !repositorySource.includes(hiddenPersonFilter),
  'Hidden-person exclusion is still present in the memory repository.',
);

assert.ok(
  serviceSource.includes(emptyAssetsFilter),
  'Expected the empty-assets filter to remain in the memory service.',
);

console.log('[immich-hidden-person-memories-patch-tests] File content tests PASSED.');

//////////////////////////////////////////////////////////////////////////////////////////
// Validate the actual code paths. This should validate the changes actually work.

// Helper function to use mock data and check the responses.
async function testMemorySearch({ name, assets, expectedAssetIds }) {
  const ownerId = 'test-user';
  const memoryId = 'test-memory';

  // These are the rows the mock database will return.
  const fixtureRows = [{
    id: memoryId,
    ownerId,
    assets,
  }];

  const executedQueries = [];

  // Provide a mock PostgreSQL connection that captures the actual SQL.
  const pool = {
    async connect() {
      return {
        async query(query, parameters) {
          const sql = typeof query === 'string' ? query : query.text;

          executedQueries.push({
            sql,
            parameters: parameters ?? query.values,
          });

          return {
            rows: fixtureRows,
            rowCount: fixtureRows.length,
          };
        },
        release() {},
      };
    },
    async end() {},
  };

  // Use Immich's actual Kysely/PostgreSQL query builder.
  const db = new Kysely({
    dialect: new PostgresDialect({ pool }),
  });

  try {
    // Create a repository instance using Immich's actual implementation.
    const repository = Object.assign(Object.create(MemoryRepository.prototype), {
      db,
    });

    // Run Immich's actual memory search method.
    const results = await repository.search(ownerId, {});

    // Verify the expected memory was returned.
    assert.equal(
      results.length,
      1,
      `${name}: expected exactly one memory result.`,
    );

    assert.equal(
      results[0].id,
      memoryId,
      `${name}: unexpected memory returned.`,
    );

    // Verify the expected assets were returned, including those associated
    // with hidden people.
    assert.deepEqual(
      results[0].assets.map((asset) => asset.id),
      expectedAssetIds,
      `${name}: incorrect assets returned.`,
    );

    // Verify exactly one database query was executed.
    assert.equal(
      executedQueries.length,
      1,
      `${name}: expected exactly one database query.`,
    );

    const query = executedQueries[0].sql;

    // Verify the generated SQL no longer contains the hidden-person exclusion.
    assert.doesNotMatch(
      query,
      /\basset_face\b|\bperson\b|isHidden/i,
      `${name}: generated SQL still contains a hidden-person filter.`,
    );

    // Verify the normal asset filters are still present.
    assert.match(
      query,
      /"asset"\."visibility"/i,
      `${name}: timeline visibility filter is missing.`,
    );

    assert.match(
      query,
      /"asset"\."deletedAt"\s+is\s+null/i,
      `${name}: deleted-asset filter is missing.`,
    );

    console.log(`[immich-hidden-person-memories-patch-tests] ${name} PASSED.`);
  } finally {
    await db.destroy();
  }
}

const testCases = [
  {
    name: 'hidden-person asset alongside a regular asset',
    assets: [
      {
        id: 'hidden-person-asset',
        ownerId: 'test-user',
        visibility: 'timeline',
        deletedAt: null,
      },
      {
        id: 'regular-asset',
        ownerId: 'test-user',
        visibility: 'timeline',
        deletedAt: null,
      },
    ],
    expectedAssetIds: [
      'hidden-person-asset',
      'regular-asset',
    ],
  },
  {
    name: 'memory containing only hidden-person assets',
    assets: [
      {
        id: 'only-hidden-person-asset',
        ownerId: 'test-user',
        visibility: 'timeline',
        deletedAt: null,
      },
    ],
    expectedAssetIds: [
      'only-hidden-person-asset',
    ],
  },
];

// Run all the test scenarios.
for (const testCase of testCases) { await testMemorySearch(testCase); }

console.log('[immich-hidden-person-memories-patch-tests] All tests PASSED.');
