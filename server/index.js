/**
 * Self-hostable zero-knowledge encrypted sync server for Padippagam Kanakku.
 * Zero external dependencies — uses only Node.js built-ins.
 * Stores ONLY opaque AES-256-GCM encrypted envelopes; never sees plaintext student data.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = path.resolve(process.env.DATA_DIR || './sync-data');
const AUTH_TOKEN = process.env.SYNC_AUTH_TOKEN || '';
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 60;

const ROOM_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const rateBuckets = new Map();

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  const origin = process.env.CORS_ORIGIN || '';
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
  }
}

function checkRateLimit(ip) {
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + RATE_LIMIT_WINDOW_MS;
  }
  bucket.count += 1;
  rateBuckets.set(ip, bucket);
  return bucket.count <= RATE_LIMIT_MAX;
}

function safeTokenMatch(provided, expected) {
  if (!expected) return true;
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(`Bearer ${expected}`);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isValidEnvelope(env) {
  return (
    env &&
    typeof env === 'object' &&
    env.v === 1 &&
    env.alg === 'AES-GCM-256' &&
    typeof env.iv === 'string' &&
    typeof env.ciphertext === 'string' &&
    typeof env.salt === 'string'
  );
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

export function createSyncServer(dataDir = DATA_DIR) {
  ensureDir(dataDir);

  return http.createServer(async (req, res) => {
    setSecurityHeaders(res);

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const ip = req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(ip)) {
      sendJson(res, 429, { error: 'Rate limit exceeded' });
      return;
    }

    const url = new URL(req.url || '/', `http://localhost:${PORT}`);
    if (url.pathname === '/health') {
      sendJson(res, 200, { ok: true, mode: 'zero-knowledge-encrypted-sync' });
      return;
    }

    const match = url.pathname.match(/^\/api\/sync\/([^/]+)$/);
    if (!match) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const roomId = decodeURIComponent(match[1]);
    if (!ROOM_ID_RE.test(roomId)) {
      sendJson(res, 400, { error: 'Invalid room ID' });
      return;
    }

    if (!safeTokenMatch(req.headers.authorization, AUTH_TOKEN)) {
      sendJson(res, 401, { error: 'Unauthorized' });
      return;
    }

    const filePath = path.join(dataDir, `${roomId}.enc.json`);
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(path.resolve(dataDir) + path.sep)) {
      sendJson(res, 400, { error: 'Invalid room path' });
      return;
    }

    if (req.method === 'GET') {
      if (!fs.existsSync(resolved)) {
        sendJson(res, 404, { envelope: null });
        return;
      }
      const saved = JSON.parse(fs.readFileSync(resolved, 'utf8'));
      sendJson(res, 200, saved);
      return;
    }

    if (req.method === 'PUT') {
      try {
        const body = await readJsonBody(req);
        if (!isValidEnvelope(body.envelope)) {
          sendJson(res, 400, { error: 'Invalid AES-GCM-256 encrypted envelope' });
          return;
        }
        const record = {
          envelope: body.envelope,
          updatedAt: new Date().toISOString(),
        };
        const tmpPath = `${resolved}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(record), { mode: 0o600 });
        fs.renameSync(tmpPath, resolved);
        sendJson(res, 200, { ok: true, updatedAt: record.updatedAt });
      } catch (err) {
        if (err && err.message === 'PAYLOAD_TOO_LARGE') {
          sendJson(res, 413, { error: 'Payload too large' });
        } else {
          sendJson(res, 400, { error: 'Malformed JSON body' });
        }
      }
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createSyncServer();
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Padippagam Kanakku encrypted sync server listening on :${PORT}`);
  });
}
