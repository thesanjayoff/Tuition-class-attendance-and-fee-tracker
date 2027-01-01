import { APP_CONFIG } from '../../config/app';
import type { AppState } from '../../types/domain';
import {
  decryptJsonWithKey,
  encryptJsonWithKey,
  exportKeyRawBase64,
  generateDeviceKey,
  importKeyRawBase64,
  type EncryptedEnvelope,
} from '../crypto';

const STORE_NAME = 'encrypted_state';
const STATE_KEY = 'app_state_v1';
const KEYSTORE_KEY = 'device_master_key_v1';

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(APP_CONFIG.storageDbName, APP_CONFIG.storageVersion);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbClear(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).clear();
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

/**
 * Retrieve or create the per-device AES-256-GCM key.
 * On native wrappers (Capacitor/Android), swap this for Android Keystore / iOS Keychain.
 * Note: IndexedDB keeps non-extractable CryptoKey handles on supporting browsers.
 */
async function getOrCreateDeviceKey(): Promise<CryptoKey> {
  if (!hasIndexedDb()) {
    return generateDeviceKey();
  }
  const existing = await idbGet<CryptoKey | string>(KEYSTORE_KEY);
  if (existing) {
    if (typeof existing === 'string') return importKeyRawBase64(existing);
    return existing;
  }
  const key = await generateDeviceKey();
  try {
    await idbPut(KEYSTORE_KEY, key);
  } catch {
    const raw = await exportKeyRawBase64(key);
    await idbPut(KEYSTORE_KEY, raw);
  }
  return key;
}

export async function saveEncryptedState(state: AppState): Promise<void> {
  if (!hasIndexedDb()) return;
  const key = await getOrCreateDeviceKey();
  const envelope = await encryptJsonWithKey(state, key);
  await idbPut(STATE_KEY, envelope);
}

export async function loadEncryptedState(): Promise<AppState | null> {
  if (!hasIndexedDb()) return null;
  const envelope = await idbGet<EncryptedEnvelope>(STATE_KEY);
  if (!envelope) return null;
  const key = await getOrCreateDeviceKey();
  return decryptJsonWithKey<AppState>(envelope, key);
}

export async function wipeEncryptedStorage(): Promise<void> {
  if (!hasIndexedDb()) return;
  await idbClear();
}
