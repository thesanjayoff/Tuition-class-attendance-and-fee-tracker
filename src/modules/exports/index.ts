import type { CentreSettings, LedgerEntry, Student } from '../../types/domain';
import { escapeCsvCell } from '../../utils/sanitize';
import { formatDateReadable, formatINR } from '../../utils/format';
import { buildStudentStatement } from '../ledger';

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Export UTF-8 with BOM so Microsoft Excel & LibreOffice render Tamil Unicode cleanly.
 */
export function buildCsvDocument(headers: string[], rows: (string | number | undefined | null)[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + [headerLine, ...dataLines].join('\r\n') + '\r\n';
}

export function exportLedgerCsv(
  entries: LedgerEntry[],
  students: Student[],
): string {
  const stuMap = new Map(students.map((s) => [s.id, s]));
  const headers = [
    'Date',
    'Receipt No',
    'Student (EN)',
    'Student (TA)',
    'Type',
    'Amount (INR)',
    'Amount (Paise)',
    'Mode',
    'Reference',
    'Reason',
    'Recorded By',
  ];
  const rows = [...entries]
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate))
    .map((e) => {
      const stu = stuMap.get(e.studentId);
      return [
        e.effectiveDate,
        e.receiptNumber ?? '',
        stu?.nameEn ?? e.studentId,
        stu?.nameTa ?? '',
        e.type,
        (e.amountPaise / 100).toFixed(2),
        e.amountPaise,
        e.mode ?? '',
        e.reference ?? '',
        e.reason,
        e.createdBy,
      ];
    });
  return buildCsvDocument(headers, rows);
}

export interface PrintableReceiptData {
  settings: CentreSettings;
  student: Student;
  entry: LedgerEntry;
  balanceAfterPaise: number;
}

/**
 * Opens the browser print/Save-as-PDF view for a bilingual Tamil + English receipt.
 * Browser HarfBuzz shaping ensures Tamil conjuncts and vowel signs render accurately.
 */
export function buildReceiptSummaryText(data: PrintableReceiptData): string {
  return [
    `${data.settings.centreName} / ${data.settings.centreNameTa}`,
    `Receipt / ரசீது: ${data.entry.receiptNumber ?? data.entry.id}`,
    `Date / தேதி: ${formatDateReadable(data.entry.effectiveDate, data.settings.locale)}`,
    `Student / மாணவர்: ${data.student.nameEn} (${data.student.nameTa})`,
    `Amount / தொகை: ${formatINR(data.entry.amountPaise)}`,
    `Mode / முறை: ${(data.entry.mode ?? 'cash').toUpperCase()}`,
    `Balance after / மீதி நிலுவை: ${formatINR(data.balanceAfterPaise)}`,
  ].join('\n');
}

export function buildStatementCsv(entries: LedgerEntry[], student: Student): string {
  const stmt = buildStudentStatement(entries, student.id);
  const headers = ['Date', 'Type', 'Reason', 'Receipt', 'Delta (INR)', 'Running Balance (INR)', 'Reversed'];
  const rows = stmt.lines.map((l) => [
    l.entry.effectiveDate,
    l.entry.type,
    l.entry.reason,
    l.entry.receiptNumber ?? '',
    (l.deltaPaise / 100).toFixed(2),
    (l.runningBalancePaise / 100).toFixed(2),
    l.isReversed ? 'Yes' : 'No',
  ]);
  return buildCsvDocument(headers, rows);
}
