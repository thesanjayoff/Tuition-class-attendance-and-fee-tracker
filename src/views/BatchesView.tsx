import { useMemo, useState } from 'react';
import { AlertTriangle, Calendar, Download, Megaphone, Plus } from 'lucide-react';
import { Badge, Card, FieldLabel, Modal, PrimaryButton, SecondaryButton, inputCls } from '../components/ui';
import { useApp } from '../context/AppContext';
import { downloadTextFile } from '../modules/exports';
import { buildIcalFeed, detectScheduleConflicts, expandSchedule } from '../modules/schedule';
import { hasPermission, visibleBatchesForStaff } from '../modules/security';
import type { Batch, ScheduleExceptionType } from '../types/domain';
import { addDaysISO, formatDateReadable, getDayName, todayISO } from '../utils/format';
import { createId } from '../utils/id';

export function BatchesView() {
  const { state, setState, t, locale, activeStaff, showToast } = useApp();
  const batches = useMemo(
    () => visibleBatchesForStaff(state.batches, activeStaff),
    [state.batches, activeStaff],
  );
  const today = todayISO();
  const upcomingSessions = useMemo(
    () => expandSchedule(batches, state.scheduleExceptions, today, addDaysISO(today, 14)),
    [batches, state.scheduleExceptions, today],
  );
  const conflicts = useMemo(
    () => detectScheduleConflicts(upcomingSessions, batches),
    [upcomingSessions, batches],
  );

  const [batchModal, setBatchModal] = useState(false);
  const [name, setName] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [subject, setSubject] = useState('');
  const [classLevel, setClassLevel] = useState('Class 10');
  const [venue, setVenue] = useState('Room A');
  const [capacity, setCapacity] = useState('20');
  const [days, setDays] = useState<number[]>([1, 3, 5]);
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('18:30');
  const [feePlanId, setFeePlanId] = useState(state.feePlans[0]?.id ?? '');

  const [exModal, setExModal] = useState(false);
  const [exBatchId, setExBatchId] = useState('');
  const [exDate, setExDate] = useState(addDaysISO(today, 1));
  const [exType, setExType] = useState<ScheduleExceptionType>('holiday');
  const [exReason, setExReason] = useState('');
  const [exStart, setExStart] = useState('10:00');
  const [exEnd, setExEnd] = useState('11:30');

  const [noticeModal, setNoticeModal] = useState(false);
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');

  const canManage = hasPermission(activeStaff, 'manage_settings');

  const createBatch = () => {
    if (!name.trim()) return;
    const newBatch: Batch = {
      id: createId('batch'),
      name: name.trim(),
      nameTa: nameTa.trim() || name.trim(),
      subject: subject.trim() || 'General',
      subjectTa: subject.trim() || 'பொது',
      classLevel,
      weeklySlots: days.map((d) => ({ dayOfWeek: d, startTime, endTime })),
      venue: venue.trim() || 'Room A',
      isOnline: venue.startsWith('http'),
      capacity: Math.max(1, Number(capacity) || 20),
      tutorId: activeStaff.id,
      tutorName: activeStaff.name,
      feePlanId: feePlanId || state.feePlans[0]?.id || '',
      status: 'active',
      updatedAt: new Date().toISOString(),
    };
    setState((prev) => ({ ...prev, batches: [...prev.batches, newBatch] }));
    setBatchModal(false);
    setName('');
    setNameTa('');
    showToast('Batch added.');
  };

  const addException = () => {
    if (!exReason.trim()) return;
    setState((prev) => ({
      ...prev,
      scheduleExceptions: [
        {
          id: createId('ex'),
          batchId: exBatchId || undefined,
          date: exDate,
          type: exType,
          reason: exReason.trim(),
          startTime: exType === 'makeup' || exType === 'rescheduled' ? exStart : undefined,
          endTime: exType === 'makeup' || exType === 'rescheduled' ? exEnd : undefined,
          createdAt: new Date().toISOString(),
          createdBy: activeStaff.name,
        },
        ...prev.scheduleExceptions,
      ],
    }));
    setExModal(false);
    setExReason('');
    showToast('Schedule exception saved.');
  };

  const exportIcs = () => {
    const ics = buildIcalFeed(upcomingSessions, batches, state.settings.centreName);
    downloadTextFile('padippagam-schedule.ics', ics, 'text/calendar;charset=utf-8');
    showToast('iCalendar (.ics) downloaded with 15-min reminders.');
  };

  const addNotice = () => {
    if (!noticeTitle.trim() || !noticeBody.trim()) return;
    setState((prev) => ({
      ...prev,
      notices: [
        {
          id: createId('not'),
          title: noticeTitle.trim(),
          body: noticeBody.trim(),
          date: today,
          publicShareCode: `PUB-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
          createdAt: new Date().toISOString(),
          createdBy: activeStaff.name,
        },
        ...prev.notices,
      ],
    }));
    setNoticeModal(false);
    setNoticeTitle('');
    setNoticeBody('');
    showToast('Public notice saved (no personal data).');
  };

  const toggleDay = (d: number) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-[#1a221e]">{t.batches.title}</h1>
        <div className="flex flex-wrap gap-2">
          <SecondaryButton onClick={exportIcs}>
            <Download className="h-4 w-4" />
            <span>{t.batches.exportIcal}</span>
          </SecondaryButton>
          {canManage && (
            <PrimaryButton onClick={() => setBatchModal(true)}>
              <Plus className="h-4 w-4" />
              <span>{t.batches.addBatch}</span>
            </PrimaryButton>
          )}
        </div>
      </div>

      {/* Conflict warnings */}
      {conflicts.length > 0 && (
        <Card className="border-[#f3d192] bg-[#fffbeb]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-[#b45309]" />
            <div className="space-y-1 text-sm">
              <div className="font-bold text-[#92400e]">{t.batches.conflicts}</div>
              {conflicts.map((c, idx) => (
                <div key={idx} className="text-xs text-[#78350f]">{c.message}</div>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Batch Cards */}
      <div className="space-y-3">
        {batches.map((b) => {
          const enrolled = state.students.filter(
            (s) => !s.deletedAt && s.status === 'active' && s.batchIds.includes(b.id),
          ).length;
          const plan = state.feePlans.find((p) => p.id === b.feePlanId);
          return (
            <Card key={b.id} className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#1a221e]">
                    {locale === 'ta' ? b.nameTa : b.name}
                  </h2>
                  <p className="text-xs text-[#4b5a53]">
                    {b.subject} · {b.classLevel} · {b.venue}
                  </p>
                </div>
                <Badge tone={enrolled >= b.capacity ? 'amber' : 'green'}>
                  {enrolled}/{b.capacity}
                </Badge>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {b.weeklySlots.map((sl, i) => (
                  <Badge key={i} tone="neutral">
                    {getDayName(sl.dayOfWeek, locale)} {sl.startTime}–{sl.endTime}
                  </Badge>
                ))}
              </div>
              <div className="text-xs text-[#4b5a53]">
                Tutor: {b.tutorName} · Plan: {plan?.name ?? 'Unassigned'}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Next 14 days Schedule + Exceptions */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold">
            <Calendar className="h-5 w-5 text-[#1b4332]" />
            <span>Next 14 days</span>
          </div>
          <SecondaryButton onClick={() => setExModal(true)}>
            <Plus className="h-4 w-4" />
            <span>{t.batches.addException}</span>
          </SecondaryButton>
        </div>
        <div className="divide-y divide-[#eee8db]">
          {upcomingSessions.slice(0, 14).map((s) => {
            const b = batches.find((x) => x.id === s.batchId);
            return (
              <div key={s.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <div className="font-semibold text-[#1a221e]">
                    {formatDateReadable(s.date, locale)} · {s.startTime}–{s.endTime}
                  </div>
                  <div className="text-xs text-[#4b5a53]">
                    {locale === 'ta' ? b?.nameTa : b?.name} {s.exceptionReason ? `· ${s.exceptionReason}` : ''}
                  </div>
                </div>
                {s.isMakeup ? (
                  <Badge tone="blue">{t.batches.makeup}</Badge>
                ) : s.status !== 'scheduled' ? (
                  <Badge tone="amber">{s.status}</Badge>
                ) : (
                  <Badge tone="green">OK</Badge>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      {/* Public Notice Board (zero PII) */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold">
            <Megaphone className="h-5 w-5 text-[#1b4332]" />
            <span>{t.batches.noticeBoard}</span>
          </div>
          <SecondaryButton onClick={() => setNoticeModal(true)}>
            <Plus className="h-4 w-4" />
            <span>{t.common.add}</span>
          </SecondaryButton>
        </div>
        {state.notices.map((n) => (
          <div key={n.id} className="rounded-xl border border-[#e5dfd2] bg-[#faf8f4] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#1a221e]">{n.title}</span>
              <Badge tone="neutral">{n.publicShareCode}</Badge>
            </div>
            <p className="mt-1 text-xs text-[#4b5a53]">{n.body}</p>
          </div>
        ))}
      </Card>

      {/* Create Batch Modal */}
      <Modal open={batchModal} onClose={() => setBatchModal(false)} title={t.batches.addBatch}>
        <div className="space-y-3">
          <FieldLabel label="Batch Name (English)">
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
          </FieldLabel>
          <FieldLabel label="Batch Name (Tamil)">
            <input value={nameTa} onChange={(e) => setNameTa(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label="Subject">
              <input value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label="Class">
              <input value={classLevel} onChange={(e) => setClassLevel(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label={t.batches.venue}>
              <input value={venue} onChange={(e) => setVenue(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label={t.batches.capacity}>
              <input type="number" value={capacity} onChange={(e) => setCapacity(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <div>
            <span className="mb-1 block text-xs font-semibold text-[#3a4741]">Days</span>
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDay(d)}
                  className={`tap-target rounded-xl border px-3 text-xs font-semibold ${
                    days.includes(d)
                      ? 'border-[#1b4332] bg-[#1b4332] text-white'
                      : 'border-[#cfc7b4] bg-white text-[#1a221e]'
                  }`}
                >
                  {getDayName(d, locale)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label="Start time">
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label="End time">
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={inputCls} />
            </FieldLabel>
          </div>
          <FieldLabel label="Fee plan">
            <select value={feePlanId} onChange={(e) => setFeePlanId(e.target.value)} className={inputCls}>
              {state.feePlans.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setBatchModal(false)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={createBatch}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>

      {/* Exception Modal */}
      <Modal open={exModal} onClose={() => setExModal(false)} title={t.batches.addException}>
        <div className="space-y-3">
          <FieldLabel label="Scope">
            <select value={exBatchId} onChange={(e) => setExBatchId(e.target.value)} className={inputCls}>
              <option value="">All batches (centre-wide)</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </FieldLabel>
          <div className="grid grid-cols-2 gap-2.5">
            <FieldLabel label={t.common.date}>
              <input type="date" value={exDate} onChange={(e) => setExDate(e.target.value)} className={inputCls} />
            </FieldLabel>
            <FieldLabel label="Type">
              <select value={exType} onChange={(e) => setExType(e.target.value as ScheduleExceptionType)} className={inputCls}>
                <option value="holiday">{t.batches.holiday}</option>
                <option value="cancelled">{t.batches.cancelled}</option>
                <option value="makeup">{t.batches.makeup}</option>
                <option value="rescheduled">{t.batches.rescheduled}</option>
                <option value="exam">{t.batches.exam}</option>
              </select>
            </FieldLabel>
          </div>
          {(exType === 'makeup' || exType === 'rescheduled') && (
            <div className="grid grid-cols-2 gap-2.5">
              <FieldLabel label="Start time">
                <input type="time" value={exStart} onChange={(e) => setExStart(e.target.value)} className={inputCls} />
              </FieldLabel>
              <FieldLabel label="End time">
                <input type="time" value={exEnd} onChange={(e) => setExEnd(e.target.value)} className={inputCls} />
              </FieldLabel>
            </div>
          )}
          <FieldLabel label={t.common.reason}>
            <input value={exReason} onChange={(e) => setExReason(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setExModal(false)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={addException}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>

      {/* Notice Modal */}
      <Modal open={noticeModal} onClose={() => setNoticeModal(false)} title={t.batches.noticeBoard}>
        <div className="space-y-3">
          <FieldLabel label="Title">
            <input value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} className={inputCls} />
          </FieldLabel>
          <FieldLabel label="Message (no personal student data)">
            <textarea rows={3} value={noticeBody} onChange={(e) => setNoticeBody(e.target.value)} className={inputCls} />
          </FieldLabel>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={() => setNoticeModal(false)}>{t.common.cancel}</SecondaryButton>
            <PrimaryButton onClick={addNotice}>{t.common.save}</PrimaryButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
