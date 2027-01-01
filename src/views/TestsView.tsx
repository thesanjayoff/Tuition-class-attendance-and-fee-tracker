import { useMemo, useState } from 'react';
import { BookOpenCheck, ClipboardList, Plus, Save } from 'lucide-react';
import { Badge, Card, FieldLabel, Modal, PrimaryButton, SecondaryButton, inputCls } from '../components/ui';
import { useApp } from '../context/AppContext';
import { createAuditEntry, hasPermission, visibleBatchesForStaff } from '../modules/security';
import type { HomeworkStatus, MarkStatus, StudentMark } from '../types/domain';
import { addDaysISO, todayISO } from '../utils/format';
import { createId } from '../utils/id';

export function computeTestAggregates(marks: StudentMark[]) {
  const graded = marks.filter((m) => m.status === 'graded' && typeof m.marks === 'number');
  if (graded.length === 0) return { count: 0, average: 0, highest: 0, lowest: 0 };
  const vals = graded.map((m) => m.marks as number);
  const sum = vals.reduce((a, b) => a + b, 0);
  return {
    count: vals.length,
    average: Math.round((sum / vals.length) * 10) / 10,
    highest: Math.max(...vals),
    lowest: Math.min(...vals),
  };
}

export function TestsView() {
  const { state, setState, t, locale, activeStaff, showToast } = useApp();
  const [mode, setMode] = useState<'tests' | 'homework'>('tests');
  const batches = useMemo(() => visibleBatchesForStaff(state.batches, activeStaff), [state.batches, activeStaff]);
  const [selectedTestId, setSelectedTestId] = useState(state.tests[0]?.id ?? '');
  const [newTestOpen, setNewTestOpen] = useState(false);

  const [tBatchId, setTBatchId] = useState(batches[0]?.id ?? '');
  const [tTitle, setTTitle] = useState('');
  const [tDate, setTDate] = useState(todayISO());
  const [tTotal, setTTotal] = useState('50');
  const [tTopics, setTTopics] = useState('');

  const [hwModal, setHwModal] = useState(false);
  const [hwBatchId, setHwBatchId] = useState(batches[0]?.id ?? '');
  const [hwTitle, setHwTitle] = useState('');
  const [hwDue, setHwDue] = useState(addDaysISO(todayISO(), 2));

  const currentTest = state.tests.find((x) => x.id === selectedTestId) ?? state.tests[0];
  const canEdit = currentTest ? hasPermission(activeStaff, 'edit_marks', currentTest.batchId) : false;

  const enrolledForTest = useMemo(() => {
    if (!currentTest) return [];
    return state.students.filter(
      (s) => !s.deletedAt && s.status === 'active' && s.batchIds.includes(currentTest.batchId),
    );
  }, [state.students, currentTest]);

  const marksForTest = useMemo(
    () => (currentTest ? state.marks.filter((m) => m.testId === currentTest.id) : []),
    [state.marks, currentTest],
  );
  const agg = useMemo(() => computeTestAggregates(marksForTest), [marksForTest]);

  const topicSummary = useMemo(() => {
    if (!currentTest?.sections || currentTest.sections.length === 0) return [];
    return currentTest.sections.map((sec) => {
      const entries = marksForTest.filter(
        (m) => m.status === 'graded' && typeof m.sectionMarks?.[sec.id] === 'number',
      );
      const avgPct =
        entries.length > 0
          ? Math.round(
              (entries.reduce((sum, m) => sum + ((m.sectionMarks?.[sec.id] ?? 0) / sec.maxMarks) * 100, 0) /
                entries.length),
            )
          : 0;
      return {
        topic: sec.topic,
        maxMarks: sec.maxMarks,
        samples: entries.length,
        avgPct,
        lowSample: entries.length < 5,
      };
    });
  }, [currentTest, marksForTest]);

  const updateStudentMark = (studentId: string, status: MarkStatus, valueStr?: string) => {
    if (!currentTest || !canEdit) return;
    const numeric = valueStr !== undefined && valueStr !== '' ? Math.min(currentTest.totalMarks, Math.max(0, Number(valueStr))) : undefined;
    const now = new Date().toISOString();
    setState((prev) => {
      const nextMarks = [...prev.marks];
      const nextLog = [...prev.editLog];
      const idx = nextMarks.findIndex((m) => m.testId === currentTest.id && m.studentId === studentId);
      if (idx >= 0) {
        const old = nextMarks[idx];
        const prevVal = old.status === 'graded' ? String(old.marks ?? '') : old.status;
        const newVal = status === 'graded' ? String(numeric ?? '') : status;
        if (prevVal !== newVal) {
          nextLog.unshift(
            createAuditEntry({
              entityType: 'mark',
              entityId: old.id,
              field: `${currentTest.title} · ${studentId}`,
              previousValue: prevVal,
              newValue: newVal,
              editedBy: activeStaff.name,
            }),
          );
        }
        nextMarks[idx] = { ...old, status, marks: status === 'graded' ? numeric : undefined, updatedAt: now, updatedBy: activeStaff.name };
      } else {
        nextMarks.push({
          id: createId('mk'),
          testId: currentTest.id,
          studentId,
          status,
          marks: status === 'graded' ? numeric : undefined,
          updatedAt: now,
          updatedBy: activeStaff.name,
        });
      }
      return { ...prev, marks: nextMarks, editLog: nextLog };
    });
  };

  const createTest = () => {
    if (!tTitle.trim()) return;
    const id = createId('test');
    const topics = tTopics.split(',').map((s) => s.trim()).filter(Boolean);
    setState((prev) => ({
      ...prev,
      tests: [
        {
          id,
          batchId: tBatchId,
          title: tTitle.trim(),
          date: tDate,
          totalMarks: Math.max(1, Number(tTotal) || 50),
          topics,
          createdAt: new Date().toISOString(),
          createdBy: activeStaff.name,
        },
        ...prev.tests,
      ],
    }));
    setSelectedTestId(id);
    setNewTestOpen(false);
    setTTitle('');
    setTTopics('');
    showToast('Test created.');
  };

  const createHomework = () => {
    if (!hwTitle.trim()) return;
    setState((prev) => ({
      ...prev,
      homework: [
        {
          id: createId('hw'),
          batchId: hwBatchId,
          title: hwTitle.trim(),
          assignedDate: todayISO(),
          dueDate: hwDue,
          createdAt: new Date().toISOString(),
          createdBy: activeStaff.name,
        },
        ...prev.homework,
      ],
    }));
    setHwModal(false);
    setHwTitle('');
    showToast('Homework assigned.');
  };

  const cycleHomework = (homeworkId: string, studentId: string) => {
    const order: HomeworkStatus[] = ['assigned', 'done', 'partial', 'not_done'];
    const now = new Date().toISOString();
    setState((prev) => {
      const next = [...prev.homeworkSubmissions];
      const idx = next.findIndex((s) => s.homeworkId === homeworkId && s.studentId === studentId);
      const current = idx >= 0 ? next[idx].status : 'assigned';
      const status = order[(order.indexOf(current) + 1) % order.length];
      if (idx >= 0) next[idx] = { ...next[idx], status, updatedAt: now, updatedBy: activeStaff.name };
      else next.push({ id: createId('hws'), homeworkId, studentId, status, updatedAt: now, updatedBy: activeStaff.name });
      return { ...prev, homeworkSubmissions: next };
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-[#1a221e]">{t.tests.title}</h1>
        <div className="flex gap-2">
          <SecondaryButton onClick={() => setMode(mode === 'tests' ? 'homework' : 'tests')}>
            {mode === 'tests' ? <BookOpenCheck className="h-4 w-4" /> : <ClipboardList className="h-4 w-4" />}
            <span>{mode === 'tests' ? t.tests.homeworkTab : 'Tests'}</span>
          </SecondaryButton>
          <PrimaryButton onClick={() => (mode === 'tests' ? setNewTestOpen(true) : setHwModal(true))}>
            <Plus className="h-4 w-4" />
            <span>{mode === 'tests' ? t.tests.createTest : t.tests.createHomework}</span>
          </PrimaryButton>
        </div>
      </div>

      {mode === 'tests' && (
        <div className="space-y-4">
          <select
            value={currentTest?.id ?? ''}
            onChange={(e) => setSelectedTestId(e.target.value)}
            className={inputCls}
          >
            {state.tests.map((test) => (
              <option key={test.id} value={test.id}>
                {test.title} ({test.date}) — /{test.totalMarks}
              </option>
            ))}
          </select>

          {currentTest && (
            <>
              {/* Aggregate summary ONLY (NO rankings/leaderboards!) */}
              <Card className="space-y-2">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[#f1f8f4] p-2.5">
                    <div className="text-[11px] text-[#4b5a53]">{t.tests.average}</div>
                    <div className="tabular-nums text-lg font-bold text-[#1b4332]">
                      {agg.average}/{currentTest.totalMarks}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#faf8f4] p-2.5">
                    <div className="text-[11px] text-[#4b5a53]">{t.tests.highest}</div>
                    <div className="tabular-nums text-lg font-bold">{agg.highest}</div>
                  </div>
                  <div className="rounded-xl bg-[#faf8f4] p-2.5">
                    <div className="text-[11px] text-[#4b5a53]">{t.tests.lowest}</div>
                    <div className="tabular-nums text-lg font-bold">{agg.lowest}</div>
                  </div>
                </div>
                <p className="text-xs text-[#4b5a53]">{t.tests.noRankingNote}</p>
              </Card>

              {topicSummary.length > 0 && (
                <Card className="space-y-2">
                  <h2 className="text-sm font-bold">{t.tests.weakTopics}</h2>
                  {topicSummary.map((ts) => (
                    <div key={ts.topic} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold">{ts.topic}</span>
                        <span>{ts.avgPct}% ({ts.samples} samples)</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#eee8db]">
                        <div className="h-2 rounded-full bg-[#1b4332]" style={{ width: `${ts.avgPct}%` }} />
                      </div>
                      {ts.lowSample && <p className="text-[11px] text-[#b45309]">{t.tests.lowSampleWarning}</p>}
                    </div>
                  ))}
                </Card>
              )}

              {/* Fast numeric entry list (alphabetical/enrollment order, NEVER sorted by score!) */}
              <div className="space-y-2">
                {enrolledForTest.map((stu) => {
                  const rec = marksForTest.find((m) => m.studentId === stu.id);
                  return (
                    <Card key={stu.id} className="flex items-center justify-between gap-2 p-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold text-sm">
                          {locale === 'ta' ? stu.nameTa : stu.nameEn}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label="Status"
                          disabled={!canEdit}
                          value={rec?.status ?? 'graded'}
                          onChange={(e) => updateStudentMark(stu.id, e.target.value as MarkStatus, '')}
                          className="tap-target rounded-xl border border-[#cfc7b4] bg-white px-2 text-xs font-semibold"
                        >
                          <option value="graded">Score</option>
                          <option value="absent">Absent</option>
                          <option value="exempt">Exempt</option>
                        </select>
                        {(rec?.status ?? 'graded') === 'graded' && (
                          <input
                            type="number"
                            inputMode="decimal"
                            disabled={!canEdit}
                            min="0"
                            max={currentTest.totalMarks}
                            value={rec?.marks ?? ''}
                            onChange={(e) => updateStudentMark(stu.id, 'graded', e.target.value)}
                            placeholder={`/${currentTest.totalMarks}`}
                            className="tap-target w-20 rounded-xl border border-[#cfc7b4] bg-white px-2 text-center tabular-nums font-bold"
                          />
                        )}
                      </div>
                    </Card>
                  );
                })}
                <div className="flex justify-end">
                  <PrimaryButton onClick={() => showToast('Marks saved offline with edit log.')}>
                    <Save className="h-4 w-4" />
                    <span>{t.common.save}</span>
                  </PrimaryButton>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {mode === 'homework' && (
        <div className="space-y-3">
          {state.homework.map((hw) => {
            const stuList = state.students.filter(
              (s) => !s.deletedAt && s.status === 'active' && s.batchIds.includes(hw.batchId),
            );
            return (
              <Card key={hw.id} className="space-y-2.5">
                <div>
                  <div className="font-bold text-[#1a221e]">{hw.title}</div>
                  <div className="text-xs text-[#4b5a53]">Due: {hw.dueDate}</div>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {stuList.map((stu) => {
                    const sub = state.homeworkSubmissions.find(
                      (s) => s.homeworkId === hw.id && s.studentId === stu.id,
                    );
                    const st = sub?.status ?? 'assigned';
                    const tone = st === 'done' ? 'green' : st === 'partial' ? 'amber' : st === 'not_done' ? 'red' : 'neutral';
                    return (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => cycleHomework(hw.id, stu.id)}
                        className="tap-target flex items-center justify-between rounded-xl border border-[#e5dfd2] bg-[#faf8f4] px-3 text-left text-xs"
                      >
                        <span className="truncate font-semibold">{locale === 'ta' ? stu.nameTa : stu.nameEn}</span>
                        <Badge tone={tone}>{st}</Badge>
                      </button>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={newTestOpen} onClose={() => setNewTestOpen(false)} title={t.tests.createTest}>
        <div className="space-y-3">
          <FieldLabel label="Batch">
            <select value={tBatchId} onChange={(e) => setTBatchId(e.target.value)} className={inputCls}>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label="Title">
            <input value={tTitle} onChange={(e) => setTTitle(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="grid grid-cols-2 gap-2">
            <FieldLabel label={t.common.date}>
              <input type="date" value={tDate} onChange={(e) => setTDate(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label={t.tests.totalMarks}>
              <input type="number" value={tTotal} onChange={(e) => setTTotal(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <FieldLabel label={t.tests.topics}>
            <input value={tTopics} onChange={(e) => setTTopics(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setNewTestOpen(false)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={createTest}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>

      <Modal open={hwModal} onClose={() => setHwModal(false)} title={t.tests.createHomework}>
        <div className="space-y-3">
          <FieldLabel label="Batch">
            <select value={hwBatchId} onChange={(e) => setHwBatchId(e.target.value)} className={inputCls}>
              {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label="Homework title">
            <input value={hwTitle} onChange={(e) => setHwTitle(e.target.value)} className={inputCls} />
          </FieldLabel>
          <FieldLabel label="Due date">
            <input type="date" value={hwDue} onChange={(e) => setHwDue(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setHwModal(false)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={createHomework}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
