import crypto from 'node:crypto';

/**
 * Canonical table restore order respecting all PostgreSQL foreign-key dependencies.
 * Every important table is covered; venue_photos and invoices store Drive metadata only.
 */
export const BACKUP_TABLES = [
  { name: 'profiles', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'categories', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'cities', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'bce_finance_settings', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'drive_app_settings', primaryKey: 'key', restoreMode: 'upsert' },
  { name: 'venues', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'artists', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'events', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'event_services', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'event_expenses', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'bce_transactions', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'calendar_tasks', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'self_feedback', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'venue_photos', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'invoices', primaryKey: 'id', restoreMode: 'upsert' },
  { name: 'activity_logs', primaryKey: 'id', restoreMode: 'insert_ignore' }
];

/**
 * Recursively sorts object keys for deterministic JSON serialization across runs.
 */
export function canonicalizeValue(val) {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map(canonicalizeValue);
  }
  if (typeof val === 'object') {
    const out = {};
    for (const key of Object.keys(val).sort()) {
      out[key] = canonicalizeValue(val[key]);
    }
    return out;
  }
  return val;
}

export function hashRecord(record) {
  const canonical = JSON.stringify(canonicalizeValue(record));
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function getRecordKey(row, primaryKey) {
  const val = row?.[primaryKey];
  if (val === undefined || val === null || val === '') {
    return hashRecord(row);
  }
  return String(val);
}

/**
 * Computes incremental upserts, deletes, and skipped-unchanged counts against previous hashes.
 */
export function computeIncrementalBackup({ previousHashes = {}, currentTables = {} }) {
  const nextHashes = {};
  const upserts = {};
  const deletes = {};
  const tableSummary = {};

  let totalCurrent = 0;
  let totalUpserts = 0;
  let totalDeletes = 0;
  let totalSkipped = 0;

  for (const spec of BACKUP_TABLES) {
    const rows = Array.isArray(currentTables[spec.name]) ? currentTables[spec.name] : [];
    const sortedRows = [...rows].sort((a, b) =>
      getRecordKey(a, spec.primaryKey).localeCompare(getRecordKey(b, spec.primaryKey))
    );

    const prevMap = previousHashes[spec.name] || {};
    const currMap = {};
    const changedRows = [];
    const deletedIds = [];

    let tableSkipped = 0;

    for (const row of sortedRows) {
      const id = getRecordKey(row, spec.primaryKey);
      const h = hashRecord(row);
      currMap[id] = h;
      if (prevMap[id] === h) {
        tableSkipped++;
      } else {
        changedRows.push(canonicalizeValue(row));
      }
    }

    for (const oldId of Object.keys(prevMap)) {
      if (!Object.prototype.hasOwnProperty.call(currMap, oldId)) {
        deletedIds.push(oldId);
      }
    }

    nextHashes[spec.name] = currMap;
    if (changedRows.length > 0) {
      upserts[spec.name] = changedRows;
    }
    if (deletedIds.length > 0) {
      deletes[spec.name] = deletedIds.sort();
    }

    totalCurrent += sortedRows.length;
    totalUpserts += changedRows.length;
    totalDeletes += deletedIds.length;
    totalSkipped += tableSkipped;

    tableSummary[spec.name] = {
      total: sortedRows.length,
      upserts: changedRows.length,
      deletes: deletedIds.length,
      skippedUnchanged: tableSkipped
    };
  }

  return {
    hasChanges: totalUpserts > 0 || totalDeletes > 0,
    nextHashes,
    upserts,
    deletes,
    summary: {
      totalRecords: totalCurrent,
      totalUpserts,
      totalDeletes,
      totalSkippedUnchanged: totalSkipped,
      tables: tableSummary
    }
  };
}
