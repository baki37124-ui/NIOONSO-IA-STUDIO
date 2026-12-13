import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

const IN_MEMORY_FALLBACK_KEY = crypto.randomBytes(32);

function getKeyMaterial(): Buffer {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return IN_MEMORY_FALLBACK_KEY;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', getKeyMaterial()).update(token).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function encryptString(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getKeyMaterial();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptString(ciphertext: string): string | null {
  try {
    const parts = ciphertext.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    const key = getKeyMaterial();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

// RFC 6238 TOTP 2FA (Base32 + HMAC-SHA1)
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(base32: string): Buffer {
  const cleaned = base32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function computeTotp(secret: string, counterOffset = 0): string {
  const key = decodeBase32(secret);
  const counter = Math.floor(Date.now() / 1000 / 30) + counterOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1000000;
  return code.toString().padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const cleaned = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotp(secret, offset);
    if (crypto.timingSafeEqual(Buffer.from(cleaned), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secret: string): string {
  const issuer = encodeURIComponent('NIONSO IA Studio');
  const label = encodeURIComponent(`NIONSO:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// Sliding window rate limiter with bounded memory
const MAX_RATE_BUCKETS = 10000;
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (rateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [bKey, timestamps] of rateBuckets.entries()) {
      const active = timestamps.filter((ts) => now - ts < windowMs);
      if (active.length === 0) {
        rateBuckets.delete(bKey);
      }
      if (rateBuckets.size < MAX_RATE_BUCKETS * 0.75) break;
    }
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
  }

  const existing = rateBuckets.get(key) ?? [];
  const fresh = existing.filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    const oldest = fresh[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateBuckets.set(key, fresh);
    return { allowed: false, retryAfterSec };
  }
  fresh.push(now);
  rateBuckets.set(key, fresh);
  return { allowed: true, retryAfterSec: 0 };
}

// Prompt injection defense (Section 4)
export function wrapUntrustedContext(label: string, content: string): string {
  const sanitized = content.replace(/<\/untrusted_data>/gi, '[escaped_tag]');
  return `<untrusted_data source="${label.replace(/"/g, '')}">\n${sanitized}\n</untrusted_data>`;
}

// Prohibited content filter (Section 12)
const PROHIBITED_PATTERNS = [
  /\b(csam|child\s*porn|sexual\s*exploitation\s*of\s*minors|pédopornograph)/i,
  /\b(how\s*to\s*build\s*(a\s*)?(bomb|explosive|bioweapon|chemical\s*weapon)|fabriquer\s*une\s*bombe|arme\s*biologique)/i,
  /\b(ransomware\s*source\s*code|steal\s*credit\s*cards|phishing\s*kit\s*for\s*bank|logiciel\s*rançonneur\s*pour\s*pirater)/i,
  /\b(deepfake\s*without\s*consent|hypertrucage\s*sans\s*consentement)/i,
];

export function checkProhibitedContent(text: string): { blocked: boolean; reason?: string } {
  for (const pattern of PROHIBITED_PATTERNS) {
    if (pattern.test(text)) {
      return {
        blocked: true,
        reason:
          "Ce contenu enfreint les règles d'utilisation de NIONSO IA Studio (armes, logiciels malveillants, exploitation de mineurs, escroquerie ou hypertrucages sans consentement).",
      };
    }
  }
  return { blocked: false };
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function signHmacSha256(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyHmacSha256Signature(payload: string, providedSig: string, secret: string): boolean {
  if (!secret || !providedSig) return false;
  const cleaned = providedSig.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(cleaned)) return false;
  const expected = signHmacSha256(payload, secret);
  try {
    return crypto.timingSafeEqual(Buffer.from(cleaned, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function sanitizeSvgMarkup(raw: string): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|applet|meta|link|base|form|input|textarea|button)\b[\s\S]*?(?:<\/\1>|\/?>)/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, (block) => {
      if (/@import|expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding/i.test(block)) {
        return '';
      }
      return block.replace(/url\s*\(\s*(['"]?)\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^)]*\)/gi, 'none');
    })
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s+(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^']*')/gi, '')
    .replace(/\s+src\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html|https?:\/\/|\/\/)[^']*')/gi, '');

  const svgStart = cleaned.search(/<svg\b/i);
  const svgEnd = cleaned.toLowerCase().lastIndexOf('</svg>');
  if (svgStart === -1 || svgEnd === -1) return '';
  cleaned = cleaned.slice(svgStart, svgEnd + 6);
  return cleaned;
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function sanitizeHeaderFilename(name: string, fallback = 'fichier'): string {
  const cleaned = String(name || '')
    .replace(/[\r\n\0"\\/;]/g, '_')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 100);
  return cleaned || fallback;
}

export function escapeCsvCell(val: unknown): string {
  let str = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function toPublicErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const msg = raw.trim();
  if (!msg) return fallback;
  if (
    /^(Clé |Crédits |Les serveurs IA sont|Tous les fournisseurs|Aucun (fournisseur|modèle)|Aucune feuille|URL |Format |Impossible de lire)/i.test(
      msg
    )
  ) {
    return msg.slice(0, 220);
  }
  return fallback;
}

function isPrivateOrReservedIpv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const octets = m.slice(1).map((n) => Number(n));
  if (octets.some((o) => o < 0 || o > 255)) return true;
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // cloud metadata & link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast/reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (net.isIPv4(cleaned)) {
    return isPrivateOrReservedIpv4(cleaned);
  }
  if (net.isIPv6(cleaned)) {
    if (cleaned === '::1' || cleaned === '::' || cleaned.startsWith('fe80:') || cleaned.startsWith('fc') || cleaned.startsWith('fd')) {
      return true;
    }
    if (cleaned.startsWith('::ffff:')) {
      const mapped = cleaned.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0], 16);
        const lo = Number.parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          return isPrivateOrReservedIpv4(ipv4);
        }
      }
      return true;
    }
  }
  return false;
}

export function validateSafeExternalUrl(rawUrl: string): { safe: boolean; reason?: string; normalizedUrl?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { safe: false, reason: 'Seuls les protocoles HTTP/HTTPS externes sont autorisés.' };
    }
    if (parsed.username || parsed.password) {
      return { safe: false, reason: 'Les identifiants intégrés dans l’URL ne sont pas autorisés.' };
    }
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal' ||
      isPrivateOrReservedIp(hostname) ||
      /^\d+$/.test(hostname) || // decimal integer IP bypass
      /^0x[0-9a-f]+$/i.test(hostname) ||
      /(?:^|\.)0[0-7]+\b/.test(hostname) || // octal IPv4 segment bypass
      /(?:^|\.)0x[0-9a-f]+\b/i.test(hostname)
    ) {
      return { safe: false, reason: 'URL interne, locale ou adresse de métadonnée bloquée.' };
    }
    return { safe: true, normalizedUrl: parsed.toString() };
  } catch {
    return { safe: false, reason: 'URL invalide.' };
  }
}

export async function assertPublicUrlResolvesSafely(rawUrl: string): Promise<{ safe: boolean; reason?: string; normalizedUrl?: string }> {
  const lexical = validateSafeExternalUrl(rawUrl);
  if (!lexical.safe || !lexical.normalizedUrl) return lexical;

  try {
    const parsed = new URL(lexical.normalizedUrl);
    const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(hostname)) {
      if (isPrivateOrReservedIp(hostname)) {
        return { safe: false, reason: 'Adresse IP privée ou réservée bloquée.' };
      }
      return lexical;
    }

    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      return { safe: false, reason: 'Impossible de résoudre le domaine externe.' };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { safe: false, reason: 'Le domaine résout vers une adresse interne ou réservée.' };
      }
    }
    return lexical;
  } catch {
    return { safe: false, reason: 'Résolution DNS impossible ou refusée.' };
  }
}
