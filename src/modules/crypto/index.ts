/**
 * Local encryption & key derivation module using Web Crypto API (AES-256-GCM + PBKDF2-SHA256).
 * Keys are kept in memory / device keystore abstraction and never sent to any third party.
 */

const ENC_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM-256';
  iv: string; // base64
  salt?: string; // base64 (for passphrase-derived envelopes)
  iterations?: number;
  ciphertext: string; // base64
}

export async function deriveAesKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations = ENC_ITERATIONS,
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function generateDeviceKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function exportKeyRawBase64(key: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey('raw', key);
  return bytesToBase64(new Uint8Array(raw));
}

export async function importKeyRawBase64(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', base64ToBytes(b64) as BufferSource, 'AES-GCM', true, ['encrypt', 'decrypt']);
}

export async function encryptJsonWithKey(data: unknown, key: CryptoKey): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, encoded);
  return {
    v: 1,
    alg: 'AES-GCM-256',
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ct)),
  };
}

export async function decryptJsonWithKey<T>(envelope: EncryptedEnvelope, key: CryptoKey): Promise<T> {
  const iv = base64ToBytes(envelope.iv);
  const ct = base64ToBytes(envelope.ciphertext);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct as BufferSource);
  return JSON.parse(new TextDecoder().decode(pt)) as T;
}

export async function encryptJsonWithPassphrase(data: unknown, passphrase: string): Promise<EncryptedEnvelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKeyFromPassphrase(passphrase, salt, ENC_ITERATIONS);
  const env = await encryptJsonWithKey(data, key);
  return {
    ...env,
    salt: bytesToBase64(salt),
    iterations: ENC_ITERATIONS,
  };
}

export async function decryptJsonWithPassphrase<T>(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<T> {
  if (!envelope.salt) throw new Error('Encrypted backup is missing salt.');
  const key = await deriveAesKeyFromPassphrase(
    passphrase,
    base64ToBytes(envelope.salt),
    envelope.iterations ?? ENC_ITERATIONS,
  );
  return decryptJsonWithKey<T>(envelope, key);
}

export async function hashPin(pin: string): Promise<{ hash: string; salt: string; iterations: number }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: ENC_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    256,
  );
  return {
    hash: bytesToBase64(new Uint8Array(bits)),
    salt: bytesToBase64(salt),
    iterations: ENC_ITERATIONS,
  };
}

export async function verifyPin(
  pin: string,
  expectedHash: string,
  saltB64: string,
  iterations = ENC_ITERATIONS,
): Promise<boolean> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: base64ToBytes(saltB64) as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    256,
  );
  const actual = bytesToBase64(new Uint8Array(bits));
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}
