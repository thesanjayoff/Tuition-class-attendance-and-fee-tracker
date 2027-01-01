import { useMemo, useState } from 'react';
import {
  BarChart3,
  Bot,
  ChevronRight,
  Clock,
  Database,
  FileText,
  History,
  Lock,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Shield,
  Users,
} from 'lucide-react';
import { Badge, Card, FieldLabel, PrimaryButton, SecondaryButton, inputCls } from '../components/ui';
import { useApp } from '../context/AppContext';
import {
  decryptJsonWithPassphrase,
  encryptJsonWithPassphrase,
  hashPin,
  type EncryptedEnvelope,
} from '../modules/crypto';
import { downloadTextFile } from '../modules/exports';
import {
  buildPoliteDraftPreview,
  generateLocalPoliteDraft,
  parseRegisterOcrLines,
} from '../modules/ocr-ai';
import {
  anonymiseStudentRecord,
  findRetentionCandidates,
  hasPermission,
} from '../modules/security';
import { wipeEncryptedStorage } from '../modules/storage';
import { pushAndPullEncryptedSync } from '../modules/sync';
import type { AppState, MessageTemplateKey } from '../types/domain';
import { currentMonthLabel, formatINR, todayISO } from '../utils/format';
import { createId } from '../utils/id';
import { stripImageMetadata } from '../utils/sanitize';

type MoreSection =
  | 'menu'
  | 'reports'
  | 'messages'
  | 'privacy'
  | 'backup'
  | 'retention'
  | 'sync'
  | 'ocr_ai'
  | 'compliance'
  | 'audit';

export function MoreView({ onOpenTests }: { onOpenTests?: () => void } = {}) {
  const { state, setState, t, locale, activeStaff, showToast, resetDemoData } = useApp();
  const [section, setSection] = useState<MoreSection>('menu');

  // Backup / Lock state
  const [newPin, setNewPin] = useState('');
  const [backupPass, setBackupPass] = useState('');
  const [restoreJson, setRestoreJson] = useState('');
  const [restorePass, setRestorePass] = useState('');

  // Sync state
  const [syncPass, setSyncPass] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  // OCR / AI draft studio state
  const [ocrText, setOcrText] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [aiOutput, setAiOutput] = useState('');

  // Compliance doc state
  const [docTitle, setDocTitle] = useState('');
  const [docDate, setDocDate] = useState('');
  const [docNote, setDocNote] = useState('');

  // Message template edit state
  const [editTplKey, setEditTplKey] = useState<MessageTemplateKey>('absence');

  const isOwner = hasPermission(activeStaff, 'manage_settings');

  // Aggregate Reports (no rankings!)
  const reports = useMemo(() => {
    const thisMonth = currentMonthLabel();
    const batchStats = state.batches
      .filter((b) => !b.deletedAt)
      .map((b) => {
        const activeCount = state.students.filter(
          (s) => !s.deletedAt && s.status === 'active' && s.batchIds.includes(b.id),
        ).length;
        const recs = state.attendance.filter((a) => a.batchId === b.id && a.date.startsWith(thisMonth));
        const pres = recs.filter((a) => a.status === 'present' || a.status === 'late').length;
        const rate = recs.length > 0 ? Math.round((pres / recs.length) * 100) : 100;
        const collectedPaise = state.ledger
          .filter(
            (e) =>
              e.batchId === b.id &&
              e.type === 'payment' &&
              e.effectiveDate.startsWith(thisMonth) &&
              !state.ledger.some((r) => r.type === 'reversal' && r.reversesEntryId === e.id),
          )
          .reduce((sum, e) => sum + e.amountPaise, 0);
        const chargedPaise = state.ledger
          .filter(
            (e) =>
              e.batchId === b.id &&
              e.type === 'charge' &&
              e.effectiveDate.startsWith(thisMonth) &&
              !state.ledger.some((r) => r.type === 'reversal' && r.reversesEntryId === e.id),
          )
          .reduce((sum, e) => sum + e.amountPaise, 0);
        return { batch: b, activeCount, rate, collectedPaise, chargedPaise };
      });
    const newThisMonth = state.students.filter((s) => s.joinDate.startsWith(thisMonth)).length;
    const leftThisMonth = state.students.filter((s) => s.leaveDate?.startsWith(thisMonth)).length;
    const yearIncome = state.ledger
      .filter(
        (e) =>
          e.type === 'payment' &&
          e.effectiveDate.startsWith(todayISO().slice(0, 4)) &&
          !state.ledger.some((r) => r.type === 'reversal' && r.reversesEntryId === e.id),
      )
      .reduce((sum, e) => sum + e.amountPaise, 0);
    return { batchStats, newThisMonth, leftThisMonth, yearIncome };
  }, [state]);

  const retentionCandidates = useMemo(
    () => findRetentionCandidates(state.students, state.settings.retentionMonthsAfterExit),
    [state.students, state.settings.retentionMonthsAfterExit],
  );

  const exportEncryptedBackup = async () => {
    if (backupPass.length < 6) {
      showToast('Use a backup passphrase of at least 6 characters.');
      return;
    }
    const env = await encryptJsonWithPassphrase(state, backupPass);
    downloadTextFile(
      `padippagam-backup-${todayISO()}.enc.json`,
      JSON.stringify(env, null, 2),
      'application/json',
    );
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, lastBackupAt: new Date().toISOString() },
    }));
    showToast('Encrypted backup downloaded (AES-256-GCM).');
  };

  const restoreEncryptedBackup = async () => {
    try {
      const env = JSON.parse(restoreJson) as EncryptedEnvelope;
      const restored = await decryptJsonWithPassphrase<AppState>(env, restorePass);
      if (!restored.schemaVersion) throw new Error('Invalid backup structure');
      setState(restored);
      setRestoreJson('');
      setRestorePass('');
      showToast('Encrypted backup restored!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to decrypt backup.');
    }
  };

  const savePin = async () => {
    if (newPin.length < 4) {
      showToast('PIN must be at least 4 digits.');
      return;
    }
    const hashed = await hashPin(newPin);
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        pinHash: hashed.hash,
        pinSalt: hashed.salt,
        pinIterations: hashed.iterations,
      },
    }));
    setNewPin('');
    showToast('App lock PIN enabled.');
  };

  const removePin = () => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, pinHash: undefined, pinSalt: undefined, pinIterations: undefined },
    }));
    showToast('App lock PIN removed.');
  };

  const runSync = async () => {
    if (!state.settings.syncServerUrl || !state.settings.syncRoomId || syncPass.length < 6) {
      showToast('Enter server URL, room ID, and 6+ char sync passphrase.');
      return;
    }
    setSyncBusy(true);
    try {
      const res = await pushAndPullEncryptedSync({
        serverUrl: state.settings.syncServerUrl,
        roomId: state.settings.syncRoomId,
        passphrase: syncPass,
        localState: state,
      });
      setState(res.mergedState);
      showToast('End-to-end encrypted sync complete.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncBusy(false);
    }
  };

  const menuItems: Array<{ id: MoreSection; icon: typeof BarChart3; label: string; desc: string }> = [
    { id: 'reports', icon: BarChart3, label: t.more.reports, desc: 'Aggregate batch rates, collection & trends' },
    { id: 'messages', icon: MessageSquare, label: t.more.messages, desc: 'Tamil/English templates, quiet hours & caps' },
    { id: 'privacy', icon: Shield, label: t.more.privacy, desc: 'DPDP Act notice & parent information sheet' },
    { id: 'backup', icon: Lock, label: t.more.backup, desc: 'PIN lock, AES-256 encrypted export & restore' },
    { id: 'retention', icon: Clock, label: t.more.retention, desc: 'Anonymise or purge left students' },
    { id: 'sync', icon: RefreshCw, label: t.more.sync, desc: 'Self-hosted E2EE sync & staff roles (RBAC)' },
    { id: 'ocr_ai', icon: Bot, label: t.more.ocrAi, desc: 'Off by default · register draft & message assist' },
    { id: 'compliance', icon: FileText, label: t.more.compliance, desc: 'Document storage & CA review reminders' },
    { id: 'audit', icon: History, label: t.more.auditLog, desc: `${state.editLog.length} recorded event(s)` },
  ];

  if (section !== 'menu') {
    const activeItem = menuItems.find((m) => m.id === section);
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <SecondaryButton onClick={() => setSection('menu')}>{t.common.back}</SecondaryButton>
          <h1 className="text-xl font-bold">{activeItem?.label}</h1>
        </div>

        {section === 'reports' && (
          <div className="space-y-3">
            <Card className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[11px] text-[#4b5a53]">New (month)</div>
                <div className="tabular-nums text-xl font-bold text-[#1b4332]">{reports.newThisMonth}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#4b5a53]">Left (month)</div>
                <div className="tabular-nums text-xl font-bold text-[#b45309]">{reports.leftThisMonth}</div>
              </div>
              <div>
                <div className="text-[11px] text-[#4b5a53]">Year Income</div>
                <div className="tabular-nums text-lg font-bold">{formatINR(reports.yearIncome)}</div>
              </div>
            </Card>
            {reports.batchStats.map((row) => (
              <Card key={row.batch.id} className="space-y-1.5">
                <div className="flex justify-between font-bold text-sm">
                  <span>{locale === 'ta' ? row.batch.nameTa : row.batch.name}</span>
                  <Badge tone="green">{row.activeCount} active</Badge>
                </div>
                <div className="flex justify-between text-xs text-[#4b5a53]">
                  <span>Attendance rate (month): <strong>{row.rate}%</strong></span>
                  <span>Collected / Charged: <strong>{formatINR(row.collectedPaise)}</strong> / {formatINR(row.chargedPaise)}</span>
                </div>
              </Card>
            ))}
            <p className="text-xs text-[#4b5a53]">
              Aggregate batch metrics only. No rankings of students, no parent scoring, no behavioural labels.
            </p>
          </div>
        )}

        {section === 'messages' && (
          <div className="space-y-3">
            <Card className="grid grid-cols-3 gap-2">
              <FieldLabel label="Quiet start (hr)">
                <input
                  type="number" min="0" max="23"
                  value={state.settings.quietHoursStart}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, quietHoursStart: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </FieldLabel>
              <FieldLabel label="Quiet end (hr)">
                <input
                  type="number" min="0" max="23"
                  value={state.settings.quietHoursEnd}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, quietHoursEnd: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </FieldLabel>
              <FieldLabel label="Cap / parent / day">
                <input
                  type="number" min="1" max="10"
                  value={state.settings.maxMessagesPerParentPerDay}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, maxMessagesPerParentPerDay: Number(e.target.value) } }))}
                  className={inputCls}
                />
              </FieldLabel>
            </Card>
            <select value={editTplKey} onChange={(e) => setEditTplKey(e.target.value as MessageTemplateKey)} className={inputCls}>
              {state.messageTemplates.map((tpl) => (
                <option key={tpl.key} value={tpl.key}>{tpl.labelEn} / {tpl.labelTa}</option>
              ))}
            </select>
            {(() => {
              const tpl = state.messageTemplates.find((m) => m.key === editTplKey);
              if (!tpl) return null;
              return (
                <Card className="space-y-3">
                  <FieldLabel label="English Template">
                    <textarea
                      rows={3}
                      value={tpl.bodyEn}
                      onChange={(e) =>
                        setState((prev) => ({
                          ...prev,
                          messageTemplates: prev.messageTemplates.map((m) =>
                            m.key === tpl.key ? { ...m, bodyEn: e.target.value, updatedAt: new Date().toISOString() } : m,
                          ),
                        }))
                      }
                      className={inputCls}
                    />
                  </FieldLabel>
                  <FieldLabel label="Tamil Template (தமிழ்)">
                    <textarea
                      rows={3}
                      value={tpl.bodyTa}
                      onChange={(e) =>
                        setState((prev) => ({
                          ...prev,
                          messageTemplates: prev.messageTemplates.map((m) =>
                            m.key === tpl.key ? { ...m, bodyTa: e.target.value, updatedAt: new Date().toISOString() } : m,
                          ),
                        }))
                      }
                      className={inputCls}
                    />
                  </FieldLabel>
                  <p className="text-xs text-[#4b5a53]">
                    Messages open your own WhatsApp or SMS via click-to-chat. No bulk messaging provider is used.
                  </p>
                </Card>
              );
            })()}
          </div>
        )}

        {section === 'privacy' && (
          <div className="space-y-3">
            <Card className="space-y-2 text-sm">
              <h2 className="font-bold text-[#1b4332]">Plain-Language Privacy Notice (English)</h2>
              <p className="text-xs text-[#3a4741]">
                The tuition centre tutor acts as the <strong>Data Fiduciary</strong> for student records. Only minimal data is collected (name, class, optional school, parent contact, batch, attendance, fee ledger, test marks). No photos of children are stored by default, age bands are used instead of date of birth, and there are zero ads, trackers, or behavioural profiling.
              </p>
              <p className="text-xs text-[#3a4741]">
                Under India&apos;s <strong>DPDP Act, 2023</strong> and <strong>DPDP Rules, 2025</strong> (notified 13 Nov 2025; Section 9 children&apos;s data provisions effective 13 May 2027), verifiable parental consent is required before processing a child&apos;s personal data. This notice is informational and <strong>not legal advice</strong> — have a qualified professional review your notice before real use.
              </p>
            </Card>
            <Card className="space-y-2 text-sm">
              <h2 className="font-bold text-[#1b4332]">பெற்றோர் தகவல் தாள் (தமிழ்)</h2>
              <p className="text-xs text-[#3a4741]">
                இந்தப் பயிற்சி மையத்தில் சேகரிக்கப்படும் உங்கள் குழந்தையின் விவரங்கள் (பெயர், வகுப்பு, வருகை, கட்டணக் கணக்கு, தேர்வு மதிப்பெண்) ஆசிரியரின் சாதனத்தில் மட்டுமே மறைகுறியாக்கப்பட்டுப் பாதுகாக்கப்படும். விளம்பரங்கள், கண்காணிப்பு அல்லது தரவரிசைப் பட்டியல்கள் கிடையாது. நீங்கள் எப்போது வேண்டுமானாலும் தரவைப் பார்க்கவும், திருத்தவும் அல்லது நீக்கக் கோரவும் உரிமை உண்டு.
              </p>
            </Card>
          </div>
        )}

        {section === 'backup' && (
          <div className="space-y-3">
            <Card className="space-y-3">
              <h2 className="font-bold text-sm">App Lock (PIN)</h2>
              <div className="flex gap-2">
                <input type="password" inputMode="numeric" value={newPin} onChange={(e) => setNewPin(e.target.value)} placeholder="4+ digit PIN" className={inputCls} />
                <PrimaryButton onClick={savePin}>Set PIN</PrimaryButton>
              </div>
              {state.settings.pinHash && (
                <SecondaryButton onClick={removePin}>Remove PIN Lock</SecondaryButton>
              )}
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={state.settings.excludeFromCloudBackup}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, excludeFromCloudBackup: e.target.checked } }))}
                />
                Exclude data from cloud backup by default
              </label>
            </Card>

            <Card className="space-y-3">
              <h2 className="font-bold text-sm">Encrypted Export (AES-256-GCM)</h2>
              <input type="password" value={backupPass} onChange={(e) => setBackupPass(e.target.value)} placeholder="Passphrase (min 6 chars)" className={inputCls} />
              <PrimaryButton onClick={exportEncryptedBackup}>Export Encrypted Backup</PrimaryButton>
              {state.settings.lastBackupAt && (
                <p className="text-xs text-[#4b5a53]">Last backup: {state.settings.lastBackupAt.slice(0, 16).replace('T', ' ')}</p>
              )}
            </Card>

            <Card className="space-y-3">
              <h2 className="font-bold text-sm">Restore Encrypted Backup</h2>
              <textarea rows={3} value={restoreJson} onChange={(e) => setRestoreJson(e.target.value)} placeholder="Paste .enc.json backup contents" className={inputCls} />
              <input type="password" value={restorePass} onChange={(e) => setRestorePass(e.target.value)} placeholder="Backup passphrase" className={inputCls} />
              <SecondaryButton onClick={restoreEncryptedBackup}>Restore</SecondaryButton>
            </Card>

            <Card className="space-y-2 border-[#fca5a5] bg-[#fef2f2]">
              <h2 className="font-bold text-sm text-[#991b1b]">Danger Zone</h2>
              <SecondaryButton
                onClick={async () => {
                  await wipeEncryptedStorage();
                  resetDemoData();
                }}
              >
                <RotateCcw className="h-4 w-4" />
                <span>Wipe Local DB & Reset Demo</span>
              </SecondaryButton>
            </Card>
          </div>
        )}

        {section === 'retention' && (
          <Card className="space-y-3">
            <FieldLabel label="Retention months after student leaves">
              <input
                type="number" min="1" max="120"
                value={state.settings.retentionMonthsAfterExit}
                onChange={(e) =>
                  setState((prev) => ({
                    ...prev,
                    settings: { ...prev.settings, retentionMonthsAfterExit: Math.max(1, Number(e.target.value) || 12) },
                  }))
                }
                className={inputCls}
              />
            </FieldLabel>
            <div className="text-xs text-[#4b5a53]">
              Students eligible for anonymisation ({retentionCandidates.length}):
            </div>
            {retentionCandidates.map((c) => (
              <div key={c.studentId} className="flex items-center justify-between rounded-xl border border-[#d6e0da] p-2.5 text-xs">
                <span>{c.nameEn} (left {c.leaveDate}, {c.monthsSinceExit} mo ago)</span>
                <SecondaryButton
                  onClick={() => {
                    const target = state.students.find((s) => s.id === c.studentId);
                    if (!target) return;
                    const res = anonymiseStudentRecord(target, activeStaff.name);
                    setState((prev) => ({
                      ...prev,
                      students: prev.students.map((s) => (s.id === c.studentId ? res.student : s)),
                      editLog: [res.audit, ...prev.editLog],
                    }));
                    showToast('Student anonymised while keeping ledger integrity.');
                  }}
                >
                  Anonymise
                </SecondaryButton>
              </div>
            ))}
          </Card>
        )}

        {section === 'sync' && (
          <div className="space-y-3">
            <Card className="space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Users className="h-4 w-4 text-[#1b4332]" />
                <span>Active Role Switcher (test RBAC permissions)</span>
              </div>
              <select
                value={state.settings.activeStaffId}
                onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, activeStaffId: e.target.value } }))}
                className={inputCls}
              >
                {state.staff.map((st) => (
                  <option key={st.id} value={st.id}>{st.name} [{st.role}]</option>
                ))}
              </select>
              <p className="text-xs text-[#4b5a53]">
                Co-tutors see only assigned batches; Accountants have read-only ledger access.
              </p>
            </Card>
            <Card className="space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Database className="h-4 w-4 text-[#1b4332]" />
                <span>Self-Hosted E2EE Sync Server</span>
              </div>
              <FieldLabel label="Sync server URL">
                <input
                  value={state.settings.syncServerUrl ?? ''}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, syncServerUrl: e.target.value } }))}
                  placeholder="http://localhost:8787"
                  className={inputCls}
                />
              </FieldLabel>
              <FieldLabel label="Centre Sync Room ID">
                <input
                  value={state.settings.syncRoomId ?? ''}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, syncRoomId: e.target.value } }))}
                  placeholder="my-centre-room"
                  className={inputCls}
                />
              </FieldLabel>
              <FieldLabel label="End-to-end encryption passphrase (never sent to server)">
                <input type="password" value={syncPass} onChange={(e) => setSyncPass(e.target.value)} className={inputCls} />
              </FieldLabel>
              <PrimaryButton onClick={runSync} disabled={syncBusy || !isOwner}>
                <RefreshCw className="h-4 w-4" />
                <span>{syncBusy ? 'Syncing...' : 'Sync Now (E2EE)'}</span>
              </PrimaryButton>
            </Card>
          </div>
        )}

        {section === 'ocr_ai' && (
          <div className="space-y-3">
            <Card className="space-y-2">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={state.settings.aiAssistEnabled}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, aiAssistEnabled: e.target.checked } }))}
                />
                Enable optional draft helpers (off by default, local-only)
              </label>
              <FieldLabel label="Voice Provider Adapter">
                <select
                  value={state.settings.voiceProvider}
                  onChange={(e) => setState((prev) => ({ ...prev, settings: { ...prev.settings, voiceProvider: e.target.value as typeof prev.settings.voiceProvider } }))}
                  className={inputCls}
                >
                  <option value="offline">Offline / Device Speech Fallback</option>
                  <option value="bhashini">Bhashini (Govt. India proxy)</option>
                  <option value="sarvam">Sarvam AI (Indic ASR proxy)</option>
                </select>
              </FieldLabel>
            </Card>
            <Card className="space-y-2">
              <h2 className="font-bold text-sm">Register OCR Draft Parser</h2>
              <p className="text-xs text-[#4b5a53]">
                Upload a photo (metadata stripped client-side) or paste OCR lines to preview drafts before confirming.
              </p>
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    await stripImageMetadata(file);
                    showToast('Photo metadata stripped safely on-device. Wire Tesseract/local OCR engine or paste text below.');
                  } catch {
                    showToast('Invalid image file.');
                  }
                }}
                className="text-xs"
              />
              <textarea
                rows={3}
                value={ocrText}
                onChange={(e) => setOcrText(e.target.value)}
                placeholder={'Karthik P\nதிவ்யா A\nArun L'}
                className={inputCls}
              />
              {ocrText.trim() && (
                <div className="space-y-1 text-xs">
                  {parseRegisterOcrLines(ocrText, state.students).map((r, i) => (
                    <div key={i} className="rounded-lg bg-[#f4f8f5] px-2.5 py-1.5 flex justify-between">
                      <span>{r.matchedStudentName ?? 'Unmatched'}: {r.rawLine}</span>
                      <Badge tone={r.suggestedStatus === 'absent' ? 'red' : 'green'}>{r.suggestedStatus}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card className="space-y-2">
              <h2 className="font-bold text-sm">Local Polite Message / Comment Draft</h2>
              <input
                value={aiNote}
                onChange={(e) => setAiNote(e.target.value)}
                placeholder="Context note (e.g. practice fractions)"
                className={inputCls}
              />
              <pre className="overflow-x-auto rounded-xl bg-[#f4f8f5] p-2 text-[11px] text-[#3a4741]">
                {buildPoliteDraftPreview({ purpose: 'progress_comment', locale, contextNote: aiNote, aiMode: state.settings.aiMode }).sanitizedPayload}
              </pre>
              <SecondaryButton
                onClick={() => setAiOutput(generateLocalPoliteDraft({ purpose: 'progress_comment', locale, contextNote: aiNote }))}
              >
                Generate Local Draft
              </SecondaryButton>
              {aiOutput && <p className="rounded-xl bg-[#f1f8f4] p-2.5 text-xs">{aiOutput}</p>}
            </Card>
          </div>
        )}

        {section === 'compliance' && (
          <div className="space-y-3">
            <Card className="bg-[#fffaf0] border-[#f3d192] text-xs text-[#78350f]">
              {t.fees.gstDisclaimer} No tax thresholds are hardcoded in this app.
            </Card>
            {state.complianceDocs.map((d) => (
              <Card key={d.id} className="space-y-1 text-sm">
                <div className="flex justify-between font-bold">
                  <span>{d.title}</span>
                  {d.reminderDate && <Badge tone="amber">{d.reminderDate}</Badge>}
                </div>
                <p className="text-xs text-[#4b5a53]">{d.note}</p>
              </Card>
            ))}
            <Card className="space-y-2">
              <h2 className="font-bold text-sm">Add Reminder / Compliance Note</h2>
              <input value={docTitle} onChange={(e) => setDocTitle(e.target.value)} placeholder="Title" className={inputCls} />
              <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} className={inputCls} />
              <textarea rows={2} value={docNote} onChange={(e) => setDocNote(e.target.value)} placeholder="Notes (confirm with CA/lawyer)" className={inputCls} />
              <PrimaryButton
                onClick={() => {
                  if (!docTitle.trim()) return;
                  setState((prev) => ({
                    ...prev,
                    complianceDocs: [
                      { id: createId('doc'), category: 'gst_note', title: docTitle.trim(), reminderDate: docDate || undefined, note: docNote.trim(), createdAt: new Date().toISOString() },
                      ...prev.complianceDocs,
                    ],
                  }));
                  setDocTitle(''); setDocDate(''); setDocNote('');
                  showToast('Reminder saved locally.');
                }}
              >
                Save Reminder
              </PrimaryButton>
            </Card>
          </div>
        )}

        {section === 'audit' && (
          <div className="space-y-2">
            {state.editLog.map((entry) => (
              <Card key={entry.id} className="p-3 text-xs">
                <div className="flex justify-between font-semibold">
                  <span className="uppercase">{entry.entityType} · {entry.field}</span>
                  <span className="text-[#64746d]">{entry.editedAt.slice(0, 16).replace('T', ' ')}</span>
                </div>
                <div className="text-[#4b5a53]">
                  {entry.previousValue ? `${entry.previousValue} → ` : ''}{entry.newValue} · {entry.editedBy}
                </div>
                {entry.reason && <div className="text-[#64746d]">Reason: {entry.reason}</div>}
              </Card>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-[#1a221e]">{t.more.title}</h1>
      {onOpenTests && (
        <button
          type="button"
          onClick={onOpenTests}
          className="tap-target flex w-full items-center justify-between gap-3 rounded-2xl border border-[#1b4332]/30 bg-[#f1f8f4] p-3.5 text-left transition hover:border-[#1b4332]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1b4332] text-white">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <div className="font-semibold text-[#1a221e] text-sm">{t.tests.title}</div>
              <div className="text-xs text-[#4b5a53]">Marks entry, topic summary & homework</div>
            </div>
          </div>
          <ChevronRight className="h-5 w-5 text-[#1b4332]" />
        </button>
      )}
      <div className="space-y-2">
        {menuItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className="tap-target flex w-full items-center justify-between gap-3 rounded-2xl border border-[#cdd7d1] bg-white p-3.5 text-left transition hover:border-[#1b4332]"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f1f8f4] text-[#1b4332]">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <div className="font-semibold text-[#1a221e] text-sm">{item.label}</div>
                  <div className="text-xs text-[#4b5a53]">{item.desc}</div>
                </div>
              </div>
              <ChevronRight className="h-5 w-5 text-[#64746d]" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
