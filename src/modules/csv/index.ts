import type { AgeBand, Batch, Student } from '../../types/domain';
import { createId } from '../../utils/id';
import { sanitizePhone, sanitizePlainText } from '../../utils/sanitize';
import { todayISO } from '../../utils/format';

export interface CsvImportRow {
  rowNumber: number;
  raw: string[];
  nameEn: string;
  nameTa: string;
  classLevel: string;
  board: string;
  school: string;
  ageBand?: AgeBand;
  guardianName: string;
  guardianPhone: string;
  batchName: string;
  errors: string[];
  matchedBatchId?: string;
}

const VALID_AGE_BANDS: AgeBand[] = ['6-8', '9-11', '12-14', '15-17', '18+'];

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parse and validate a CSV string into a reviewable student import draft.
 * Expected header: NameEN,NameTA,Class,Board,School,AgeBand,GuardianName,GuardianPhone,Batch
 */
export function parseStudentsCsv(csvText: string, batches: Batch[]): CsvImportRow[] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const first = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const headerTokens = new Set(['name', 'nameen', 'nameta', 'class', 'board', 'school', 'ageband', 'guardianname', 'guardianphone', 'phone', 'batch']);
  const hasHeader = first.some((h) => headerTokens.has(h.replace(/\s+/g, ''))) && !/\d{10}/.test(lines[0]);
  const dataLines = hasHeader ? lines.slice(1) : lines;

  return dataLines.map((line, idx) => {
    const raw = parseCsvLine(line);
    const nameEn = sanitizePlainText(raw[0] ?? '', 80);
    const nameTa = sanitizePlainText(raw[1] ?? '', 80);
    const classLevel = sanitizePlainText(raw[2] ?? '', 30) || 'Class 10';
    const board = sanitizePlainText(raw[3] ?? '', 40) || 'TN State Board';
    const school = sanitizePlainText(raw[4] ?? '', 80);
    const ageBandRaw = sanitizePlainText(raw[5] ?? '', 10) as AgeBand;
    const ageBand = VALID_AGE_BANDS.includes(ageBandRaw) ? ageBandRaw : undefined;
    const guardianName = sanitizePlainText(raw[6] ?? '', 80) || 'Parent';
    const guardianPhone = sanitizePhone(raw[7] ?? '');
    const batchName = sanitizePlainText(raw[8] ?? '', 80);

    const errors: string[] = [];
    if (!nameEn && !nameTa) errors.push('Student name (English or Tamil) is required');
    if (guardianPhone.length < 10) errors.push('Parent phone must have at least 10 digits');

    const matchedBatch = batches.find(
      (b) =>
        b.name.toLowerCase() === batchName.toLowerCase() ||
        b.nameTa === batchName ||
        b.id === batchName,
    );
    if (batchName && !matchedBatch) {
      errors.push(`Batch "${batchName}" not found (will import unassigned)`);
    }

    return {
      rowNumber: idx + (hasHeader ? 2 : 1),
      raw,
      nameEn: nameEn || nameTa,
      nameTa: nameTa || nameEn,
      classLevel,
      board,
      school,
      ageBand,
      guardianName,
      guardianPhone,
      batchName,
      matchedBatchId: matchedBatch?.id,
      errors,
    };
  });
}

export function commitCsvImportRows(rows: CsvImportRow[]): Student[] {
  const now = new Date().toISOString();
  const today = todayISO();
  return rows
    .filter((r) => !r.errors.some((e) => e.includes('required') || e.includes('10 digits')))
    .map((r) => ({
      id: createId('stu'),
      nameEn: r.nameEn,
      nameTa: r.nameTa,
      classLevel: r.classLevel,
      board: r.board,
      school: r.school || undefined,
      ageBand: r.ageBand,
      guardians: [
        {
          id: createId('grd'),
          name: r.guardianName,
          relation: 'guardian',
          phone: r.guardianPhone.length === 10 ? `91${r.guardianPhone}` : r.guardianPhone,
          whatsappEnabled: true,
          consentGiven: false, // Tutor confirms consent manually after import
        },
      ],
      batchIds: r.matchedBatchId ? [r.matchedBatchId] : [],
      joinDate: today,
      status: 'active',
      updatedAt: now,
    }));
}
