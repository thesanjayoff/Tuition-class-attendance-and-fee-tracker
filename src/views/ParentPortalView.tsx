import { Printer, ShieldCheck, ArrowLeft } from 'lucide-react';
import { Badge, Card, PrimaryButton, SecondaryButton } from '../components/ui';
import { useApp } from '../context/AppContext';
import { resolveScopedParentView } from '../modules/security';
import { formatDateReadable, formatINR } from '../utils/format';

/**
 * Strictly isolated single-child Parent View.
 * Shows ONLY the linked child's attendance, catch-up notes, test marks, homework,
 * tutor comment, and optional fee status. Zero other students, zero phone numbers, zero rankings.
 */
export function ParentPortalView({ token, onBack }: { token: string; onBack?: () => void }) {
  const { state, locale } = useApp();
  const view = resolveScopedParentView(state, token);

  if (!view) {
    return (
      <div className="mx-auto max-w-lg p-6 text-center space-y-4">
        <Card className="space-y-3 p-6">
          <h1 className="text-xl font-bold text-[#991b1b]">Link expired or revoked</h1>
          <p className="text-sm text-[#4b5a53]">
            This private parent link is no longer valid. Please ask the tutor for a new link.
          </p>
          {onBack && <SecondaryButton onClick={onBack}>Back to app</SecondaryButton>}
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 print-sheet">
      <div className="flex items-center justify-between gap-2 no-print">
        {onBack ? (
          <SecondaryButton onClick={onBack}>
            <ArrowLeft className="h-4 w-4" />
            <span>Back</span>
          </SecondaryButton>
        ) : <div />}
        <PrimaryButton onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          <span>Print / PDF</span>
        </PrimaryButton>
      </div>

      <Card className="space-y-2 border-[#1b4332]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#1b4332]">{view.centreName}</span>
          <Badge tone="green"><ShieldCheck className="h-3 w-3" /> Private View</Badge>
        </div>
        <h1 className="text-2xl font-bold text-[#1a221e]">
          {locale === 'ta' ? view.studentNameTa : view.studentDisplayName}
        </h1>
        <p className="text-xs text-[#4b5a53]">
          {view.classLevel} · {view.batchNames.join(', ')}
        </p>
      </Card>

      {view.tutorComment && (
        <Card className="bg-[#f1f8f4] border-[#b9d6c6]">
          <div className="text-xs font-bold text-[#1b4332] mb-1">Tutor's Note / ஆசிரியர் குறிப்பு</div>
          <p className="text-sm text-[#1a221e]">{view.tutorComment}</p>
        </Card>
      )}

      <Card className="space-y-2">
        <h2 className="text-base font-bold">Attendance / வருகை</h2>
        <div className="grid grid-cols-4 gap-2 text-center text-xs">
          <div className="rounded-xl bg-[#f1f8f4] p-2">
            <div className="text-lg font-bold text-[#1b4332]">{view.attendanceSummary.ratePercent}%</div>
            <div>Rate</div>
          </div>
          <div className="rounded-xl bg-[#f4f8f5] p-2">
            <div className="text-lg font-bold">{view.attendanceSummary.present}</div>
            <div>Present</div>
          </div>
          <div className="rounded-xl bg-[#fef2f2] p-2">
            <div className="text-lg font-bold text-[#991b1b]">{view.attendanceSummary.absent}</div>
            <div>Absent</div>
          </div>
          <div className="rounded-xl bg-[#fffbeb] p-2">
            <div className="text-lg font-bold text-[#92400e]">{view.attendanceSummary.late}</div>
            <div>Late</div>
          </div>
        </div>
        {view.recentAttendance.some((a) => a.catchupNote || a.homework) && (
          <div className="mt-2 space-y-1.5">
            <div className="text-xs font-bold text-[#3a4741]">Catch-up notes for missed classes</div>
            {view.recentAttendance
              .filter((a) => a.catchupNote || a.homework)
              .slice(0, 5)
              .map((a, i) => (
                <div key={i} className="rounded-xl bg-[#fffaf0] border border-[#f2e2be] p-2 text-xs">
                  <div className="font-semibold">{formatDateReadable(a.date, locale)}</div>
                  {a.catchupNote && <div>Topics: {a.catchupNote}</div>}
                  {a.homework && <div>Homework: {a.homework}</div>}
                </div>
              ))}
          </div>
        )}
      </Card>

      <Card className="space-y-2">
        <h2 className="text-base font-bold">Test Marks (Own Child Only)</h2>
        {view.testMarks.length === 0 ? (
          <p className="text-xs text-[#4b5a53]">No tests recorded yet.</p>
        ) : (
          view.testMarks.map((tm, i) => (
            <div key={i} className="flex items-center justify-between border-b border-[#dce4df] py-2 text-sm last:border-0">
              <div>
                <div className="font-semibold">{tm.title}</div>
                <div className="text-xs text-[#4b5a53]">{tm.date}{tm.comment ? ` · ${tm.comment}` : ''}</div>
              </div>
              <div className="tabular-nums font-bold">
                {tm.status === 'graded' ? `${tm.marks}/${tm.totalMarks}` : tm.status}
              </div>
            </div>
          ))
        )}
      </Card>

      {view.feeBalancePaise !== undefined && (
        <Card className="flex items-center justify-between">
          <div>
            <div className="text-sm font-bold">Fee Status / கட்டண நிலை</div>
            <div className="text-xs text-[#4b5a53]">
              {view.feeBalancePaise > 0 ? 'Pending' : view.feeBalancePaise < 0 ? 'Advance credit' : 'Cleared'}
            </div>
          </div>
          <div className="tabular-nums text-lg font-bold text-[#1a221e]">{formatINR(view.feeBalancePaise)}</div>
        </Card>
      )}

      <p className="text-center text-[11px] text-[#64746d]">
        Shows only this child’s data. No class rankings, no other children, no ads or trackers. Link expires {view.expiresAt.slice(0, 10)}.
      </p>
    </div>
  );
}
