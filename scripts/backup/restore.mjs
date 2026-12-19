#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decryptBackupPayload } from './crypto.mjs';
import { BACKUP_TABLES } from './diff.mjs';
import {
  DEFAULT_BACKUP_REPO,
  buildGitCloneSpec,
  getSupabaseAdminEnv,
  loadLocalEnvFallback,
  sanitizeSecretError,
  supabaseAdminRequest
} from './supabaseRest.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token === '--date' && argv[i + 1]) {
      args.date = argv[++i];
    } else if (token === '--repo' && argv[i + 1]) {
      args.repo = argv[++i];
    } else if (token === '--file' && argv[i + 1]) {
      args.file = argv[++i];
    }
  }
  return args;
}

async function ensureAuthUsersExist(url, serviceKey, authUsers = [], dryRun = false) {
  if (!Array.isArray(authUsers) || authUsers.length === 0) return { existing: 0, created: 0 };

  const existingIds = new Set();
  let page = 1;
  while (true) {
    const resp = await supabaseAdminRequest(
      url,
      serviceKey,
      `/auth/v1/admin/users?page=${page}&per_page=1000`,
      { method: 'GET' }
    );
    if (!resp.ok) break;
    const data = await resp.json();
    const list = Array.isArray(data?.users) ? data.users : [];
    for (const u of list) existingIds.add(u.id);
    if (list.length < 1000) break;
    page++;
  }

  let created = 0;
  let existing = 0;

  for (const user of authUsers) {
    if (!user?.id || !user?.email) continue;
    if (existingIds.has(user.id)) {
      existing++;
      continue;
    }
    if (dryRun) {
      created++;
      continue;
    }

    const tempPassword = `${crypto.randomBytes(16).toString('hex')}Aa1!`;
    const resp = await supabaseAdminRequest(url, serviceKey, '/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        id: user.id,
        email: user.email,
        password: tempPassword,
        email_confirm: true,
        user_metadata: user.full_name ? { full_name: user.full_name } : {}
      })
    });
    if (resp.ok) {
      created++;
    } else {
      const errTxt = await resp.text().catch(() => '');
      console.warn(`[restore] Could not recreate auth user ${user.email}: ${errTxt}`);
    }
  }

  return { existing, created };
}

async function restoreTableRows(url, serviceKey, spec, rows, dryRun) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  if (dryRun) return rows.length;

  const chunkSize = 200;
  let restored = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const preferHeader =
      spec.restoreMode === 'insert_ignore'
        ? 'resolution=ignore-duplicates,return=minimal'
        : 'resolution=merge-duplicates,return=minimal';

    const endpoint =
      spec.restoreMode === 'insert_ignore'
        ? `/rest/v1/${spec.name}?on_conflict=${encodeURIComponent(spec.primaryKey)}`
        : `/rest/v1/${spec.name}?on_conflict=${encodeURIComponent(spec.primaryKey)}`;

    const resp = await supabaseAdminRequest(url, serviceKey, endpoint, {
      method: 'POST',
      headers: { Prefer: preferHeader },
      body: JSON.stringify(chunk)
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Failed restoring "${spec.name}": HTTP ${resp.status} ${errText}`);
    }
    restored += chunk.length;
  }

  return restored;
}

async function main() {
  loadLocalEnvFallback(ROOT_DIR);
  const args = parseArgs(process.argv.slice(2));

  const encryptionKey = (process.env.BACKUP_ENCRYPTION_KEY || '').trim();
  const backupRepo = (args.repo || process.env.BACKUP_REPO || DEFAULT_BACKUP_REPO).trim();
  const backupToken = (process.env.BACKUP_REPO_TOKEN || '').trim();

  if (!encryptionKey) {
    throw new Error('Missing BACKUP_ENCRYPTION_KEY environment variable.');
  }

  let tempDir = null;
  let snapshotBuffer;

  try {
    if (args.file) {
      const resolvedFile = path.resolve(args.file);
      if (!fs.existsSync(resolvedFile)) {
        throw new Error(`Snapshot file not found: ${resolvedFile}`);
      }
      snapshotBuffer = fs.readFileSync(resolvedFile);
    } else {
      const { authenticatedUrl, displayUrl } = buildGitCloneSpec(backupRepo, backupToken);
      const secretsToRedact = [backupToken, encryptionKey];
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'buttercup-restore-'));
      const repoDir = path.join(tempDir, 'repo');

      const cloneArgs = ['clone', '--depth', '1'];
      if (args.date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(args.date)) {
          throw new Error('Invalid --date format. Expected YYYY-MM-DD (e.g. 2026-12-19).');
        }
        cloneArgs.push('--branch', `backup/${args.date}`);
      }
      cloneArgs.push(authenticatedUrl, repoDir);

      console.log(
        `[restore] Fetching ${args.date ? `tag backup/${args.date}` : 'latest snapshot'} from ${displayUrl}...`
      );
      try {
        execFileSync('git', cloneArgs, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
        });
      } catch (err) {
        throw new Error(sanitizeSecretError(err?.stderr || err?.message || err, secretsToRedact));
      }

      const snapPath = path.join(repoDir, 'state', 'snapshot.enc');
      if (!fs.existsSync(snapPath)) {
        throw new Error('Backup snapshot state/snapshot.enc not found in selected revision.');
      }
      snapshotBuffer = fs.readFileSync(snapPath);
    }

    const snapshot = decryptBackupPayload(snapshotBuffer, encryptionKey);
    console.log(
      `[restore] Decrypted AES-256-GCM snapshot dated ${snapshot.backupDate} (created ${snapshot.createdAt})${args.dryRun ? ' [DRY RUN]' : ''}.`
    );

    const { url, serviceKey } = getSupabaseAdminEnv();

    const authSummary = await ensureAuthUsersExist(
      url,
      serviceKey,
      snapshot.authUsers || [],
      args.dryRun
    );
    console.log(
      `[restore] Auth users verified: ${authSummary.existing} existing, ${authSummary.created} ${args.dryRun ? 'to recreate' : 'recreated'}.`
    );

    for (const spec of BACKUP_TABLES) {
      const rows = snapshot.tables?.[spec.name] || [];
      const count = await restoreTableRows(url, serviceKey, spec, rows, args.dryRun);
      console.log(
        `[restore] ${spec.name}: ${count} record(s) ${args.dryRun ? 'ready' : 'restored'}`
      );
    }

    if (authSummary.created > 0 && !args.dryRun) {
      console.log(
        '[restore] NOTE: Newly recreated auth.users accounts received randomized temporary passwords; reset passwords in Supabase Auth before login.'
      );
    }
    console.log('[restore] Complete.');
  } finally {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error('[restore] Failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
