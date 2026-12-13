import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'nionso.sqlite');

let dbInstance: Database | null = null;

export interface PlanRecord {
  id: string;
  name: string;
  price_usd: number;
  original_price_usd: number | null;
  credits_monthly: number;
  model_tier: string;
  max_sites: number;
  max_seats: number;
  storage_gb: number;
  features_json: string;
  sort_order: number;
}

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_FILE)) {
    const fileBuffer = fs.readFileSync(DB_FILE);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  initSchema(dbInstance);
  seedDefaults(dbInstance);
  purgeExpiredSessions(dbInstance);
  persistDb();
  return dbInstance;
}

export function purgeExpiredSessions(db: Database): number {
  const nowIso = new Date().toISOString();
  const countRow = queryOne<{ c: number }>(db, 'SELECT COUNT(*) AS c FROM sessions WHERE expires_at < ?', [nowIso]);
  const removed = countRow?.c ?? 0;
  if (removed > 0) {
    runSql(db, 'DELETE FROM sessions WHERE expires_at < ?', [nowIso]);
    persistDb();
  }
  return removed;
}

export function persistDb(): void {
  if (!dbInstance) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const exported = dbInstance.export();
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, Buffer.from(exported));
  fs.renameSync(tmpFile, DB_FILE);
}

export function queryAll<T = Record<string, SqlValue>>(db: Database, sql: string, params: SqlValue[] = []): T[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: T[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject() as unknown as T);
  }
  stmt.free();
  return rows;
}

export function queryOne<T = Record<string, SqlValue>>(db: Database, sql: string, params: SqlValue[] = []): T | null {
  const rows = queryAll<T>(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

export function runSql(db: Database, sql: string, params: SqlValue[] = []): void {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  stmt.step();
  stmt.free();
}

function initSchema(db: Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      verification_code TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      plan_id TEXT NOT NULL DEFAULT 'free',
      credits_balance INTEGER NOT NULL DEFAULT 0,
      credits_monthly_allowance INTEGER NOT NULL DEFAULT 0,
      bonus_credits INTEGER NOT NULL DEFAULT 0,
      bonus_credits_expires_at TEXT,
      free_messages_used INTEGER NOT NULL DEFAULT 0,
      totp_secret_enc TEXT,
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      is_frozen INTEGER NOT NULL DEFAULT 0,
      rejection_count INTEGER NOT NULL DEFAULT 0,
      preferred_lang TEXT NOT NULL DEFAULT 'fr',
      low_data_mode INTEGER NOT NULL DEFAULT 0,
      plan_expires_at TEXT,
      grace_until TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      device_id TEXT,
      ip_address TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS device_quotas (
      quota_key TEXT PRIMARY KEY,
      free_messages_used INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS plans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price_usd REAL NOT NULL,
      original_price_usd REAL,
      credits_monthly INTEGER NOT NULL,
      model_tier TEXT NOT NULL,
      max_sites INTEGER NOT NULL,
      max_seats INTEGER NOT NULL,
      storage_gb INTEGER NOT NULL,
      features_json TEXT NOT NULL,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ref_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      scope TEXT NOT NULL DEFAULT 'personal',
      memory_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT,
      title TEXT NOT NULL,
      studio TEXT NOT NULL DEFAULT 'chat',
      model_id TEXT NOT NULL DEFAULT 'auto',
      folder TEXT NOT NULL DEFAULT 'Général',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      model_used TEXT,
      provider_used TEXT,
      credits_cost INTEGER NOT NULL DEFAULT 0,
      is_ai_labeled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vault_files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      encrypted_blob_b64 TEXT NOT NULL,
      share_token TEXT,
      share_expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      reference_code TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      plan_id TEXT,
      pack_id TEXT,
      pack_credits INTEGER NOT NULL DEFAULT 0,
      order_type TEXT NOT NULL,
      amount_usd REAL NOT NULL,
      exchange_rate_cdf REAL NOT NULL,
      currency_chosen TEXT NOT NULL,
      amount_expected REAL NOT NULL,
      payment_method TEXT NOT NULL,
      status TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      rejection_reason TEXT,
      reviewed_by TEXT,
      reviewed_at TEXT,
      receipt_number TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_proofs (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      tx_id_normalized TEXT NOT NULL UNIQUE,
      tx_id_raw TEXT NOT NULL,
      sender_account TEXT NOT NULL,
      amount_declared REAL NOT NULL,
      paid_at TEXT NOT NULL,
      screenshot_b64 TEXT,
      screenshot_sha256 TEXT,
      anomaly_flags TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_accounts (
      method TEXT PRIMARY KEY,
      account_enc TEXT NOT NULL DEFAULT '',
      holder_name TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'USD',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS provider_usage (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      user_id TEXT NOT NULL,
      tokens_in INTEGER NOT NULL DEFAULT 0,
      tokens_out INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error_msg TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      key_enc TEXT NOT NULL,
      label TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL,
      ip_address TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id TEXT PRIMARY KEY,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      order_id TEXT,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS studio_artifacts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT,
      studio TEXT NOT NULL,
      title TEXT NOT NULL,
      format TEXT NOT NULL,
      content_text TEXT NOT NULL DEFAULT '',
      content_json TEXT NOT NULL DEFAULT '{}',
      asset_data_url TEXT NOT NULL DEFAULT '',
      model_used TEXT NOT NULL DEFAULT '',
      provider_used TEXT NOT NULL DEFAULT '',
      credits_cost INTEGER NOT NULL DEFAULT 0,
      is_ai_labeled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS widgets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      site_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      allowed_domains_json TEXT NOT NULL DEFAULT '[]',
      primary_color TEXT NOT NULL DEFAULT '#F2B705',
      accent_color TEXT NOT NULL DEFAULT '#3B2A1A',
      welcome_message TEXT NOT NULL DEFAULT 'Bonjour ! Comment NIONSO peut-il vous aider ?',
      lang TEXT NOT NULL DEFAULT 'fr',
      position TEXT NOT NULL DEFAULT 'bottom-right',
      knowledge_base_text TEXT NOT NULL DEFAULT '',
      white_label INTEGER NOT NULL DEFAULT 0,
      daily_visitor_limit INTEGER NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS widget_usage (
      id TEXT PRIMARY KEY,
      widget_id TEXT NOT NULL,
      visitor_hash TEXT NOT NULL,
      question TEXT NOT NULL,
      credits_used INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    -- Phase 3: Supervised AI Agents
    CREATE TABLE IF NOT EXISTS ai_agents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT,
      name TEXT NOT NULL,
      mission TEXT NOT NULL,
      system_prompt TEXT NOT NULL DEFAULT '',
      allowed_tools_json TEXT NOT NULL DEFAULT '["research","text"]',
      model_id TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      requires_approval INTEGER NOT NULL DEFAULT 1,
      max_steps INTEGER NOT NULL DEFAULT 4,
      memory_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      input_goal TEXT NOT NULL,
      plan_json TEXT NOT NULL DEFAULT '[]',
      pending_action TEXT,
      status TEXT NOT NULL DEFAULT 'pending_approval',
      output_text TEXT NOT NULL DEFAULT '',
      model_used TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Phase 3: Automation Workflows
    CREATE TABLE IF NOT EXISTS automations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'manual',
      schedule_cron TEXT NOT NULL DEFAULT '',
      condition_expr TEXT NOT NULL DEFAULT '',
      steps_json TEXT NOT NULL DEFAULT '[]',
      requires_confirmation INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_run_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_runs (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      status TEXT NOT NULL,
      logs_json TEXT NOT NULL DEFAULT '[]',
      output_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    -- Phase 3: Developer Console API Keys & Webhooks
    CREATE TABLE IF NOT EXISTS developer_api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes_json TEXT NOT NULL DEFAULT '["chat","studios"]',
      last_used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS developer_webhooks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      url TEXT NOT NULL,
      secret_enc TEXT NOT NULL,
      events_json TEXT NOT NULL DEFAULT '["artifact.created","agent.completed"]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    -- Phase 3: Aggregator Payment Webhook Idempotency
    CREATE TABLE IF NOT EXISTS webhook_events (
      event_id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      order_reference TEXT NOT NULL,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      raw_payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Phase 4: Async Video Production Jobs
    CREATE TABLE IF NOT EXISTS video_jobs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      project_id TEXT,
      title TEXT NOT NULL,
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      style TEXT NOT NULL DEFAULT 'documentary',
      prompt TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      progress_pct INTEGER NOT NULL DEFAULT 100,
      storyboard_json TEXT NOT NULL DEFAULT '{}',
      srt_subtitles TEXT NOT NULL DEFAULT '',
      narration_wav_b64 TEXT NOT NULL DEFAULT '',
      model_used TEXT NOT NULL DEFAULT '',
      credits_cost INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Phase 4: Teams, RBAC, Comments, Activity & White Label
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      brand_name TEXT NOT NULL DEFAULT '',
      brand_color TEXT NOT NULL DEFAULT '#F2B705',
      brand_slogan TEXT NOT NULL DEFAULT '',
      white_label_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      user_id TEXT,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_comments (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      target_ref TEXT NOT NULL DEFAULT 'Général',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_activity (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Phase 4 & 5: Templates & Community Library
    CREATE TABLE IF NOT EXISTS studio_templates (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      author_name TEXT NOT NULL DEFAULT 'Himara Group',
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      target_studio TEXT NOT NULL,
      fields_json TEXT NOT NULL DEFAULT '[]',
      prompt_template TEXT NOT NULL,
      is_community INTEGER NOT NULL DEFAULT 0,
      uses_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    -- Phase 4: Referrals (Section 18)
    CREATE TABLE IF NOT EXISTS referrals (
      id TEXT PRIMARY KEY,
      referrer_id TEXT NOT NULL,
      referred_user_id TEXT NOT NULL UNIQUE,
      referral_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      reward_credits INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL,
      rewarded_at TEXT
    );

    -- Phase 5: Cost Optimization Response Cache
    CREATE TABLE IF NOT EXISTS ai_response_cache (
      cache_key TEXT PRIMARY KEY,
      lang TEXT NOT NULL,
      model_id TEXT NOT NULL,
      response_text TEXT NOT NULL,
      hits INTEGER NOT NULL DEFAULT 1,
      saved_usd_est REAL NOT NULL DEFAULT 0.0005,
      created_at TEXT NOT NULL
    );
  `);

  // Safe migration for referral columns on users
  try {
    db.exec('ALTER TABLE users ADD COLUMN referral_code TEXT');
  } catch {
    // column exists
  }
  try {
    db.exec('ALTER TABLE users ADD COLUMN referred_by TEXT');
  } catch {
    // column exists
  }
}

function seedDefaults(db: Database): void {
  const plans: PlanRecord[] = [
    {
      id: 'free',
      name: 'Free (Essai)',
      price_usd: 0,
      original_price_usd: null,
      credits_monthly: 0,
      model_tier: 'Modèles standard (texte seul)',
      max_sites: 0,
      max_seats: 1,
      storage_gb: 0,
      features_json: JSON.stringify(['7 messages texte au total', 'Compte vérifié requis', 'Historique consultable']),
      sort_order: 0,
    },
    {
      id: 'seve',
      name: 'Sève',
      price_usd: 9,
      original_price_usd: null,
      credits_monthly: 1000,
      model_tier: 'Modèles standard',
      max_sites: 1,
      max_seats: 1,
      storage_gb: 2,
      features_json: JSON.stringify(['Tous les studios', '1 000 crédits / mois', '1 site intégré', '2 Go Coffre Vault']),
      sort_order: 1,
    },
    {
      id: 'liane',
      name: 'Liane',
      price_usd: 19,
      original_price_usd: null,
      credits_monthly: 3000,
      model_tier: 'Modèles standard',
      max_sites: 2,
      max_seats: 1,
      storage_gb: 5,
      features_json: JSON.stringify(['Tous les studios', '3 000 crédits / mois', '2 sites intégrés', '5 Go Coffre Vault']),
      sort_order: 2,
    },
    {
      id: 'canopee',
      name: 'Canopée',
      price_usd: 39,
      original_price_usd: null,
      credits_monthly: 8000,
      model_tier: 'Standard + avancés',
      max_sites: 3,
      max_seats: 1,
      storage_gb: 15,
      features_json: JSON.stringify(['Tous les studios', '8 000 crédits / mois', '3 sites intégrés', '15 Go Coffre Vault']),
      sort_order: 3,
    },
    {
      id: 'riviere',
      name: 'Rivière',
      price_usd: 69,
      original_price_usd: null,
      credits_monthly: 18000,
      model_tier: 'Modèles avancés',
      max_sites: 5,
      max_seats: 2,
      storage_gb: 40,
      features_json: JSON.stringify(['Tous les studios', '18 000 crédits / mois', '5 sites intégrés', '2 places équipe', '40 Go Vault']),
      sort_order: 4,
    },
    {
      id: 'ituri',
      name: 'Ituri',
      price_usd: 109,
      original_price_usd: null,
      credits_monthly: 35000,
      model_tier: 'Avancés + premium',
      max_sites: 10,
      max_seats: 3,
      storage_gb: 100,
      features_json: JSON.stringify(['Tous les studios', '35 000 crédits / mois', '10 sites intégrés', '3 places équipe', '100 Go Vault']),
      sort_order: 5,
    },
    {
      id: 'virunga',
      name: 'Virunga',
      price_usd: 169,
      original_price_usd: null,
      credits_monthly: 70000,
      model_tier: 'Modèles premium',
      max_sites: 20,
      max_seats: 5,
      storage_gb: 250,
      features_json: JSON.stringify(['Tous les studios', '70 000 crédits / mois', '20 sites intégrés', '5 places équipe', '250 Go Vault']),
      sort_order: 6,
    },
    {
      id: 'equateur',
      name: 'Équateur',
      price_usd: 229,
      original_price_usd: null,
      credits_monthly: 140000,
      model_tier: 'Premium + priorité',
      max_sites: 50,
      max_seats: 10,
      storage_gb: 500,
      features_json: JSON.stringify(['Tous les studios', '140 000 crédits / mois', '50 sites intégrés', '10 places équipe', '500 Go Vault']),
      sort_order: 7,
    },
    {
      id: 'okapi_royal',
      name: 'Okapi Royal',
      price_usd: 258,
      original_price_usd: 318,
      credits_monthly: 300000,
      model_tier: 'Tous les modèles, file prioritaire',
      max_sites: 100,
      max_seats: 25,
      storage_gb: 1024,
      features_json: JSON.stringify([
        '300 000 crédits / mois',
        '100 sites intégrés · 25 places équipe',
        '1 To stockage · Marque blanche',
        'Support prioritaire · Accès anticipé',
      ]),
      sort_order: 8,
    },
  ];

  for (const p of plans) {
    const existing = queryOne(db, 'SELECT id FROM plans WHERE id = ?', [p.id]);
    if (!existing) {
      runSql(
        db,
        `INSERT INTO plans (id, name, price_usd, original_price_usd, credits_monthly, model_tier, max_sites, max_seats, storage_gb, features_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [p.id, p.name, p.price_usd, p.original_price_usd, p.credits_monthly, p.model_tier, p.max_sites, p.max_seats, p.storage_gb, p.features_json, p.sort_order]
      );
    }
  }

  const defaultConfig: Record<string, string> = {
    cdf_rate: '2850',
    verification_delay_text: 'Vérification manuelle par notre équipe finance après contrôle du relevé réel.',
    grace_days: '3',
    order_expiry_hours: '2',
    payer_covers_fees: 'true',
    credit_rates: JSON.stringify({ message: 1, image: 10, video_sec: 50, music_min: 100 }),
    promo_okapi_end: '',
    provider_daily_budgets: JSON.stringify({ google: 25, openai: 20, anthropic: 20, mistral: 15, openrouter: 15 }),
    receipt_sequence: '0',
  };

  for (const [k, v] of Object.entries(defaultConfig)) {
    const existing = queryOne(db, 'SELECT key FROM system_config WHERE key = ?', [k]);
    if (!existing) {
      runSql(db, 'INSERT INTO system_config (key, value) VALUES (?, ?)', [k, v]);
    }
  }

  for (const method of ['mpesa', 'illicocash', 'airtel', 'rawbank']) {
    const existing = queryOne(db, 'SELECT method FROM payment_accounts WHERE method = ?', [method]);
    if (!existing) {
      runSql(
        db,
        'INSERT INTO payment_accounts (method, account_enc, holder_name, currency, updated_at) VALUES (?, ?, ?, ?, ?)',
        [method, '', '', method === 'rawbank' ? (process.env.PAY_RAWBANK_CURRENCY || 'USD') : 'USD/CDF', new Date().toISOString()]
      );
    }
  }

  const starterTemplates = [
    {
      id: 'tpl-business-plan-ohada',
      title: 'Plan d’affaires PME (RDC & Zone OHADA)',
      category: 'Entreprise',
      description: 'Structure financière, étude de marché locale, budget USD/CDF et stratégie de lancement.',
      target_studio: 'text',
      fields_json: JSON.stringify(['Nom du projet', 'Secteur & Ville', 'Budget initial (USD)', 'Clients cibles']),
      prompt_template: 'Rédige un plan d’affaires complet et bancable pour {{Nom du projet}} dans le secteur {{Secteur & Ville}}, avec un capital de départ de {{Budget initial (USD)}} ciblant {{Clients cibles}}.',
    },
    {
      id: 'tpl-cv-pro',
      title: 'CV Moderne & Lettre de Motivation',
      category: 'Carrière',
      description: 'CV percutant optimisé recruteurs + lettre ciblée prête à exporter en PDF/Word.',
      target_studio: 'text',
      fields_json: JSON.stringify(['Poste visé', 'Années d’expérience', 'Compétences clés', 'Langues parlées']),
      prompt_template: 'Crée un CV structuré et une lettre de motivation convaincante pour le poste {{Poste visé}} ({{Années d’expérience}} ans d’expérience), compétences : {{Compétences clés}}, langues : {{Langues parlées}}.',
    },
    {
      id: 'tpl-site-vitrine',
      title: 'Site Vitrine Commerce / Restaurant',
      category: 'Web & App',
      description: 'Page vitrine responsive prête à prévisualiser et télécharger avec catalogue et contact WhatsApp.',
      target_studio: 'app_builder',
      fields_json: JSON.stringify(['Nom de l’enseigne', 'Ville', 'Produits ou plats phares', 'Slogan']),
      prompt_template: 'Construis un site vitrine moderne mobile-first pour {{Nom de l’enseigne}} à {{Ville}}. Slogan : {{Slogan}}. Mets en valeur : {{Produits ou plats phares}}.',
    },
    {
      id: 'tpl-video-pub',
      title: 'Spot Vidéo Réseaux Sociaux (30s)',
      category: 'Vidéo',
      description: 'Storyboard 4 scènes, accroche 3 premières secondes, sous-titres et script voix-off.',
      target_studio: 'video',
      fields_json: JSON.stringify(['Produit / Service', 'Public cible', 'Offre ou appel à l’action']),
      prompt_template: 'Crée un spot vidéo dynamique de 30 secondes pour {{Produit / Service}} destiné à {{Public cible}} avec appel à l’action : {{Offre ou appel à l’action}}.',
    },
    {
      id: 'tpl-contrat-prestation',
      title: 'Contrat de Prestation de Services',
      category: 'Juridique (Modèle)',
      description: 'Modèle de contrat clair (livrables, délais, paiement, confidentialité) à faire relire par un juriste.',
      target_studio: 'text',
      fields_json: JSON.stringify(['Prestataire', 'Client', 'Objet de la mission', 'Montant & échéancier']),
      prompt_template: 'Rédige un modèle de contrat de prestation de services entre {{Prestataire}} et {{Client}} portant sur {{Objet de la mission}} pour {{Montant & échéancier}}. Ajoute un rappel de relecture juridique.',
    },
    {
      id: 'tpl-jingle-marque',
      title: 'Jingle Audio & Identité Sonore',
      category: 'Musique',
      description: 'Mélodie courte entraînante, paroles chantées et piste WAV synthétisée.',
      target_studio: 'music',
      fields_json: JSON.stringify(['Nom de la marque', 'Ambiance musicale', 'Message clé']),
      prompt_template: 'Compose un jingle mémorable pour {{Nom de la marque}} dans une ambiance {{Ambiance musicale}} véhiculant le message : {{Message clé}}.',
    },
  ];

  const tplNow = new Date().toISOString();
  for (const tpl of starterTemplates) {
    const exists = queryOne(db, 'SELECT id FROM studio_templates WHERE id = ?', [tpl.id]);
    if (!exists) {
      runSql(
        db,
        `INSERT INTO studio_templates (id, user_id, author_name, title, category, description, target_studio, fields_json, prompt_template, is_community, uses_count, created_at)
         VALUES (?, NULL, 'Himara Group', ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
        [tpl.id, tpl.title, tpl.category, tpl.description, tpl.target_studio, tpl.fields_json, tpl.prompt_template, tplNow]
      );
    }
  }
}

export function getConfigValue(db: Database, key: string, fallback = ''): string {
  const row = queryOne<{ value: string }>(db, 'SELECT value FROM system_config WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

export function setConfigValue(db: Database, key: string, value: string): void {
  const existing = queryOne(db, 'SELECT key FROM system_config WHERE key = ?', [key]);
  if (existing) {
    runSql(db, 'UPDATE system_config SET value = ? WHERE key = ?', [value, key]);
  } else {
    runSql(db, 'INSERT INTO system_config (key, value) VALUES (?, ?)', [key, value]);
  }
  persistDb();
}

export function logAudit(
  db: Database,
  actorId: string,
  actorEmail: string,
  action: string,
  targetType: string,
  targetId: string,
  details: string,
  ipAddress: string
): void {
  runSql(
    db,
    `INSERT INTO audit_logs (id, actor_id, actor_email, action, target_type, target_id, details, ip_address, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [crypto.randomUUID(), actorId, actorEmail, action, targetType, targetId, details, ipAddress, new Date().toISOString()]
  );
  persistDb();
}

// Atomic server-side credit ledger (Section 7.3)
export function atomicDebitCredits(
  db: Database,
  userId: string,
  amount: number,
  reason: string,
  refId: string
): { ok: boolean; balanceAfter: number; error?: string } {
  if (amount <= 0) return { ok: true, balanceAfter: 0 };

  db.exec('BEGIN IMMEDIATE');
  try {
    const user = queryOne<{ credits_balance: number; bonus_credits: number }>(
      db,
      'SELECT credits_balance, bonus_credits FROM users WHERE id = ?',
      [userId]
    );
    if (!user) {
      db.exec('ROLLBACK');
      return { ok: false, balanceAfter: 0, error: 'Utilisateur introuvable' };
    }
    const totalAvailable = user.credits_balance + user.bonus_credits;
    if (totalAvailable < amount) {
      db.exec('ROLLBACK');
      return { ok: false, balanceAfter: totalAvailable, error: 'Crédits insuffisants' };
    }

    // Consume monthly credits first (they expire monthly), then 12-month bonus pack credits
    let newMonthly = user.credits_balance;
    let newBonus = user.bonus_credits;
    if (newMonthly >= amount) {
      newMonthly -= amount;
    } else {
      const rem = amount - newMonthly;
      newMonthly = 0;
      newBonus -= rem;
    }
    const balanceAfter = newMonthly + newBonus;

    runSql(db, 'UPDATE users SET credits_balance = ?, bonus_credits = ? WHERE id = ?', [newMonthly, newBonus, userId]);
    runSql(
      db,
      `INSERT INTO credit_ledger (id, user_id, delta, balance_after, reason, ref_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, -amount, balanceAfter, reason, refId, new Date().toISOString()]
    );
    db.exec('COMMIT');
    persistDb();
    return { ok: true, balanceAfter };
  } catch (err) {
    db.exec('ROLLBACK');
    return { ok: false, balanceAfter: 0, error: (err as Error).message };
  }
}

export function atomicGrantCredits(
  db: Database,
  userId: string,
  amount: number,
  isBonusPack: boolean,
  reason: string,
  refId: string
): number {
  db.exec('BEGIN IMMEDIATE');
  try {
    const user = queryOne<{ credits_balance: number; bonus_credits: number }>(
      db,
      'SELECT credits_balance, bonus_credits FROM users WHERE id = ?',
      [userId]
    );
    if (!user) {
      db.exec('ROLLBACK');
      return 0;
    }
    const newMonthly = isBonusPack ? user.credits_balance : user.credits_balance + amount;
    const newBonus = isBonusPack ? user.bonus_credits + amount : user.bonus_credits;
    const balanceAfter = newMonthly + newBonus;

    if (isBonusPack) {
      const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      runSql(db, 'UPDATE users SET bonus_credits = ?, bonus_credits_expires_at = ? WHERE id = ?', [newBonus, expiresAt, userId]);
    } else {
      runSql(db, 'UPDATE users SET credits_balance = ? WHERE id = ?', [newMonthly, userId]);
    }

    runSql(
      db,
      `INSERT INTO credit_ledger (id, user_id, delta, balance_after, reason, ref_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, amount, balanceAfter, reason, refId, new Date().toISOString()]
    );
    db.exec('COMMIT');
    persistDb();
    return balanceAfter;
  } catch {
    db.exec('ROLLBACK');
    return 0;
  }
}
