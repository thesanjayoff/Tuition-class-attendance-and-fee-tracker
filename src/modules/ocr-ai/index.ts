import type { AttendanceStatus, Student } from '../../types/domain';
import { matchesTamilName } from '../tamil';
import { sanitizeUntrustedTextForPrompt } from '../../utils/sanitize';

/**
 * Optional OCR & AI drafting module.
 * - OFF by default.
 * - Never modifies attendance, marks, or the ledger without explicit tutor confirmation.
 * - Treats photos and extracted text as untrusted input (prompt-injection sanitization).
 * - Shows exact payload preview before any external call.
 */

export interface OcrRegisterDraftRow {
  rawLine: string;
  matchedStudentId?: string;
  matchedStudentName?: string;
  suggestedStatus: AttendanceStatus;
  confidence: 'high' | 'low';
}

/**
 * Parse raw OCR lines from a photographed paper attendance register into a draft for confirmation.
 * Supports lines like "Karthik P", "கார்த்திக் - A", "Divya Absent", "Arun L".
 */
export function parseRegisterOcrLines(rawText: string, students: Student[]): OcrRegisterDraftRow[] {
  const safeText = sanitizeUntrustedTextForPrompt(rawText, 5000);
  const lines = safeText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 2);

  return lines.map((line) => {
    const lower = line.toLowerCase();
    let suggestedStatus: AttendanceStatus = 'present';
    if (/\b(a|absent|ab)\b|வரவில்லை|வி/.test(lower)) suggestedStatus = 'absent';
    else if (/\b(l|late)\b|தாமதம்/.test(lower)) suggestedStatus = 'late';
    else if (/\b(e|excused|leave)\b|விடுப்பு/.test(lower)) suggestedStatus = 'excused';

    const namePart = line
      .replace(/[-:,\t]+/g, ' ')
      .replace(/\b(p|a|l|e|present|absent|late|excused|leave|ab)\b/gi, '')
      .replace(/(வரவில்லை|தாமதம்|விடுப்பு)/g, '')
      .trim();

    const match = namePart
      ? students.find((s) => !s.deletedAt && matchesTamilName(namePart, s.nameEn, s.nameTa))
      : undefined;

    return {
      rawLine: line,
      matchedStudentId: match?.id,
      matchedStudentName: match?.nameEn,
      suggestedStatus,
      confidence: match ? 'high' : 'low',
    };
  });
}

export interface AiDraftPreview {
  endpointLabel: string;
  sanitizedPayload: string;
  requiresConsentToSend: boolean;
}

export function buildPoliteDraftPreview(params: {
  purpose: 'message' | 'progress_comment';
  locale: 'en' | 'ta';
  contextNote: string;
  aiMode: 'local_only' | 'custom_endpoint';
}): AiDraftPreview {
  const sanitized = sanitizeUntrustedTextForPrompt(params.contextNote, 800);
  return {
    endpointLabel:
      params.aiMode === 'local_only'
        ? 'On-device template draft (zero data leaves your phone)'
        : 'Custom configured AI endpoint (explicit confirmation required)',
    sanitizedPayload: JSON.stringify(
      {
        purpose: params.purpose,
        locale: params.locale,
        note: sanitized,
        piiStripped: true,
      },
      null,
      2,
    ),
    requiresConsentToSend: params.aiMode !== 'local_only',
  };
}

export function generateLocalPoliteDraft(params: {
  purpose: 'message' | 'progress_comment';
  locale: 'en' | 'ta';
  contextNote: string;
}): string {
  const safe = sanitizeUntrustedTextForPrompt(params.contextNote, 300);
  if (params.purpose === 'progress_comment') {
    if (params.locale === 'ta') {
      return `மாணவர் தொடர்ந்து முயற்சி செய்து வருகிறார். ${safe ? `கவனிக்க வேண்டியவை: ${safe}. ` : ''}தினசரி சிறிய திருப்புதல் நல்ல முன்னேற்றம் தரும்.`;
    }
    return `Consistent effort shown in class. ${safe ? `Focus area: ${safe}. ` : ''}Short daily revision will help build confidence steadily.`;
  }
  if (params.locale === 'ta') {
    return `வணக்கம். ${safe || 'இன்றைய வகுப்பு குறித்த சிறிய தகவல்.'} ஏதேனும் சந்தேகம் இருந்தால் பதிலளிக்கவும்.`;
  }
  return `Vanakkam. ${safe || 'A quick update regarding today’s class.'} Please reply if you have any questions.`;
}
