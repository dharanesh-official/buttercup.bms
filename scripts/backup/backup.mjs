#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBackupPayload, encryptBackupPayload } from './crypto.mjs';
import { BACKUP_TABLES, canonicalizeValue, computeIncrementalBackup } from './diff.mjs';
import {
  DEFAULT_BACKUP_REPO,
  buildGitCloneSpec,
  fetchAuthUsersSummary,
  fetchTableRowsPaginated,
  getSupabaseAdminEnv,
  loadLocalEnvFallback,
  sanitizeSecretError
} from './supabaseRest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function getIstDateStamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(now);

  const pick = (type) => parts.find((p) => p.type === type)?.value || '00';
  return {
    dateStr: `${pick('year')}-${pick('month')}-${pick('day')}`,
    timeStr: `${pick('hour')}${pick('minute')}${pick('second')}`
  };
}

function runGit(args, cwd, secrets = []) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
    }).trim();
  } catch (err) {
    throw new Error(sanitizeSecretError(err?.stderr || err?.message || err, secrets));
  }
}

async function main() {
  loadLocalEnvFallback(ROOT_DIR);

  const encryptionKey = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  const backupRepo = (process.env.BACKUP_REPO || DEFAULT_BACKUP_REPO).trim();
  const backupToken = (process.env.BACKUP_REPO_TOKEN || '').trim();
  const { url, serviceKey } = getSupabaseAdminEnv();

  if (!encryptionKey || !backupRepo || !backupToken) {
    throw new Error(
      'Missing required backup env vars: BACKUP_ENCRYPTION_KEY, BACKUP_REPO_TOKEN (and optional BACKUP_REPO).'
    );
  }

  const { authenticatedUrl, displayUrl } = buildGitCloneSpec(backupRepo, backupToken);
  const secretsToRedact = [backupToken, encryptionKey, serviceKey];
  const { dateStr, timeStr } = getIstDateStamp();

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buttercup-backup-'));
  const repoDir = path.join(tempDir, 'repo');

  try {
    console.log(`[backup] Cloning ${displayUrl}...`);
    let isEmptyRepo = false;
    try {
      execFileSync('git', ['clone', '--depth', '1', authenticatedUrl, repoDir], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
      });
    } catch {
      // Handle empty repository initialized with no commits yet
      fs.mkdirSync(repoDir, { recursive: true });
      runGit(['init', '-b', 'main'], repoDir, secretsToRedact);
      runGit(['remote', 'add', 'origin', authenticatedUrl], repoDir, secretsToRedact);
      isEmptyRepo = true;
    }

    if (!isEmptyRepo) {
      const branchCheck = runGit(['branch', '--show-current'], repoDir, secretsToRedact);
      if (!branchCheck) {
        runGit(['checkout', '-b', 'main'], repoDir, secretsToRedact);
      }
    }

    runGit(['config', 'user.name', 'Buttercup Backup Bot'], repoDir, secretsToRedact);
    runGit(['config', 'user.email', 'backup-bot@buttercupevents.local'], repoDir, secretsToRedact);

    // 1. Load previous hashes from encrypted snapshot (never leaves plaintext manifest in repo)
    const snapshotPath = path.join(repoDir, 'state', 'snapshot.enc');
    let previousHashes = {};
    let previousAuthHash = '';

    if (fs.existsSync(snapshotPath)) {
      const prevPayload = decryptBackupPayload(fs.readFileSync(snapshotPath), encryptionKey);
      previousHashes = prevPayload?.hashes || {};
      previousAuthHash = String(prevPayload?.authUsersHash || '');
    }

    // 2. Fetch live Supabase records (read-only, non-locking)
    console.log('[backup] Fetching live application tables and metadata...');
    const currentTables = {};
    for (const spec of BACKUP_TABLES) {
      currentTables[spec.name] = await fetchTableRowsPaginated(
        url,
        serviceKey,
        spec.name,
        spec.primaryKey
      );
    }
    const authUsers = await fetchAuthUsersSummary(url, serviceKey);

    // 3. Compute exact record-level incremental diff
    const diff = computeIncrementalBackup({ previousHashes, currentTables });
    const authUsersPayload = canonicalizeValue(authUsers);
    const { hashRecord } = await import('./diff.mjs');
    const currentAuthHash = hashRecord(authUsersPayload);
    const authChanged = currentAuthHash !== previousAuthHash;

    if (!diff.hasChanges && !authChanged && fs.existsSync(snapshotPath)) {
      console.log(
        `[backup] No changes detected across ${diff.summary.totalRecords} records. Skipping duplicate backup for ${dateStr}.`
      );
      return;
    }

    // 4. Write encrypted full point-in-time snapshot + encrypted incremental daily delta
    const stateDir = path.join(repoDir, 'state');
    const dailyDir = path.join(repoDir, 'daily', dateStr);
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(dailyDir, { recursive: true });

    const snapshotDocument = {
      version: 1,
      backupDate: dateStr,
      createdAt: new Date().toISOString(),
      encryption: 'AES-256-GCM+gzip',
      authUsers: authUsersPayload,
      authUsersHash: currentAuthHash,
      hashes: diff.nextHashes,
      tables: canonicalizeValue(currentTables)
    };

    fs.writeFileSync(snapshotPath, encryptBackupPayload(snapshotDocument, encryptionKey));

    const deltaDocument = {
      version: 1,
      backupDate: dateStr,
      createdAt: snapshotDocument.createdAt,
      authUsersChanged: authChanged ? authUsersPayload : null,
      upserts: diff.upserts,
      deletes: diff.deletes,
      summary: diff.summary
    };

    const existingDeltaPath = path.join(dailyDir, 'delta.enc');
    const deltaFileName = fs.existsSync(existingDeltaPath)
      ? `delta_${timeStr}.enc`
      : 'delta.enc';
    fs.writeFileSync(
      path.join(dailyDir, deltaFileName),
      encryptBackupPayload(deltaDocument, encryptionKey)
    );

    // Non-sensitive summary metadata (counts only — zero PII, zero amounts, zero emails)
    const metaSummary = {
      backupDate: dateStr,
      updatedAt: snapshotDocument.createdAt,
      encryption: 'AES-256-GCM (BCBK1)',
      totalRecordsInSnapshot: diff.summary.totalRecords,
      changedOrCreatedCount: diff.summary.totalUpserts,
      deletedCount: diff.summary.totalDeletes,
      skippedUnchangedCount: diff.summary.totalSkippedUnchanged,
      tables: diff.summary.tables
    };
    fs.writeFileSync(path.join(dailyDir, 'meta.json'), `${JSON.stringify(metaSummary, null, 2)}\n`);

    const readmePath = path.join(repoDir, 'README.md');
    if (!fs.existsSync(readmePath)) {
      fs.writeFileSync(
        readmePath,
        [
          '# Buttercup Events — Encrypted Automated Backups',
          '',
          'All application data and Drive file references are stored as **AES-256-GCM (`BCBK1`) encrypted archives**.',
          'Uploaded Venue Photos and Invoices remain stored in Google Drive (only metadata references are backed up here).',
          '',
          '- `state/snapshot.enc` — Latest full encrypted snapshot (checkout tag `backup/YYYY-MM-DD` for any past date).',
          '- `daily/YYYY-MM-DD/delta*.enc` — Encrypted incremental records changed/deleted on that date.',
          '- `daily/YYYY-MM-DD/meta.json` — Non-sensitive change counts per table.'
        ].join('\n') + '\n'
      );
    }

    // 5. Commit & tag by date (`backup/YYYY-MM-DD`)
    runGit(['add', '-A'], repoDir, secretsToRedact);
    const status = runGit(['status', '--porcelain'], repoDir, secretsToRedact);
    if (!status) {
      console.log('[backup] Git working tree unchanged after packaging. Nothing to commit.');
      return;
    }

    const commitMsg = `backup(${dateStr}): ${diff.summary.totalUpserts} upserts, ${diff.summary.totalDeletes} deletes, ${diff.summary.totalSkippedUnchanged} unchanged skipped`;
    runGit(['commit', '-m', commitMsg], repoDir, secretsToRedact);
    runGit(['tag', '-f', `backup/${dateStr}`], repoDir, secretsToRedact);
    runGit(['push', '-u', 'origin', 'HEAD:main'], repoDir, secretsToRedact);
    runGit(['push', '-f', 'origin', `refs/tags/backup/${dateStr}`], repoDir, secretsToRedact);

    console.log(
      `[backup] Success! Pushed ${dateStr} snapshot (${diff.summary.totalUpserts} upserts, ${diff.summary.totalDeletes} deletes, ${diff.summary.totalSkippedUnchanged} skipped) to ${displayUrl} [tag backup/${dateStr}].`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[backup] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
