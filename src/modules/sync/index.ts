import type { AppState } from '../../types/domain';
import {
  decryptJsonWithPassphrase,
  encryptJsonWithPassphrase,
  type EncryptedEnvelope,
} from '../crypto';

/**
 * Conflict-safe CRDT-style merge for multi-device encrypted sync.
 * - Append-only collections (ledger, editLog, messageLog, missedClassDecisions, exitSettlements): union by unique ID.
 * - Mutable entities (students, batches, attendance, diaryEntries, marks, etc.): last-writer-wins by updatedAt/editedAt ISO timestamp.
 */

function mergeAppendOnlyById<T extends { id: string }>(local: T[], remote: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of local) map.set(item.id, item);
  for (const item of remote) {
    if (!map.has(item.id)) map.set(item.id, item);
  }
  return Array.from(map.values());
}

function mergeMutableByUpdatedAt<T extends { id: string; updatedAt: string }>(
  local: T[],
  remote: T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of local) map.set(item.id, item);
  for (const item of remote) {
    const existing = map.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

function mergeByCreatedAt<T extends { id: string; createdAt: string }>(
  local: T[],
  remote: T[],
): T[] {
  const map = new Map<string, T>();
  for (const item of local) map.set(item.id, item);
  for (const item of remote) {
    const existing = map.get(item.id);
    if (!existing || item.createdAt > existing.createdAt) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}

export function mergeAppStates(local: AppState, remote: AppState): AppState {
  // Fee plans: union versions by versionId so historical versions are never lost
  const planMap = new Map(local.feePlans.map((p) => [p.id, { ...p, versions: [...p.versions] }]));
  for (const rPlan of remote.feePlans) {
    const existing = planMap.get(rPlan.id);
    if (!existing) {
      planMap.set(rPlan.id, { ...rPlan, versions: [...rPlan.versions] });
    } else {
      const seenVersions = new Set(existing.versions.map((v) => v.versionId));
      for (const rv of rPlan.versions) {
        if (!seenVersions.has(rv.versionId)) existing.versions.push(rv);
      }
      existing.versions.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    }
  }

  return {
    ...local,
    students: mergeMutableByUpdatedAt(local.students, remote.students),
    batches: mergeMutableByUpdatedAt(local.batches, remote.batches),
    feePlans: Array.from(planMap.values()),
    scheduleExceptions: mergeByCreatedAt(local.scheduleExceptions, remote.scheduleExceptions),
    attendance: mergeMutableByUpdatedAt(local.attendance, remote.attendance),
    diaryEntries: mergeMutableByUpdatedAt(local.diaryEntries, remote.diaryEntries),
    ledger: mergeAppendOnlyById(local.ledger, remote.ledger),
    missedClassDecisions: mergeAppendOnlyById(local.missedClassDecisions, remote.missedClassDecisions),
    exitSettlements: mergeAppendOnlyById(local.exitSettlements, remote.exitSettlements),
    tests: mergeByCreatedAt(local.tests, remote.tests),
    marks: mergeMutableByUpdatedAt(local.marks, remote.marks),
    homework: mergeByCreatedAt(local.homework, remote.homework),
    homeworkSubmissions: mergeMutableByUpdatedAt(local.homeworkSubmissions, remote.homeworkSubmissions),
    messageTemplates: mergeMutableByUpdatedAt(
      local.messageTemplates.map((t) => ({ ...t, id: t.key })),
      remote.messageTemplates.map((t) => ({ ...t, id: t.key })),
    ).map(({ id: _id, ...rest }) => rest),
    messageLog: mergeAppendOnlyById(local.messageLog, remote.messageLog),
    parentLinks: mergeAppendOnlyById(local.parentLinks, remote.parentLinks).map((l) => {
      const rMatch = remote.parentLinks.find((rl) => rl.id === l.id);
      if (rMatch?.revokedAt && !l.revokedAt) return { ...l, revokedAt: rMatch.revokedAt };
      return l;
    }),
    notices: mergeByCreatedAt(local.notices, remote.notices),
    complianceDocs: mergeByCreatedAt(local.complianceDocs, remote.complianceDocs),
    editLog: mergeAppendOnlyById(local.editLog, remote.editLog),
    isDemoData: local.isDemoData && remote.isDemoData,
  };
}

import { sanitizeUrl } from '../../utils/sanitize';

export async function pushAndPullEncryptedSync(params: {
  serverUrl: string;
  roomId: string;
  passphrase: string;
  authToken?: string;
  localState: AppState;
}): Promise<{ mergedState: AppState; syncedAt: string }> {
  const safeBase = sanitizeUrl(params.serverUrl);
  if (!safeBase) {
    throw new Error('Sync server URL must be a valid http(s) URL.');
  }
  const base = safeBase.replace(/\/+$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.authToken) headers.Authorization = `Bearer ${params.authToken}`;

  // 1. Pull remote encrypted blob
  let merged = params.localState;
  const getRes = await fetch(`${base}/api/sync/${encodeURIComponent(params.roomId)}`, {
    method: 'GET',
    headers,
  });
  if (getRes.ok) {
    const body = (await getRes.json()) as { envelope?: EncryptedEnvelope | null };
    if (body.envelope) {
      const remoteState = await decryptJsonWithPassphrase<AppState>(body.envelope, params.passphrase);
      merged = mergeAppStates(params.localState, remoteState);
    }
  } else if (getRes.status !== 404) {
    throw new Error(`Sync pull failed (HTTP ${getRes.status})`);
  }

  // 2. Push merged encrypted blob (server NEVER sees plaintext!)
  const envelope = await encryptJsonWithPassphrase(merged, params.passphrase);
  const putRes = await fetch(`${base}/api/sync/${encodeURIComponent(params.roomId)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ envelope, clientUpdatedAt: new Date().toISOString() }),
  });
  if (!putRes.ok) {
    throw new Error(`Sync push failed (HTTP ${putRes.status})`);
  }
  const syncedAt = new Date().toISOString();
  return {
    mergedState: { ...merged, settings: { ...merged.settings, lastSyncedAt: syncedAt } },
    syncedAt,
  };
}
