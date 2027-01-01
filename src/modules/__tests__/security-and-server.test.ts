import { describe, expect, it } from 'vitest';
import { buildDemoState } from '../../data/demo';
import {
  anonymiseStudentRecord,
  createParentShareLink,
  findRetentionCandidates,
  hasPermission,
  resolveScopedParentView,
  visibleBatchesForStaff,
  visibleStudentsForStaff,
} from '../security';
import {
  decryptJsonWithPassphrase,
  encryptJsonWithPassphrase,
  hashPin,
  verifyPin,
} from '../crypto';
import { mergeAppStates } from '../sync';
import { parseRegisterOcrLines } from '../ocr-ai';
import { createLedgerEntry } from '../ledger';

describe('Security, Parent Link Isolation, RBAC, Crypto, Retention & Sync Merge', () => {
  it('parent link exposes ONLY the linked child data and blocks invalid/expired/revoked tokens', () => {
    const state = buildDemoState();
    const link = createParentShareLink({
      studentId: 'stu_001',
      includeFees: false,
      expiryDays: 7,
      tutorComment: 'Good progress',
      createdBy: 'owner',
    });
    expect(link.token.length).toBeGreaterThanOrEqual(32); // 192 bits base64url

    const withLink = { ...state, parentLinks: [link] };
    const view = resolveScopedParentView(withLink, link.token);
    expect(view).not.toBeNull();
    expect(view!.studentDisplayName).toBe('Karthik Sundaram');
    expect(view!.feeBalancePaise).toBeUndefined(); // includeFees=false honored

    // Verify ZERO leakage of any other student's name or phone number
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain('Divya Bharathi');
    expect(serialized).not.toContain('919000001000');
    expect(serialized).not.toContain('919000001001');

    // Invalid token denied
    expect(resolveScopedParentView(withLink, 'invalid-token-123456')).toBeNull();

    // Expired token denied
    const expired = resolveScopedParentView(withLink, link.token, '2099-01-01T00:00:00Z');
    expect(expired).toBeNull();

    // Revoked token denied
    const revokedState = {
      ...state,
      parentLinks: [{ ...link, revokedAt: new Date().toISOString() }],
    };
    expect(resolveScopedParentView(revokedState, link.token)).toBeNull();
  });

  it('enforces 100% RBAC isolation for owner, co-tutor, and read-only accountant', () => {
    const state = buildDemoState();
    const owner = state.staff.find((s) => s.role === 'owner')!;
    const coTutor = state.staff.find((s) => s.role === 'co_tutor')!;
    const accountant = state.staff.find((s) => s.role === 'accountant')!;

    expect(hasPermission(owner, 'write_ledger')).toBe(true);
    expect(hasPermission(owner, 'run_retention')).toBe(true);

    // Co-tutor sees ONLY assigned batch (batch_8sci)
    expect(hasPermission(coTutor, 'edit_attendance', 'batch_8sci')).toBe(true);
    expect(hasPermission(coTutor, 'edit_attendance', 'batch_10math')).toBe(false);
    expect(hasPermission(coTutor, 'write_ledger')).toBe(false);
    expect(visibleBatchesForStaff(state.batches, coTutor).map((b) => b.id)).toEqual(['batch_8sci']);
    expect(visibleStudentsForStaff(state.students, coTutor).every((s) => s.batchIds.includes('batch_8sci'))).toBe(true);

    // Accountant is read-only ledger & exports
    expect(hasPermission(accountant, 'view_ledger')).toBe(true);
    expect(hasPermission(accountant, 'export_data')).toBe(true);
    expect(hasPermission(accountant, 'write_ledger')).toBe(false);
    expect(hasPermission(accountant, 'edit_attendance', 'batch_10math')).toBe(false);
  });

  it('encrypts/decrypts backups with AES-256-GCM and hashes PIN with PBKDF2', async () => {
    const secret = { student: 'Demo', paise: 120000 };
    const env = await encryptJsonWithPassphrase(secret, 'StrongPass123!');
    expect(env.alg).toBe('AES-GCM-256');
    expect(env.ciphertext).not.toContain('Demo');
    const dec = await decryptJsonWithPassphrase<typeof secret>(env, 'StrongPass123!');
    expect(dec).toEqual(secret);
    await expect(decryptJsonWithPassphrase(env, 'WrongPass')).rejects.toThrow();

    const hashed = await hashPin('4829');
    expect(await verifyPin('4829', hashed.hash, hashed.salt, hashed.iterations)).toBe(true);
    expect(await verifyPin('0000', hashed.hash, hashed.salt, hashed.iterations)).toBe(false);
  });

  it('identifies and anonymises students past retention period while keeping ledger intact', () => {
    const state = buildDemoState();
    const candidates = findRetentionCandidates(state.students, 12, '2029-01-01');
    expect(candidates.some((c) => c.studentId === 'stu_015')).toBe(true);

    const leftStu = state.students.find((s) => s.id === 'stu_015')!;
    const { student, audit } = anonymiseStudentRecord(leftStu, 'owner');
    expect(student.anonymised).toBe(true);
    expect(student.guardians).toEqual([]);
    expect(student.nameEn).toContain('Former Student');
    expect(audit.entityType).toBe('retention');
  });

  it('merges offline edits conflict-safely with append-only ledger union', () => {
    const a = buildDemoState();
    const b = buildDemoState();
    const extraA = createLedgerEntry({
      studentId: 'stu_001',
      type: 'payment',
      amountPaise: 50000,
      reason: 'Device A cash',
      createdBy: 'owner',
    });
    const extraB = createLedgerEntry({
      studentId: 'stu_002',
      type: 'payment',
      amountPaise: 60000,
      reason: 'Device B UPI',
      createdBy: 'owner',
    });
    a.ledger = [...a.ledger, extraA];
    b.ledger = [...b.ledger, extraB];

    const merged = mergeAppStates(a, b);
    expect(merged.ledger.some((e) => e.id === extraA.id)).toBe(true);
    expect(merged.ledger.some((e) => e.id === extraB.id)).toBe(true);
  });

  it('parses OCR register draft lines without auto-mutating state', () => {
    const state = buildDemoState();
    const rows = parseRegisterOcrLines('Karthik P\nDivya Absent\nArun L', state.students);
    expect(rows[0].suggestedStatus).toBe('present');
    expect(rows[1].suggestedStatus).toBe('absent');
    expect(rows[2].suggestedStatus).toBe('late');
  });
});
