import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Lock,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { getAuthToken, safeFetch } from '../lib/safeFetch';
import { safeJsonParse } from '../lib/sanitize';
import type { UserProfile } from '../types';

interface AdminDashboardProps {
  user: UserProfile | null;
  onBack: () => void;
  onOpenAuth: () => void;
  onOpenSettings: () => void;
}

interface AdminOrder {
  id: string;
  reference_code: string;
  customer_email: string;
  customer_name: string;
  order_type: string;
  plan_id: string | null;
  pack_credits: number;
  amount_expected: number;
  currency_chosen: string;
  payment_method: string;
  status: string;
  tx_id_raw: string | null;
  sender_account: string | null;
  amount_declared: number | null;
  paid_at: string | null;
  screenshot_b64: string | null;
  anomaly_flags: string | null;
  receipt_number: string | null;
  created_at: string;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  onBack,
  onOpenAuth,
  onOpenSettings,
}) => {
  const [tab, setTab] = useState<'payments' | 'accounts' | 'aggregator' | 'config' | 'audit'>('payments');
  const [totpCode, setTotpCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [webhookData, setWebhookData] = useState<{
    status: { configured: boolean; aggregatorName: string; webhookSecretConfigured: boolean; mode: string };
    events: { event_id: string; provider: string; order_reference: string; signature_valid: number; status: string; created_at: string }[];
  } | null>(null);

  const [overview, setOverview] = useState<{
    kpis: { usersCount: number; paidUsersCount: number; pendingOrdersCount: number; revenueUsd: number; rejectionRate: number };
    providerStats: { provider: string; calls: number; errors: number; avg_latency: number; total_cost: number }[];
    reports: { id: string; message_id: string; reason: string; details: string; created_at: string }[];
    outbox: { id: string; to_email: string; subject: string; status: string; created_at: string }[];
    users: { id: string; email: string; first_name: string; role: string; plan_id: string; credits_balance: number; is_frozen: number; rejection_count: number }[];
    config: {
      cdfRate: string;
      verificationDelayText: string;
      graceDays: string;
      orderExpiryHours: string;
      promoOkapiEnd: string;
      providerDailyBudgets: Record<string, number>;
    };
  } | null>(null);

  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [auditLogs, setAuditLogs] = useState<{ id: string; actor_email: string; action: string; target_id: string; details: string; created_at: string }[]>([]);
  const [accounts, setAccounts] = useState<{ method: string; label: string; accountValue: string; holderName: string; currencyNote: string; configured: boolean }[]>([]);

  const [rejectOrderId, setRejectOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [editMethod, setEditMethod] = useState<'mpesa' | 'illicocash' | 'airtel' | 'rawbank'>('mpesa');
  const [editAccountVal, setEditAccountVal] = useState('');
  const [editHolderName, setEditHolderName] = useState('');
  const [editCurrency, setEditCurrency] = useState('USD');

  const [cfgCdfRate, setCfgCdfRate] = useState('2850');
  const [cfgDelayText, setCfgDelayText] = useState('');
  const [cfgGraceDays, setCfgGraceDays] = useState('3');
  const [cfgExpiryHours, setCfgExpiryHours] = useState('2');
  const [cfgPromoEnd, setCfgPromoEnd] = useState('');

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const isAdmin = user && (user.role === 'owner' || user.role === 'finance');

  const loadAdminData = async () => {
    if (!isAdmin) return;
    const [ovRes, ordRes, logRes, whRes] = await Promise.all([
      safeFetch<typeof overview>('/api/admin/overview'),
      safeFetch<{ orders: AdminOrder[] }>('/api/admin/orders'),
      safeFetch<{ logs: typeof auditLogs }>('/api/admin/audit-logs'),
      safeFetch<NonNullable<typeof webhookData>>('/api/admin/webhook-events'),
    ]);
    if (ovRes.ok && ovRes.data) {
      setOverview(ovRes.data);
      setCfgCdfRate(ovRes.data.config.cdfRate);
      setCfgDelayText(ovRes.data.config.verificationDelayText);
      setCfgGraceDays(ovRes.data.config.graceDays);
      setCfgExpiryHours(ovRes.data.config.orderExpiryHours);
      setCfgPromoEnd(ovRes.data.config.promoOkapiEnd);
    }
    if (ordRes.ok && ordRes.data) setOrders(ordRes.data.orders);
    if (logRes.ok && logRes.data) setAuditLogs(logRes.data.logs);
    if (whRes.ok && whRes.data) setWebhookData(whRes.data);
  };

  useEffect(() => {
    void loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  if (!isAdmin) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#FFF8E7] p-6 text-center dark:bg-[#14110C] dark:text-[#FFF8E7]">
        <Lock className="h-10 w-10 text-[#B8860B]" />
        <h1 className="mt-3 font-display text-lg font-bold">Accès Administration & Finance</h1>
        <p className="mt-1 max-w-md text-xs opacity-75">
          Réservé aux comptes Propriétaire ou Finance. Si c’est le premier démarrage, utilisez l’onglet Admin dans la fenêtre de connexion pour revendiquer le compte Propriétaire.
        </p>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={onOpenAuth} className="rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7]">
            Connexion / Admin
          </button>
          <button type="button" onClick={onBack} className="rounded-xl border border-[#C9A227]/40 px-4 py-2 text-xs">
            Retour
          </button>
        </div>
      </div>
    );
  }

  const handleAction = async (url: string, body: Record<string, unknown>, successText: string) => {
    setErr(null);
    setMsg(null);
    if (!user.totpEnabled) {
      setErr('2FA obligatoire : activez la double authentification dans Paramètres.');
      return;
    }
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setErr('Saisissez votre code 2FA à 6 chiffres en haut de l’écran.');
      return;
    }
    const res = await safeFetch(url, {
      method: 'POST',
      adminTotp: totpCode.trim(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setErr(res.error || 'Action refusée.');
      return;
    }
    setMsg(successText);
    await loadAdminData();
  };

  const handleLoadAccounts = async () => {
    setErr(null);
    const res = await safeFetch<{ accounts: typeof accounts }>('/api/admin/payment-accounts', {
      adminTotp: totpCode.trim(),
    });
    if (!res.ok || !res.data) {
      setErr(res.error || 'Code 2FA requis pour consulter les comptes.');
      return;
    }
    setAccounts(res.data.accounts);
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const res = await safeFetch('/api/admin/payment-accounts', {
      method: 'PUT',
      adminTotp: totpCode.trim(),
      body: JSON.stringify({
        method: editMethod,
        accountValue: editAccountVal,
        holderName: editHolderName,
        currency: editCurrency,
        currentPassword,
      }),
    });
    if (!res.ok) {
      setErr(res.error || 'Modification refusée.');
      return;
    }
    setMsg('Compte de réception mis à jour avec alerte e-mail et journal d’audit.');
    setCurrentPassword('');
    setEditAccountVal('');
    await handleLoadAccounts();
    await loadAdminData();
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await safeFetch('/api/admin/config', {
      method: 'PUT',
      adminTotp: totpCode.trim(),
      body: JSON.stringify({
        cdfRate: Number(cfgCdfRate),
        verificationDelayText: cfgDelayText,
        graceDays: Number(cfgGraceDays),
        orderExpiryHours: Number(cfgExpiryHours),
        promoOkapiEnd: cfgPromoEnd,
      }),
    });
    if (!res.ok) {
      setErr(res.error || 'Erreur mise à jour configuration.');
      return;
    }
    setMsg('Paramètres système mis à jour.');
    await loadAdminData();
  };

  const downloadAccountingCsv = async () => {
    const token = getAuthToken();
    const res = await fetch('/api/admin/accounting.csv', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nionso-comptabilite.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#C9A227]/25 bg-[#FFFDF7]/95 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/95">
        <button type="button" onClick={onBack} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium">
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>

        <h1 className="font-display text-base font-bold">Console Administration & Finance</h1>

        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={totpCode}
            onChange={(e) => setTotpCode(e.target.value)}
            placeholder="Code 2FA"
            aria-label="Code 2FA administrateur"
            className="w-28 rounded-xl border border-[#B8860B] bg-white px-2.5 py-1.5 text-center font-mono text-xs dark:bg-[#262016]"
          />
          <button
            type="button"
            onClick={() => void loadAdminData()}
            className="rounded-xl border border-[#C9A227]/35 p-2"
            title="Actualiser"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {!user.totpEnabled && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400 bg-amber-50 p-4 text-xs text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 shrink-0" />
              <span>
                La 2FA est obligatoire pour approuver/rejeter un paiement ou modifier les comptes de réception.
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-xl bg-[#3B2A1A] px-3 py-1.5 font-semibold text-[#FFF8E7]"
            >
              Activer ma 2FA maintenant
            </button>
          </div>
        )}

        {msg && <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">{msg}</div>}
        {err && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{err}</div>}

        {/* KPIs */}
        {overview && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: 'Utilisateurs', val: overview.kpis.usersCount },
              { label: 'Abonnés payants', val: overview.kpis.paidUsersCount },
              { label: 'Paiements à vérifier', val: overview.kpis.pendingOrdersCount },
              { label: 'Revenus validés', val: `${overview.kpis.revenueUsd.toLocaleString('fr-FR')} $` },
              { label: 'Taux de rejet', val: `${overview.kpis.rejectionRate} %` },
            ].map((k) => (
              <div key={k.label} className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-3.5 dark:bg-[#1E1912]">
                <div className="text-[11px] text-[#3B2A1A]/65 dark:text-[#FFF8E7]/65">{k.label}</div>
                <div className="mt-1 font-display text-xl font-bold tabular-nums">{k.val}</div>
              </div>
            ))}
          </div>
        )}

        {/* Sub-tabs */}
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'payments', label: 'Paiements à vérifier' },
            { id: 'accounts', label: 'Comptes de réception (2FA)' },
            { id: 'aggregator', label: 'Agrégateur & Webhooks' },
            { id: 'config', label: 'Config & Model Hub' },
            { id: 'audit', label: 'Audit, Utilisateurs & CSV' },
          ].map((tItem) => (
            <button
              key={tItem.id}
              type="button"
              onClick={() => setTab(tItem.id as typeof tab)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                tab === tItem.id
                  ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                  : 'border border-[#C9A227]/30 bg-white/75 dark:bg-[#1E1912]'
              }`}
            >
              {tItem.label}
            </button>
          ))}
        </div>

        {/* ==================== PAYMENTS QUEUE ==================== */}
        {tab === 'payments' && (
          <div className="space-y-3">
            {orders.length === 0 ? (
              <div className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-6 text-center text-xs dark:bg-[#1E1912]">
                Aucune commande dans la file.
              </div>
            ) : (
              orders.map((o) => {
                const flags = safeJsonParse<string[]>(o.anomaly_flags, []);
                return (
                  <div key={o.id} className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-4 text-xs dark:bg-[#1E1912]">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="font-mono text-sm font-bold">
                          {o.reference_code} · {o.payment_method.toUpperCase()} · {o.status}
                        </div>
                        <div className="mt-0.5 text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                          Client : {o.customer_name} ({o.customer_email})
                        </div>
                        <div className="mt-1 tabular-nums">
                          Attendu : <strong>{o.amount_expected} {o.currency_chosen}</strong>
                          {o.amount_declared !== null && (
                            <>
                              {' '}
                              · Déclaré : <strong>{o.amount_declared} {o.currency_chosen}</strong>
                            </>
                          )}
                          {o.tx_id_raw && (
                            <>
                              {' '}
                              · ID SMS : <span className="font-mono font-semibold">{o.tx_id_raw}</span> ({o.sender_account})
                            </>
                          )}
                        </div>
                        {flags.length > 0 && (
                          <div className="mt-1 font-semibold text-amber-700 dark:text-amber-400">
                            Anomalies détectées : {flags.join(', ')}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {o.status === 'under_review' && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void handleAction(`/api/admin/orders/${o.id}/approve`, {}, `Commande ${o.reference_code} validée.`)
                              }
                              className="inline-flex items-center gap-1 rounded-xl bg-[#14532D] px-3 py-2 font-semibold text-white"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Approuver</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectOrderId(o.id)}
                              className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-2 font-semibold text-white"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>Rejeter</span>
                            </button>
                          </>
                        )}
                        {o.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleAction(`/api/admin/orders/${o.id}/refund`, { reason: 'Remboursement manuel' }, `Commande ${o.reference_code} remboursée.`)
                            }
                            className="rounded-xl border border-red-300 px-3 py-1.5 font-semibold text-red-700"
                          >
                            Rembourser
                          </button>
                        )}
                      </div>
                    </div>

                    {o.screenshot_b64 && (
                      <div className="mt-3">
                        <img
                          src={o.screenshot_b64}
                          alt="Preuve de paiement"
                          className="max-h-48 rounded-xl border border-[#C9A227]/30 object-contain"
                        />
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {rejectOrderId && (
              <div className="rounded-2xl border border-red-300 bg-white p-4 dark:bg-[#1E1912]">
                <h3 className="text-xs font-bold">Motif du rejet (obligatoire)</h3>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Ex. Transaction introuvable sur le relevé opérateur"
                  className="mt-2 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-xs dark:bg-[#262016]"
                />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await handleAction(`/api/admin/orders/${rejectOrderId}/reject`, { reason: rejectReason }, 'Commande rejetée.');
                      setRejectOrderId(null);
                      setRejectReason('');
                    }}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Confirmer le rejet
                  </button>
                  <button type="button" onClick={() => setRejectOrderId(null)} className="text-xs underline">
                    Annuler
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== RECEIVING ACCOUNTS (ULTRA SENSITIVE) ==================== */}
        {tab === 'accounts' && (
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Comptes configurés côté serveur</h2>
              <p className="mt-1 opacity-75">
                Saisissez votre code 2FA en haut à droite puis cliquez pour consulter l’état actuel des comptes (jamais exposés au public).
              </p>
              <button
                type="button"
                onClick={handleLoadAccounts}
                className="mt-3 rounded-xl bg-[#3B2A1A] px-4 py-2 font-semibold text-[#FFF8E7]"
              >
                Afficher les comptes (2FA requis)
              </button>

              <div className="mt-4 space-y-2">
                {accounts.map((a) => (
                  <div key={a.method} className="rounded-xl border border-[#C9A227]/20 p-3">
                    <div className="font-bold">{a.label}</div>
                    <div className="font-mono text-[#B8860B]">{a.accountValue}</div>
                    <div className="opacity-75">
                      {a.holderName} · {a.currencyNote}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleUpdateAccount} className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 space-y-3 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Modifier un compte de réception</h2>
              <select
                value={editMethod}
                onChange={(e) => setEditMethod(e.target.value as typeof editMethod)}
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
              >
                <option value="mpesa">M-Pesa</option>
                <option value="illicocash">IllicoCash</option>
                <option value="airtel">Airtel Money</option>
                <option value="rawbank">Rawbank</option>
              </select>
              <input
                type="text"
                required
                value={editAccountVal}
                onChange={(e) => setEditAccountVal(e.target.value)}
                placeholder="Nouveau numéro ou compte bancaire"
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 font-mono dark:bg-[#262016]"
              />
              <input
                type="text"
                required
                value={editHolderName}
                onChange={(e) => setEditHolderName(e.target.value)}
                placeholder="Nom officiel du titulaire"
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
              />
              <input
                type="text"
                value={editCurrency}
                onChange={(e) => setEditCurrency(e.target.value)}
                placeholder="Devise (USD ou CDF)"
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
              />
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Mot de passe actuel (réauthentification obligatoire)"
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
              />
              <button type="submit" className="w-full rounded-xl bg-[#14532D] py-2.5 font-semibold text-white">
                Enregistrer avec alerte e-mail & audit
              </button>
            </form>
          </div>
        )}

        {/* ==================== AGGREGATOR & WEBHOOKS ==================== */}
        {tab === 'aggregator' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Statut Paiement Automatique & Webhooks HMAC</h2>
              {webhookData && (
                <div className="mt-2 space-y-1">
                  <div>
                    Agrégateur actif : <strong className="uppercase">{webhookData.status.aggregatorName}</strong> (
                    {webhookData.status.configured ? 'Clés live configurées' : 'Mode repli manuel + bac à sable'})
                  </div>
                  <div>
                    Endpoint webhook : <code className="font-mono">/api/webhooks/payment-aggregator</code> (signature{' '}
                    <code className="font-mono">x-nionso-signature</code> + idempotence anti-rejeu)
                  </div>
                </div>
              )}

              {orders.some((o) => o.status === 'awaiting_payment') && (
                <div className="mt-4 space-y-2 border-t border-[#C9A227]/20 pt-3">
                  <div className="font-semibold">Tester un webhook signé (2FA requis) sur une commande ouverte :</div>
                  <div className="flex flex-wrap gap-2">
                    {orders
                      .filter((o) => o.status === 'awaiting_payment')
                      .slice(0, 5)
                      .map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          onClick={() =>
                            void handleAction(
                              '/api/admin/payments/aggregator-simulate',
                              { orderId: o.id },
                              `Webhook signé exécuté pour ${o.reference_code}.`
                            )
                          }
                          className="rounded-xl bg-[#14532D] px-3 py-1.5 font-semibold text-white"
                        >
                          Simuler webhook {o.reference_code}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
              <h3 className="font-display text-sm font-bold">Événements Webhook reçus ({webhookData?.events.length || 0})</h3>
              <div className="mt-2 space-y-1.5 font-mono text-[11px]">
                {(webhookData?.events || []).map((ev) => (
                  <div key={ev.event_id} className="border-b border-[#C9A227]/15 py-1.5">
                    {ev.event_id} · {ev.provider} · {ev.order_reference} · {ev.status} · sig:{ev.signature_valid ? 'OK' : 'KO'}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ==================== CONFIG & MODEL HUB ==================== */}
        {tab === 'config' && (
          <div className="grid gap-6 md:grid-cols-2">
            <form onSubmit={handleSaveConfig} className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 space-y-3 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Paramètres financiers & tarifs</h2>
              <div>
                <label className="font-medium">Taux indicatif 1 USD en CDF</label>
                <input
                  type="number"
                  value={cfgCdfRate}
                  onChange={(e) => setCfgCdfRate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 tabular-nums dark:bg-[#262016]"
                />
              </div>
              <div>
                <label className="font-medium">Message de délai de vérification affiché au client</label>
                <input
                  type="text"
                  value={cfgDelayText}
                  onChange={(e) => setCfgDelayText(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-medium">Période de grâce (jours)</label>
                  <input
                    type="number"
                    value={cfgGraceDays}
                    onChange={(e) => setCfgGraceDays(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 tabular-nums dark:bg-[#262016]"
                  />
                </div>
                <div>
                  <label className="font-medium">Expiration commande (h)</label>
                  <input
                    type="number"
                    value={cfgExpiryHours}
                    onChange={(e) => setCfgExpiryHours(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 tabular-nums dark:bg-[#262016]"
                  />
                </div>
              </div>
              <div>
                <label className="font-medium">Date de fin réelle promo Okapi Royal (optionnel)</label>
                <input
                  type="date"
                  value={cfgPromoEnd}
                  onChange={(e) => setCfgPromoEnd(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                />
              </div>
              <button type="submit" className="w-full rounded-xl bg-[#3B2A1A] py-2.5 font-semibold text-[#FFF8E7]">
                Sauvegarder (2FA requis)
              </button>
            </form>

            <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Coûts & Latence Model Hub</h2>
              {overview?.providerStats.length ? (
                <table className="mt-3 w-full text-left">
                  <thead>
                    <tr className="border-b border-[#C9A227]/20">
                      <th className="py-1.5">Fournisseur</th>
                      <th className="py-1.5 text-right">Appels</th>
                      <th className="py-1.5 text-right">Erreurs</th>
                      <th className="py-1.5 text-right">Latence</th>
                      <th className="py-1.5 text-right">Coût est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C9A227]/10">
                    {overview.providerStats.map((s) => (
                      <tr key={s.provider}>
                        <td className="py-1.5 font-semibold uppercase">{s.provider}</td>
                        <td className="py-1.5 text-right tabular-nums">{s.calls}</td>
                        <td className="py-1.5 text-right tabular-nums">{s.errors}</td>
                        <td className="py-1.5 text-right tabular-nums">{Math.round(s.avg_latency)} ms</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">${s.total_cost.toFixed(4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="mt-3 opacity-70">Aucune requête IA enregistrée pour le moment.</p>
              )}
            </div>
          </div>
        )}

        {/* ==================== AUDIT, USERS & ACCOUNTING CSV ==================== */}
        {tab === 'audit' && overview && (
          <div className="space-y-6">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={downloadAccountingCsv}
                className="inline-flex items-center gap-2 rounded-xl bg-[#14532D] px-4 py-2 text-xs font-semibold text-white"
              >
                <Download className="h-4 w-4" />
                <span>Exporter comptabilité CSV</span>
              </button>
            </div>

            <div className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-4 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Utilisateurs ({overview.users.length})</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-[#C9A227]/20">
                      <th className="py-2">E-mail</th>
                      <th className="py-2">Rôle / Offre</th>
                      <th className="py-2 text-right">Crédits</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C9A227]/10">
                    {overview.users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2">{u.email}</td>
                        <td className="py-2">
                          {u.role} · {u.plan_id} {u.is_frozen ? '(GELÉ)' : ''}
                        </td>
                        <td className="py-2 text-right tabular-nums">{u.credits_balance}</td>
                        <td className="py-2 text-right">
                          {u.role !== 'owner' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleAction(`/api/admin/users/${u.id}/freeze`, { frozen: !u.is_frozen }, 'Statut utilisateur modifié.')
                              }
                              className="underline"
                            >
                              {u.is_frozen ? 'Dégeler' : 'Geler'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-4 text-xs dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Journal d’audit immuable</h2>
              <div className="mt-3 max-h-72 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                {auditLogs.map((l) => (
                  <div key={l.id} className="border-b border-[#C9A227]/10 py-1.5">
                    [{new Date(l.created_at).toLocaleString('fr-FR')}] {l.actor_email} → {l.action} ({l.details})
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
