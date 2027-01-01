/**
 * Single source of truth for application identity and configurable defaults.
 * Rename the application here to rebrand every header, title, export, and receipt.
 */
export const APP_CONFIG = {
  appName: 'Padippagam Kanakku',
  appNameTa: 'படிப்பகம் கணக்கு',
  shortName: 'Kanakku',
  version: '1.0.0',
  storageDbName: 'padippagam-kanakku-db',
  storageVersion: 1,
  defaultLocale: 'en' as 'en' | 'ta',
  defaultCurrency: 'INR',
  defaultRetentionMonthsAfterExit: 12,
  defaultMessageQuietHours: {
    startHour: 21, // 9:00 PM
    endHour: 7,    // 7:00 AM
  },
  defaultMessageCapPerParentPerDay: 2,
  defaultParentLinkExpiryDays: 30,
  minParentTokenBytes: 24, // 192 bits of entropy
} as const;

export const APP_NAME = APP_CONFIG.appName;
export const APP_NAME_TA = APP_CONFIG.appNameTa;
