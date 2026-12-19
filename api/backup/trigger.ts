import type { IncomingMessage, ServerResponse } from 'node:http';
import { handlePreflight, sendError, sendJson } from '../_lib/http';
import {
  checkRateLimit,
  verifyCallerFromRequest,
  writeAuditLog
} from '../_lib/supabaseAdmin';

const DEFAULT_APP_REPO = 'dharanesh-official/buttercup.bms';
const WORKFLOW_FILE = 'daily-backup.yml';

function getWorkflowConfig() {
  const token = (process.env.GITHUB_ACTIONS_TOKEN || '').trim();
  const repo = (process.env.GITHUB_WORKFLOW_REPO || DEFAULT_APP_REPO).trim();
  const ref = (process.env.GITHUB_WORKFLOW_REF || 'main').trim();
  return { token, repo, ref };
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'GET' && req.method !== 'POST') {
    return sendError(res, 405, 'Method not allowed.');
  }

  try {
    const caller = await verifyCallerFromRequest(req);
    if (!caller) {
      return sendError(res, 401, 'Unauthorized. Please sign in again.');
    }

    // Strictly Super Admin only (Admins and Staff are denied)
    if (caller.role !== 'SUPER_ADMIN') {
      await writeAuditLog({
        userId: caller.id,
        userEmail: caller.email,
        actionType: 'ACCESS_DENIED',
        moduleName: 'BACKUP',
        details: { attempted_method: req.method || 'POST', caller_role: caller.role }
      });
      return sendError(res, 403, 'Access denied. Only Super Admin can manage automated backups.');
    }

    const { token, repo, ref } = getWorkflowConfig();

    if (req.method === 'GET') {
      if (!token) {
        return sendJson(res, 200, {
          configured: false,
          repo,
          latestRun: null
        });
      }

      const runsResp = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/runs?per_page=1`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'User-Agent': 'Buttercup-BMS-Backup-Trigger'
          }
        }
      );

      if (!runsResp.ok) {
        return sendJson(res, 200, {
          configured: true,
          repo,
          latestRun: null
        });
      }

      const runsJson = (await runsResp.json()) as {
        workflow_runs?: Array<{
          id?: number;
          status?: string;
          conclusion?: string | null;
          created_at?: string;
          updated_at?: string;
          event?: string;
        }>;
      };
      const latest = runsJson.workflow_runs?.[0] || null;
      return sendJson(res, 200, {
        configured: true,
        repo,
        latestRun: latest
          ? {
              id: latest.id,
              status: latest.status,
              conclusion: latest.conclusion || null,
              createdAt: latest.created_at,
              updatedAt: latest.updated_at,
              event: latest.event
            }
          : null
      });
    }

    // POST: Non-blocking asynchronous background backup trigger
    if (!token) {
      return sendError(
        res,
        503,
        'Manual backup trigger is not configured yet (set GITHUB_ACTIONS_TOKEN in Vercel environment variables).'
      );
    }

    const rate = await checkRateLimit(`backup_trigger_${caller.id}`, 3, 300);
    if (!rate.allowed) {
      return sendError(
        res,
        429,
        `Backup was recently triggered. Please wait ${rate.retryAfterSeconds}s before triggering another run.`
      );
    }

    const dispatchResp = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'Buttercup-BMS-Backup-Trigger'
        },
        body: JSON.stringify({ ref })
      }
    );

    if (!dispatchResp.ok) {
      const errTxt = await dispatchResp.text().catch(() => '');
      return sendError(
        res,
        502,
        `Could not start GitHub backup workflow (HTTP ${dispatchResp.status}). ${errTxt.slice(0, 120)}`
      );
    }

    await writeAuditLog({
      userId: caller.id,
      userEmail: caller.email,
      actionType: 'BACKUP_TRIGGER',
      moduleName: 'BACKUP',
      details: { repo, ref, workflow: WORKFLOW_FILE }
    });

    return sendJson(res, 202, {
      triggered: true,
      message: 'Encrypted backup started in the background. You can continue working normally.'
    });
  } catch {
    return sendError(res, 500, 'Failed to process backup request.');
  }
}
