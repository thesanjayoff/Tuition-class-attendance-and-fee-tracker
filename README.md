# Padippagam Kanakku (படிப்பகம் கணக்கு)

Offline-first, privacy-first attendance and fee tracker for small tuition centres and home tutors in Tamil and English.

> **Config constant:** Rename the entire app in one place: [`src/config/app.ts`](src/config/app.ts) (`APP_CONFIG.appName`, `APP_CONFIG.appNameTa`).
>
> **No ads · No tracking · No data sales · No payments handled by the app · No student rankings or leaderboards.**

---

## Why an Installable PWA (and honest notification note)

- **Installable offline-first PWA** (React 19 + TypeScript + Vite 6 + Tailwind CSS v4 + Workbox Service Worker + Web Crypto AES-256-GCM encrypted IndexedDB).
- Works on low-end Android phones with zero app-store friction and bundles **Noto Sans Tamil** locally so Tamil Unicode renders accurately offline and in print-to-PDF receipts (browser HarfBuzz shaping avoids broken Tamil ligatures).
- **Local notification reliability caveat:** Android Chrome supports PWA notifications when installed, while iOS Safari and aggressive OEM battery savers (MIUI/ColorOS/OneUI) throttle background wake-ups. To stay 100% reliable without a third-party push server, the app pairs:
  1. In-app **Today** pending-task banners,
  2. One-tap **WhatsApp / SMS click-to-chat** from the tutor's own phone, and
  3. **iCalendar (`.ics`) export** with 15-minute `VALARM` reminders for the phone's native calendar.
  A future Capacitor Android wrapper can reuse this exact TypeScript codebase for `AlarmManager`-grade alarms if needed.

---

## Quick Start

```bash
# Install dependencies
pnpm install

# Start local dev server (demo data loads automatically on first run)
pnpm dev

# Run typecheck, unit/property-based/security tests, and reconciliation harness
pnpm typecheck
pnpm test
pnpm eval:pilot

# Build production offline PWA
pnpm build
```

### Self-Hosted Single-Container Encrypted Sync Server

Stores **only** opaque AES-256-GCM encrypted envelopes (zero plaintext student data, zero external npm dependencies, rate-limited, strict security headers).

```bash
# Option A: Docker Compose
SYNC_AUTH_TOKEN=your-random-secret docker compose up -d --build

# Option B: Direct Node.js
SYNC_AUTH_TOKEN=your-random-secret PORT=8787 DATA_DIR=./sync-data node server/index.js
```

Configure the server URL, room ID, and E2EE passphrase inside **More → Sync & Roles**.

---

## Reusable Shared Modules (`src/modules/`)

Designed as standalone modules so they can be reused across your `khata`, tailor tracker, library manager, and reminder projects:

| Module | Purpose |
| --- | --- |
| `src/modules/ledger/` | Append-only integer-paise ledger, reversing entries, running statements, dues ageing, versioned fee plans, charge preview (monthly/term/course/per-class), sibling & scholarship rules, UPI deep-link URI builder |
| `src/modules/reminders/` | Quiet hours, daily per-parent message cap, editable bilingual TA/EN templates, WhatsApp (`wa.me`) & SMS (`sms:`) click-to-chat builders, send log (no bulk providers) |
| `src/modules/tamil/` | Tamil Unicode + Tanglish phonetic transliteration search (`karthik`/`கார்த்திக்`, `thamizh`/`தமிழ்`) and voice adapters (`offline` Web Speech fallback, `bhashini`, `sarvam`) always requiring confirmation |
| `src/modules/crypto/` | Web Crypto AES-256-GCM encryption/decryption, PBKDF2-SHA256 key derivation & PIN hashing |
| `src/modules/storage/` | Encrypted IndexedDB persistence (all state encrypted at rest on device) |
| `src/modules/schedule/` | Recurring batch expansion, holidays/cancellations/make-ups/exams, tutor & venue conflict detection, RFC 5545 `.ics` feed (zero student PII) |
| `src/modules/security/` | RBAC (`owner`, `co_tutor` own batches only, `accountant` read-only), single-child parent-link isolation (192-bit token, expiry, revocation), retention anonymisation jobs, audit log |
| `src/modules/sync/` | Conflict-safe merge (append-only union by ID, timestamp LWW for mutable entities) + E2EE sync client |
| `src/modules/ocr-ai/` | Optional (off by default) paper register OCR draft parser and local polite message/comment drafts with prompt-injection sanitization |
| `src/modules/csv/` | Validated student CSV import with preview screen (consent confirmed manually) |
| `src/modules/exports/` | UTF-8 BOM CSV/Excel exports (formula-injection safe) and bilingual print/PDF receipt helpers |

---

## Core Data Model & Demo Data

On first run, the app loads strictly **fictional** demo data (`src/data/demo.ts`):
- **Centre:** Kurinji Tuition (Demo) / குறிஞ்சி பயிற்சி மையம் (மாதிரி)
- **3 batches:** Class 10 Maths (Evening, monthly ₹1,200 example, versioned from ₹1,000), Class 12 Physics (Morning, monthly ₹1,800 example), Class 8 Science (Weekend, per-class ₹200 example)
- **45 fictional students:** bilingual Tamil & English names, age bands instead of DOB, fictional `91900000XXXX` parent contacts, consent flags, sibling pair, 25% scholarship, 1 trial student, 1 student who left with exit settlement
- **2 months of attendance**, class diary entries, catch-up notes, 2 tests with topic tags (no rankings), homework, missed-class credit decision, visible duplicate-charge reversal, active parent link, and public holiday notice.

---

## Children's Data Minimisation & Legal Sources (NOT Legal Advice)

The tutor acts as the **Data Fiduciary** for the centre's records. The app collects only minimal fields (name, class, optional school, guardian contact, batch), stores **no photos of children by default**, uses **age bands** instead of DOB, has **no scoring/leaderboards/profiling**, and includes plain-language bilingual privacy notices (**More → Privacy & DPDP**) and retention anonymisation tools (**More → Retention & Deletion**).

### Verified Sources (checked Jan 2027)

1. **India Digital Personal Data Protection (DPDP) Act, 2023 & DPDP Rules, 2025**
   - Ministry of Electronics and Information Technology (MeitY) notified the DPDP Rules, 2025 via **G.S.R. 846(E)** on **November 13, 2025** (Press Information Bureau / Official Gazette).
   - Phased rollout: **Section 9** (processing of children's personal data under 18) and associated **Rules 10, 11, and 12** take effect on **May 13, 2027** (18 months from notification). Key duties include verifiable parental consent, prohibition on tracking, behavioural monitoring, and targeted ads directed at children.
   - *Action required:* Have your privacy notice and parent consent sheet reviewed by a qualified legal professional before real use with children's data.

2. **India GST for Tuition & Coaching Services (CBIC)**
   - Classified under **SAC 999293** (*Commercial Training and Coaching Services*). Under **Entry 66 of Notification No. 12/2017-Central Tax (Rate)**, educational service exemptions apply to recognized "educational institutions" granting qualifications recognized by law; supplementary private coaching/tuition is treated separately.
   - **No tax thresholds are hardcoded in this app.** Registration thresholds and rules vary by state and change over time — this app provides reminders and local document storage only (**More → GST & Tax Reminders**). Confirm current rules with a qualified Chartered Accountant (CA).

---

## Security Controls

- **At rest:** Full state encrypted with AES-256-GCM before writing to IndexedDB; optional PBKDF2-SHA256 PIN lock screen; encrypted backup export/restore.
- **Transport/Sync:** Self-hosted sync server accepts only AES-256-GCM envelopes with timing-safe bearer auth, path traversal guards, room ID validation, rate limiting, and `noindex` headers.
- **Parent links:** 192-bit base64url token, expiry timestamp, one-tap revocation, strict single-student projection (verified by unit tests with zero leakage of other students or phone numbers).
- **XSS / Injection:** Strict CSP in `index.html`, no third-party scripts, CSV formula neutralization (`=`, `+`, `-`, `@` prefixed), prompt-injection stripping on untrusted OCR/text, client-side canvas metadata stripping for uploaded photos.

---

## Evaluation Results & Honest Status

| Evaluation Area | Status | Notes |
| --- | --- | --- |
| **Ledger correctness (property-based)** | ✅ Automated & passing | `fast-check` verifies balance = sum of statement deltas, reversals restore prior balance, integer-paise guard, ageing, and per-class/sibling/scholarship charges (`pnpm test`). |
| **3-month notebook reconciliation** | ✅ Synthetic fixture passing | `pnpm eval:pilot` reconciles 3/3 anonymised synthetic accounts exact to 0 paise. *Real anonymised tutor notebook test pending field pilot.* |
| **RBAC & parent-link authorization** | ✅ Automated & passing | 100% pass rate on owner/co-tutor/accountant isolation, expired/revoked/invalid tokens, and zero cross-child leakage. |
| **Encryption, retention & sync merge** | ✅ Automated & passing | AES-256-GCM round-trip, PBKDF2 PIN check, post-exit anonymisation, and conflict-safe append-only ledger union verified. |
| **Attendance speed & accuracy (10/25/40)** | ⏳ Field pilot required | Not fabricated. Run timing trials on low-end Android phones offline vs paper register. |
| **Admin time (4 tutors × 2 months)** | ⏳ Field pilot required | Not fabricated. Track weekly admin time, parent queries, and unused features honestly. |
| **Parent experience (15 parents, TA/EN)** | ⏳ Field pilot required | Not fabricated. Gather feedback on link clarity, privacy comfort, and message tone. |
| **Tamil voice ASR & register OCR** | ⏳ Field pilot required | Adapters ready (`offline`, `bhashini`, `sarvam`) with mandatory confirm screen; measure WER on real Tamil speakers. |

---

## Known Limitations

- **WebAuthn biometrics:** UI hook is reserved in settings types; native Android Keystore/biometrics require a Capacitor wrapper.
- **On-device OCR engine:** The photo metadata stripper and OCR line parser are built and tested; plugging in a bundled Tesseract Tamil model (`eng+tam`) is kept optional to keep the offline PWA bundle small for low-end phones.
- **Sync server conflict UI:** Append-only collections merge automatically without loss; mutable entity edits use last-writer-wins by ISO timestamp.
- **No multi-device key escrow:** Losing your E2EE sync or backup passphrase prevents decrypting stored envelopes (by design).
- **Legal review:** Notices and parent sheets are starting templates, not legal advice.

---

## Licence

Original code and content written for Padippagam Kanakku. No copyrighted study materials or third-party trackers are included.
