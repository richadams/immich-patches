/*
This patch undoes https://github.com/immich-app/immich/pull/24151 and goes back to allowing partner
assets to appear in memories. It was removed because of mobile sync issues. I don't use mobile sync
so am fine with reintroducing the bug.

Also nullifies the DB migration which deletes partner memories when upgrading. That's only relevant
once during upgrade, but it affected me so I've included it.

tl;dr Patches memory creation to include assets shared with user via partner sharing.
*/

console.log('[immich-partner-memories-patch] Applying patch...')

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Locate the compiled Immich server files we'll be patching.
const serverDir = join(process.cwd(), 'server');
const memoryPath = join(serverDir, 'dist/services/memory.service.js');
const migrationPath = join(
  serverDir,
  'dist/schema/migrations/1787148183730-DeleteMismatchedMemoryAssets.js',
);

// Helper to basically do find/replace, but it requires _exactly_ one match so that
// an unexpected server update won't silently patch the wrong code and cause mayhem.
function replaceExactly(source, original, replacement, label) {
  const count = source.split(original).length - 1;
  if (count !== 1) {
    throw new Error(`${label}: expected exactly one match, found ${count}`);
  }
  return source.replace(original, replacement);
}

////////////////////////////////////////////////////////////////////////////////////////////////////

// Patch memory generation so each user can get memories containing incoming partner assets.
let memory = await readFile(memoryPath, 'utf8');

// An idempotency key so that we avoid applying the same patch twice.
const memoryPatched =
  memory.includes('getMyPartnerIds') &&
  memory.includes('createOnThisDayMemories(owner.id, target, partnerIds)') &&
  memory.includes('getByDayOfYear([ownerId, ...partnerIds], target)');

if (!memoryPatched) {
  // Import Immich's helper for finding partners who share their timeline with this user.
  memory = replaceExactly(
    memory,
    'import { addAssets, removeAssets } from "../utils/asset.util.js";',
    'import { addAssets, getMyPartnerIds, removeAssets } from "../utils/asset.util.js";',
    'memory utility import',
  );

  // Look up each user's incoming timeline-sharing partners before generating their memories.
  memory = replaceExactly(
    memory,
    `await Promise.all(users.map((owner) => Promise.all([
                        this.createOnThisDayMemories(owner.id, target),
                        this.createBirthdayMemories(owner.id, target),
                    ])));`,
    `await Promise.all(users.map(async (owner) => {
                        const partnerIds = await getMyPartnerIds({
                            userId: owner.id,
                            repository: this.partnerRepository,
                            timelineEnabled: true,
                        });
                        return Promise.all([
                            this.createOnThisDayMemories(owner.id, target, partnerIds),
                            this.createBirthdayMemories(owner.id, target),
                        ]);
                    }));`,
    'memory creation loop',
  );

  // Accept partner IDs while keeping the original behavior for callers that omit them.
  memory = replaceExactly(
    memory,
    'async createOnThisDayMemories(ownerId, target) {',
    'async createOnThisDayMemories(ownerId, target, partnerIds = []) {',
    'On This Day method signature',
  );

  // Include assets owned by the user and by partners sharing their timeline with that user.
  memory = replaceExactly(
    memory,
    'this.assetRepository.getByDayOfYear([ownerId], target)',
    'this.assetRepository.getByDayOfYear([ownerId, ...partnerIds], target)',
    'On This Day asset query',
  );

  // Write out the updates.
  await writeFile(memoryPath, memory);
  console.log('[immich-partner-memories-patch] Patch applied succesfully (memories).');
} else {
  console.log('[immich-partner-memories-patch] Patch already applied (memories).');
}

////////////////////////////////////////////////////////////////////////////////////////////////////

// Prevent a specific migration from deleting cross-owner memory_asset links.
let migration = await readFile(migrationPath, 'utf8');

if (migration.includes('DELETE FROM memory_asset')) {
  // Replace the destructive migration with a no-op while preserving the migration's registration.
  migration = replaceExactly(
    migration,
    `export async function up(db) {
    await sql \`
    DELETE FROM memory_asset
    USING memory, asset
    WHERE memory_asset."memoriesId" = memory.id
      AND memory_asset."assetId" = asset.id
      AND memory."ownerId" != asset."ownerId"
  \`.execute(db);
}`,
    'export async function up(db) {}',
    'mismatched memory assets migration',
  );

  await writeFile(migrationPath, migration);
  console.log('[immich-partner-memories-patch] Patch applied successfully (db migration).');
} else if (migration.includes('export async function up(db) {}')) {
  console.log('[immich-partner-memories-patch] Patch already applied (db migration).');
} else {
  throw new Error('DB migration contents are unexpected; refusing to start.');
}

