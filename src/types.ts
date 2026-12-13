import type { LangCode } from './lib/i18n';

export interface UserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  role: 'user' | 'finance' | 'owner';
  planId: string;
  creditsBalance: number;
  bonusCredits: number;
  totalCredits: number;
  creditsMonthlyAllowance: number;
  freeMessagesUsed: number;
  freeMessagesRemaining: number;
  totpEnabled: boolean;
  isFrozen: boolean;
  preferredLang: LangCode;
  lowDataMode: boolean;
  planExpiresAt: string | null;
  graceUntil: string | null;
  creditAlert80Pct: boolean;
  referralCode?: string;
}

export interface HubModel {
  id: string;
  provider: 'google' | 'openai' | 'anthropic' | 'mistral' | 'openrouter';
  providerLabel: string;
  displayName: string;
  category: string;
  tier: string;
  creditsPerMessage: number;
  available: boolean;
}

export interface ConversationSummary {
  id: string;
  project_id: string | null;
  title: string;
  studio: string;
  model_id: string;
  folder: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model_used?: string;
  provider_used?: string;
  credits_cost?: number;
  is_ai_labeled?: number;
  created_at: string;
}

export interface PlanItem {
  id: string;
  name: string;
  priceUsd: number;
  originalPriceUsd: number | null;
  priceCdfApprox: number;
  creditsMonthly: number;
  modelTier: string;
  maxSites: number;
  maxSeats: number;
  storageGb: number;
  features: string[];
}

export interface CreditPackItem {
  id: string;
  name: string;
  credits: number;
  price_usd: number;
  priceCdfApprox: number;
  validity_months: number;
}

export interface OrderRecord {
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
  status: 'created' | 'awaiting_payment' | 'proof_submitted' | 'under_review' | 'approved' | 'rejected' | 'expired' | 'refunded';
  expires_at: string;
  rejection_reason: string | null;
  receipt_number: string | null;
  created_at: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  scope: 'personal' | 'professional';
  memory_notes: string;
  created_at: string;
  updated_at: string;
}

export interface VaultFileRecord {
  id: string;
  project_id: string | null;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  share_token: string | null;
  share_expires_at: string | null;
  created_at: string;
}
