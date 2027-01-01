/**
 * Tamil Unicode + Tanglish transliteration search helper and pluggable voice entry adapters.
 * Voice entry ALWAYS produces a draft transcript that requires tutor confirmation.
 */

const TAMIL_CHAR_MAP: Record<string, string> = {
  'அ': 'a', 'ஆ': 'aa', 'இ': 'i', 'ஈ': 'ii', 'உ': 'u', 'ஊ': 'uu',
  'எ': 'e', 'ஏ': 'ee', 'ஐ': 'ai', 'ஒ': 'o', 'ஓ': 'oo', 'ஔ': 'au',
  'க': 'k', 'ங': 'ng', 'ச': 's', 'ஞ': 'nj', 'ட': 't', 'ண': 'n',
  'த': 'th', 'ந': 'n', 'ப': 'p', 'ம': 'm', 'ய': 'y', 'ர': 'r',
  'ல': 'l', 'வ': 'v', 'ழ': 'zh', 'ள': 'l', 'ற': 'r', 'ன': 'n',
  'ஜ': 'j', 'ஷ': 'sh', 'ஸ': 's', 'ஹ': 'h', 'க்ஷ': 'ksh',
  'ா': 'aa', 'ி': 'i', 'ீ': 'ii', 'ு': 'u', 'ூ': 'uu',
  'ெ': 'e', 'ே': 'ee', 'ை': 'ai', 'ொ': 'o', 'ோ': 'oo', 'ௌ': 'au',
  '்': '',
};

const VIRAMA = '்';

/**
 * Convert Tamil Unicode text into rough phonetic Latin string for cross-script matching.
 */
export function tamilToLatin(input: string): string {
  const chars = Array.from(input);
  let out = '';
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = chars[i + 1];
    const mapped = TAMIL_CHAR_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      const isConsonant =
        ch >= 'க' && ch <= 'ஹ' && !['ா', 'ி', 'ீ', 'ு', 'ூ', 'ெ', 'ே', 'ை', 'ொ', 'ோ', 'ௌ', VIRAMA].includes(ch);
      const nextIsVowelSign =
        next !== undefined &&
        ['ா', 'ி', 'ீ', 'ு', 'ூ', 'ெ', 'ே', 'ை', 'ொ', 'ோ', 'ௌ', VIRAMA].includes(next);
      if (isConsonant && !nextIsVowelSign) {
        out += 'a';
      }
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Collapse common Tamil/Tanglish spelling variants into a canonical phonetic key.
 * E.g. "Karthik" / "Karthick" / "கார்த்திக்" all normalize close together;
 * "Tamil" / "Thamizh" / "தமிழ்" match reliably.
 */
export function phoneticKey(input: string): string {
  const latin = /[\u0B80-\u0BFF]/.test(input) ? tamilToLatin(input) : input;
  return latin
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/zh/g, 'l')
    .replace(/th/g, 't')
    .replace(/dh/g, 't')
    .replace(/sh/g, 's')
    .replace(/ch/g, 's')
    .replace(/ph/g, 'p')
    .replace(/bh/g, 'p')
    .replace(/ck/g, 'k')
    .replace(/g/g, 'k')
    .replace(/d/g, 't')
    .replace(/b/g, 'p')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/ii/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/uu/g, 'u')
    .replace(/([a-z0-9])\1+/g, '$1');
}

/**
 * Match a search query against English name, Tamil name, or Tanglish phonetic form.
 */
export function matchesTamilName(query: string, nameEn: string, nameTa: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const qLower = q.toLowerCase();
  if (nameEn.toLowerCase().includes(qLower) || nameTa.toLowerCase().includes(qLower)) {
    return true;
  }
  const qKey = phoneticKey(q);
  if (!qKey) return false;
  return phoneticKey(nameEn).includes(qKey) || phoneticKey(nameTa).includes(qKey);
}

export type VoiceProviderId = 'offline' | 'bhashini' | 'sarvam';

export interface VoiceDraftResult {
  provider: VoiceProviderId;
  transcript: string;
  confidence?: number;
  parsedNumber?: number;
  requiresConfirmation: true;
  note?: string;
}

export interface VoiceAdapter {
  id: VoiceProviderId;
  label: string;
  isConfigured: () => boolean;
  transcribe: (opts: { lang: 'ta-IN' | 'en-IN'; audioBlob?: Blob }) => Promise<VoiceDraftResult>;
}

const TAMIL_NUMBER_WORDS: Record<string, number> = {
  'பூஜ்யம்': 0, 'சைபர்': 0, 'ஒன்று': 1, 'ஒன்னு': 1, 'இரண்டு': 2, 'ரெண்டு': 2,
  'மூன்று': 3, 'மூணு': 3, 'நான்கு': 4, 'நாலு': 4, 'ஐந்து': 5, 'அஞ்சு': 5,
  'ஆறு': 6, 'ஏழு': 7, 'எட்டு': 8, 'ஒன்பது': 9, 'பத்து': 10, 'நூறு': 100,
  'zero': 0, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
  'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10, 'hundred': 100,
};

export function extractDraftNumber(transcript: string): number | undefined {
  const digits = transcript.match(/\d+(\.\d+)?/);
  if (digits) return Number(digits[0]);
  const lower = transcript.toLowerCase();
  for (const [word, val] of Object.entries(TAMIL_NUMBER_WORDS)) {
    if (lower.includes(word)) return val;
  }
  return undefined;
}

/**
 * Create voice adapter for offline Web Speech API, Bhashini, or Sarvam AI.
 * Remote providers never fire unless explicitly selected and configured with a user endpoint.
 */
import { sanitizeUrl } from '../../utils/sanitize';

export function createVoiceAdapter(
  provider: VoiceProviderId,
  config?: { bhashiniEndpoint?: string; sarvamEndpoint?: string; apiKey?: string },
): VoiceAdapter {
  if (provider === 'bhashini') {
    const endpoint = config?.bhashiniEndpoint ? sanitizeUrl(config.bhashiniEndpoint) : '';
    return {
      id: 'bhashini',
      label: 'Bhashini (Govt. India ASR)',
      isConfigured: () => Boolean(endpoint),
      async transcribe({ lang, audioBlob }) {
        if (!endpoint) {
          throw new Error('Bhashini endpoint not configured. Add your self-hosted proxy URL in Settings.');
        }
        if (!audioBlob) {
          throw new Error('No audio recorded for Bhashini transcription.');
        }
        const form = new FormData();
        form.append('audio', audioBlob, 'note.webm');
        form.append('sourceLanguage', lang.startsWith('ta') ? 'ta' : 'en');
        const res = await fetch(endpoint, { method: 'POST', body: form });
        if (!res.ok) throw new Error(`Bhashini proxy returned HTTP ${res.status}`);
        const data = (await res.json()) as { transcript?: string; confidence?: number };
        const transcript = (data.transcript ?? '').trim();
        return {
          provider: 'bhashini',
          transcript,
          confidence: data.confidence,
          parsedNumber: extractDraftNumber(transcript),
          requiresConfirmation: true,
        };
      },
    };
  }

  if (provider === 'sarvam') {
    const endpoint = config?.sarvamEndpoint ? sanitizeUrl(config.sarvamEndpoint) : '';
    return {
      id: 'sarvam',
      label: 'Sarvam AI (Indic ASR)',
      isConfigured: () => Boolean(endpoint),
      async transcribe({ lang, audioBlob }) {
        if (!endpoint) {
          throw new Error('Sarvam AI endpoint not configured. Add your proxy URL in Settings.');
        }
        if (!audioBlob) {
          throw new Error('No audio recorded for Sarvam transcription.');
        }
        const form = new FormData();
        form.append('file', audioBlob, 'note.webm');
        form.append('language_code', lang);
        const res = await fetch(endpoint, { method: 'POST', body: form });
        if (!res.ok) throw new Error(`Sarvam proxy returned HTTP ${res.status}`);
        const data = (await res.json()) as { transcript?: string };
        const transcript = (data.transcript ?? '').trim();
        return {
          provider: 'sarvam',
          transcript,
          parsedNumber: extractDraftNumber(transcript),
          requiresConfirmation: true,
        };
      },
    };
  }

  // Offline Web Speech fallback (zero external keys)
  return {
    id: 'offline',
    label: 'Offline / Device Speech',
    isConfigured: () => true,
    async transcribe({ lang }) {
      const SpeechRec =
        (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
      if (!SpeechRec) {
        return {
          provider: 'offline',
          transcript: '',
          requiresConfirmation: true,
          note: 'Device speech recognition unavailable in this browser — type or use the keypad.',
        };
      }
      return new Promise<VoiceDraftResult>((resolve, reject) => {
        const rec = new (SpeechRec as new () => {
          lang: string;
          interimResults: boolean;
          maxAlternatives: number;
          onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }>> }) => void;
          onerror: (ev: { error: string }) => void;
          start: () => void;
        })();
        rec.lang = lang;
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (ev) => {
          const item = ev.results[0]?.[0];
          const transcript = item?.transcript?.trim() ?? '';
          resolve({
            provider: 'offline',
            transcript,
            confidence: item?.confidence,
            parsedNumber: extractDraftNumber(transcript),
            requiresConfirmation: true,
          });
        };
        rec.onerror = (ev) => reject(new Error(`Speech error: ${ev.error}`));
        rec.start();
      });
    },
  };
}
