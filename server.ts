import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  atomicDebitCredits,
  atomicGrantCredits,
  getConfigValue,
  getDb,
  logAudit,
  persistDb,
  purgeExpiredSessions,
  queryAll,
  queryOne,
  runSql,
  setConfigValue,
  type PlanRecord,
} from './server/db.ts';
import { sendNotificationEmail } from './server/email.ts';
import { GoogleGenAI } from '@google/genai';
import {
  GENERALIST_MASTER_PROMPT,
  getProviderStats,
  getUserByokKey,
  listModelsForUser,
  streamChatWithFailover,
  compareModelsSideBySide,
  type AssistantPersona,
  type ProviderId,
} from './server/modelHub.ts';
import {
  activePaymentProvider,
  aggregatorPaymentProvider,
  allocateNextReceiptNumber,
  CREDIT_PACKS,
  generateOrderReference,
  generateReceiptPdfBuffer,
  updateReceivingAccount,
  type PaymentMethodId,
} from './server/paymentProvider.ts';
import {
  assertPublicUrlResolvesSafely,
  buildOtpAuthUri,
  checkProhibitedContent,
  checkRateLimit,
  constantTimeEqual,
  decryptString,
  encryptString,
  escapeCsvCell,
  generateSessionToken,
  generateTotpSecret,
  hashPassword,
  hashToken,
  isValidHexColor,
  safeJsonParse,
  sanitizeHeaderFilename,
  sha256Hex,
  signHmacSha256,
  toPublicErrorMessage,
  verifyHmacSha256Signature,
  verifyPassword,
  verifyTotpCode,
  wrapUntrustedContext,
} from './server/security.ts';
import {
  buildTextArtifactPdfBuffer,
  computeDeterministicStats,
  parseCsvOrJsonToRows,
  parseXlsxBase64ToRows,
  runDataStudio,
  runDesignStudio,
  runImageStudio,
  runResearchStudio,
  runTextStudio,
  runVoiceTranscribe,
  runVoiceTTS,
} from './server/studios.ts';
import {
  runAgentFinalize,
  runAgentPlanner,
  runAppBuilderStudio,
  runAutomationAiStep,
  runCodeStudio,
} from './server/phase3Studios.ts';
import {
  run3DStudio,
  runMusicStudio,
  runTemplateCustomize,
  runVideoStudio,
} from './server/phase4Studios.ts';
import { DEFAULT_AXES, generateScenarioBatch, getDeliveryChecklist } from './server/scenarioFactory.ts';
import { buildWidgetScript } from './server/widgetBuilder.ts';

interface AuthUser {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  email_verified: number;
  role: 'user' | 'finance' | 'owner';
  plan_id: string;
  credits_balance: number;
  credits_monthly_allowance: number;
  bonus_credits: number;
  free_messages_used: number;
  totp_enabled: number;
  totp_secret_enc: string | null;
  is_frozen: number;
  rejection_count: number;
  preferred_lang: string;
  low_data_mode: number;
  plan_expires_at: string | null;
  grace_until: string | null;
  referral_code?: string | null;
  referred_by?: string | null;
}

interface AuthedRequest extends Request {
  user?: AuthUser;
  deviceId?: string;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function sanitizeUser(u: AuthUser) {
  const remainingFree = u.plan_id === 'free' ? Math.max(0, 7 - u.free_messages_used) : 0;
  const totalCredits = u.credits_balance + u.bonus_credits;
  const allowance = u.credits_monthly_allowance || 0;
  const creditAlert80Pct =
    u.plan_id !== 'free' && allowance > 0 && u.credits_balance <= Math.floor(allowance * 0.2);

  return {
    id: u.id,
    email: u.email,
    firstName: u.first_name,
    lastName: u.last_name,
    emailVerified: u.email_verified === 1,
    role: u.role,
    planId: u.plan_id,
    creditsBalance: u.credits_balance,
    bonusCredits: u.bonus_credits,
    totalCredits,
    creditsMonthlyAllowance: allowance,
    freeMessagesUsed: u.free_messages_used,
    freeMessagesRemaining: remainingFree,
    totpEnabled: u.totp_enabled === 1,
    isFrozen: u.is_frozen === 1,
    preferredLang: u.preferred_lang,
    lowDataMode: u.low_data_mode === 1,
    planExpiresAt: u.plan_expires_at,
    graceUntil: u.grace_until,
    creditAlert80Pct,
    referralCode: u.referral_code || `NIO-${u.id.slice(0, 6).toUpperCase()}`,
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(
    express.json({
      limit: '8mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  const db = await getDb();
  const sessionPurgeTimer = setInterval(() => {
    try {
      purgeExpiredSessions(db);
    } catch {
      // ignore periodic cleanup errors
    }
  }, 60 * 60 * 1000);
  sessionPurgeTimer.unref();

  // Security headers (Absolute security baseline)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    next();
  });

  // Auth middleware
  const attachAuth = (req: AuthedRequest, _res: Response, next: NextFunction) => {
    req.deviceId = String(req.headers['x-device-id'] || 'web-default').slice(0, 64);
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) {
        const tokenHash = hashToken(token);
        const session = queryOne<{ user_id: string; expires_at: string }>(
          db,
          'SELECT user_id, expires_at FROM sessions WHERE token_hash = ?',
          [tokenHash]
        );
        if (session && new Date(session.expires_at).getTime() > Date.now()) {
          const user = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [session.user_id]);
          if (user) {
            req.user = user;
          }
        }
      }
    }
    next();
  };

  app.use(attachAuth);

  const requireAuth = (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentification requise.' });
      return;
    }
    if (req.user.is_frozen === 1) {
      res.status(403).json({ error: 'Votre compte est temporairement gelé pour vérification manuelle. Contactez le support.' });
      return;
    }
    next();
  };

  const requireAdmin = (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user || (req.user.role !== 'owner' && req.user.role !== 'finance')) {
      res.status(403).json({ error: 'Accès réservé à la direction ou au service finance.' });
      return;
    }
    next();
  };

  const requireAdmin2FA = (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user || (req.user.role !== 'owner' && req.user.role !== 'finance')) {
      res.status(403).json({ error: 'Accès réservé à la direction ou au service finance.' });
      return;
    }
    if (req.user.totp_enabled !== 1 || !req.user.totp_secret_enc) {
      res.status(403).json({ error: '2FA obligatoire : activez la double authentification dans vos paramètres avant toute action sensible.' });
      return;
    }
    const totpCode = String(req.headers['x-admin-totp'] || req.body?.totpCode || '');
    const secret = decryptString(req.user.totp_secret_enc);
    if (!secret || !verifyTotpCode(secret, totpCode)) {
      res.status(403).json({ error: 'Code 2FA invalide ou manquant.' });
      return;
    }
    next();
  };

  // ==================== HEALTH & PUBLIC ====================
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'NIONSO IA Studio', phase: 5 });
  });

  app.get('/api/plans', (_req, res) => {
    const plans = queryAll<PlanRecord>(db, 'SELECT * FROM plans ORDER BY sort_order ASC');
    const cdfRate = Number(getConfigValue(db, 'cdf_rate', '2850')) || 2850;
    const verificationDelayText = getConfigValue(db, 'verification_delay_text', '');
    const promoOkapiEnd = getConfigValue(db, 'promo_okapi_end', '');
    const creditRates = safeJsonParse(getConfigValue(db, 'credit_rates', '{"message":1,"image":10,"video_sec":50,"music_min":100}'), {
      message: 1,
      image: 10,
      video_sec: 50,
      music_min: 100,
    });

    res.json({
      plans: plans.map((p) => ({
        id: p.id,
        name: p.name,
        priceUsd: p.price_usd,
        originalPriceUsd: p.original_price_usd,
        priceCdfApprox: Math.round(p.price_usd * cdfRate),
        creditsMonthly: p.credits_monthly,
        modelTier: p.model_tier,
        maxSites: p.max_sites,
        maxSeats: p.max_seats,
        storageGb: p.storage_gb,
        features: safeJsonParse<string[]>(p.features_json, []),
      })),
      creditPacks: CREDIT_PACKS.map((pk) => ({
        ...pk,
        priceCdfApprox: Math.round(pk.price_usd * cdfRate),
      })),
      cdfRate,
      verificationDelayText,
      promoOkapiEnd,
      creditRates,
    });
  });

  app.get('/api/auth/admin-status', (_req, res) => {
    const owner = queryOne<{ id: string }>(db, "SELECT id FROM users WHERE role = 'owner' LIMIT 1");
    res.json({
      hasOwner: Boolean(owner),
      envPasscodeConfigured: Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.length > 0),
    });
  });

  // ==================== AUTHENTICATION ====================
  app.post('/api/auth/register', async (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`reg:${ip}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.` });
      return;
    }

    const { email, password, firstName, lastName = '', captchaA, captchaB, captchaAnswer, referralCode = '' } = req.body || {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Adresse e-mail invalide.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }
    if (typeof firstName !== 'string' || firstName.trim().length < 2) {
      res.status(400).json({ error: 'Veuillez renseigner votre prénom.' });
      return;
    }
    if (Number(captchaA) + Number(captchaB) !== Number(captchaAnswer)) {
      res.status(400).json({ error: 'Vérification anti-robot incorrecte.' });
      return;
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = queryOne(db, 'SELECT id FROM users WHERE email = ?', [normalizedEmail]);
    if (existing) {
      res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
      return;
    }

    const userId = crypto.randomUUID();
    const code = String(crypto.randomInt(100000, 999999));
    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();
    const ownRefCode = `NIO-${userId.slice(0, 6).toUpperCase()}`;

    let validReferrerId: string | null = null;
    const cleanedRef = typeof referralCode === 'string' ? referralCode.trim().toUpperCase() : '';
    if (cleanedRef) {
      const refUser = queryOne<{ id: string; email: string }>(
        db,
        'SELECT id, email FROM users WHERE referral_code = ?',
        [cleanedRef]
      );
      if (refUser && refUser.email !== normalizedEmail && refUser.id !== userId) {
        // Anti-abuse: avoid rewarding referrals registered from identical IP within last 24h
        const recentSameIp = queryOne<{ c: number }>(
          db,
          'SELECT COUNT(*) AS c FROM sessions WHERE user_id = ? AND ip_address = ?',
          [refUser.id, ip]
        );
        if (!recentSameIp || recentSameIp.c === 0) {
          validReferrerId = refUser.id;
        }
      }
    }

    runSql(
      db,
      `INSERT INTO users (id, email, first_name, last_name, password_hash, email_verified, verification_code, role, plan_id, referral_code, referred_by, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, 'user', 'free', ?, ?, ?)`,
      [userId, normalizedEmail, firstName.trim().slice(0, 60), String(lastName).trim().slice(0, 60), passwordHash, code, ownRefCode, validReferrerId, now]
    );
    if (validReferrerId) {
      runSql(
        db,
        `INSERT INTO referrals (id, referrer_id, referred_user_id, referral_code, status, reward_credits, created_at)
         VALUES (?, ?, ?, ?, 'pending', 100, ?)`,
        [crypto.randomUUID(), validReferrerId, userId, cleanedRef, now]
      );
    }
    persistDb();

    const mailResult = await sendNotificationEmail(
      db,
      normalizedEmail,
      'Bienvenue sur NIONSO IA Studio — Code de vérification',
      `Bonjour ${firstName.trim()},\n\nVoici votre code de vérification NIONSO IA Studio : ${code}\n\nAvec l'offre Free, vous disposez de 7 messages d'essai texte.`
    );

    res.json({
      message: 'Compte créé. Vérifiez votre e-mail avec le code à 6 chiffres.',
      email: normalizedEmail,
      requiresVerification: true,
      // When SMTP is not configured in preview/local dev, expose preview code only for local verification testing
      devVerificationCode: mailResult.mode === 'outbox' ? code : undefined,
    });
  });

  app.post('/api/auth/verify-email', (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`verify:${ip}`, 12, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.` });
      return;
    }

    const { email, code } = req.body || {};
    if (!email || !code) {
      res.status(400).json({ error: 'E-mail et code requis.' });
      return;
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const emailRl = checkRateLimit(`verify-email:${normalizedEmail}`, 8, 15 * 60 * 1000);
    if (!emailRl.allowed) {
      res.status(429).json({ error: `Trop de tentatives pour cet e-mail. Réessayez dans ${emailRl.retryAfterSec}s.` });
      return;
    }

    const user = queryOne<AuthUser & { verification_code: string | null }>(
      db,
      'SELECT * FROM users WHERE email = ?',
      [normalizedEmail]
    );
    const providedCode = String(code).trim();
    if (!user || !user.verification_code || !constantTimeEqual(user.verification_code, providedCode)) {
      res.status(400).json({ error: 'Code de vérification invalide.' });
      return;
    }
    runSql(db, 'UPDATE users SET email_verified = 1, verification_code = NULL WHERE id = ?', [user.id]);
    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    runSql(
      db,
      'INSERT INTO sessions (token_hash, user_id, device_id, ip_address, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [hashToken(token), user.id, req.deviceId || 'web', getClientIp(req), expiresAt, new Date().toISOString()]
    );
    persistDb();

    const updated = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
    res.json({ token, user: sanitizeUser(updated) });
  });

  app.post('/api/auth/login', (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`login:${ip}`, 15, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.` });
      return;
    }

    const { email, password, totpCode } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'E-mail et mot de passe requis.' });
      return;
    }

    const user = queryOne<AuthUser & { password_hash: string }>(
      db,
      'SELECT * FROM users WHERE email = ?',
      [String(email).trim().toLowerCase()]
    );
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      res.status(401).json({ error: 'Identifiants incorrects.' });
      return;
    }
    if (user.is_frozen === 1) {
      res.status(403).json({ error: 'Compte temporairement gelé pour examen manuel.' });
      return;
    }
    if (user.email_verified !== 1) {
      res.status(403).json({ error: 'Veuillez vérifier votre adresse e-mail avant de vous connecter.', requiresVerification: true });
      return;
    }
    if (user.totp_enabled === 1 && user.totp_secret_enc) {
      if (!totpCode) {
        res.json({ requires2fa: true });
        return;
      }
      const secret = decryptString(user.totp_secret_enc);
      if (!secret || !verifyTotpCode(secret, String(totpCode))) {
        res.status(401).json({ error: 'Code 2FA invalide.' });
        return;
      }
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    runSql(
      db,
      'INSERT INTO sessions (token_hash, user_id, device_id, ip_address, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [hashToken(token), user.id, req.deviceId || 'web', ip, expiresAt, new Date().toISOString()]
    );
    persistDb();

    res.json({ token, user: sanitizeUser(user) });
  });

  // First-run Admin Setup / Claim (per SecureCoder pattern)
  app.post('/api/auth/claim-admin', (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`claim-admin:${ip}`, 8, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Trop de tentatives. Réessayez dans ${rl.retryAfterSec}s.` });
      return;
    }

    const { email, firstName, password, envPasscode } = req.body || {};
    const existingOwner = queryOne<{ id: string }>(db, "SELECT id FROM users WHERE role = 'owner' LIMIT 1");
    const configuredEnvPasscode = process.env.ADMIN_PASSCODE || '';

    if (configuredEnvPasscode) {
      if (typeof envPasscode !== 'string' || !constantTimeEqual(envPasscode, configuredEnvPasscode)) {
        res.status(403).json({ error: 'Code administrateur serveur invalide.' });
        return;
      }
    } else if (existingOwner) {
      res.status(403).json({ error: 'Un compte propriétaire est déjà configuré sur cette instance.' });
      return;
    }

    if (!email || !password || String(password).length < 10) {
      res.status(400).json({ error: 'E-mail valide et mot de passe de 10 caractères minimum requis.' });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existingUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE email = ?', [normalizedEmail]);
    const now = new Date().toISOString();
    let ownerId: string;

    if (existingUser) {
      ownerId = existingUser.id;
      runSql(db, "UPDATE users SET role = 'owner', email_verified = 1, password_hash = ? WHERE id = ?", [
        hashPassword(String(password)),
        ownerId,
      ]);
    } else {
      ownerId = crypto.randomUUID();
      runSql(
        db,
        `INSERT INTO users (id, email, first_name, last_name, password_hash, email_verified, role, plan_id, credits_balance, credits_monthly_allowance, created_at)
         VALUES (?, ?, ?, 'Himara', ?, 1, 'owner', 'okapi_royal', 300000, 300000, ?)`,
        [ownerId, normalizedEmail, String(firstName || 'Admin').trim(), hashPassword(String(password)), now]
      );
    }

    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    runSql(
      db,
      'INSERT INTO sessions (token_hash, user_id, device_id, ip_address, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [hashToken(token), ownerId, req.deviceId || 'web', getClientIp(req), expiresAt, now]
    );
    logAudit(db, ownerId, normalizedEmail, 'ADMIN_CLAIMED', 'user', ownerId, 'Initial owner claim', getClientIp(req));
    persistDb();

    const ownerUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [ownerId])!;
    res.json({ token, user: sanitizeUser(ownerUser) });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      runSql(db, 'DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
      persistDb();
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: sanitizeUser(req.user!) });
  });

  app.patch('/api/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
    const { preferredLang, lowDataMode, firstName } = req.body || {};
    const validLangs = ['fr', 'en', 'ln', 'sw', 'lua', 'kg'];
    const lang = validLangs.includes(preferredLang) ? preferredLang : req.user!.preferred_lang;
    const lowData = typeof lowDataMode === 'boolean' ? (lowDataMode ? 1 : 0) : req.user!.low_data_mode;
    const fName = typeof firstName === 'string' && firstName.trim().length >= 2 ? firstName.trim().slice(0, 60) : req.user!.first_name;

    runSql(db, 'UPDATE users SET preferred_lang = ?, low_data_mode = ?, first_name = ? WHERE id = ?', [
      lang,
      lowData,
      fName,
      req.user!.id,
    ]);
    persistDb();
    const updated = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
    res.json({ user: sanitizeUser(updated) });
  });

  app.post('/api/auth/2fa/setup', requireAuth, (req: AuthedRequest, res) => {
    const secret = generateTotpSecret();
    const enc = encryptString(secret);
    runSql(db, 'UPDATE users SET totp_secret_enc = ? WHERE id = ?', [enc, req.user!.id]);
    persistDb();
    res.json({
      secret,
      otpauthUri: buildOtpAuthUri(req.user!.email, secret),
    });
  });

  app.post('/api/auth/2fa/verify', requireAuth, (req: AuthedRequest, res) => {
    const { code } = req.body || {};
    if (!req.user!.totp_secret_enc) {
      res.status(400).json({ error: 'Initialisez d’abord la configuration 2FA.' });
      return;
    }
    const secret = decryptString(req.user!.totp_secret_enc);
    if (!secret || !verifyTotpCode(secret, String(code || ''))) {
      res.status(400).json({ error: 'Code à 6 chiffres invalide.' });
      return;
    }
    runSql(db, 'UPDATE users SET totp_enabled = 1 WHERE id = ?', [req.user!.id]);
    logAudit(db, req.user!.id, req.user!.email, 'ENABLE_2FA', 'user', req.user!.id, 'TOTP 2FA enabled', getClientIp(req));
    persistDb();
    res.json({ ok: true, totpEnabled: true });
  });

  // ==================== MODEL HUB & BYOK ====================
  app.get('/api/models', (req: AuthedRequest, res) => {
    const models = listModelsForUser(db, req.user?.id || null);
    res.json({ models });
  });

  app.get('/api/user-keys', requireAuth, (req: AuthedRequest, res) => {
    const rows = queryAll<{ id: string; provider: string; label: string; created_at: string }>(
      db,
      'SELECT id, provider, label, created_at FROM user_api_keys WHERE user_id = ? ORDER BY created_at DESC',
      [req.user!.id]
    );
    res.json({ keys: rows });
  });

  app.post('/api/user-keys', requireAuth, (req: AuthedRequest, res) => {
    const { provider, apiKey, label } = req.body || {};
    const allowed: ProviderId[] = ['google', 'openai', 'anthropic', 'mistral', 'openrouter'];
    if (!allowed.includes(provider) || typeof apiKey !== 'string' || apiKey.trim().length < 10) {
      res.status(400).json({ error: 'Fournisseur ou clé API invalide.' });
      return;
    }
    const masked = `${apiKey.trim().slice(0, 4)}••••${apiKey.trim().slice(-4)}`;
    const id = crypto.randomUUID();
    runSql(
      db,
      'INSERT INTO user_api_keys (id, user_id, provider, key_enc, label, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, req.user!.id, provider, encryptString(apiKey.trim()), String(label || masked).slice(0, 60), new Date().toISOString()]
    );
    persistDb();
    res.json({ id, provider, label: label || masked });
  });

  app.delete('/api/user-keys/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM user_api_keys WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  // ==================== NIONSO CHAT (STREAMING) ====================
  app.get('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const rows = queryAll<{
      id: string;
      project_id: string | null;
      title: string;
      studio: string;
      model_id: string;
      folder: string;
      updated_at: string;
    }>(db, 'SELECT * FROM conversations WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100', [req.user!.id]);

    const filtered = q
      ? rows.filter((c) => c.title.toLowerCase().includes(q) || c.folder.toLowerCase().includes(q))
      : rows;
    res.json({ conversations: filtered });
  });

  app.get('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const conv = queryOne<{ id: string; user_id: string; title: string; model_id: string; project_id: string | null }>(
      db,
      'SELECT * FROM conversations WHERE id = ? AND user_id = ?',
      [req.params.id, req.user!.id]
    );
    if (!conv) {
      res.status(404).json({ error: 'Conversation introuvable.' });
      return;
    }
    const msgs = queryAll(
      db,
      'SELECT id, role, content, model_used, provider_used, credits_cost, is_ai_labeled, created_at FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC',
      [conv.id, req.user!.id]
    );
    res.json({ conversation: conv, messages: msgs });
  });

  app.delete('/api/conversations/:id', requireAuth, (req: AuthedRequest, res) => {
    const conv = queryOne(db, 'SELECT id FROM conversations WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    if (!conv) {
      res.status(404).json({ error: 'Conversation introuvable.' });
      return;
    }
    runSql(db, 'DELETE FROM messages WHERE conversation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    runSql(db, 'DELETE FROM conversations WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.post('/api/chat/stream', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const ip = getClientIp(req);
    const deviceKey = `device:${req.deviceId || 'web'}`;
    const ipKey = `ip:${ip}`;

    if (user.email_verified !== 1) {
      res.status(403).json({ error: 'Vérifiez votre e-mail pour démarrer une conversation.' });
      return;
    }

    const rl = checkRateLimit(`chat:${user.id}`, 30, 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Limite de fréquence atteinte. Patientez ${rl.retryAfterSec}s.` });
      return;
    }

    const { message, conversationId, projectId, modelId = 'auto', attachmentText, simulateOutage } = req.body || {};
    if (typeof message !== 'string' || message.trim().length === 0) {
      res.status(400).json({ error: 'Message vide.' });
      return;
    }

    const safety = checkProhibitedContent(message);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    // Free plan enforcement (Section 7.1): strictly 7 messages server-side + device/IP anti-abuse
    const isFree = user.plan_id === 'free';
    if (isFree) {
      if (attachmentText) {
        res.status(403).json({ error: "L'offre Free est limitée aux messages texte uniquement." });
        return;
      }
      const devQuota = queryOne<{ free_messages_used: number }>(db, 'SELECT free_messages_used FROM device_quotas WHERE quota_key = ?', [deviceKey]);
      const ipQuota = queryOne<{ free_messages_used: number }>(db, 'SELECT free_messages_used FROM device_quotas WHERE quota_key = ?', [ipKey]);
      if (user.free_messages_used >= 7 || (devQuota?.free_messages_used ?? 0) >= 7 || (ipQuota?.free_messages_used ?? 0) >= 7) {
        res.status(402).json({
          code: 'FREE_LIMIT_REACHED',
          error: 'Vos 7 messages d’essai gratuits sont terminés. Choisissez une offre pour continuer.',
        });
        return;
      }
    } else {
      // Paid plan credit check
      const totalCredits = user.credits_balance + user.bonus_credits;
      if (totalCredits < 1) {
        res.status(402).json({ code: 'INSUFFICIENT_CREDITS', error: 'Crédits insuffisants' });
        return;
      }
    }

    // Ensure conversation exists and belongs to user
    let convId = typeof conversationId === 'string' && conversationId ? conversationId : '';
    if (convId) {
      const existingConv = queryOne<{ id: string }>(db, 'SELECT id FROM conversations WHERE id = ? AND user_id = ?', [convId, user.id]);
      if (!existingConv) convId = '';
    }
    const now = new Date().toISOString();
    if (!convId) {
      convId = crypto.randomUUID();
      const title = message.trim().slice(0, 48) + (message.trim().length > 48 ? '…' : '');
      runSql(
        db,
        `INSERT INTO conversations (id, user_id, project_id, title, studio, model_id, folder, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'chat', ?, 'Général', ?, ?)`,
        [convId, user.id, projectId || null, title, modelId, now, now]
      );
    }

    const history = queryAll<{ role: 'user' | 'assistant'; content: string }>(
      db,
      'SELECT role, content FROM messages WHERE conversation_id = ? AND user_id = ? ORDER BY created_at ASC',
      [convId, user.id]
    );

    let projectMemory = '';
    if (projectId) {
      const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
        projectId,
        user.id,
      ]);
      projectMemory = proj?.memory_notes || '';
    }

    // Save user message
    const userMsgId = crypto.randomUUID();
    runSql(
      db,
      `INSERT INTO messages (id, conversation_id, user_id, role, content, created_at) VALUES (?, ?, ?, 'user', ?, ?)`,
      [userMsgId, convId, user.id, message.trim(), now]
    );

    // Reserve quota atomically BEFORE streaming
    const creditCost = isFree ? 0 : 1;
    if (isFree) {
      runSql(db, 'UPDATE users SET free_messages_used = free_messages_used + 1 WHERE id = ?', [user.id]);
      for (const qk of [deviceKey, ipKey]) {
        const existingQ = queryOne(db, 'SELECT quota_key FROM device_quotas WHERE quota_key = ?', [qk]);
        if (existingQ) {
          runSql(db, 'UPDATE device_quotas SET free_messages_used = free_messages_used + 1, last_used_at = ? WHERE quota_key = ?', [now, qk]);
        } else {
          runSql(db, 'INSERT INTO device_quotas (quota_key, free_messages_used, last_used_at) VALUES (?, 1, ?)', [qk, now]);
        }
      }
      persistDb();
    } else {
      const debit = atomicDebitCredits(db, user.id, creditCost, 'Chat texte NIONSO', convId);
      if (!debit.ok) {
        res.status(402).json({ code: 'INSUFFICIENT_CREDITS', error: 'Crédits insuffisants' });
        return;
      }
    }

    // Start SSE stream
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (payload: unknown) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      let finalText = '';
      let finalModel = modelId;
      let finalProvider = 'google';

      const { deepReasoning = false, assistantPersona } = req.body || {};
      const persona: AssistantPersona = assistantPersona === 'generalist' ? 'generalist' : 'nionso';

      for await (const ev of streamChatWithFailover({
        db,
        userId: user.id,
        requestedModelId: modelId,
        lang: user.preferred_lang || 'fr',
        projectMemory,
        history,
        userMessage: message.trim(),
        attachmentContext: typeof attachmentText === 'string' ? attachmentText : undefined,
        simulatePrimaryOutage: Boolean(simulateOutage),
        deepReasoning: Boolean(deepReasoning),
        assistantPersona: persona,
      })) {
        if (ev.type === 'meta') {
          sendEvent({ type: 'meta', conversationId: convId, model: ev.model, provider: ev.provider, failover: ev.failover, notice: ev.notice });
        } else if (ev.type === 'chunk') {
          sendEvent({ type: 'chunk', text: ev.text });
        } else if (ev.type === 'done') {
          finalText = ev.fullText;
          finalModel = ev.model;
          finalProvider = ev.provider;
        }
      }

      const assistantMsgId = crypto.randomUUID();
      runSql(
        db,
        `INSERT INTO messages (id, conversation_id, user_id, role, content, model_used, provider_used, credits_cost, is_ai_labeled, created_at)
         VALUES (?, ?, ?, 'assistant', ?, ?, ?, ?, 1, ?)`,
        [assistantMsgId, convId, user.id, finalText, finalModel, finalProvider, creditCost, new Date().toISOString()]
      );
      runSql(db, 'UPDATE conversations SET updated_at = ?, model_id = ? WHERE id = ?', [new Date().toISOString(), finalModel, convId]);
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      sendEvent({
        type: 'done',
        conversationId: convId,
        messageId: assistantMsgId,
        model: finalModel,
        provider: finalProvider,
        user: sanitizeUser(freshUser),
      });
      res.end();
    } catch (err) {
      // Refund reserved credit/free count if streaming completely failed
      if (isFree) {
        runSql(db, 'UPDATE users SET free_messages_used = MAX(0, free_messages_used - 1) WHERE id = ?', [user.id]);
        persistDb();
      } else {
        atomicGrantCredits(db, user.id, creditCost, false, 'Remboursement erreur fournisseur IA', convId);
      }
      sendEvent({ type: 'error', error: toPublicErrorMessage(err, 'Erreur lors de la génération.') });
      res.end();
    }
  });

  app.post('/api/report', requireAuth, (req: AuthedRequest, res) => {
    const { messageId, reason, details = '' } = req.body || {};
    if (!messageId || !reason) {
      res.status(400).json({ error: 'Identifiant du message et motif requis.' });
      return;
    }
    runSql(
      db,
      'INSERT INTO content_reports (id, user_id, message_id, reason, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), req.user!.id, String(messageId), String(reason).slice(0, 100), String(details).slice(0, 500), new Date().toISOString()]
    );
    persistDb();
    res.json({ ok: true, message: 'Signalement enregistré. Merci pour votre vigilance.' });
  });

  // ==================== CREDITS & ORDERS (MANUAL PAYMENT) ====================
  app.get('/api/credits/ledger', requireAuth, (req: AuthedRequest, res) => {
    const rows = queryAll(
      db,
      'SELECT id, delta, balance_after, reason, ref_id, created_at FROM credit_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
      [req.user!.id]
    );
    res.json({ ledger: rows });
  });

  app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
    const expiryHours = Number(getConfigValue(db, 'order_expiry_hours', '2')) || 2;
    const nowMs = Date.now();
    const rows = queryAll<{
      id: string;
      reference_code: string;
      plan_id: string | null;
      pack_id: string | null;
      pack_credits: number;
      order_type: string;
      amount_usd: number;
      exchange_rate_cdf: number;
      currency_chosen: string;
      amount_expected: number;
      payment_method: string;
      status: string;
      expires_at: string;
      rejection_reason: string | null;
      receipt_number: string | null;
      created_at: string;
    }>(db, 'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [req.user!.id]);

    for (const o of rows) {
      if ((o.status === 'created' || o.status === 'awaiting_payment') && new Date(o.expires_at).getTime() < nowMs) {
        runSql(db, "UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ?", [new Date().toISOString(), o.id]);
        o.status = 'expired';
      }
    }
    persistDb();

    res.json({ orders: rows, expiryHours });
  });

  app.post('/api/orders', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { orderType, planId, packId, paymentMethod, currency = 'USD' } = req.body || {};
    const validMethods: PaymentMethodId[] = ['mpesa', 'illicocash', 'airtel', 'rawbank'];
    if (!validMethods.includes(paymentMethod)) {
      res.status(400).json({ error: 'Mode de paiement non reconnu.' });
      return;
    }
    const chosenCurrency = currency === 'CDF' ? 'CDF' : 'USD';
    const cdfRate = Number(getConfigValue(db, 'cdf_rate', '2850')) || 2850;
    const expiryHours = Number(getConfigValue(db, 'order_expiry_hours', '2')) || 2;

    let amountUsd = 0;
    let packCredits = 0;
    let resolvedPlanId: string | null = null;
    let resolvedPackId: string | null = null;
    let itemLabel = '';

    if (orderType === 'plan') {
      const plan = queryOne<PlanRecord>(db, 'SELECT * FROM plans WHERE id = ? AND price_usd > 0', [String(planId || '')]);
      if (!plan) {
        res.status(400).json({ error: 'Offre invalide.' });
        return;
      }
      resolvedPlanId = plan.id;
      amountUsd = plan.price_usd;
      itemLabel = plan.name;

      // Clear prorata credit calculation when changing an active paid plan (Section 8.7)
      if (user.plan_id !== 'free' && user.plan_id !== plan.id && user.plan_expires_at) {
        const currentPlan = queryOne<PlanRecord>(db, 'SELECT * FROM plans WHERE id = ?', [user.plan_id]);
        const remainingMs = Math.max(0, new Date(user.plan_expires_at).getTime() - Date.now());
        const remainingRatio = Math.min(1, remainingMs / (30 * 24 * 60 * 60 * 1000));
        if (currentPlan && remainingRatio > 0.05) {
          const creditProrata = Number((currentPlan.price_usd * remainingRatio).toFixed(2));
          amountUsd = Math.max(1, Number((plan.price_usd - creditProrata).toFixed(2)));
        }
      }
    } else if (orderType === 'pack') {
      const pack = CREDIT_PACKS.find((p) => p.id === packId);
      if (!pack) {
        res.status(400).json({ error: 'Pack de crédits invalide.' });
        return;
      }
      resolvedPackId = pack.id;
      packCredits = pack.credits;
      amountUsd = pack.price_usd;
      itemLabel = `${pack.name} (${pack.credits} crédits)`;
    } else {
      res.status(400).json({ error: 'Type de commande invalide.' });
      return;
    }

    const amountExpected = chosenCurrency === 'CDF' ? Math.round(amountUsd * cdfRate) : amountUsd;
    const orderId = crypto.randomUUID();
    const referenceCode = generateOrderReference();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();

    runSql(
      db,
      `INSERT INTO orders (id, reference_code, user_id, plan_id, pack_id, pack_credits, order_type, amount_usd, exchange_rate_cdf, currency_chosen, amount_expected, payment_method, status, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?)`,
      [orderId, referenceCode, user.id, resolvedPlanId, resolvedPackId, packCredits, orderType, amountUsd, cdfRate, chosenCurrency, amountExpected, paymentMethod, expiresAt, now, now]
    );
    persistDb();

    await sendNotificationEmail(
      db,
      user.email,
      `Commande ${referenceCode} créée — NIONSO IA Studio`,
      `Bonjour ${user.first_name},\n\nVotre commande ${referenceCode} pour ${itemLabel} (${amountExpected.toLocaleString('fr-FR')} ${chosenCurrency}) a été créée.\nVeuillez finaliser votre paiement dans NIONSO IA Studio avant expiration.`
    );

    res.json({
      order: {
        id: orderId,
        referenceCode,
        itemLabel,
        amountUsd,
        exchangeRateCdf: cdfRate,
        currencyChosen: chosenCurrency,
        amountExpected,
        paymentMethod,
        status: 'awaiting_payment',
        expiresAt,
      },
    });
  });

  // CRITICAL (Section 8.2): Payment receiving numbers/accounts ONLY served from authenticated GET /api/payment-methods for an OPEN order owned by user!
  app.get('/api/payment-methods', requireAuth, (req: AuthedRequest, res) => {
    const orderId = String(req.query.orderId || '');
    if (!orderId) {
      res.status(400).json({ error: 'orderId requis pour consulter les coordonnées de paiement.' });
      return;
    }

    const order = queryOne<{
      id: string;
      user_id: string;
      status: string;
      payment_method: PaymentMethodId;
      expires_at: string;
      reference_code: string;
      amount_expected: number;
      currency_chosen: string;
    }>(db, 'SELECT * FROM orders WHERE id = ? AND user_id = ?', [orderId, req.user!.id]);

    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }

    if (new Date(order.expires_at).getTime() < Date.now() && (order.status === 'created' || order.status === 'awaiting_payment')) {
      runSql(db, "UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ?", [new Date().toISOString(), order.id]);
      persistDb();
      res.status(410).json({ error: 'Cette commande a expiré. Veuillez en créer une nouvelle.' });
      return;
    }

    if (!['created', 'awaiting_payment', 'rejected'].includes(order.status)) {
      res.status(409).json({ error: 'Les coordonnées ne sont accessibles que pour une commande ouverte.' });
      return;
    }

    const instructions = activePaymentProvider.getInstructions(db, order.payment_method);
    const verificationDelayText = getConfigValue(db, 'verification_delay_text', '');

    res.json({
      orderId: order.id,
      referenceCode: order.reference_code,
      amountExpected: order.amount_expected,
      currency: order.currency_chosen,
      verificationDelayText,
      securityReminder: 'NIONSO ne vous demandera JAMAIS votre code PIN ni vos mots de passe.',
      instructions,
    });
  });

  app.post('/api/orders/:id/proof', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    // Anti-fraud: max 5 proof submissions per hour per user (Section 8.5)
    const rl = checkRateLimit(`proof:${user.id}`, 5, 60 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Limite atteinte (5 déclarations par heure). Réessayez dans ${Math.ceil(rl.retryAfterSec / 60)} min.` });
      return;
    }

    const order = queryOne<{
      id: string;
      reference_code: string;
      user_id: string;
      status: string;
      amount_expected: number;
      currency_chosen: string;
      expires_at: string;
    }>(db, 'SELECT * FROM orders WHERE id = ? AND user_id = ?', [req.params.id, user.id]);

    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }

    if (new Date(order.expires_at).getTime() < Date.now() && order.status === 'awaiting_payment') {
      runSql(db, "UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ?", [new Date().toISOString(), order.id]);
      persistDb();
      res.status(410).json({ error: 'Cette commande a expiré après le délai sans preuve. Créez une nouvelle commande.' });
      return;
    }

    if (!['awaiting_payment', 'rejected'].includes(order.status)) {
      res.status(409).json({ error: 'Une preuve a déjà été soumise ou la commande est clôturée.' });
      return;
    }

    const { txId, senderAccount, amountPaid, paidAt, screenshotDataUrl } = req.body || {};
    if (typeof txId !== 'string' || txId.trim().length < 4) {
      res.status(400).json({ error: 'Identifiant de transaction invalide (minimum 4 caractères).' });
      return;
    }
    if (typeof senderAccount !== 'string' || senderAccount.trim().length < 4) {
      res.status(400).json({ error: 'Numéro ou compte de l’expéditeur requis.' });
      return;
    }
    const declaredNum = Number(amountPaid);
    if (!Number.isFinite(declaredNum) || declaredNum <= 0) {
      res.status(400).json({ error: 'Montant payé invalide.' });
      return;
    }

    const txNormalized = txId.trim().toUpperCase();
    const duplicateTx = queryOne<{ id: string }>(db, 'SELECT id FROM payment_proofs WHERE tx_id_normalized = ?', [txNormalized]);
    if (duplicateTx) {
      res.status(409).json({ error: 'Cet identifiant de transaction a déjà été utilisé pour une autre commande.' });
      return;
    }

    let screenshotB64: string | null = null;
    let screenshotHash: string | null = null;
    const anomalies: string[] = [];

    if (typeof screenshotDataUrl === 'string' && screenshotDataUrl.length > 0) {
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(screenshotDataUrl)) {
        res.status(400).json({ error: 'La capture doit être une image (PNG, JPG ou WebP).' });
        return;
      }
      if (screenshotDataUrl.length > 2_800_000) {
        res.status(400).json({ error: 'Image trop volumineuse (maximum ~2 Mo).' });
        return;
      }
      screenshotB64 = screenshotDataUrl;
      screenshotHash = sha256Hex(screenshotDataUrl);
      const dupImg = queryOne<{ id: string }>(db, 'SELECT id FROM payment_proofs WHERE screenshot_sha256 = ?', [screenshotHash]);
      if (dupImg) {
        anomalies.push('duplicate_screenshot');
      }
    }

    if (declaredNum < order.amount_expected) {
      anomalies.push('partial_payment');
    } else if (declaredNum > order.amount_expected) {
      anomalies.push('overpayment');
    }

    const now = new Date().toISOString();
    runSql(
      db,
      `INSERT INTO payment_proofs (id, order_id, user_id, tx_id_normalized, tx_id_raw, sender_account, amount_declared, paid_at, screenshot_b64, screenshot_sha256, anomaly_flags, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        order.id,
        user.id,
        txNormalized,
        txId.trim(),
        senderAccount.trim(),
        declaredNum,
        String(paidAt || now),
        screenshotB64,
        screenshotHash,
        JSON.stringify(anomalies),
        now,
      ]
    );
    runSql(db, "UPDATE orders SET status = 'under_review', updated_at = ? WHERE id = ?", [now, order.id]);
    persistDb();

    await sendNotificationEmail(
      db,
      user.email,
      `Preuve reçue (${order.reference_code}) — En attente de vérification`,
      `Bonjour ${user.first_name},\n\nVotre preuve de paiement (ID : ${txId.trim()}) pour la commande ${order.reference_code} a bien été enregistrée.\nStatut : En attente de vérification sur relevé réel.`
    );

    const owner = queryOne<{ email: string }>(db, "SELECT email FROM users WHERE role = 'owner' LIMIT 1");
    if (owner) {
      await sendNotificationEmail(
        db,
        owner.email,
        `[Admin Finance] Nouvelle preuve à vérifier : ${order.reference_code}`,
        `Commande ${order.reference_code} — Attendu : ${order.amount_expected} ${order.currency_chosen}, Déclaré : ${declaredNum} ${order.currency_chosen}. Anomalies : ${anomalies.join(', ') || 'aucune'}.`,
        true
      );
    }

    res.json({
      status: 'under_review',
      message: 'Paiement en attente de vérification',
      anomalies,
    });
  });

  app.get('/api/orders/:id/receipt', requireAuth, async (req: AuthedRequest, res) => {
    const order = queryOne<{
      id: string;
      reference_code: string;
      user_id: string;
      plan_id: string | null;
      pack_id: string | null;
      pack_credits: number;
      amount_expected: number;
      currency_chosen: string;
      payment_method: string;
      status: string;
      receipt_number: string | null;
      reviewed_at: string | null;
    }>(db, 'SELECT * FROM orders WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);

    if (!order || order.status !== 'approved' || !order.receipt_number) {
      res.status(404).json({ error: 'Reçu disponible uniquement après validation du paiement.' });
      return;
    }

    const proof = queryOne<{ tx_id_raw: string }>(
      db,
      'SELECT tx_id_raw FROM payment_proofs WHERE order_id = ? ORDER BY created_at DESC LIMIT 1',
      [order.id]
    );
    const plan = order.plan_id ? queryOne<PlanRecord>(db, 'SELECT * FROM plans WHERE id = ?', [order.plan_id]) : null;
    const itemLabel = plan ? `Abonnement ${plan.name}` : `Pack ${order.pack_credits} crédits`;

    const pdf = await generateReceiptPdfBuffer({
      receiptNumber: order.receipt_number,
      orderReference: order.reference_code,
      issuedAt: order.reviewed_at || new Date().toISOString(),
      customerName: `${req.user!.first_name} ${req.user!.last_name}`.trim(),
      customerEmail: req.user!.email,
      itemLabel,
      amountExpected: order.amount_expected,
      currency: order.currency_chosen,
      paymentMethod: order.payment_method,
      txId: proof?.tx_id_raw || order.reference_code,
    });

    const safeReceipt = sanitizeHeaderFilename(order.receipt_number, 'recu-nionso');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeReceipt}.pdf"`);
    res.send(pdf);
  });

  app.post('/api/orders/:id/issue', requireAuth, (req: AuthedRequest, res) => {
    const { message } = req.body || {};
    if (!message || String(message).trim().length < 5) {
      res.status(400).json({ error: 'Décrivez brièvement votre problème de paiement.' });
      return;
    }
    runSql(
      db,
      'INSERT INTO support_tickets (id, user_id, order_id, email, subject, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), req.user!.id, req.params.id, req.user!.email, 'Problème de paiement', String(message).slice(0, 1000), new Date().toISOString()]
    );
    persistDb();
    res.json({ ok: true, message: 'Signalement de paiement transmis à notre équipe.' });
  });

  // ==================== PROJECTS & ENCRYPTED VAULT ====================
  app.get('/api/projects', requireAuth, (req: AuthedRequest, res) => {
    const projects = queryAll(db, 'SELECT * FROM projects WHERE user_id = ? ORDER BY updated_at DESC', [req.user!.id]);
    res.json({ projects });
  });

  app.post('/api/projects', requireAuth, (req: AuthedRequest, res) => {
    const { name, description = '', scope = 'personal', memoryNotes = '' } = req.body || {};
    if (!name || String(name).trim().length < 2) {
      res.status(400).json({ error: 'Nom de projet requis.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    runSql(
      db,
      `INSERT INTO projects (id, user_id, name, description, scope, memory_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user!.id, String(name).trim().slice(0, 80), String(description).slice(0, 400), scope === 'professional' ? 'professional' : 'personal', String(memoryNotes).slice(0, 2000), now, now]
    );
    persistDb();
    res.json({ project: queryOne(db, 'SELECT * FROM projects WHERE id = ?', [id]) });
  });

  app.patch('/api/projects/:id', requireAuth, (req: AuthedRequest, res) => {
    const proj = queryOne(db, 'SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    if (!proj) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const { name, description, scope, memoryNotes } = req.body || {};
    runSql(
      db,
      `UPDATE projects
       SET name = COALESCE(?, name),
           description = COALESCE(?, description),
           scope = COALESCE(?, scope),
           memory_notes = COALESCE(?, memory_notes),
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        name ? String(name).trim().slice(0, 80) : null,
        typeof description === 'string' ? description.slice(0, 400) : null,
        scope === 'professional' || scope === 'personal' ? scope : null,
        typeof memoryNotes === 'string' ? memoryNotes.slice(0, 2000) : null,
        new Date().toISOString(),
        req.params.id,
        req.user!.id,
      ]
    );
    persistDb();
    res.json({ project: queryOne(db, 'SELECT * FROM projects WHERE id = ?', [req.params.id]) });
  });

  app.delete('/api/projects/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.get('/api/vault', requireAuth, (req: AuthedRequest, res) => {
    const files = queryAll(
      db,
      'SELECT id, project_id, filename, mime_type, size_bytes, sha256, share_token, share_expires_at, created_at FROM vault_files WHERE user_id = ? ORDER BY created_at DESC',
      [req.user!.id]
    );
    res.json({ files });
  });

  app.post('/api/vault/upload', requireAuth, (req: AuthedRequest, res) => {
    const { filename, mimeType = 'text/plain', contentBase64, projectId = null } = req.body || {};
    if (!filename || !contentBase64 || typeof contentBase64 !== 'string') {
      res.status(400).json({ error: 'Fichier et contenu requis.' });
      return;
    }
    const rawBuf = Buffer.from(contentBase64, 'base64');
    if (rawBuf.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'Taille maximale par fichier dans le coffre : 2 Mo.' });
      return;
    }
    const id = crypto.randomUUID();
    const safeName = path.basename(String(filename)).slice(0, 120);
    const encryptedBlob = encryptString(contentBase64);
    const hash = sha256Hex(rawBuf);

    runSql(
      db,
      `INSERT INTO vault_files (id, user_id, project_id, filename, mime_type, size_bytes, sha256, encrypted_blob_b64, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user!.id, projectId, safeName, String(mimeType).slice(0, 80), rawBuf.length, hash, encryptedBlob, new Date().toISOString()]
    );
    persistDb();
    res.json({
      file: { id, filename: safeName, mime_type: mimeType, size_bytes: rawBuf.length, sha256: hash },
    });
  });

  app.get('/api/vault/:id/download', requireAuth, (req: AuthedRequest, res) => {
    const file = queryOne<{ filename: string; mime_type: string; encrypted_blob_b64: string }>(
      db,
      'SELECT filename, mime_type, encrypted_blob_b64 FROM vault_files WHERE id = ? AND user_id = ?',
      [req.params.id, req.user!.id]
    );
    if (!file) {
      res.status(404).json({ error: 'Fichier introuvable dans votre coffre.' });
      return;
    }
    const contentB64 = decryptString(file.encrypted_blob_b64);
    if (!contentB64) {
      res.status(500).json({ error: 'Impossible de déchiffrer ce fichier (clé session modifiée).' });
      return;
    }
    res.json({ filename: file.filename, mimeType: file.mime_type, contentBase64: contentB64 });
  });

  app.post('/api/vault/:id/share', requireAuth, (req: AuthedRequest, res) => {
    const hours = Math.min(168, Math.max(1, Number(req.body?.hours || 24)));
    const file = queryOne(db, 'SELECT id FROM vault_files WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    if (!file) {
      res.status(404).json({ error: 'Fichier introuvable.' });
      return;
    }
    const token = crypto.randomBytes(16).toString('base64url');
    const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
    runSql(db, 'UPDATE vault_files SET share_token = ?, share_expires_at = ? WHERE id = ?', [token, expiresAt, req.params.id]);
    persistDb();
    res.json({ shareToken: token, shareUrl: `/api/vault/shared/${token}`, expiresAt });
  });

  app.get('/api/vault/shared/:token', (req, res) => {
    const file = queryOne<{ filename: string; mime_type: string; encrypted_blob_b64: string; share_expires_at: string | null }>(
      db,
      'SELECT filename, mime_type, encrypted_blob_b64, share_expires_at FROM vault_files WHERE share_token = ?',
      [req.params.token]
    );
    if (!file || !file.share_expires_at || new Date(file.share_expires_at).getTime() < Date.now()) {
      res.status(404).json({ error: 'Lien expiré ou inexistant.' });
      return;
    }
    const contentB64 = decryptString(file.encrypted_blob_b64);
    if (!contentB64) {
      res.status(500).json({ error: 'Fichier illisible.' });
      return;
    }
    const buf = Buffer.from(contentB64, 'base64');
    const safeMime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(file.mime_type) ? file.mime_type : 'application/octet-stream';
    const safeFilename = sanitizeHeaderFilename(file.filename, 'document');
    res.setHeader('Content-Type', safeMime);
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.send(buf);
  });

  app.delete('/api/vault/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM vault_files WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  // ==================== ADMIN CONSOLE ====================
  app.get('/api/admin/overview', requireAuth, requireAdmin, (_req, res) => {
    const usersCount = queryOne<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM users')?.c || 0;
    const paidUsersCount = queryOne<{ c: number }>(db, "SELECT COUNT(*) AS c FROM users WHERE plan_id != 'free'")?.c || 0;
    const pendingOrdersCount = queryOne<{ c: number }>(db, "SELECT COUNT(*) AS c FROM orders WHERE status = 'under_review'")?.c || 0;
    const revenueUsd = queryOne<{ s: number | null }>(db, "SELECT SUM(amount_usd) AS s FROM orders WHERE status = 'approved'")?.s || 0;
    const rejectedCount = queryOne<{ c: number }>(db, "SELECT COUNT(*) AS c FROM orders WHERE status = 'rejected'")?.c || 0;
    const totalDecided = queryOne<{ c: number }>(db, "SELECT COUNT(*) AS c FROM orders WHERE status IN ('approved','rejected')")?.c || 0;
    const rejectionRate = totalDecided > 0 ? Math.round((rejectedCount / totalDecided) * 100) : 0;

    const providerStats = getProviderStats(db);
    const reports = queryAll(db, 'SELECT * FROM content_reports ORDER BY created_at DESC LIMIT 30');
    const outbox = queryAll(db, 'SELECT id, to_email, subject, status, created_at FROM email_outbox ORDER BY created_at DESC LIMIT 30');
    const users = queryAll(
      db,
      'SELECT id, email, first_name, role, plan_id, credits_balance, bonus_credits, free_messages_used, is_frozen, rejection_count, created_at FROM users ORDER BY created_at DESC LIMIT 100'
    );

    res.json({
      kpis: {
        usersCount,
        paidUsersCount,
        pendingOrdersCount,
        revenueUsd,
        rejectionRate,
      },
      providerStats,
      reports,
      outbox,
      users,
      config: {
        cdfRate: getConfigValue(db, 'cdf_rate', '2850'),
        verificationDelayText: getConfigValue(db, 'verification_delay_text', ''),
        graceDays: getConfigValue(db, 'grace_days', '3'),
        orderExpiryHours: getConfigValue(db, 'order_expiry_hours', '2'),
        promoOkapiEnd: getConfigValue(db, 'promo_okapi_end', ''),
        providerDailyBudgets: safeJsonParse<Record<string, number>>(getConfigValue(db, 'provider_daily_budgets', '{}'), {}),
      },
    });
  });

  app.get('/api/admin/orders', requireAuth, requireAdmin, (_req, res) => {
    const orders = queryAll(
      db,
      `SELECT o.*, u.email AS customer_email, u.first_name AS customer_name,
              p.tx_id_raw, p.sender_account, p.amount_declared, p.paid_at, p.screenshot_b64, p.anomaly_flags
       FROM orders o
       JOIN users u ON u.id = o.user_id
       LEFT JOIN payment_proofs p ON p.order_id = o.id
       ORDER BY o.created_at DESC
       LIMIT 100`
    );
    res.json({ orders });
  });

  async function finalizeApprovedOrder(params: {
    order: {
      id: string;
      reference_code: string;
      user_id: string;
      order_type: string;
      plan_id: string | null;
      pack_credits: number;
      amount_usd: number;
      amount_expected: number;
      currency_chosen: string;
      status: string;
    };
    actorId: string;
    actorEmail: string;
    ipAddress: string;
    sourceLabel: string;
  }): Promise<{ receiptNumber: string } | null> {
    const { order } = params;
    const customer = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [order.user_id]);
    if (!customer) return null;

    const receiptNumber = allocateNextReceiptNumber(db);
    const now = new Date().toISOString();

    if (order.order_type === 'plan' && order.plan_id) {
      const plan = queryOne<PlanRecord>(db, 'SELECT * FROM plans WHERE id = ?', [order.plan_id]);
      if (plan) {
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
        const graceDays = Number(getConfigValue(db, 'grace_days', '3')) || 3;
        const graceUntil = new Date(Date.now() + (30 + graceDays) * 24 * 60 * 60 * 1000).toISOString();

        runSql(
          db,
          'UPDATE users SET plan_id = ?, credits_balance = ?, credits_monthly_allowance = ?, plan_expires_at = ?, grace_until = ? WHERE id = ?',
          [plan.id, plan.credits_monthly, plan.credits_monthly, expiresAt, graceUntil, customer.id]
        );
        runSql(
          db,
          `INSERT INTO credit_ledger (id, user_id, delta, balance_after, reason, ref_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [crypto.randomUUID(), customer.id, plan.credits_monthly, plan.credits_monthly + customer.bonus_credits, `Activation offre ${plan.name}`, order.reference_code, now]
        );
      }
    } else if (order.order_type === 'pack' && order.pack_credits > 0) {
      atomicGrantCredits(db, customer.id, order.pack_credits, true, `Pack ${order.pack_credits} crédits`, order.reference_code);
    }

    const proof = queryOne<{ amount_declared: number }>(db, 'SELECT amount_declared FROM payment_proofs WHERE order_id = ?', [order.id]);
    if (proof && proof.amount_declared > order.amount_expected) {
      const surplusRatio = (proof.amount_declared - order.amount_expected) / order.amount_expected;
      const surplusCredits = Math.max(10, Math.round(surplusRatio * 500));
      atomicGrantCredits(db, customer.id, surplusCredits, true, `Surplus paiement (${order.reference_code})`, order.reference_code);
    }

    runSql(
      db,
      "UPDATE orders SET status = 'approved', reviewed_by = ?, reviewed_at = ?, receipt_number = ?, updated_at = ? WHERE id = ?",
      [params.actorId, now, receiptNumber, now, order.id]
    );
    logAudit(
      db,
      params.actorId,
      params.actorEmail,
      'ORDER_APPROVED',
      'order',
      order.id,
      `${params.sourceLabel} ${order.reference_code}, receipt ${receiptNumber}`,
      params.ipAddress
    );

    // Phase 4: Referral reward after referred user's FIRST approved paid order (monthly cap: 10/month)
    const pendingRef = queryOne<{ id: string; referrer_id: string; reward_credits: number }>(
      db,
      "SELECT id, referrer_id, reward_credits FROM referrals WHERE referred_user_id = ? AND status = 'pending'",
      [customer.id]
    );
    if (pendingRef && pendingRef.referrer_id !== customer.id) {
      const monthPrefix = now.slice(0, 7);
      const monthCount = queryOne<{ c: number }>(
        db,
        "SELECT COUNT(*) AS c FROM referrals WHERE referrer_id = ? AND status = 'rewarded' AND rewarded_at LIKE ?",
        [pendingRef.referrer_id, `${monthPrefix}%`]
      );
      if ((monthCount?.c ?? 0) < 10) {
        const reward = pendingRef.reward_credits || 100;
        atomicGrantCredits(db, pendingRef.referrer_id, reward, true, `Bonus parrainage (${customer.first_name})`, order.reference_code);
        atomicGrantCredits(db, customer.id, reward, true, 'Bonus filleul (1er paiement validé)', order.reference_code);
        runSql(db, "UPDATE referrals SET status = 'rewarded', rewarded_at = ? WHERE id = ?", [now, pendingRef.id]);
        logAudit(db, 'system', 'system@nionso.local', 'REFERRAL_REWARDED', 'referral', pendingRef.id, `+${reward} cr. chacun`, params.ipAddress);
      }
    }

    persistDb();

    await sendNotificationEmail(
      db,
      customer.email,
      `Paiement validé · Reçu ${receiptNumber} (${order.reference_code})`,
      `Bonjour ${customer.first_name},\n\nVotre paiement pour la commande ${order.reference_code} a été validé (${params.sourceLabel}).\nVotre reçu officiel ${receiptNumber} est disponible en PDF dans votre espace Abonnement.`
    );

    return { receiptNumber };
  }

  app.post('/api/admin/orders/:id/approve', requireAuth, requireAdmin2FA, async (req: AuthedRequest, res) => {
    const order = queryOne<{
      id: string;
      reference_code: string;
      user_id: string;
      order_type: string;
      plan_id: string | null;
      pack_credits: number;
      amount_usd: number;
      amount_expected: number;
      currency_chosen: string;
      status: string;
    }>(db, 'SELECT * FROM orders WHERE id = ?', [req.params.id]);

    if (!order || order.status !== 'under_review') {
      res.status(400).json({ error: 'Cette commande n’est pas en attente de vérification.' });
      return;
    }

    const result = await finalizeApprovedOrder({
      order,
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      ipAddress: getClientIp(req),
      sourceLabel: 'Relevé réel vérifié',
    });

    if (!result) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }
    res.json({ ok: true, receiptNumber: result.receiptNumber });
  });

  app.post('/api/admin/orders/:id/reject', requireAuth, requireAdmin2FA, async (req: AuthedRequest, res) => {
    const { reason } = req.body || {};
    if (!reason || String(reason).trim().length < 4) {
      res.status(400).json({ error: 'Motif de rejet obligatoire.' });
      return;
    }
    const order = queryOne<{ id: string; reference_code: string; user_id: string; status: string }>(
      db,
      'SELECT id, reference_code, user_id, status FROM orders WHERE id = ?',
      [req.params.id]
    );
    if (!order || order.status !== 'under_review') {
      res.status(400).json({ error: 'Commande non éligible au rejet.' });
      return;
    }

    const now = new Date().toISOString();
    runSql(
      db,
      "UPDATE orders SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ? WHERE id = ?",
      [String(reason).trim(), req.user!.id, now, now, order.id]
    );
    runSql(db, 'UPDATE users SET rejection_count = rejection_count + 1 WHERE id = ?', [order.user_id]);

    const customer = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [order.user_id]);
    if (customer && customer.rejection_count >= 3) {
      runSql(db, 'UPDATE users SET is_frozen = 1 WHERE id = ?', [customer.id]);
    }
    logAudit(db, req.user!.id, req.user!.email, 'ORDER_REJECTED', 'order', order.id, `Rejected ${order.reference_code}: ${reason}`, getClientIp(req));
    persistDb();

    if (customer) {
      await sendNotificationEmail(
        db,
        customer.email,
        `Paiement rejeté (${order.reference_code}) — NIONSO IA Studio`,
        `Bonjour ${customer.first_name},\n\nVotre déclaration de paiement pour ${order.reference_code} n'a pas pu être validée.\nMotif : ${reason}\nVous pouvez soumettre une preuve corrigée ou contacter le support.`
      );
    }

    res.json({ ok: true });
  });

  app.post('/api/admin/orders/:id/refund', requireAuth, requireAdmin2FA, async (req: AuthedRequest, res) => {
    const { reason = 'Remboursement accordé' } = req.body || {};
    const order = queryOne<{
      id: string;
      reference_code: string;
      user_id: string;
      plan_id: string | null;
      pack_credits: number;
      status: string;
    }>(db, 'SELECT * FROM orders WHERE id = ?', [req.params.id]);

    if (!order || order.status !== 'approved') {
      res.status(400).json({ error: 'Seule une commande validée peut être remboursée.' });
      return;
    }

    const customer = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [order.user_id]);
    if (customer) {
      if (order.plan_id) {
        const plan = queryOne<PlanRecord>(db, 'SELECT credits_monthly FROM plans WHERE id = ?', [order.plan_id]);
        const deduct = Math.min(customer.credits_balance, plan?.credits_monthly || 0);
        if (deduct > 0) {
          atomicDebitCredits(db, customer.id, deduct, `Remboursement ${order.reference_code}`, order.reference_code);
        }
        runSql(db, "UPDATE users SET plan_id = 'free', credits_monthly_allowance = 0 WHERE id = ?", [customer.id]);
      } else if (order.pack_credits > 0) {
        const deduct = Math.min(customer.bonus_credits, order.pack_credits);
        if (deduct > 0) {
          runSql(db, 'UPDATE users SET bonus_credits = bonus_credits - ? WHERE id = ?', [deduct, customer.id]);
        }
      }
    }

    const now = new Date().toISOString();
    runSql(db, "UPDATE orders SET status = 'refunded', rejection_reason = ?, reviewed_by = ?, updated_at = ? WHERE id = ?", [
      String(reason),
      req.user!.id,
      now,
      order.id,
    ]);
    logAudit(db, req.user!.id, req.user!.email, 'ORDER_REFUNDED', 'order', order.id, `Refunded ${order.reference_code}: ${reason}`, getClientIp(req));
    persistDb();

    res.json({ ok: true });
  });

  app.get('/api/admin/payment-accounts', requireAuth, requireAdmin2FA, (_req, res) => {
    const methods: PaymentMethodId[] = ['mpesa', 'illicocash', 'airtel', 'rawbank'];
    const accounts = methods.map((m) => activePaymentProvider.getInstructions(db, m));
    res.json({ accounts });
  });

  // ULTRA SENSITIVE (Section 8.2): Re-authentication + 2FA + Audit Log + Email Alert BEFORE & AFTER change
  app.put('/api/admin/payment-accounts', requireAuth, requireAdmin2FA, async (req: AuthedRequest, res) => {
    const { method, accountValue, holderName, currency = 'USD', currentPassword } = req.body || {};
    const validMethods: PaymentMethodId[] = ['mpesa', 'illicocash', 'airtel', 'rawbank'];
    if (!validMethods.includes(method)) {
      res.status(400).json({ error: 'Méthode invalide.' });
      return;
    }

    const userRow = queryOne<{ password_hash: string }>(db, 'SELECT password_hash FROM users WHERE id = ?', [req.user!.id]);
    if (!userRow || !verifyPassword(String(currentPassword || ''), userRow.password_hash)) {
      res.status(403).json({ error: 'Réauthentification par mot de passe requise.' });
      return;
    }

    const owner = queryOne<{ email: string }>(db, "SELECT email FROM users WHERE role = 'owner' LIMIT 1");
    if (owner) {
      await sendNotificationEmail(
        db,
        owner.email,
        `[ALERTE SÉCURITÉ] Modification en cours d'un compte de réception (${method})`,
        `Action initiée par ${req.user!.email} depuis ${getClientIp(req)} à ${new Date().toISOString()}.`,
        true
      );
    }

    updateReceivingAccount(db, method, String(accountValue || ''), String(holderName || ''), String(currency), req.user!.id);
    logAudit(
      db,
      req.user!.id,
      req.user!.email,
      'PAYMENT_ACCOUNT_UPDATED',
      'payment_account',
      method,
      `Updated receiving account metadata for ${method}`,
      getClientIp(req)
    );

    if (owner) {
      await sendNotificationEmail(
        db,
        owner.email,
        `[ALERTE SÉCURITÉ] Compte de réception modifié (${method})`,
        `Le compte de réception ${method} a été mis à jour avec succès par ${req.user!.email}. Vérifiez le journal d'audit si vous n'êtes pas à l'origine de cette action.`,
        true
      );
    }

    res.json({ ok: true });
  });

  app.put('/api/admin/config', requireAuth, requireAdmin2FA, (req: AuthedRequest, res) => {
    const { cdfRate, verificationDelayText, graceDays, orderExpiryHours, promoOkapiEnd, providerDailyBudgets } = req.body || {};
    if (cdfRate && Number(cdfRate) > 0) setConfigValue(db, 'cdf_rate', String(Number(cdfRate)));
    if (typeof verificationDelayText === 'string') setConfigValue(db, 'verification_delay_text', verificationDelayText.slice(0, 300));
    if (graceDays !== undefined) setConfigValue(db, 'grace_days', String(Math.max(0, Number(graceDays))));
    if (orderExpiryHours !== undefined) setConfigValue(db, 'order_expiry_hours', String(Math.max(1, Number(orderExpiryHours))));
    if (typeof promoOkapiEnd === 'string') setConfigValue(db, 'promo_okapi_end', promoOkapiEnd.slice(0, 40));
    if (providerDailyBudgets && typeof providerDailyBudgets === 'object') {
      setConfigValue(db, 'provider_daily_budgets', JSON.stringify(providerDailyBudgets));
    }
    logAudit(db, req.user!.id, req.user!.email, 'CONFIG_UPDATED', 'system_config', 'global', 'System parameters updated', getClientIp(req));
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:id/freeze', requireAuth, requireAdmin2FA, (req: AuthedRequest, res) => {
    const { frozen } = req.body || {};
    runSql(db, 'UPDATE users SET is_frozen = ? WHERE id = ?', [frozen ? 1 : 0, req.params.id]);
    logAudit(db, req.user!.id, req.user!.email, frozen ? 'USER_FROZEN' : 'USER_UNFROZEN', 'user', req.params.id, 'Account freeze status updated', getClientIp(req));
    persistDb();
    res.json({ ok: true });
  });

  app.get('/api/admin/audit-logs', requireAuth, requireAdmin, (_req, res) => {
    const logs = queryAll(db, 'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 150');
    res.json({ logs });
  });

  app.get('/api/admin/accounting.csv', requireAuth, requireAdmin, (_req, res) => {
    const orders = queryAll<{
      reference_code: string;
      receipt_number: string | null;
      order_type: string;
      amount_usd: number;
      currency_chosen: string;
      amount_expected: number;
      payment_method: string;
      status: string;
      created_at: string;
      reviewed_at: string | null;
    }>(db, 'SELECT * FROM orders ORDER BY created_at DESC');

    const lines = [
      'reference_code,receipt_number,order_type,amount_usd,currency_chosen,amount_expected,payment_method,status,created_at,reviewed_at',
      ...orders.map((o) =>
        [
          escapeCsvCell(o.reference_code),
          escapeCsvCell(o.receipt_number || ''),
          escapeCsvCell(o.order_type),
          escapeCsvCell(o.amount_usd),
          escapeCsvCell(o.currency_chosen),
          escapeCsvCell(o.amount_expected),
          escapeCsvCell(o.payment_method),
          escapeCsvCell(o.status),
          escapeCsvCell(o.created_at),
          escapeCsvCell(o.reviewed_at || ''),
        ].join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nionso-comptabilite.csv"');
    res.send(lines.join('\n'));
  });

  // ==================== PHASE 2: STUDIOS (TEXT, RESEARCH, DATA, IMAGE, DESIGN, VOICE) ====================
  const reserveStudioQuota = (
    req: AuthedRequest,
    res: Response,
    opts: { allowFreeText: boolean; creditCost: number; reason: string; refId: string }
  ): { ok: boolean; isFree: boolean; charged: number } => {
    const user = req.user!;
    if (user.email_verified !== 1) {
      res.status(403).json({ error: 'Vérifiez votre e-mail pour utiliser les studios.' });
      return { ok: false, isFree: false, charged: 0 };
    }
    const rl = checkRateLimit(`studio:${user.id}`, 30, 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Limite de fréquence atteinte. Patientez ${rl.retryAfterSec}s.` });
      return { ok: false, isFree: false, charged: 0 };
    }

    const isFree = user.plan_id === 'free';
    if (isFree) {
      if (!opts.allowFreeText) {
        res.status(402).json({
          code: 'FREE_LIMIT_REACHED',
          error: 'L’offre Free est réservée aux essais texte (7 messages). Choisissez une offre dès 9 $/mois pour Image et Voix.',
        });
        return { ok: false, isFree: true, charged: 0 };
      }
      const ip = getClientIp(req);
      const deviceKey = `device:${req.deviceId || 'web'}`;
      const ipKey = `ip:${ip}`;
      const devQuota = queryOne<{ free_messages_used: number }>(db, 'SELECT free_messages_used FROM device_quotas WHERE quota_key = ?', [deviceKey]);
      const ipQuota = queryOne<{ free_messages_used: number }>(db, 'SELECT free_messages_used FROM device_quotas WHERE quota_key = ?', [ipKey]);
      if (user.free_messages_used >= 7 || (devQuota?.free_messages_used ?? 0) >= 7 || (ipQuota?.free_messages_used ?? 0) >= 7) {
        res.status(402).json({
          code: 'FREE_LIMIT_REACHED',
          error: 'Vos 7 messages d’essai gratuits sont terminés. Choisissez une offre pour continuer.',
        });
        return { ok: false, isFree: true, charged: 0 };
      }
      const now = new Date().toISOString();
      runSql(db, 'UPDATE users SET free_messages_used = free_messages_used + 1 WHERE id = ?', [user.id]);
      for (const qk of [deviceKey, ipKey]) {
        const existingQ = queryOne(db, 'SELECT quota_key FROM device_quotas WHERE quota_key = ?', [qk]);
        if (existingQ) {
          runSql(db, 'UPDATE device_quotas SET free_messages_used = free_messages_used + 1, last_used_at = ? WHERE quota_key = ?', [now, qk]);
        } else {
          runSql(db, 'INSERT INTO device_quotas (quota_key, free_messages_used, last_used_at) VALUES (?, 1, ?)', [qk, now]);
        }
      }
      persistDb();
      return { ok: true, isFree: true, charged: 0 };
    }

    const debit = atomicDebitCredits(db, user.id, opts.creditCost, opts.reason, opts.refId);
    if (!debit.ok) {
      res.status(402).json({ code: 'INSUFFICIENT_CREDITS', error: 'Crédits insuffisants' });
      return { ok: false, isFree: false, charged: 0 };
    }
    return { ok: true, isFree: false, charged: opts.creditCost };
  };

  const refundStudioQuota = (userId: string, isFree: boolean, charged: number, reason: string, refId: string) => {
    if (isFree) {
      runSql(db, 'UPDATE users SET free_messages_used = MAX(0, free_messages_used - 1) WHERE id = ?', [userId]);
      persistDb();
    } else if (charged > 0) {
      atomicGrantCredits(db, userId, charged, false, reason, refId);
    }
  };

  const getProjectMemoryForUser = (userId: string, projectId?: string | null): string => {
    if (!projectId) return '';
    const p = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [projectId, userId]);
    return p?.memory_notes || '';
  };

  const saveStudioArtifact = (params: {
    userId: string;
    projectId?: string | null;
    studio: string;
    title: string;
    format: string;
    contentText?: string;
    contentJson?: unknown;
    assetDataUrl?: string;
    modelUsed: string;
    providerUsed: string;
    creditsCost: number;
  }) => {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    runSql(
      db,
      `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, content_json, asset_data_url, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        id,
        params.userId,
        params.projectId || null,
        params.studio,
        params.title.slice(0, 140),
        params.format,
        params.contentText || '',
        JSON.stringify(params.contentJson ?? {}),
        params.assetDataUrl || '',
        params.modelUsed,
        params.providerUsed,
        params.creditsCost,
        now,
        now,
      ]
    );
    persistDb();
    return id;
  };

  // List & manage studio artifacts (history + save to Vault)
  app.get('/api/studios/artifacts', requireAuth, (req: AuthedRequest, res) => {
    const studio = typeof req.query.studio === 'string' ? req.query.studio : '';
    const rows = studio
      ? queryAll(
          db,
          'SELECT id, project_id, studio, title, format, content_text, content_json, asset_data_url, model_used, provider_used, credits_cost, created_at, updated_at FROM studio_artifacts WHERE user_id = ? AND studio = ? ORDER BY updated_at DESC LIMIT 30',
          [req.user!.id, studio]
        )
      : queryAll(
          db,
          'SELECT id, project_id, studio, title, format, content_text, content_json, asset_data_url, model_used, provider_used, credits_cost, created_at, updated_at FROM studio_artifacts WHERE user_id = ? ORDER BY updated_at DESC LIMIT 40',
          [req.user!.id]
        );
    res.json({ artifacts: rows });
  });

  app.post('/api/studios/artifacts', requireAuth, (req: AuthedRequest, res) => {
    const { studio, title, format = 'text', contentText = '', contentJson = {}, assetDataUrl = '', projectId = null } = req.body || {};
    if (!studio || !title) {
      res.status(400).json({ error: 'Studio et titre requis.' });
      return;
    }
    const id = saveStudioArtifact({
      userId: req.user!.id,
      projectId,
      studio: String(studio).slice(0, 32),
      title: String(title),
      format: String(format).slice(0, 24),
      contentText: String(contentText).slice(0, 120000),
      contentJson,
      assetDataUrl: String(assetDataUrl).slice(0, 2_000_000),
      modelUsed: 'manual_edit',
      providerUsed: 'nionso',
      creditsCost: 0,
    });
    res.status(201).json({ id });
  });

  app.delete('/api/studios/artifacts/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM studio_artifacts WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.post('/api/studios/artifacts/:id/vault', requireAuth, (req: AuthedRequest, res) => {
    const art = queryOne<{ id: string; project_id: string | null; studio: string; title: string; format: string; content_text: string; asset_data_url: string }>(
      db,
      'SELECT * FROM studio_artifacts WHERE id = ? AND user_id = ?',
      [req.params.id, req.user!.id]
    );
    if (!art) {
      res.status(404).json({ error: 'Production introuvable.' });
      return;
    }
    const payload = art.asset_data_url || art.content_text || '';
    const buf = Buffer.from(payload, 'utf8');
    const encrypted = encryptString(buf.toString('base64'));
    const vaultId = crypto.randomUUID();
    const ext = art.format === 'svg' ? 'svg' : art.format === 'wav' ? 'txt' : 'txt';
    const filename = `${art.studio}-${art.title.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 36)}.${ext}`;
    runSql(
      db,
      `INSERT INTO vault_files (id, user_id, project_id, filename, mime_type, size_bytes, sha256, encrypted_blob_b64, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [vaultId, req.user!.id, art.project_id, filename, 'text/plain; charset=utf-8', buf.length, sha256Hex(buf), encrypted, new Date().toISOString()]
    );
    persistDb();
    res.status(201).json({ vaultFileId: vaultId, filename });
  });

  // Export PDF / Word-compatible DOC
  app.post('/api/studios/export/pdf', requireAuth, async (req: AuthedRequest, res) => {
    const { title = 'Document NIONSO', studio = 'Text', content = '', modelUsed = 'NIONSO' } = req.body || {};
    const pdf = await buildTextArtifactPdfBuffer({
      title: String(title),
      studio: String(studio),
      content: String(content).slice(0, 80000),
      modelUsed: String(modelUsed),
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="nionso-document.pdf"');
    res.send(pdf);
  });

  app.post('/api/studios/export/doc', requireAuth, (req: AuthedRequest, res) => {
    const { title = 'Document NIONSO', content = '' } = req.body || {};
    const safeTitle = String(title).replace(/[<>&]/g, '');
    const safeBody = String(content)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
    const htmlDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${safeTitle}</title></head><body style="font-family:Calibri,Arial,sans-serif;line-height:1.6;"><h1>${safeTitle}</h1><div>${safeBody}</div><hr/><p style="font-size:11px;color:#666;">Généré par NIONSO IA Studio · Himara Group</p></body></html>`;
    res.setHeader('Content-Type', 'application/msword; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nionso-document.doc"');
    res.send(htmlDoc);
  });

  // 1) TEXT STUDIO
  app.post('/api/studios/text', requireAuth, async (req: AuthedRequest, res) => {
    const { prompt, mode = 'article', sourceText = '', tone = '', targetLang = '', length = '', projectId = null } = req.body || {};
    if (!prompt || String(prompt).trim().length < 2) {
      res.status(400).json({ error: 'Consigne requise.' });
      return;
    }
    const safety = checkProhibitedContent(`${prompt}\n${sourceText}`);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: true, creditCost: 1, reason: `Text Studio (${mode})`, refId });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const result = await runTextStudio({
        apiKey,
        mode: String(mode),
        prompt: String(prompt),
        sourceText: String(sourceText),
        tone: String(tone),
        targetLang: String(targetLang),
        length: String(length),
        projectMemory: getProjectMemoryForUser(req.user!.id, projectId),
        userLang: req.user!.preferred_lang || 'fr',
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'text',
        title: String(prompt).slice(0, 64),
        format: 'markdown',
        contentText: result.text,
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Text Studio', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Text Studio.') });
    }
  });

  // 2) RESEARCH STUDIO
  app.post('/api/studios/research', requireAuth, async (req: AuthedRequest, res) => {
    const { query, urls = [], projectId = null } = req.body || {};
    if (!query || String(query).trim().length < 3) {
      res.status(400).json({ error: 'Question de recherche requise.' });
      return;
    }
    const safety = checkProhibitedContent(String(query));
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: true, creditCost: 2, reason: 'Research Studio (recherche vérifiée)', refId });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const result = await runResearchStudio({
        apiKey,
        query: String(query),
        urls: Array.isArray(urls) ? urls.map(String) : [],
        projectMemory: getProjectMemoryForUser(req.user!.id, projectId),
        userLang: req.user!.preferred_lang || 'fr',
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'research',
        title: String(query).slice(0, 64),
        format: 'markdown',
        contentText: result.reportMarkdown,
        contentJson: { sources: result.sources },
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Research Studio', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Research Studio.') });
    }
  });

  // 3) DATA STUDIO (Deterministic CSV/XLSX/JSON parse + AI analysis)
  app.post('/api/studios/data/parse', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const { format, rawText, fileBase64 } = req.body || {};
      let rows: Record<string, unknown>[] = [];
      if (format === 'xlsx' && typeof fileBase64 === 'string') {
        rows = await parseXlsxBase64ToRows(fileBase64);
      } else if ((format === 'csv' || format === 'json') && typeof rawText === 'string') {
        rows = parseCsvOrJsonToRows(rawText, format);
      } else {
        res.status(400).json({ error: 'Format supporté : CSV, XLSX ou JSON.' });
        return;
      }
      if (rows.length === 0) {
        res.status(400).json({ error: 'Aucune ligne exploitable détectée dans ce fichier.' });
        return;
      }
      const stats = computeDeterministicStats(rows.slice(0, 2000));
      res.json({ stats });
    } catch (err) {
      res.status(400).json({ error: toPublicErrorMessage(err, 'Impossible de lire ce jeu de données.') });
    }
  });

  app.post('/api/studios/data/analyze', requireAuth, async (req: AuthedRequest, res) => {
    const { stats, question = '', projectId = null } = req.body || {};
    if (!stats || !Array.isArray(stats.columns)) {
      res.status(400).json({ error: 'Statistiques du jeu de données requises.' });
      return;
    }
    const safety = checkProhibitedContent(String(question));
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: true, creditCost: 2, reason: 'Data Studio (analyse)', refId });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const result = await runDataStudio({
        apiKey,
        stats,
        question: String(question),
        userLang: req.user!.preferred_lang || 'fr',
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'data',
        title: (String(question) || 'Rapport Data Studio').slice(0, 64),
        format: 'json',
        contentText: result.summary,
        contentJson: result,
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Data Studio', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Data Studio.') });
    }
  });

  // 4) IMAGE STUDIO (Paid plans only per Section 7.1)
  app.post('/api/studios/image', requireAuth, async (req: AuthedRequest, res) => {
    const { mode = 'generate', prompt, style = '', aspectRatio = '1:1', referenceImageBase64, referenceMimeType, projectId = null } = req.body || {};
    if (!prompt && mode !== 'analyze') {
      res.status(400).json({ error: 'Description visuelle requise.' });
      return;
    }
    const safety = checkProhibitedContent(`${prompt || ''}`);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const creditCost = mode === 'analyze' ? 2 : 10;
    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: false, creditCost, reason: `Image Studio (${mode})`, refId });
    if (!quota.ok) return;

    try {
      const geminiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const openaiKey = getUserByokKey(db, req.user!.id, 'openai') || '';
      const result = await runImageStudio({
        geminiKey,
        openaiKey,
        mode: mode === 'analyze' ? 'analyze' : 'generate',
        prompt: String(prompt || ''),
        style: String(style),
        aspectRatio,
        referenceImageBase64: typeof referenceImageBase64 === 'string' ? referenceImageBase64 : undefined,
        referenceMimeType: typeof referenceMimeType === 'string' ? referenceMimeType : undefined,
        userLang: req.user!.preferred_lang || 'fr',
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'image',
        title: result.title || 'Création Image',
        format: result.kind === 'vector_svg' ? 'svg' : result.kind === 'raster' ? 'png' : 'text',
        contentText: result.svgMarkup || result.analysisText || '',
        assetDataUrl: result.imageDataUrl || '',
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, aiLabeled: true, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Image Studio', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Image Studio.') });
    }
  });

  // 5) DESIGN STUDIO
  app.post('/api/studios/design', requireAuth, async (req: AuthedRequest, res) => {
    const { designType = 'brand_identity', prompt, projectId = null } = req.body || {};
    if (!prompt || String(prompt).trim().length < 3) {
      res.status(400).json({ error: 'Brief créatif requis.' });
      return;
    }
    const safety = checkProhibitedContent(String(prompt));
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: true, creditCost: 2, reason: `Design Studio (${designType})`, refId });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const result = await runDesignStudio({
        apiKey,
        designType,
        prompt: String(prompt),
        projectMemory: getProjectMemoryForUser(req.user!.id, projectId),
        userLang: req.user!.preferred_lang || 'fr',
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'design',
        title: result.title,
        format: 'json',
        contentText: result.svgPreview,
        contentJson: result,
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Design Studio', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Design Studio.') });
    }
  });

  // 6) VOICE STUDIO (TTS & Audio Transcription — Paid plans only per Section 7.1)
  app.post('/api/studios/voice/tts', requireAuth, async (req: AuthedRequest, res) => {
    const { mode = 'single', text, voiceName = 'Kore', style = '', speaker1Name, speaker1Text, speaker2Name, speaker2Text, projectId = null } = req.body || {};
    const combinedText = `${text || ''} ${speaker1Text || ''} ${speaker2Text || ''}`.trim();
    if (!combinedText) {
      res.status(400).json({ error: 'Texte vocal requis.' });
      return;
    }
    const safety = checkProhibitedContent(combinedText);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const creditCost = mode === 'podcast' ? 5 : 3;
    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: false, creditCost, reason: `Voice Studio TTS (${mode})`, refId });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const result = await runVoiceTTS({
        apiKey,
        mode: mode === 'podcast' ? 'podcast' : 'single',
        text: String(text || ''),
        voiceName: String(voiceName),
        style: String(style),
        speaker1Name: speaker1Name ? String(speaker1Name) : undefined,
        speaker1Text: speaker1Text ? String(speaker1Text) : undefined,
        speaker2Name: speaker2Name ? String(speaker2Name) : undefined,
        speaker2Text: speaker2Text ? String(speaker2Text) : undefined,
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'voice',
        title: `Audio · ${combinedText.slice(0, 48)}`,
        format: 'wav',
        contentText: combinedText,
        assetDataUrl: result.audioDataUrl.slice(0, 1_800_000),
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, aiLabeled: true, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Voice TTS', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur synthèse vocale.') });
    }
  });

  app.post('/api/studios/voice/transcribe', requireAuth, async (req: AuthedRequest, res) => {
    const { audioBase64, mimeType = 'audio/webm', task = 'transcribe', projectId = null } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Fichier ou enregistrement audio requis.' });
      return;
    }

    const refId = crypto.randomUUID();
    const quota = reserveStudioQuota(req, res, { allowFreeText: false, creditCost: 2, reason: 'Voice Studio (transcription)', refId });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, req.user!.id, 'google') || process.env.GEMINI_API_KEY || '';
      const result = await runVoiceTranscribe({
        apiKey,
        audioBase64,
        mimeType: String(mimeType),
        task,
      });
      const artifactId = saveStudioArtifact({
        userId: req.user!.id,
        projectId,
        studio: 'voice',
        title: `Transcription · ${new Date().toLocaleDateString('fr-FR')}`,
        format: 'text',
        contentText: result.transcript,
        modelUsed: result.model,
        providerUsed: result.provider,
        creditsCost: quota.charged,
      });
      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [req.user!.id])!;
      res.json({ ...result, artifactId, user: sanitizeUser(freshUser) });
    } catch (err) {
      refundStudioQuota(req.user!.id, quota.isFree, quota.charged, 'Remboursement Transcription', refId);
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur lors de la transcription audio.') });
    }
  });

  // ==================== 7) WIDGET D'INTÉGRATION (Section 9 & Section 20 #9) ====================
  app.get('/api/widgets', requireAuth, (req: AuthedRequest, res) => {
    const plan = queryOne<PlanRecord>(db, 'SELECT max_sites FROM plans WHERE id = ?', [req.user!.plan_id]);
    const maxSites = plan?.max_sites ?? 0;
    const whiteLabelAllowed = req.user!.plan_id === 'okapi_royal';
    const widgets = queryAll<{
      id: string;
      site_key: string;
      name: string;
      allowed_domains_json: string;
      primary_color: string;
      accent_color: string;
      welcome_message: string;
      lang: string;
      position: string;
      knowledge_base_text: string;
      white_label: number;
      daily_visitor_limit: number;
      is_active: number;
      created_at: string;
    }>(db, 'SELECT * FROM widgets WHERE user_id = ? ORDER BY created_at DESC', [req.user!.id]);

    const enriched = widgets.map((w) => {
      const statsRow = queryOne<{ total_msgs: number; total_credits: number }>(
        db,
        'SELECT COUNT(*) AS total_msgs, COALESCE(SUM(credits_used), 0) AS total_credits FROM widget_usage WHERE widget_id = ?',
        [w.id]
      );
      const topQuestions = queryAll<{ question: string; cnt: number }>(
        db,
        'SELECT question, COUNT(*) AS cnt FROM widget_usage WHERE widget_id = ? GROUP BY question ORDER BY cnt DESC LIMIT 5',
        [w.id]
      );
      return {
        ...w,
        allowedDomains: safeJsonParse<string[]>(w.allowed_domains_json, []),
        whiteLabel: w.white_label === 1,
        isActive: w.is_active === 1,
        stats: {
          totalMessages: statsRow?.total_msgs ?? 0,
          totalCredits: statsRow?.total_credits ?? 0,
          topQuestions,
        },
      };
    });

    res.json({ widgets: enriched, maxSites, whiteLabelAllowed });
  });

  app.post('/api/widgets', requireAuth, (req: AuthedRequest, res) => {
    const plan = queryOne<PlanRecord>(db, 'SELECT max_sites FROM plans WHERE id = ?', [req.user!.plan_id]);
    const maxSites = plan?.max_sites ?? 0;
    const countRow = queryOne<{ cnt: number }>(db, 'SELECT COUNT(*) AS cnt FROM widgets WHERE user_id = ?', [req.user!.id]);
    if ((countRow?.cnt ?? 0) >= maxSites) {
      res.status(403).json({
        error:
          maxSites === 0
            ? 'L’intégration de widget est incluse dès l’offre Sève (9 $/mois).'
            : `Votre offre autorise jusqu’à ${maxSites} site(s) intégré(s). Passez à une offre supérieure pour en ajouter.`,
      });
      return;
    }

    const {
      name,
      allowedDomains = [],
      primaryColor = '#F2B705',
      accentColor = '#3B2A1A',
      welcomeMessage = 'Bonjour ! Comment NIONSO peut-il vous aider ?',
      lang = 'fr',
      position = 'bottom-right',
      knowledgeBaseText = '',
      whiteLabel = false,
      dailyVisitorLimit = 100,
    } = req.body || {};

    if (!name || String(name).trim().length < 2) {
      res.status(400).json({ error: 'Nom du site ou widget requis.' });
      return;
    }

    const cleanDomains = (Array.isArray(allowedDomains) ? allowedDomains : String(allowedDomains).split(/[\s,]+/))
      .map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0])
      .filter(Boolean)
      .slice(0, 20);

    if (cleanDomains.length === 0) {
      res.status(400).json({ error: 'Indiquez au moins un domaine autorisé (ex: monsite.com).' });
      return;
    }

    const id = crypto.randomUUID();
    const siteKey = `nio_pk_${crypto.randomBytes(12).toString('hex')}`;
    const allowWL = req.user!.plan_id === 'okapi_royal' && Boolean(whiteLabel) ? 1 : 0;
    const now = new Date().toISOString();

    const safePrimaryColor = isValidHexColor(primaryColor) ? primaryColor.trim() : '#F2B705';
    const safeAccentColor = isValidHexColor(accentColor) ? accentColor.trim() : '#3B2A1A';

    runSql(
      db,
      `INSERT INTO widgets (id, user_id, site_key, name, allowed_domains_json, primary_color, accent_color, welcome_message, lang, position, knowledge_base_text, white_label, daily_visitor_limit, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      [
        id,
        req.user!.id,
        siteKey,
        String(name).slice(0, 80),
        JSON.stringify(cleanDomains),
        safePrimaryColor,
        safeAccentColor,
        String(welcomeMessage).slice(0, 240),
        String(lang).slice(0, 8),
        position === 'bottom-left' ? 'bottom-left' : 'bottom-right',
        String(knowledgeBaseText).slice(0, 24000),
        allowWL,
        Math.max(10, Math.min(10000, Number(dailyVisitorLimit) || 100)),
        now,
        now,
      ]
    );
    persistDb();
    res.status(201).json({ id, siteKey });
  });

  app.patch('/api/widgets/:id', requireAuth, (req: AuthedRequest, res) => {
    const existing = queryOne<{ id: string }>(db, 'SELECT id FROM widgets WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    if (!existing) {
      res.status(404).json({ error: 'Widget introuvable.' });
      return;
    }
    const { name, allowedDomains, primaryColor, accentColor, welcomeMessage, position, knowledgeBaseText, whiteLabel, dailyVisitorLimit, isActive } =
      req.body || {};

    const cleanDomains = Array.isArray(allowedDomains)
      ? allowedDomains
          .map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0])
          .filter(Boolean)
          .slice(0, 20)
      : null;
    const allowWL = req.user!.plan_id === 'okapi_royal' && Boolean(whiteLabel) ? 1 : 0;

    const safePrimaryUpdate = primaryColor ? (isValidHexColor(primaryColor) ? primaryColor.trim() : null) : null;
    const safeAccentUpdate = accentColor ? (isValidHexColor(accentColor) ? accentColor.trim() : null) : null;

    runSql(
      db,
      `UPDATE widgets
       SET name = COALESCE(?, name),
           allowed_domains_json = COALESCE(?, allowed_domains_json),
           primary_color = COALESCE(?, primary_color),
           accent_color = COALESCE(?, accent_color),
           welcome_message = COALESCE(?, welcome_message),
           position = COALESCE(?, position),
           knowledge_base_text = COALESCE(?, knowledge_base_text),
           white_label = ?,
           daily_visitor_limit = COALESCE(?, daily_visitor_limit),
           is_active = COALESCE(?, is_active),
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [
        name ? String(name).slice(0, 80) : null,
        cleanDomains ? JSON.stringify(cleanDomains) : null,
        safePrimaryUpdate,
        safeAccentUpdate,
        welcomeMessage ? String(welcomeMessage).slice(0, 240) : null,
        position === 'bottom-left' || position === 'bottom-right' ? position : null,
        typeof knowledgeBaseText === 'string' ? knowledgeBaseText.slice(0, 24000) : null,
        allowWL,
        dailyVisitorLimit ? Math.max(10, Math.min(10000, Number(dailyVisitorLimit))) : null,
        typeof isActive === 'boolean' ? (isActive ? 1 : 0) : null,
        new Date().toISOString(),
        req.params.id,
        req.user!.id,
      ]
    );
    persistDb();
    res.json({ ok: true });
  });

  app.delete('/api/widgets/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM widget_usage WHERE widget_id = ?', [req.params.id]);
    runSql(db, 'DELETE FROM widgets WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  // Public lightweight Shadow DOM widget script (< 30 KB, zero secrets, zero payment accounts)
  app.get('/widget.js', (req, res) => {
    const origin = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const script = buildWidgetScript(origin);
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(script);
  });

  const validateWidgetOrigin = (
    req: AuthedRequest,
    res: Response,
    widget: { user_id: string; allowed_domains_json: string; is_active: number }
  ): boolean => {
    if (widget.is_active !== 1) {
      res.status(403).json({ error: 'Ce widget est désactivé.' });
      return false;
    }

    const allowed: string[] = safeJsonParse<string[]>(widget.allowed_domains_json, []);
    const originHeader = String(req.headers.origin || req.headers.referer || '');
    let requestHost = '';
    if (originHeader) {
      try {
        requestHost = new URL(originHeader).hostname.toLowerCase();
      } catch {
        requestHost = '';
      }
    }

    // Authenticated owner preview inside NIONSO Studio is allowed
    const isOwnerPreview = Boolean(req.user && req.user.id === widget.user_id && !originHeader.includes('unauthorized'));
    const domainMatched =
      Boolean(requestHost) &&
      allowed.some((d) => requestHost === d || requestHost.endsWith(`.${d}`));

    if (!domainMatched && !(isOwnerPreview && (!requestHost || requestHost === req.hostname.toLowerCase()))) {
      res.status(403).json({ error: 'Domaine non autorisé pour cette clé publique.' });
      return false;
    }

    if (originHeader) {
      try {
        const parsedOrigin = new URL(originHeader);
        if (parsedOrigin.protocol === 'https:' || parsedOrigin.protocol === 'http:') {
          res.setHeader('Access-Control-Allow-Origin', parsedOrigin.origin);
          res.setHeader('Vary', 'Origin');
        }
      } catch {
        // ignore invalid origin
      }
    }
    return true;
  };

  app.options('/api/widget/*', (req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      try {
        const parsed = new URL(origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          res.setHeader('Access-Control-Allow-Origin', parsed.origin);
          res.setHeader('Vary', 'Origin');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        }
      } catch {
        // ignore invalid origin header
      }
    }
    res.status(204).end();
  });

  app.get('/api/widget/config', (req: AuthedRequest, res) => {
    const siteKey = String(req.query.siteKey || '');
    const widget = queryOne<{
      user_id: string;
      name: string;
      allowed_domains_json: string;
      primary_color: string;
      accent_color: string;
      welcome_message: string;
      lang: string;
      position: string;
      white_label: number;
      is_active: number;
    }>(db, 'SELECT * FROM widgets WHERE site_key = ?', [siteKey]);

    if (!widget) {
      res.status(404).json({ error: 'Widget inconnu.' });
      return;
    }
    if (!validateWidgetOrigin(req, res, widget)) return;

    res.json({
      widget: {
        name: widget.name,
        primaryColor: isValidHexColor(widget.primary_color) ? widget.primary_color : '#F2B705',
        accentColor: isValidHexColor(widget.accent_color) ? widget.accent_color : '#3B2A1A',
        welcomeMessage: widget.welcome_message,
        lang: widget.lang,
        position: widget.position,
        whiteLabel: widget.white_label === 1,
      },
    });
  });

  app.post('/api/widget/chat', async (req: AuthedRequest, res) => {
    const { siteKey, question } = req.body || {};
    if (!siteKey || !question || String(question).trim().length < 2) {
      res.status(400).json({ error: 'Clé publique et question requises.' });
      return;
    }

    const widget = queryOne<{
      id: string;
      user_id: string;
      name: string;
      allowed_domains_json: string;
      knowledge_base_text: string;
      lang: string;
      daily_visitor_limit: number;
      is_active: number;
    }>(db, 'SELECT * FROM widgets WHERE site_key = ?', [String(siteKey)]);

    if (!widget) {
      res.status(404).json({ error: 'Widget inconnu.' });
      return;
    }
    if (!validateWidgetOrigin(req, res, widget)) return;

    const visitorIp = getClientIp(req);
    const visitorRl = checkRateLimit(`wvisitor:${widget.id}:${visitorIp}`, 12, 60 * 1000);
    if (!visitorRl.allowed) {
      res.status(429).json({ error: 'Trop de messages envoyés. Réessayez dans un instant.' });
      return;
    }

    const safety = checkProhibitedContent(String(question));
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const todayPrefix = new Date().toISOString().slice(0, 10);
    const dailyRow = queryOne<{ cnt: number }>(
      db,
      'SELECT COUNT(*) AS cnt FROM widget_usage WHERE widget_id = ? AND created_at LIKE ?',
      [widget.id, `${todayPrefix}%`]
    );
    if ((dailyRow?.cnt ?? 0) >= widget.daily_visitor_limit) {
      res.status(429).json({ error: 'Quota quotidien du widget atteint.' });
      return;
    }

    const debit = atomicDebitCredits(db, widget.user_id, 1, `Widget ${widget.name}`, widget.id);
    if (!debit.ok) {
      res.status(402).json({ error: 'Quota de crédits du site épuisé.' });
      return;
    }

    try {
      const apiKey = getUserByokKey(db, widget.user_id, 'google') || process.env.GEMINI_API_KEY || '';
      if (!apiKey) throw new Error('Clé Gemini indisponible.');
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const kb = widget.knowledge_base_text?.trim()
        ? wrapUntrustedContext('site_knowledge_base', widget.knowledge_base_text)
        : 'Aucune base documentaire spécifique fournie.';

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Question du visiteur : ${String(question).slice(0, 1200)}\n\nBase documentaire autorisée du site :\n${kb}`,
        config: {
          systemInstruction: `Tu es l’assistant intégré du site "${widget.name}". Réponds de façon concise, polie et fiable en te fondant uniquement sur la base documentaire fournie si elle couvre la question ; sinon précise honnêtement ce qui n’est pas indiqué dans les sources du site. Ne mentionne jamais de numéros de paiement ou clés internes.`,
        },
      });

      const answer = (response.text || 'Je ne peux pas répondre pour le moment.').trim();
      runSql(
        db,
        'INSERT INTO widget_usage (id, widget_id, visitor_hash, question, credits_used, created_at) VALUES (?, ?, ?, ?, 1, ?)',
        [crypto.randomUUID(), widget.id, sha256Hex(visitorIp).slice(0, 16), String(question).slice(0, 240), new Date().toISOString()]
      );
      persistDb();
      res.json({ answer });
    } catch {
      atomicGrantCredits(db, widget.user_id, 1, false, 'Remboursement erreur widget', widget.id);
      res.status(502).json({ error: 'Service temporairement indisponible.' });
    }
  });

  // ==================== PHASE 3: MULTI-MODEL COMPARISON (MODE MAÎTRE XHIGH) ====================
  app.post('/api/chat/compare', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { prompt, modelIds, projectId } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 3) {
      res.status(400).json({ error: 'Saisissez une question ou tâche (min 3 caractères).' });
      return;
    }
    const safety = checkProhibitedContent(prompt);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const quota = reserveStudioQuota(req, res, {
      allowFreeText: true,
      creditCost: 2,
      reason: 'Mode Maître · Comparaison Multi-IA',
      refId: 'compare',
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (projectId) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          String(projectId),
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }

      const result = await compareModelsSideBySide({
        db,
        userId: user.id,
        lang: user.preferred_lang || 'fr',
        projectMemory,
        prompt: prompt.trim().slice(0, 6000),
        requestedModelIds: Array.isArray(modelIds) ? modelIds.map(String) : undefined,
      });

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ ...result, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement Comparaison Multi-IA', 'compare');
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur lors de la comparaison.') });
    }
  });

  // ==================== PHASE 3: CODE STUDIO & APP BUILDER ====================
  app.post('/api/studios/code', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { language = 'typescript', action = 'generate', prompt, sourceCode = '', projectId } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 3) {
      res.status(400).json({ error: 'Décrivez la tâche de programmation souhaitée.' });
      return;
    }
    const safety = checkProhibitedContent(`${prompt}\n${sourceCode}`);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const quota = reserveStudioQuota(req, res, {
      allowFreeText: true,
      creditCost: 2,
      reason: `Code Studio (${action})`,
      refId: String(language),
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (projectId) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          String(projectId),
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const result = await runCodeStudio({
        apiKey,
        language: String(language).slice(0, 30),
        action: action as 'generate' | 'explain' | 'debug' | 'refactor' | 'tests' | 'security_audit' | 'docs',
        prompt: prompt.trim().slice(0, 6000),
        sourceCode: typeof sourceCode === 'string' ? sourceCode.slice(0, 15000) : '',
        projectMemory,
        userLang: user.preferred_lang || 'fr',
      });

      const artifactId = crypto.randomUUID();
      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, content_json, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
         VALUES (?, ?, ?, 'code', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          artifactId,
          user.id,
          projectId ? String(projectId) : null,
          `Code (${result.language}) · ${prompt.trim().slice(0, 48)}`,
          result.language,
          result.code,
          JSON.stringify(result),
          result.model,
          result.provider,
          quota.charged,
          now,
          now,
        ]
      );
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ artifactId, ...result, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement Code Studio', 'code');
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Code Studio.') });
    }
  });

  app.post('/api/studios/app-builder', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { appType = 'webapp', prompt, projectId } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 5) {
      res.status(400).json({ error: 'Décrivez l’application ou le site à créer.' });
      return;
    }
    const safety = checkProhibitedContent(prompt);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const quota = reserveStudioQuota(req, res, {
      allowFreeText: false,
      creditCost: 3,
      reason: `App Builder (${appType})`,
      refId: String(appType),
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (projectId) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          String(projectId),
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const result = await runAppBuilderStudio({
        apiKey,
        appType: appType as 'webmaster' | 'landing' | 'webapp' | 'dashboard' | 'ecommerce' | 'api_fullstack',
        prompt: prompt.trim().slice(0, 6000),
        projectMemory,
        userLang: user.preferred_lang || 'fr',
      });

      const artifactId = crypto.randomUUID();
      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, content_json, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
         VALUES (?, ?, ?, 'app_builder', ?, 'html', ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          artifactId,
          user.id,
          projectId ? String(projectId) : null,
          result.appName.slice(0, 80),
          result.previewHtml,
          JSON.stringify(result),
          result.model,
          result.provider,
          quota.charged,
          now,
          now,
        ]
      );
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ artifactId, ...result, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement App Builder', 'app_builder');
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur App Builder Studio.') });
    }
  });

  // ==================== PHASE 3: SUPERVISED AI AGENTS ====================
  app.get('/api/agents', requireAuth, (req: AuthedRequest, res) => {
    const agents = queryAll(db, 'SELECT * FROM ai_agents WHERE user_id = ? ORDER BY updated_at DESC', [req.user!.id]);
    const runs = queryAll(db, 'SELECT * FROM agent_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [req.user!.id]);
    res.json({ agents, runs });
  });

  app.post('/api/agents', requireAuth, (req: AuthedRequest, res) => {
    const { name, mission, systemPrompt = '', allowedTools = ['research', 'text'], requiresApproval = true, maxSteps = 4, memoryNotes = '', projectId = null } =
      req.body || {};
    if (typeof name !== 'string' || name.trim().length < 2 || typeof mission !== 'string' || mission.trim().length < 5) {
      res.status(400).json({ error: 'Nom et mission de l’agent requis.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    runSql(
      db,
      `INSERT INTO ai_agents (id, user_id, project_id, name, mission, system_prompt, allowed_tools_json, model_id, requires_approval, max_steps, memory_notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'gemini-4-hydrogen', ?, ?, ?, ?, ?)`,
      [
        id,
        req.user!.id,
        projectId ? String(projectId) : null,
        name.trim().slice(0, 80),
        mission.trim().slice(0, 500),
        String(systemPrompt).slice(0, 2000),
        JSON.stringify(Array.isArray(allowedTools) ? allowedTools.slice(0, 8) : ['text']),
        requiresApproval ? 1 : 0,
        Math.min(8, Math.max(1, Number(maxSteps) || 4)),
        String(memoryNotes).slice(0, 2000),
        now,
        now,
      ]
    );
    persistDb();
    res.json({ ok: true, id });
  });

  app.delete('/api/agents/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM agent_runs WHERE agent_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    runSql(db, 'DELETE FROM ai_agents WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.post('/api/agents/:id/run', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { goal } = req.body || {};
    if (typeof goal !== 'string' || goal.trim().length < 3) {
      res.status(400).json({ error: 'Précisez l’objectif à confier à l’agent.' });
      return;
    }
    const agent = queryOne<{
      id: string;
      user_id: string;
      project_id: string | null;
      name: string;
      mission: string;
      system_prompt: string;
      allowed_tools_json: string;
      requires_approval: number;
      max_steps: number;
      memory_notes: string;
    }>(db, 'SELECT * FROM ai_agents WHERE id = ? AND user_id = ?', [req.params.id, user.id]);
    if (!agent) {
      res.status(404).json({ error: 'Agent introuvable.' });
      return;
    }

    const quota = reserveStudioQuota(req, res, {
      allowFreeText: true,
      creditCost: 2,
      reason: `Agent supervisé · ${agent.name}`,
      refId: agent.id,
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (agent.project_id) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          agent.project_id,
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }
      const allowedTools = safeJsonParse<string[]>(agent.allowed_tools_json, []);
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const plan = await runAgentPlanner({
        apiKey,
        agentName: agent.name,
        mission: agent.mission,
        systemPrompt: agent.system_prompt,
        allowedTools,
        memoryNotes: agent.memory_notes,
        maxSteps: agent.max_steps,
        goal: goal.trim().slice(0, 4000),
        projectMemory,
        userLang: user.preferred_lang || 'fr',
      });

      const needsHumanApproval = agent.requires_approval === 1 || Boolean(plan.proposedSensitiveAction);
      const runId = crypto.randomUUID();
      const now = new Date().toISOString();
      const status = needsHumanApproval ? 'pending_approval' : 'completed';

      runSql(
        db,
        `INSERT INTO agent_runs (id, agent_id, user_id, input_goal, plan_json, pending_action, status, output_text, model_used, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'gemini-4-hydrogen (XHIGH)', ?, ?)`,
        [
          runId,
          agent.id,
          user.id,
          goal.trim().slice(0, 1000),
          JSON.stringify(plan.steps),
          plan.proposedSensitiveAction || (agent.requires_approval === 1 ? 'Validation humaine avant finalisation du livrable' : null),
          status,
          plan.draftOutput,
          now,
          now,
        ]
      );

      if (plan.memoryUpdate) {
        const nextMemory = [agent.memory_notes, `• ${plan.memoryUpdate}`].filter(Boolean).join('\n').slice(-2000);
        runSql(db, 'UPDATE ai_agents SET memory_notes = ?, updated_at = ? WHERE id = ?', [nextMemory, now, agent.id]);
      }
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({
        run: {
          id: runId,
          agentId: agent.id,
          status,
          steps: plan.steps,
          pendingAction: plan.proposedSensitiveAction || (agent.requires_approval === 1 ? 'Validation humaine avant finalisation' : null),
          outputText: plan.draftOutput,
        },
        user: sanitizeUser(freshUser),
      });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement Agent', agent.id);
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur exécution agent.') });
    }
  });

  app.post('/api/agent-runs/:runId/decision', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { decision } = req.body || {};
    if (decision !== 'approve' && decision !== 'reject') {
      res.status(400).json({ error: 'Décision invalide (approve ou reject).' });
      return;
    }

    const run = queryOne<{
      id: string;
      agent_id: string;
      user_id: string;
      input_goal: string;
      output_text: string;
      status: string;
    }>(db, 'SELECT * FROM agent_runs WHERE id = ? AND user_id = ?', [req.params.runId, user.id]);
    if (!run || run.status !== 'pending_approval') {
      res.status(404).json({ error: 'Exécution en attente introuvable.' });
      return;
    }

    const now = new Date().toISOString();
    if (decision === 'reject') {
      runSql(db, "UPDATE agent_runs SET status = 'rejected', updated_at = ? WHERE id = ?", [now, run.id]);
      persistDb();
      res.json({ ok: true, status: 'rejected' });
      return;
    }

    const agent = queryOne<{ name: string; mission: string }>(db, 'SELECT name, mission FROM ai_agents WHERE id = ?', [run.agent_id]);
    try {
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const finalOutput = await runAgentFinalize({
        apiKey,
        agentName: agent?.name || 'Agent NIONSO',
        mission: agent?.mission || '',
        goal: run.input_goal,
        approvedPlanSummary: run.output_text,
        userLang: user.preferred_lang || 'fr',
      });
      runSql(db, "UPDATE agent_runs SET status = 'completed', output_text = ?, updated_at = ? WHERE id = ?", [finalOutput, now, run.id]);
      logAudit(db, user.id, user.email, 'AGENT_RUN_APPROVED', 'agent_run', run.id, `Approved agent execution`, getClientIp(req));
      persistDb();
      res.json({ ok: true, status: 'completed', outputText: finalOutput });
    } catch (err) {
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur finalisation agent.') });
    }
  });

  // ==================== PHASE 3: AUTOMATION WORKFLOWS (SSRF GUARDED + HUMAN CONFIRMATION) ====================
  app.get('/api/automations', requireAuth, (req: AuthedRequest, res) => {
    const automations = queryAll(db, 'SELECT * FROM automations WHERE user_id = ? ORDER BY created_at DESC', [req.user!.id]);
    const runs = queryAll(db, 'SELECT * FROM automation_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT 30', [req.user!.id]);
    res.json({ automations, runs });
  });

  app.post('/api/automations', requireAuth, async (req: AuthedRequest, res) => {
    const {
      name,
      triggerType = 'manual',
      scheduleCron = '',
      conditionExpr = '',
      steps = [],
      requiresConfirmation = true,
    } = req.body || {};

    if (typeof name !== 'string' || name.trim().length < 2 || !Array.isArray(steps) || steps.length === 0) {
      res.status(400).json({ error: 'Nom et au moins une étape de workflow requis.' });
      return;
    }

    // Validate webhook step URLs upfront against SSRF & private DNS resolution
    for (const st of steps) {
      if (st?.type === 'webhook' && st?.webhookUrl) {
        const check = await assertPublicUrlResolvesSafely(String(st.webhookUrl));
        if (!check.safe) {
          res.status(400).json({ error: check.reason || 'URL webhook refusée.' });
          return;
        }
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    runSql(
      db,
      `INSERT INTO automations (id, user_id, name, trigger_type, schedule_cron, condition_expr, steps_json, requires_confirmation, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      [
        id,
        req.user!.id,
        name.trim().slice(0, 80),
        String(triggerType).slice(0, 30),
        String(scheduleCron).slice(0, 40),
        String(conditionExpr).slice(0, 200),
        JSON.stringify(steps.slice(0, 6)),
        requiresConfirmation ? 1 : 0,
        now,
      ]
    );
    persistDb();
    res.json({ ok: true, id });
  });

  app.delete('/api/automations/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM automation_runs WHERE automation_id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    runSql(db, 'DELETE FROM automations WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.post('/api/automations/:id/run', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { payloadInput = '', confirmed = false } = req.body || {};
    const wf = queryOne<{
      id: string;
      user_id: string;
      name: string;
      condition_expr: string;
      steps_json: string;
      requires_confirmation: number;
    }>(db, 'SELECT * FROM automations WHERE id = ? AND user_id = ?', [req.params.id, user.id]);

    if (!wf) {
      res.status(404).json({ error: 'Automatisation introuvable.' });
      return;
    }

    const steps = safeJsonParse<{ type: string; instruction?: string; webhookUrl?: string }[]>(wf.steps_json, []);
    const hasWebhook = steps.some((s) => s.type === 'webhook');
    if ((wf.requires_confirmation === 1 || hasWebhook) && confirmed !== true) {
      res.status(409).json({
        code: 'CONFIRMATION_REQUIRED',
        error: 'Cette automatisation comporte une étape sensible ou externe et nécessite votre confirmation explicite.',
      });
      return;
    }

    const quota = reserveStudioQuota(req, res, {
      allowFreeText: true,
      creditCost: 1,
      reason: `Automation · ${wf.name}`,
      refId: wf.id,
    });
    if (!quota.ok) return;

    const logs: string[] = [];
    let currentData = String(payloadInput || 'Déclenchement manuel');
    let finalStatus = 'completed';

    try {
      if (wf.condition_expr.trim()) {
        const needle = wf.condition_expr.trim().toLowerCase();
        if (!currentData.toLowerCase().includes(needle)) {
          logs.push(`Condition non satisfaite (« ${wf.condition_expr} » absent de l’entrée) — arrêt propre.`);
          finalStatus = 'skipped_condition';
        } else {
          logs.push(`Condition vérifiée (« ${wf.condition_expr} »).`);
        }
      }

      if (finalStatus === 'completed') {
        const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
        for (let idx = 0; idx < steps.length; idx++) {
          const st = steps[idx];
          if (st.type === 'ai_transform') {
            currentData = await runAutomationAiStep({
              apiKey,
              workflowName: wf.name,
              instruction: String(st.instruction || 'Synthétise et structure les données.'),
              payloadInput: currentData,
              userLang: user.preferred_lang || 'fr',
            });
            logs.push(`Étape ${idx + 1} (Transformation IA XHIGH) : réussie (${currentData.length} car.).`);
          } else if (st.type === 'webhook') {
            const urlCheck = await assertPublicUrlResolvesSafely(String(st.webhookUrl || ''));
            if (!urlCheck.safe || !urlCheck.normalizedUrl) {
              throw new Error(urlCheck.reason || 'URL webhook bloquée par la sécurité réseau.');
            }
            const whRes = await fetch(urlCheck.normalizedUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Nionso-Automation': wf.id },
              body: JSON.stringify({ workflow: wf.name, output: currentData, timestamp: new Date().toISOString() }),
              redirect: 'error',
              signal: AbortSignal.timeout(6000),
            });
            logs.push(`Étape ${idx + 1} (Webhook HTTPS) : HTTP ${whRes.status}`);
          } else {
            logs.push(`Étape ${idx + 1} (${st.type}) : journalisée.`);
          }
        }
      }

      const runId = crypto.randomUUID();
      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO automation_runs (id, automation_id, user_id, status, logs_json, output_text, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [runId, wf.id, user.id, finalStatus, JSON.stringify(logs), currentData, now]
      );
      runSql(db, 'UPDATE automations SET last_run_at = ? WHERE id = ?', [now, wf.id]);
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ ok: true, status: finalStatus, logs, outputText: currentData, user: sanitizeUser(freshUser) });
    } catch (err) {
      const msg = toPublicErrorMessage(err, 'Erreur lors de l’exécution du workflow.');
      logs.push(`Erreur : ${msg}`);
      runSql(
        db,
        `INSERT INTO automation_runs (id, automation_id, user_id, status, logs_json, output_text, created_at)
         VALUES (?, ?, ?, 'error', ?, ?, ?)`,
        [crypto.randomUUID(), wf.id, user.id, JSON.stringify(logs), msg, new Date().toISOString()]
      );
      persistDb();
      res.status(400).json({ error: msg, logs });
    }
  });

  // ==================== PHASE 3: CONSOLE DÉVELOPPEUR & API PUBLIQUE ====================
  app.get('/api/console/telemetry', requireAuth, (req: AuthedRequest, res) => {
    const providerStats = getProviderStats(db);
    const recentUsage = queryAll(
      db,
      'SELECT provider, model, tokens_in, tokens_out, estimated_cost_usd, latency_ms, status, created_at FROM provider_usage WHERE user_id = ? ORDER BY created_at DESC LIMIT 25',
      [req.user!.id]
    );
    const models = listModelsForUser(db, req.user!.id);
    res.json({ providerStats, recentUsage, models });
  });

  app.get('/api/console/keys', requireAuth, (req: AuthedRequest, res) => {
    const keys = queryAll(
      db,
      'SELECT id, name, key_prefix, scopes_json, last_used_at, created_at FROM developer_api_keys WHERE user_id = ? ORDER BY created_at DESC',
      [req.user!.id]
    );
    res.json({ keys });
  });

  app.post('/api/console/keys', requireAuth, (req: AuthedRequest, res) => {
    const { name, scopes = ['generate'] } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Nom de clé API requis.' });
      return;
    }
    const rawKey = `nio_live_${crypto.randomBytes(24).toString('base64url')}`;
    const keyHash = sha256Hex(rawKey);
    const keyPrefix = rawKey.slice(0, 16);
    const id = crypto.randomUUID();
    runSql(
      db,
      `INSERT INTO developer_api_keys (id, user_id, name, key_prefix, key_hash, scopes_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, req.user!.id, name.trim().slice(0, 60), keyPrefix, keyHash, JSON.stringify(Array.isArray(scopes) ? scopes : ['generate']), new Date().toISOString()]
    );
    persistDb();
    res.json({ ok: true, id, keyPrefix, apiKeyOnce: rawKey });
  });

  app.delete('/api/console/keys/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM developer_api_keys WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.get('/api/console/webhooks', requireAuth, (req: AuthedRequest, res) => {
    const webhooks = queryAll(
      db,
      'SELECT id, url, events_json, is_active, created_at FROM developer_webhooks WHERE user_id = ? ORDER BY created_at DESC',
      [req.user!.id]
    );
    res.json({ webhooks });
  });

  app.post('/api/console/webhooks', requireAuth, async (req: AuthedRequest, res) => {
    const { url, events = ['artifact.created', 'agent.completed'] } = req.body || {};
    const check = await assertPublicUrlResolvesSafely(String(url || ''));
    if (!check.safe || !check.normalizedUrl) {
      res.status(400).json({ error: check.reason || 'URL webhook invalide ou bloquée.' });
      return;
    }
    const secret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
    const id = crypto.randomUUID();
    runSql(
      db,
      `INSERT INTO developer_webhooks (id, user_id, url, secret_enc, events_json, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
      [id, req.user!.id, check.normalizedUrl, encryptString(secret), JSON.stringify(Array.isArray(events) ? events : ['artifact.created']), new Date().toISOString()]
    );
    persistDb();
    res.json({ ok: true, id, signingSecretOnce: secret });
  });

  app.delete('/api/console/webhooks/:id', requireAuth, (req: AuthedRequest, res) => {
    runSql(db, 'DELETE FROM developer_webhooks WHERE id = ? AND user_id = ?', [req.params.id, req.user!.id]);
    persistDb();
    res.json({ ok: true });
  });

  // Public Developer REST API endpoint (accepts X-Nionso-Api-Key or user Bearer token)
  app.post('/api/v1/generate', async (req: AuthedRequest, res) => {
    let apiUser = req.user;
    const rawDevKey = String(req.headers['x-nionso-api-key'] || '').trim();
    if (!apiUser && rawDevKey) {
      const hashed = sha256Hex(rawDevKey);
      const keyRow = queryOne<{ id: string; user_id: string }>(db, 'SELECT id, user_id FROM developer_api_keys WHERE key_hash = ?', [hashed]);
      if (keyRow) {
        apiUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [keyRow.user_id]) || undefined;
        runSql(db, 'UPDATE developer_api_keys SET last_used_at = ? WHERE id = ?', [new Date().toISOString(), keyRow.id]);
        persistDb();
      }
    }
    if (!apiUser) {
      res.status(401).json({ error: 'Clé X-Nionso-Api-Key ou session requise.' });
      return;
    }
    if (apiUser.is_frozen === 1) {
      res.status(403).json({ error: 'Compte suspendu.' });
      return;
    }

    const { prompt, mode = 'article', modelId = 'auto', deepReasoning = true } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 2) {
      res.status(400).json({ error: 'Champ "prompt" requis.' });
      return;
    }
    const safety = checkProhibitedContent(prompt);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    if (apiUser.plan_id === 'free') {
      res.status(402).json({ error: 'L’API développeur /api/v1/generate nécessite une offre payante active.' });
      return;
    }
    const debit = atomicDebitCredits(db, apiUser.id, 1, 'API Développeur /api/v1/generate', 'api_v1');
    if (!debit.ok) {
      res.status(402).json({ error: 'Crédits insuffisants.' });
      return;
    }

    try {
      let text = '';
      let usedModel = modelId;
      let usedProvider = 'google';
      for await (const ev of streamChatWithFailover({
        db,
        userId: apiUser.id,
        requestedModelId: String(modelId),
        lang: apiUser.preferred_lang || 'fr',
        projectMemory: `Mode API: ${mode}`,
        history: [],
        userMessage: prompt.trim().slice(0, 6000),
        deepReasoning: Boolean(deepReasoning),
      })) {
        if (ev.type === 'done') {
          text = ev.fullText;
          usedModel = ev.model;
          usedProvider = ev.provider;
        }
      }
      res.json({ ok: true, model: usedModel, provider: usedProvider, creditsRemaining: debit.balanceAfter, output: text });
    } catch (err) {
      atomicGrantCredits(db, apiUser.id, 1, false, 'Remboursement erreur API v1', 'api_v1');
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur API.') });
    }
  });

  // ==================== PHASE 3: PAIEMENT AUTOMATIQUE PAR AGRÉGATEUR & WEBHOOK SIGNÉ IDEMPOTENT ====================
  app.get('/api/payments/aggregator/status', (_req, res) => {
    res.json(aggregatorPaymentProvider.getStatus());
  });

  app.post('/api/payments/aggregator/checkout', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { orderType, planId, packId, currency = 'USD', channel = 'mobile_money_auto' } = req.body || {};
    const chosenCurrency = currency === 'CDF' ? 'CDF' : 'USD';
    const cdfRate = Number(getConfigValue(db, 'cdf_rate', '2850')) || 2850;
    const expiryHours = Number(getConfigValue(db, 'order_expiry_hours', '2')) || 2;

    let amountUsd = 0;
    let packCredits = 0;
    let resolvedPlanId: string | null = null;
    let resolvedPackId: string | null = null;
    let itemLabel = '';

    if (orderType === 'plan') {
      const plan = queryOne<PlanRecord>(db, 'SELECT * FROM plans WHERE id = ? AND price_usd > 0', [String(planId || '')]);
      if (!plan) {
        res.status(400).json({ error: 'Offre invalide.' });
        return;
      }
      resolvedPlanId = plan.id;
      amountUsd = plan.price_usd;
      itemLabel = plan.name;
    } else if (orderType === 'pack') {
      const pack = CREDIT_PACKS.find((p) => p.id === packId);
      if (!pack) {
        res.status(400).json({ error: 'Pack de crédits invalide.' });
        return;
      }
      resolvedPackId = pack.id;
      packCredits = pack.credits;
      amountUsd = pack.price_usd;
      itemLabel = pack.name;
    } else {
      res.status(400).json({ error: 'Type de commande invalide.' });
      return;
    }

    const amountExpected = chosenCurrency === 'CDF' ? Math.round(amountUsd * cdfRate) : amountUsd;
    const orderId = crypto.randomUUID();
    const referenceCode = generateOrderReference();
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + expiryHours * 60 * 60 * 1000).toISOString();
    const gwName = aggregatorPaymentProvider.getGatewayName();

    runSql(
      db,
      `INSERT INTO orders (id, reference_code, user_id, plan_id, pack_id, pack_credits, order_type, amount_usd, exchange_rate_cdf, currency_chosen, amount_expected, payment_method, status, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', ?, ?, ?)`,
      [orderId, referenceCode, user.id, resolvedPlanId, resolvedPackId, packCredits, orderType, amountUsd, cdfRate, chosenCurrency, amountExpected, `aggregator_${gwName}`, expiresAt, now, now]
    );
    persistDb();

    const checkout = aggregatorPaymentProvider.buildCheckoutPayload({
      orderId,
      referenceCode,
      amountExpected,
      currency: chosenCurrency,
      customerEmail: user.email,
      channel: String(channel),
    });

    res.json({ orderId, referenceCode, itemLabel, checkout });
  });

  async function processSignedAggregatorWebhook(params: {
    rawPayload: string;
    signatureHeader: string;
    secret: string;
    ipAddress: string;
  }): Promise<{ httpStatus: number; body: Record<string, unknown> }> {
    if (!params.secret) {
      return { httpStatus: 503, body: { error: 'Secret webhook agrégateur (AGGREGATOR_WEBHOOK_SECRET) non configuré côté serveur.' } };
    }
    const sigValid = verifyHmacSha256Signature(params.rawPayload, params.signatureHeader, params.secret);
    if (!sigValid) {
      return { httpStatus: 401, body: { error: 'Signature HMAC-SHA256 webhook invalide.' } };
    }

    let payload: { eventId?: string; provider?: string; referenceCode?: string; status?: string; amount?: number; txId?: string };
    try {
      payload = JSON.parse(params.rawPayload);
    } catch {
      return { httpStatus: 400, body: { error: 'Payload JSON invalide.' } };
    }

    const eventId = String(payload.eventId || '').trim();
    const referenceCode = String(payload.referenceCode || '').trim();
    const provider = String(payload.provider || aggregatorPaymentProvider.getGatewayName());
    if (!eventId || !referenceCode) {
      return { httpStatus: 400, body: { error: 'eventId et referenceCode requis.' } };
    }

    // Strict Idempotency / Replay protection
    const existingEvent = queryOne<{ event_id: string; status: string }>(db, 'SELECT event_id, status FROM webhook_events WHERE event_id = ?', [eventId]);
    if (existingEvent) {
      return { httpStatus: 200, body: { ok: true, idempotent: true, message: 'Événement déjà traité.' } };
    }

    const order = queryOne<{
      id: string;
      reference_code: string;
      user_id: string;
      order_type: string;
      plan_id: string | null;
      pack_credits: number;
      amount_usd: number;
      amount_expected: number;
      currency_chosen: string;
      status: string;
    }>(db, 'SELECT * FROM orders WHERE reference_code = ?', [referenceCode]);

    if (!order) {
      return { httpStatus: 404, body: { error: 'Commande introuvable pour ce webhook.' } };
    }

    const now = new Date().toISOString();
    runSql(
      db,
      `INSERT INTO webhook_events (event_id, provider, order_reference, signature_valid, status, raw_payload, created_at)
       VALUES (?, ?, ?, 1, ?, ?, ?)`,
      [eventId, provider, referenceCode, String(payload.status || 'succeeded'), params.rawPayload.slice(0, 4000), now]
    );
    persistDb();

    if (payload.status !== 'succeeded' && payload.status !== 'paid') {
      return { httpStatus: 200, body: { ok: true, ignoredStatus: payload.status } };
    }

    if (order.status === 'approved') {
      return { httpStatus: 200, body: { ok: true, idempotent: true, message: 'Commande déjà validée.' } };
    }

    const result = await finalizeApprovedOrder({
      order,
      actorId: `webhook:${provider}`,
      actorEmail: `webhook@${provider}`,
      ipAddress: params.ipAddress,
      sourceLabel: `Agrégateur ${provider.toUpperCase()} (webhook HMAC vérifié)`,
    });

    return { httpStatus: 200, body: { ok: true, receiptNumber: result?.receiptNumber } };
  }

  app.post('/api/webhooks/payment-aggregator', async (req, res) => {
    const rawBody = (req as Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});
    const sig = String(req.headers['x-nionso-signature'] || '');
    const secret = aggregatorPaymentProvider.getWebhookSecret();
    const outcome = await processSignedAggregatorWebhook({
      rawPayload: rawBody,
      signatureHeader: sig,
      secret,
      ipAddress: getClientIp(req),
    });
    res.status(outcome.httpStatus).json(outcome.body);
  });

  app.get('/api/admin/webhook-events', requireAuth, requireAdmin, (_req, res) => {
    const events = queryAll(db, 'SELECT event_id, provider, order_reference, signature_valid, status, created_at FROM webhook_events ORDER BY created_at DESC LIMIT 50');
    res.json({ events, status: aggregatorPaymentProvider.getStatus() });
  });

  app.post('/api/admin/payments/aggregator-simulate', requireAuth, requireAdmin2FA, async (req: AuthedRequest, res) => {
    const { orderId, eventId } = req.body || {};
    const order = queryOne<{ reference_code: string; amount_expected: number }>(db, 'SELECT reference_code, amount_expected FROM orders WHERE id = ?', [
      String(orderId || ''),
    ]);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const sandboxSecret = aggregatorPaymentProvider.getWebhookSecret() || sha256Hex(`nionso-sandbox-${process.env.SESSION_SECRET || 'local'}`);
    const payload = JSON.stringify({
      eventId: String(eventId || `evt_sandbox_${crypto.randomUUID()}`),
      provider: aggregatorPaymentProvider.getGatewayName(),
      referenceCode: order.reference_code,
      status: 'succeeded',
      amount: order.amount_expected,
    });
    const sig = signHmacSha256(payload, sandboxSecret);
    const outcome = await processSignedAggregatorWebhook({
      rawPayload: payload,
      signatureHeader: sig,
      secret: sandboxSecret,
      ipAddress: getClientIp(req),
    });
    res.status(outcome.httpStatus).json(outcome.body);
  });

  // ==================== PHASE 4: VIDEO, MUSIC, 3D STUDIOS ====================
  app.get('/api/studios/video/jobs', requireAuth, (req: AuthedRequest, res) => {
    const jobs = queryAll(
      db,
      'SELECT id, title, aspect_ratio, style, status, progress_pct, model_used, credits_cost, created_at FROM video_jobs WHERE user_id = ? ORDER BY created_at DESC LIMIT 20',
      [req.user!.id]
    );
    res.json({ jobs });
  });

  app.post('/api/studios/video', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { aspectRatio = '16:9', style = 'documentary', prompt, withNarrationAudio = false, projectId } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 5) {
      res.status(400).json({ error: 'Décrivez la vidéo ou le storyboard souhaité.' });
      return;
    }
    const safety = checkProhibitedContent(prompt);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }
    const quota = reserveStudioQuota(req, res, {
      allowFreeText: false,
      creditCost: 4,
      reason: `Video Studio (${aspectRatio})`,
      refId: String(style),
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (projectId) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          String(projectId),
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const validAr = (['16:9', '9:16', '1:1'].includes(aspectRatio) ? aspectRatio : '16:9') as '16:9' | '9:16' | '1:1';
      const result = await runVideoStudio({
        apiKey,
        aspectRatio: validAr,
        style: String(style).slice(0, 40),
        prompt: prompt.trim().slice(0, 4000),
        withNarrationAudio: Boolean(withNarrationAudio),
        projectMemory,
        userLang: user.preferred_lang || 'fr',
      });

      const jobId = crypto.randomUUID();
      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO video_jobs (id, user_id, project_id, title, aspect_ratio, style, prompt, status, progress_pct, storyboard_json, srt_subtitles, narration_wav_b64, model_used, credits_cost, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', 100, ?, ?, ?, ?, ?, ?, ?)`,
        [
          jobId,
          user.id,
          projectId ? String(projectId) : null,
          result.title.slice(0, 100),
          validAr,
          result.style,
          prompt.trim().slice(0, 1000),
          JSON.stringify(result.scenes),
          result.srtSubtitles,
          result.narrationAudioDataUrl || '',
          result.model,
          quota.charged,
          now,
          now,
        ]
      );
      runSql(
        db,
        `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, content_json, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
         VALUES (?, ?, ?, 'video', ?, 'storyboard', ?, ?, ?, ?, ?, 1, ?, ?)`,
        [crypto.randomUUID(), user.id, projectId ? String(projectId) : null, result.title.slice(0, 80), result.narrationScript, JSON.stringify(result), result.model, result.provider, quota.charged, now, now]
      );
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ jobId, ...result, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement Video Studio', 'video');
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Video Studio.') });
    }
  });

  app.post('/api/studios/music', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { mode = 'song', style = 'Afro-rumba chaleureuse', prompt, projectId } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 4) {
      res.status(400).json({ error: 'Décrivez la musique, le jingle ou l’ambiance souhaitée.' });
      return;
    }
    const safety = checkProhibitedContent(prompt);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }
    const quota = reserveStudioQuota(req, res, {
      allowFreeText: false,
      creditCost: 3,
      reason: `Music Studio (${mode})`,
      refId: String(style),
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (projectId) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          String(projectId),
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const validMode = (['song', 'jingle', 'ambient', 'instrumental'].includes(mode) ? mode : 'song') as
        | 'song'
        | 'jingle'
        | 'ambient'
        | 'instrumental';
      const result = await runMusicStudio({
        apiKey,
        mode: validMode,
        style: String(style).slice(0, 60),
        prompt: prompt.trim().slice(0, 4000),
        projectMemory,
        userLang: user.preferred_lang || 'fr',
      });

      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, content_json, asset_data_url, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
         VALUES (?, ?, ?, 'music', ?, 'wav', ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [crypto.randomUUID(), user.id, projectId ? String(projectId) : null, result.title.slice(0, 80), result.lyrics, JSON.stringify({ ...result, audioDataUrl: undefined }), result.audioDataUrl, result.model, result.provider, quota.charged, now, now]
      );
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ ...result, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement Music Studio', 'music');
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur Music Studio.') });
    }
  });

  app.post('/api/studios/3d', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const { category = 'product', prompt, projectId } = req.body || {};
    if (typeof prompt !== 'string' || prompt.trim().length < 4) {
      res.status(400).json({ error: 'Décrivez l’objet ou la scène 3D à modéliser.' });
      return;
    }
    const safety = checkProhibitedContent(prompt);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }
    const quota = reserveStudioQuota(req, res, {
      allowFreeText: false,
      creditCost: 3,
      reason: `3D Studio (${category})`,
      refId: String(category),
    });
    if (!quota.ok) return;

    try {
      let projectMemory = '';
      if (projectId) {
        const proj = queryOne<{ memory_notes: string }>(db, 'SELECT memory_notes FROM projects WHERE id = ? AND user_id = ?', [
          String(projectId),
          user.id,
        ]);
        projectMemory = proj?.memory_notes || '';
      }
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const validCat = (['product', 'architecture', 'character', 'logo_badge'].includes(category) ? category : 'product') as
        | 'product'
        | 'architecture'
        | 'character'
        | 'logo_badge';
      const result = await run3DStudio({
        apiKey,
        category: validCat,
        prompt: prompt.trim().slice(0, 4000),
        projectMemory,
        userLang: user.preferred_lang || 'fr',
      });

      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, content_json, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
         VALUES (?, ?, ?, '3d', ?, 'json', ?, ?, ?, ?, ?, 1, ?, ?)`,
        [crypto.randomUUID(), user.id, projectId ? String(projectId) : null, result.sceneTitle.slice(0, 80), result.description, JSON.stringify(result), result.model, result.provider, quota.charged, now, now]
      );
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ ...result, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement 3D Studio', '3d');
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur 3D Studio.') });
    }
  });

  // ==================== PHASE 4: TEAM, RBAC & WHITE LABEL ====================
  app.get('/api/teams', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const teams = queryAll<{
      id: string;
      owner_id: string;
      name: string;
      brand_name: string;
      brand_color: string;
      brand_slogan: string;
      white_label_enabled: number;
      created_at: string;
    }>(
      db,
      `SELECT DISTINCT t.* FROM teams t
       LEFT JOIN team_members m ON m.team_id = t.id
       WHERE t.owner_id = ? OR LOWER(m.email) = ? OR m.user_id = ?
       ORDER BY t.created_at DESC`,
      [user.id, user.email.toLowerCase(), user.id]
    );

    const plan = queryOne<{ max_seats: number }>(db, 'SELECT max_seats FROM plans WHERE id = ?', [user.plan_id]);
    const maxSeats = user.role === 'owner' ? 100 : plan?.max_seats ?? 1;
    const whiteLabelAllowed = user.plan_id === 'okapi_royal' || user.role === 'owner';

    const enriched = teams.map((team) => ({
      ...team,
      whiteLabelEnabled: team.white_label_enabled === 1,
      members: queryAll(db, 'SELECT id, email, role, status, created_at FROM team_members WHERE team_id = ? ORDER BY created_at ASC', [team.id]),
      comments: queryAll(db, 'SELECT id, author_name, target_ref, body, created_at FROM team_comments WHERE team_id = ? ORDER BY created_at DESC LIMIT 30', [
        team.id,
      ]),
      activity: queryAll(db, 'SELECT id, actor_name, action, created_at FROM team_activity WHERE team_id = ? ORDER BY created_at DESC LIMIT 30', [
        team.id,
      ]),
    }));

    res.json({ teams: enriched, maxSeats, whiteLabelAllowed });
  });

  app.post('/api/teams', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { name } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 2) {
      res.status(400).json({ error: 'Nom d’espace d’équipe requis.' });
      return;
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    runSql(db, 'INSERT INTO teams (id, owner_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
      id,
      user.id,
      name.trim().slice(0, 80),
      now,
      now,
    ]);
    runSql(db, "INSERT INTO team_members (id, team_id, user_id, email, role, status, created_at) VALUES (?, ?, ?, ?, 'owner', 'active', ?)", [
      crypto.randomUUID(),
      id,
      user.id,
      user.email,
      now,
    ]);
    runSql(db, 'INSERT INTO team_activity (id, team_id, actor_name, action, created_at) VALUES (?, ?, ?, ?, ?)', [
      crypto.randomUUID(),
      id,
      user.first_name,
      `Création de l’espace "${name.trim().slice(0, 80)}"`,
      now,
    ]);
    persistDb();
    res.json({ id, ok: true });
  });

  app.post('/api/teams/:id/members', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const team = queryOne<{ id: string; owner_id: string }>(db, 'SELECT id, owner_id FROM teams WHERE id = ?', [req.params.id]);
    if (!team) {
      res.status(404).json({ error: 'Équipe introuvable.' });
      return;
    }
    const requesterMember = queryOne<{ role: string }>(
      db,
      'SELECT role FROM team_members WHERE team_id = ? AND (user_id = ? OR LOWER(email) = ?)',
      [team.id, user.id, user.email.toLowerCase()]
    );
    if (team.owner_id !== user.id && requesterMember?.role !== 'admin') {
      res.status(403).json({ error: 'Seul le propriétaire ou un administrateur peut inviter des membres.' });
      return;
    }

    const plan = queryOne<{ max_seats: number }>(db, 'SELECT max_seats FROM plans WHERE id = ?', [user.plan_id]);
    const maxSeats = user.role === 'owner' ? 100 : plan?.max_seats ?? 1;
    const countRow = queryOne<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM team_members WHERE team_id = ?', [team.id]);
    if ((countRow?.c ?? 0) >= maxSeats) {
      res.status(403).json({ error: `Limite de places atteinte (${maxSeats} place(s) pour votre offre). Passez à Rivière ou supérieur.` });
      return;
    }

    const { email, role = 'member' } = req.body || {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Adresse e-mail valide requise.' });
      return;
    }
    const normEmail = email.trim().toLowerCase();
    const dup = queryOne(db, 'SELECT id FROM team_members WHERE team_id = ? AND LOWER(email) = ?', [team.id, normEmail]);
    if (dup) {
      res.status(409).json({ error: 'Ce membre fait déjà partie de l’équipe.' });
      return;
    }
    const validRole = ['admin', 'member', 'viewer'].includes(role) ? role : 'member';
    const existingTarget = queryOne<{ id: string }>(db, 'SELECT id FROM users WHERE email = ?', [normEmail]);
    const now = new Date().toISOString();

    runSql(db, "INSERT INTO team_members (id, team_id, user_id, email, role, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)", [
      crypto.randomUUID(),
      team.id,
      existingTarget?.id || null,
      normEmail,
      validRole,
      now,
    ]);
    runSql(db, 'INSERT INTO team_activity (id, team_id, actor_name, action, created_at) VALUES (?, ?, ?, ?, ?)', [
      crypto.randomUUID(),
      team.id,
      user.first_name,
      `Ajout de ${normEmail} (${validRole})`,
      now,
    ]);
    persistDb();
    res.json({ ok: true });
  });

  app.delete('/api/teams/:id/members/:memberId', requireAuth, (req: AuthedRequest, res) => {
    const team = queryOne<{ id: string; owner_id: string }>(db, 'SELECT id, owner_id FROM teams WHERE id = ?', [req.params.id]);
    if (!team || team.owner_id !== req.user!.id) {
      res.status(403).json({ error: 'Action réservée au propriétaire de l’équipe.' });
      return;
    }
    runSql(db, "DELETE FROM team_members WHERE id = ? AND team_id = ? AND role != 'owner'", [req.params.memberId, team.id]);
    persistDb();
    res.json({ ok: true });
  });

  app.patch('/api/teams/:id/branding', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const team = queryOne<{ id: string; owner_id: string }>(db, 'SELECT id, owner_id FROM teams WHERE id = ?', [req.params.id]);
    if (!team || team.owner_id !== user.id) {
      res.status(403).json({ error: 'Action réservée au propriétaire de l’équipe.' });
      return;
    }
    if (user.plan_id !== 'okapi_royal' && user.role !== 'owner') {
      res.status(403).json({ error: 'La marque blanche complète est réservée à l’offre Okapi Royal.' });
      return;
    }
    const { brandName = '', brandColor = '#F2B705', brandSlogan = '', whiteLabelEnabled = true } = req.body || {};
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(String(brandColor)) ? String(brandColor) : '#F2B705';
    runSql(
      db,
      'UPDATE teams SET brand_name = ?, brand_color = ?, brand_slogan = ?, white_label_enabled = ?, updated_at = ? WHERE id = ?',
      [String(brandName).slice(0, 60), safeColor, String(brandSlogan).slice(0, 120), whiteLabelEnabled ? 1 : 0, new Date().toISOString(), team.id]
    );
    persistDb();
    res.json({ ok: true });
  });

  app.post('/api/teams/:id/comments', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const member = queryOne(
      db,
      'SELECT id FROM team_members WHERE team_id = ? AND (user_id = ? OR LOWER(email) = ?)',
      [req.params.id, user.id, user.email.toLowerCase()]
    );
    if (!member) {
      res.status(403).json({ error: 'Vous n’êtes pas membre de cet espace.' });
      return;
    }
    const { targetRef = 'Général', body } = req.body || {};
    if (typeof body !== 'string' || body.trim().length < 2) {
      res.status(400).json({ error: 'Commentaire vide.' });
      return;
    }
    const now = new Date().toISOString();
    runSql(db, 'INSERT INTO team_comments (id, team_id, user_id, author_name, target_ref, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      crypto.randomUUID(),
      req.params.id,
      user.id,
      user.first_name,
      String(targetRef).slice(0, 60),
      body.trim().slice(0, 1000),
      now,
    ]);
    runSql(db, 'INSERT INTO team_activity (id, team_id, actor_name, action, created_at) VALUES (?, ?, ?, ?, ?)', [
      crypto.randomUUID(),
      req.params.id,
      user.first_name,
      `Commentaire sur ${String(targetRef).slice(0, 40)}`,
      now,
    ]);
    persistDb();
    res.json({ ok: true });
  });

  // ==================== PHASE 4 & 5: TEMPLATES & COMMUNITY ====================
  app.get('/api/templates', (_req, res) => {
    const templates = queryAll(db, 'SELECT * FROM studio_templates ORDER BY is_community ASC, uses_count DESC, created_at DESC');
    res.json({ templates });
  });

  app.post('/api/templates', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { title, category = 'Communauté', description, targetStudio = 'text', fields = [], promptTemplate } = req.body || {};
    if (typeof title !== 'string' || title.trim().length < 3 || typeof promptTemplate !== 'string' || promptTemplate.trim().length < 10) {
      res.status(400).json({ error: 'Titre et consigne de modèle requis.' });
      return;
    }
    const safety = checkProhibitedContent(`${title}\n${description}\n${promptTemplate}`);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }
    const id = crypto.randomUUID();
    const cleanFields = Array.isArray(fields) ? fields.map((f) => String(f).trim()).filter(Boolean).slice(0, 8) : [];
    runSql(
      db,
      `INSERT INTO studio_templates (id, user_id, author_name, title, category, description, target_studio, fields_json, prompt_template, is_community, uses_count, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`,
      [
        id,
        user.id,
        user.first_name,
        title.trim().slice(0, 80),
        String(category).slice(0, 40),
        String(description || 'Modèle partagé par la communauté NIONSO.').slice(0, 200),
        String(targetStudio).slice(0, 30),
        JSON.stringify(cleanFields),
        promptTemplate.trim().slice(0, 2000),
        new Date().toISOString(),
      ]
    );
    persistDb();
    res.json({ id, ok: true });
  });

  app.post('/api/templates/:id/generate', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.user!;
    const tpl = queryOne<{ id: string; title: string; prompt_template: string }>(db, 'SELECT id, title, prompt_template FROM studio_templates WHERE id = ?', [
      req.params.id,
    ]);
    if (!tpl) {
      res.status(404).json({ error: 'Modèle introuvable.' });
      return;
    }
    const values = (req.body?.values || {}) as Record<string, string>;
    let filled = tpl.prompt_template;
    for (const [k, v] of Object.entries(values)) {
      filled = filled.replaceAll(`{{${k}}}`, String(v || k).slice(0, 300));
    }
    const safety = checkProhibitedContent(filled);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    const quota = reserveStudioQuota(req, res, {
      allowFreeText: true,
      creditCost: 1,
      reason: `Template · ${tpl.title}`,
      refId: tpl.id,
    });
    if (!quota.ok) return;

    try {
      const apiKey = getUserByokKey(db, user.id, 'google') || undefined;
      const out = await runTemplateCustomize({
        apiKey,
        templateTitle: tpl.title,
        filledPrompt: filled,
        userLang: user.preferred_lang || 'fr',
      });
      runSql(db, 'UPDATE studio_templates SET uses_count = uses_count + 1 WHERE id = ?', [tpl.id]);
      const now = new Date().toISOString();
      runSql(
        db,
        `INSERT INTO studio_artifacts (id, user_id, project_id, studio, title, format, content_text, model_used, provider_used, credits_cost, is_ai_labeled, created_at, updated_at)
         VALUES (?, ?, NULL, 'templates', ?, 'markdown', ?, ?, 'google', ?, 1, ?, ?)`,
        [crypto.randomUUID(), user.id, tpl.title.slice(0, 80), out.content, out.model, quota.charged, now, now]
      );
      persistDb();

      const freshUser = queryOne<AuthUser>(db, 'SELECT * FROM users WHERE id = ?', [user.id])!;
      res.json({ content: out.content, model: out.model, user: sanitizeUser(freshUser) });
    } catch (err) {
      if (!quota.isFree && quota.charged > 0) {
        atomicGrantCredits(db, user.id, quota.charged, false, 'Remboursement Template', tpl.id);
      }
      res.status(502).json({ error: toPublicErrorMessage(err, 'Erreur génération modèle.') });
    }
  });

  // ==================== PHASE 4: REFERRALS (SECTION 18) ====================
  app.get('/api/referrals/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    let code = user.referral_code;
    if (!code) {
      code = `NIO-${user.id.slice(0, 6).toUpperCase()}`;
      runSql(db, 'UPDATE users SET referral_code = ? WHERE id = ?', [code, user.id]);
      persistDb();
    }
    const list = queryAll<{
      id: string;
      status: string;
      reward_credits: number;
      created_at: string;
      rewarded_at: string | null;
      referred_name: string;
    }>(
      db,
      `SELECT r.id, r.status, r.reward_credits, r.created_at, r.rewarded_at, u.first_name AS referred_name
       FROM referrals r
       LEFT JOIN users u ON u.id = r.referred_user_id
       WHERE r.referrer_id = ?
       ORDER BY r.created_at DESC LIMIT 30`,
      [user.id]
    );
    const monthPrefix = new Date().toISOString().slice(0, 7);
    const rewardedThisMonth = list.filter((r) => r.status === 'rewarded' && (r.rewarded_at || '').startsWith(monthPrefix)).length;
    res.json({
      referralCode: code,
      rewardPerReferral: 100,
      monthlyCap: 10,
      rewardedThisMonth,
      referrals: list,
    });
  });

  // ==================== PHASE 5: COST OPTIMIZATION, STATUS & SUPPORT ====================
  app.get('/api/console/cost-optimization', requireAuth, (req: AuthedRequest, res) => {
    const usageByModel = queryAll<{ model: string; calls: number; total_cost: number; avg_latency: number }>(
      db,
      `SELECT model, COUNT(*) AS calls, SUM(estimated_cost_usd) AS total_cost, AVG(latency_ms) AS avg_latency
       FROM provider_usage WHERE user_id = ? GROUP BY model`,
      [req.user!.id]
    );
    const cacheStats = queryOne<{ entries: number; total_hits: number; saved_usd: number }>(
      db,
      'SELECT COUNT(*) AS entries, COALESCE(SUM(hits), 0) AS total_hits, COALESCE(SUM(saved_usd_est), 0) AS saved_usd FROM ai_response_cache'
    );
    const ecoCalls = usageByModel.find((m) => m.model.includes('flash-lite'))?.calls ?? 0;
    const totalCalls = usageByModel.reduce((a, b) => a + b.calls, 0);
    res.json({
      usageByModel,
      ecoSharePct: totalCalls > 0 ? Math.round((ecoCalls / totalCalls) * 100) : 0,
      cacheStats: cacheStats || { entries: 0, total_hits: 0, saved_usd: 0 },
      recommendations: [
        'Activez le mode Économie de données dans Paramètres pour alléger le chargement sur réseau 3G.',
        'Le routage Auto oriente les tâches simples vers Gemini 3.1 Flash Lite et réserve XHIGH aux tâches complexes.',
        'Les réponses répétitives identiques bénéficient d’une mise en cache côté serveur.',
      ],
    });
  });

  app.get('/api/status/services', (_req, res) => {
    const models = listModelsForUser(db, null);
    const activeProviders = [...new Set(models.filter((m) => m.available).map((m) => m.providerLabel))];
    const aggStatus = aggregatorPaymentProvider.getStatus();
    res.json({
      updatedAt: new Date().toISOString(),
      overall: activeProviders.length > 0 ? 'operational' : 'degraded',
      services: [
        { name: 'Base de données & Grand livre crédits', status: 'operational', detail: 'SQLite atomique opérationnel' },
        { name: 'Studios IA (Phases 1 à 5)', status: activeProviders.length > 0 ? 'operational' : 'degraded', detail: activeProviders.join(', ') || 'Clé API requise' },
        { name: 'Paiement Manuel Vérifié (Mobile Money / Rawbank)', status: 'operational', detail: 'Vérification finance active' },
        { name: `Agrégateur Automatique (${aggStatus.aggregatorName})`, status: aggStatus.configured ? 'operational' : 'sandbox', detail: aggStatus.configured ? 'Clés marchandes actives' : 'Mode bac à sable signé' },
        { name: 'Widget d’intégration Web', status: 'operational', detail: 'Script Shadow DOM < 30 Ko actif' },
      ],
    });
  });

  app.get('/api/changelog', (_req, res) => {
    res.json({
      releases: [
        { phase: 'Phase 5', title: 'Langues africaines complètes (Tshiluba & Kikongo), Optimisation des coûts, Support & Communauté' },
        { phase: 'Phase 4', title: 'Studios Vidéo, Musique (WAV), 3D WebGL, Équipes & Marque blanche, Templates & Parrainage' },
        { phase: 'Phase 3', title: 'Code Studio, App Builder Sandbox, Agents supervisés, Automatisations, Console & Agrégateur' },
        { phase: 'Phase 2', title: 'Text, Research, Data, Image, Design, Voice Studios & Widget Web intégrable' },
        { phase: 'Phase 1', title: 'Identité Okapi, NIONSO Chat, Model Hub, Essai Free 7 messages & Paiement Manuel Vérifié' },
      ],
    });
  });

  app.get('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
    const tickets = queryAll(
      db,
      'SELECT id, subject, message, status, created_at FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
      [req.user!.id]
    );
    const isPriority = ['virunga', 'equateur', 'okapi_royal'].includes(req.user!.plan_id) || req.user!.role === 'owner';
    res.json({ tickets, isPriority });
  });

  app.post('/api/support/tickets', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    const { subject, message } = req.body || {};
    if (typeof subject !== 'string' || subject.trim().length < 3 || typeof message !== 'string' || message.trim().length < 5) {
      res.status(400).json({ error: 'Objet et description du besoin requis.' });
      return;
    }
    const isPriority = ['virunga', 'equateur', 'okapi_royal'].includes(user.plan_id);
    const taggedSubject = isPriority ? `[PRIORITAIRE] ${subject.trim().slice(0, 100)}` : subject.trim().slice(0, 120);
    const id = crypto.randomUUID();
    runSql(db, 'INSERT INTO support_tickets (id, user_id, email, subject, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id,
      user.id,
      user.email,
      taggedSubject,
      message.trim().slice(0, 1500),
      'open',
      new Date().toISOString(),
    ]);
    persistDb();
    res.json({ id, ok: true, priority: isPriority });
  });

  // ==================== PARTIE B, C & D: USINE À SCÉNARIOS, ÉVALUATION & LIVRAISON ====================
  app.get('/api/scenarios/axes', requireAuth, (_req, res) => {
    res.json({ axes: DEFAULT_AXES, delivery: getDeliveryChecklist(), generalistPrompt: GENERALIST_MASTER_PROMPT });
  });

  app.post('/api/scenarios/generate', requireAuth, (req: AuthedRequest, res) => {
    const { count = 100, seed, axes } = req.body || {};
    const parsedCount = Math.max(10, Math.min(1000, Number(count) || 100));
    const result = generateScenarioBatch({
      count: parsedCount,
      seed: seed ? Number(seed) : undefined,
      axes: axes && typeof axes === 'object' ? axes : undefined,
    });
    res.json(result);
  });

  // Public contact form
  app.post('/api/support', (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`support:${ip}`, 8, 15 * 60 * 1000);
    if (!rl.allowed) {
      res.status(429).json({ error: `Trop de messages envoyés. Réessayez dans ${rl.retryAfterSec}s.` });
      return;
    }

    const { email, subject, message } = req.body || {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || typeof message !== 'string' || message.trim().length < 5) {
      res.status(400).json({ error: 'E-mail valide et message requis.' });
      return;
    }
    const safety = checkProhibitedContent(`${subject || ''}\n${message}`);
    if (safety.blocked) {
      res.status(400).json({ error: safety.reason });
      return;
    }

    runSql(
      db,
      'INSERT INTO support_tickets (id, user_id, email, subject, message, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), req.user?.id || null, email.trim().slice(0, 120), String(subject || 'Contact').slice(0, 120), message.trim().slice(0, 1500), new Date().toISOString()]
    );
    persistDb();
    res.json({ ok: true, message: 'Message envoyé à Himara Group / NIONSO Support.' });
  });

  // Global Express API error shield (prevents raw JSON parse errors or stack traces)
  app.use('/api', (err: Error & { type?: string; status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
      res.status(400).json({ error: 'Corps JSON de requête invalide.' });
      return;
    }
    const status = typeof err.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: status === 400 ? 'Requête invalide.' : 'Erreur interne du serveur.' });
  });

  // ==================== VITE / STATIC SERVING ====================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`NIONSO IA Studio listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start NIONSO server:', err);
  process.exit(1);
});
