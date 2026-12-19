import test from 'node:test';
import assert from 'node:assert/strict';
import { decryptBackupPayload, encryptBackupPayload } from './crypto.mjs';
import { computeIncrementalBackup } from './diff.mjs';
import {
  DEFAULT_BACKUP_REPO,
  buildGitCloneSpec,
  sanitizeSecretError
} from './supabaseRest.mjs';

test('AES-256-GCM Backup Archive Encrypts, Authenticates, and Decrypts Cleanly', () => {
  const secret = 'SuperStrongBackupPassphrase#2026';
  const samplePayload = {
    version: 1,
    backupDate: '2026-12-19',
    tables: {
      events: [{ id: 'ev1', name: 'Gala', budget: 150000, status: 'Completed' }],
      venues: [{ id: 'v1', name: 'Grand Hall', city: 'ERODE' }]
    }
  };

  const encrypted = encryptBackupPayload(samplePayload, secret);
  assert.equal(encrypted.subarray(0, 5).toString('ascii'), 'BCBK1');
  assert.equal(encrypted.includes(Buffer.from('Gala')), false);

  const decrypted = decryptBackupPayload(encrypted, secret);
  assert.deepEqual(decrypted, samplePayload);

  // Wrong key must reject
  assert.throws(() => decryptBackupPayload(encrypted, 'WrongBackupPassphrase123'), /Decryption failed/);

  // Tampered ciphertext must fail GCM auth tag verification
  const tampered = Buffer.from(encrypted);
  tampered[tampered.length - 1] ^= 0xff;
  assert.throws(() => decryptBackupPayload(tampered, secret), /Decryption failed/);
});

test('Incremental Backup Diff Skips Unchanged Days and Captures Edits & Deletes', () => {
  const day1Tables = {
    events: [
      { id: 'e1', name: 'Wedding', budget: 100000, status: 'Not Completed' },
      { id: 'e2', name: 'Expo', budget: 50000, status: 'Completed' }
    ],
    venues: [{ id: 'v1', name: 'Palace Hall', cost: 45000 }],
    bce_transactions: [{ id: 'tx1', type: 'CASH_IN', amount: 25000, account_type: 'BANK' }]
  };

  // Day 1: Initial backup -> all records included
  const day1Diff = computeIncrementalBackup({ previousHashes: {}, currentTables: day1Tables });
  assert.equal(day1Diff.hasChanges, true);
  assert.equal(day1Diff.summary.totalUpserts, 4);
  assert.equal(day1Diff.summary.totalDeletes, 0);

  // Day 2: Nothing modified -> skipped completely
  const day2Diff = computeIncrementalBackup({
    previousHashes: day1Diff.nextHashes,
    currentTables: day1Tables
  });
  assert.equal(day2Diff.hasChanges, false);
  assert.equal(day2Diff.summary.totalUpserts, 0);
  assert.equal(day2Diff.summary.totalSkippedUnchanged, 4);

  // Day 3: Edit 1 event and delete 1 transaction; untouched venue & e2 skipped
  const day3Tables = {
    events: [
      { id: 'e1', name: 'Wedding', budget: 120000, status: 'Completed' },
      { id: 'e2', name: 'Expo', budget: 50000, status: 'Completed' }
    ],
    venues: [{ id: 'v1', name: 'Palace Hall', cost: 45000 }],
    bce_transactions: []
  };

  const day3Diff = computeIncrementalBackup({
    previousHashes: day2Diff.nextHashes,
    currentTables: day3Tables
  });
  assert.equal(day3Diff.hasChanges, true);
  assert.equal(day3Diff.summary.totalUpserts, 1);
  assert.equal(day3Diff.upserts.events[0].id, 'e1');
  assert.equal(day3Diff.summary.totalDeletes, 1);
  assert.deepEqual(day3Diff.deletes.bce_transactions, ['tx1']);
  assert.equal(day3Diff.summary.totalSkippedUnchanged, 2);
});

test('Default Backup Repository Normalizes Properly and Redacts Tokens', () => {
  assert.equal(DEFAULT_BACKUP_REPO, 'https://github.com/dharanesh-official/bce_backup.git');
  const spec = buildGitCloneSpec(DEFAULT_BACKUP_REPO, 'ghp_secretTokenValue12345');
  assert.equal(spec.displayUrl, 'https://github.com/dharanesh-official/bce_backup.git');
  assert.equal(
    spec.authenticatedUrl,
    'https://x-access-token:ghp_secretTokenValue12345@github.com/dharanesh-official/bce_backup.git'
  );
  const sanitized = sanitizeSecretError(
    new Error(`push failed for ${spec.authenticatedUrl}`),
    ['ghp_secretTokenValue12345']
  );
  assert.equal(sanitized.includes('ghp_secretTokenValue12345'), false);
  assert.equal(sanitized.includes('[REDACTED]'), true);
});
