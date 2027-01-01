import type {
  Locale,
  MessageSendLog,
  MessageTemplate,
  MessageTemplateKey,
} from '../../types/domain';
import { sanitizePhone } from '../../utils/sanitize';
import { todayISO } from '../../utils/format';

/**
 * Reusable polite reminder & click-to-chat library.
 * Enforces quiet hours, daily per-parent message caps, and never uses bulk messaging providers.
 */

export function defaultMessageTemplates(): MessageTemplate[] {
  const now = new Date().toISOString();
  return [
    {
      key: 'absence',
      labelEn: 'Absence Note',
      labelTa: 'வரவில்லை தகவல்',
      bodyEn:
        'Vanakkam. Just letting you know that {student} was marked absent for {batch} on {date}. Please reply if you need the catch-up notes. — {centre}',
      bodyTa:
        'வணக்கம். {date} அன்று {batch} வகுப்பிற்கு {student} வரவில்லை என்பதைத் தெரிவிக்கிறோம். பாடக் குறிப்புகள் தேவைப்பட்டால் பதிலளிக்கவும். — {centre}',
      updatedAt: now,
    },
    {
      key: 'fee_reminder',
      labelEn: 'Polite Fee Reminder',
      labelTa: 'கட்டண நினைவூட்டல்',
      bodyEn:
        'Vanakkam. A gentle reminder that fees of {amount} for {student} ({batch}) are pending. Please pay at your convenience via cash or UPI. Ignore if already paid. — {centre}',
      bodyTa:
        'வணக்கம். {student} ({batch}) அவர்களுக்கு {amount} கட்டணம் நிலுவையில் உள்ளது என்பதை அன்புடன் நினைவூட்டுகிறோம். ஏற்கனவே செலுத்தியிருந்தால் புறக்கணிக்கவும். — {centre}',
      updatedAt: now,
    },
    {
      key: 'class_cancelled',
      labelEn: 'Class Cancelled',
      labelTa: 'வகுப்பு ரத்து',
      bodyEn:
        'Vanakkam. {batch} class on {date} is cancelled due to {reason}. We will share the make-up schedule shortly. — {centre}',
      bodyTa:
        'வணக்கம். {date} அன்று {batch} வகுப்பு {reason} காரணமாக ரத்து செய்யப்படுகிறது. மாற்று வகுப்பு நேரம் விரைவில் அறிவிக்கப்படும். — {centre}',
      updatedAt: now,
    },
    {
      key: 'class_rescheduled',
      labelEn: 'Class Rescheduled',
      labelTa: 'நேர மாற்றம்',
      bodyEn:
        'Vanakkam. {batch} class on {date} has been moved to {reason}. Thank you for understanding. — {centre}',
      bodyTa:
        'வணக்கம். {date} அன்று {batch} வகுப்பு {reason} நேரத்திற்கு மாற்றப்பட்டுள்ளது. ஒத்துழைப்பிற்கு நன்றி. — {centre}',
      updatedAt: now,
    },
    {
      key: 'test_announcement',
      labelEn: 'Test Announcement',
      labelTa: 'தேர்வு அறிவிப்பு',
      bodyEn:
        'Vanakkam. {batch} will have a short test on {date} covering {reason}. Please encourage {student} to revise calmly. — {centre}',
      bodyTa:
        'வணக்கம். {batch} குழுவிற்கு {date} அன்று {reason} தலைப்பில் தேர்வு நடைபெறும். {student} நிதானமாகத் திருப்புதல் செய்ய உதவவும். — {centre}',
      updatedAt: now,
    },
    {
      key: 'progress_ready',
      labelEn: 'Progress Report Ready',
      labelTa: 'முன்னேற்ற அறிக்கை தயார்',
      bodyEn:
        'Vanakkam. The progress note for {student} is ready. You can view only your child’s update here: {link} — {centre}',
      bodyTa:
        'வணக்கம். {student} அவர்களின் முன்னேற்ற அறிக்கை தயாராக உள்ளது. உங்கள் குழந்தையின் விவரத்தை மட்டும் இங்கே காணலாம்: {link} — {centre}',
      updatedAt: now,
    },
    {
      key: 'holiday_notice',
      labelEn: 'Holiday Notice',
      labelTa: 'விடுமுறை அறிவிப்பு',
      bodyEn:
        'Vanakkam. Please note that {centre} will be closed on {date} ({reason}). Regular classes resume next scheduled day.',
      bodyTa:
        'வணக்கம். {date} அன்று {reason} காரணமாக {centre} விடுமுறை. அடுத்த அட்டவணை நாளில் வகுப்புகள் நடைபெறும்.',
      updatedAt: now,
    },
  ];
}

export function renderTemplate(
  template: MessageTemplate,
  locale: Locale,
  vars: Record<string, string>,
): string {
  const raw = locale === 'ta' ? template.bodyTa : template.bodyEn;
  return raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, key) => vars[key] ?? '');
}

export function isWithinQuietHours(hour: number, startHour: number, endHour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return h >= startHour && h < endHour;
  }
  // Wraps midnight, e.g. 21 -> 7
  return h >= startHour || h < endHour;
}

export interface SendPolicyCheck {
  allowed: boolean;
  reason?: string;
  sentTodayCount: number;
  isQuietHours: boolean;
}

export function checkReminderPolicy(params: {
  log: MessageSendLog[];
  guardianId: string;
  quietHoursStart: number;
  quietHoursEnd: number;
  maxPerDay: number;
  currentHour?: number;
  dateISO?: string;
}): SendPolicyCheck {
  const dateISO = params.dateISO ?? todayISO();
  const currentHour = params.currentHour ?? new Date().getHours();
  const sentTodayCount = params.log.filter(
    (item) => item.guardianId === params.guardianId && item.date === dateISO,
  ).length;
  const isQuiet = isWithinQuietHours(currentHour, params.quietHoursStart, params.quietHoursEnd);

  if (isQuiet) {
    return {
      allowed: false,
      reason: `Quiet hours active (${params.quietHoursStart}:00–${params.quietHoursEnd}:00). Send in the morning unless urgent.`,
      sentTodayCount,
      isQuietHours: true,
    };
  }
  if (sentTodayCount >= params.maxPerDay) {
    return {
      allowed: false,
      reason: `Daily cap reached (${sentTodayCount}/${params.maxPerDay} messages to this parent today).`,
      sentTodayCount,
      isQuietHours: false,
    };
  }
  return {
    allowed: true,
    sentTodayCount,
    isQuietHours: false,
  };
}

export function buildWhatsAppLink(phone: string, text: string): string {
  const clean = sanitizePhone(phone);
  const full = clean.length === 10 ? `91${clean}` : clean;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export function buildSmsLink(phone: string, text: string): string {
  const clean = sanitizePhone(phone);
  return `sms:${clean}?body=${encodeURIComponent(text)}`;
}

export function createSendLogEntry(params: {
  studentId: string;
  guardianId: string;
  templateKey: MessageTemplateKey;
  channel: 'whatsapp' | 'sms';
  sentBy: string;
}): MessageSendLog {
  const now = new Date();
  return {
    id: `msg_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`,
    studentId: params.studentId,
    guardianId: params.guardianId,
    templateKey: params.templateKey,
    channel: params.channel,
    date: todayISO(),
    sentAt: now.toISOString(),
    sentBy: params.sentBy,
  };
}
