import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  CreditCard,
  Download,
  FileText,
  Gift,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { getAuthToken, safeFetch } from '../lib/safeFetch';
import type { CreditPackItem, OrderRecord, PlanItem, UserProfile } from '../types';

interface PricingAndCheckoutProps {
  user: UserProfile | null;
  onBack: () => void;
  onOpenAuth: () => void;
}

interface PaymentInstructionsPayload {
  orderId: string;
  referenceCode: string;
  amountExpected: number;
  currency: string;
  verificationDelayText: string;
  securityReminder: string;
  instructions: {
    method: string;
    label: string;
    accountValue: string;
    holderName: string;
    currencyNote: string;
    configured: boolean;
    steps: string[];
  };
}

export const PricingAndCheckout: React.FC<PricingAndCheckoutProps> = ({ user, onBack, onOpenAuth }) => {
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [packs, setPacks] = useState<CreditPackItem[]>([]);
  const [cdfRate, setCdfRate] = useState(2850);
  const [promoOkapiEnd, setPromoOkapiEnd] = useState('');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ledger, setLedger] = useState<{ id: string; delta: number; balance_after: number; reason: string; created_at: string }[]>([]);
  const [tab, setTab] = useState<'plans' | 'packs' | 'orders'>('plans');

  // Checkout state
  const [selectedTarget, setSelectedTarget] = useState<{
    type: 'plan' | 'pack';
    id: string;
    name: string;
    priceUsd: number;
    credits: number;
  } | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'airtel' | 'illicocash' | 'rawbank'>('mpesa');
  const [checkoutMode, setCheckoutMode] = useState<'manual' | 'aggregator'>('manual');
  const [aggregatorChannel, setAggregatorChannel] = useState<'mobile_money_auto' | 'card'>('mobile_money_auto');
  const [aggregatorStatus, setAggregatorStatus] = useState<{
    configured: boolean;
    aggregatorName: string;
    mode: string;
  } | null>(null);
  const [aggregatorSession, setAggregatorSession] = useState<{
    orderId: string;
    referenceCode: string;
    itemLabel: string;
    checkout: {
      aggregator: string;
      liveMode: boolean;
      amountExpected: number;
      currency: string;
      webhookEndpoint: string;
      notice: string;
    };
  } | null>(null);
  const [currency, setCurrency] = useState<'USD' | 'CDF'>('USD');
  const [activePaymentInfo, setActivePaymentInfo] = useState<PaymentInstructionsPayload | null>(null);

  // Proof submission state
  const [txId, setTxId] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [paidAt, setPaidAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [issueOrderId, setIssueOrderId] = useState<string | null>(null);
  const [issueMsg, setIssueMsg] = useState('');

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [referralInfo, setReferralInfo] = useState<{
    referralCode: string;
    rewardPerReferral: number;
    monthlyCap: number;
    rewardedThisMonth: number;
  } | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  const loadData = async () => {
    const pRes = await safeFetch<{
      plans: PlanItem[];
      creditPacks: CreditPackItem[];
      cdfRate: number;
      promoOkapiEnd: string;
    }>('/api/plans');
    if (pRes.ok && pRes.data) {
      setPlans(pRes.data.plans);
      setPacks(pRes.data.creditPacks);
      setCdfRate(pRes.data.cdfRate);
      setPromoOkapiEnd(pRes.data.promoOkapiEnd);
    }

    const aggRes = await safeFetch<NonNullable<typeof aggregatorStatus>>('/api/payments/aggregator/status');
    if (aggRes.ok && aggRes.data) setAggregatorStatus(aggRes.data);

    if (user) {
      const [oRes, lRes, rRes] = await Promise.all([
        safeFetch<{ orders: OrderRecord[] }>('/api/orders'),
        safeFetch<{ ledger: typeof ledger }>('/api/credits/ledger'),
        safeFetch<NonNullable<typeof referralInfo>>('/api/referrals/me'),
      ]);
      if (oRes.ok && oRes.data) setOrders(oRes.data.orders);
      if (lRes.ok && lRes.data) setLedger(lRes.data.ledger);
      if (rRes.ok && rRes.data) setReferralInfo(rRes.data);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleCreateOrder = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!selectedTarget) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setLoading(true);

    if (checkoutMode === 'aggregator') {
      const aggOrderRes = await safeFetch<NonNullable<typeof aggregatorSession>>('/api/payments/aggregator/checkout', {
        method: 'POST',
        body: JSON.stringify({
          orderType: selectedTarget.type,
          planId: selectedTarget.type === 'plan' ? selectedTarget.id : undefined,
          packId: selectedTarget.type === 'pack' ? selectedTarget.id : undefined,
          currency,
          channel: aggregatorChannel,
        }),
      });
      setLoading(false);
      if (!aggOrderRes.ok || !aggOrderRes.data) {
        setErrorMsg(aggOrderRes.error || 'Impossible de créer la session agrégateur.');
        return;
      }
      setAggregatorSession(aggOrderRes.data);
      await loadData();
      return;
    }

    const createRes = await safeFetch<{ order: { id: string } }>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        orderType: selectedTarget.type,
        planId: selectedTarget.type === 'plan' ? selectedTarget.id : undefined,
        packId: selectedTarget.type === 'pack' ? selectedTarget.id : undefined,
        paymentMethod,
        currency,
      }),
    });

    if (!createRes.ok || !createRes.data) {
      setLoading(false);
      setErrorMsg(createRes.error || 'Impossible de créer la commande.');
      return;
    }

    await openOrderInstructions(createRes.data.order.id);
    await loadData();
    setLoading(false);
  };

  const openOrderInstructions = async (orderId: string) => {
    setErrorMsg(null);
    const pmRes = await safeFetch<PaymentInstructionsPayload>(
      `/api/payment-methods?orderId=${encodeURIComponent(orderId)}`
    );
    if (!pmRes.ok || !pmRes.data) {
      setErrorMsg(pmRes.error || 'Impossible de charger les coordonnées de paiement.');
      return;
    }
    setActivePaymentInfo(pmRes.data);
    setAmountPaid(String(pmRes.data.amountExpected));
  };

  const handleScreenshotChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Seules les captures image (PNG/JPG/WebP) sont acceptées.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('Capture limitée à 2 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setScreenshotDataUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePaymentInfo) return;
    setErrorMsg(null);
    setLoading(true);

    const res = await safeFetch<{ message: string }>(`/api/orders/${activePaymentInfo.orderId}/proof`, {
      method: 'POST',
      body: JSON.stringify({
        txId,
        senderAccount,
        amountPaid: Number(amountPaid),
        paidAt,
        screenshotDataUrl: screenshotDataUrl || undefined,
      }),
    });
    setLoading(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'Échec de la déclaration.');
      return;
    }

    setStatusMsg('Paiement en attente de vérification. Vous recevrez votre reçu PDF dès validation.');
    setActivePaymentInfo(null);
    setSelectedTarget(null);
    setTxId('');
    setSenderAccount('');
    setScreenshotDataUrl('');
    setTab('orders');
    await loadData();
  };

  const downloadReceipt = async (orderId: string, receiptNumber: string) => {
    const token = getAuthToken();
    const res = await fetch(`/api/orders/${orderId}/receipt`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      setErrorMsg('Reçu indisponible.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receiptNumber}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReportIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueOrderId) return;
    const res = await safeFetch(`/api/orders/${issueOrderId}/issue`, {
      method: 'POST',
      body: JSON.stringify({ message: issueMsg }),
    });
    if (res.ok) {
      setStatusMsg('Problème signalé à notre service finance.');
      setIssueOrderId(null);
      setIssueMsg('');
    } else {
      setErrorMsg(res.error || 'Erreur lors du signalement.');
    }
  };

  const statusLabel = (s: OrderRecord['status']) => {
    switch (s) {
      case 'awaiting_payment':
        return 'En attente de paiement';
      case 'under_review':
      case 'proof_submitted':
        return 'En attente de vérification';
      case 'approved':
        return 'Validée';
      case 'rejected':
        return 'Rejetée';
      case 'expired':
        return 'Expirée';
      case 'refunded':
        return 'Remboursée';
      default:
        return s;
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#C9A227]/25 bg-[#FFFDF7]/90 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/90">
        <button
          type="button"
          onClick={onBack}
          className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium hover:bg-[#3B2A1A]/10 dark:hover:bg-white/10"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>
        <h1 className="font-display text-base font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
          Offres, Crédits & Paiement
        </h1>
        <div className="text-right text-xs tabular-nums">
          {user ? (
            <span className="font-semibold text-[#B8860B]">{user.totalCredits.toLocaleString('fr-FR')} cr.</span>
          ) : (
            <button type="button" onClick={onOpenAuth} className="font-semibold text-[#B8860B] underline">
              Connexion
            </button>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {/* Refund & Expiry Policy Notice (Section 7.3 & 8.8) */}
        <div className="mb-6 rounded-2xl border border-[#C9A227]/30 bg-white/80 p-4 text-xs leading-relaxed dark:bg-[#1E1912]">
          <div className="font-semibold text-[#3B2A1A] dark:text-[#F2B705]">
            Transparence tarifaire, expiration et politique de remboursement (Himara Group)
          </div>
          <p className="mt-1 text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">
            Facturation mensuelle en USD (équivalent indicatif à 1 $ = {cdfRate.toLocaleString('fr-FR')} CDF, figé pendant la commande). Aucun prélèvement automatique : rappel 3 jours avant l’échéance. Les crédits mensuels non utilisés expirent à la fin de la période ; les packs supplémentaires sont valables 12 mois. Remboursement possible sur demande dans un délai de 7 jours au prorata des crédits non utilisés. Les frais opérateur/banque restent à la charge du payeur.
          </p>
        </div>

        {user && referralInfo && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B8860B]/40 bg-[#FFFDF7] p-4 text-xs dark:bg-[#221C13]">
            <div className="flex items-start gap-2.5">
              <Gift className="mt-0.5 h-4 w-4 shrink-0 text-[#B8860B]" />
              <div>
                <div className="font-bold text-[#3B2A1A] dark:text-[#F2B705]">
                  Parrainage : +{referralInfo.rewardPerReferral} crédits bonus pour vous et votre filleul
                </div>
                <div className="mt-0.5 opacity-80">
                  Accordés dès le 1er paiement validé du filleul · Progression ce mois :{' '}
                  <span className="font-semibold tabular-nums">
                    {referralInfo.rewardedThisMonth} / {referralInfo.monthlyCap}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-xl border border-[#C9A227]/40 bg-white px-3 py-1.5 font-mono font-bold dark:bg-[#1E1912]">
                {referralInfo.referralCode}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(referralInfo.referralCode);
                  setCopiedRef(true);
                  setTimeout(() => setCopiedRef(false), 1800);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[#3B2A1A] px-3 py-1.5 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
              >
                {copiedRef ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedRef ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('plans')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'plans'
                ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                : 'border border-[#C9A227]/30 bg-white/70 dark:bg-[#1E1912]'
            }`}
          >
            8 Offres Mensuelles
          </button>
          <button
            type="button"
            onClick={() => setTab('packs')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'packs'
                ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                : 'border border-[#C9A227]/30 bg-white/70 dark:bg-[#1E1912]'
            }`}
          >
            Packs de Crédits (12 mois)
          </button>
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
              tab === 'orders'
                ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                : 'border border-[#C9A227]/30 bg-white/70 dark:bg-[#1E1912]'
            }`}
          >
            Mes Commandes & Grand Livre ({orders.length})
          </button>
        </div>

        {statusMsg && (
          <div className="mb-4 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="mb-4 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200">
            {errorMsg}
          </div>
        )}

        {/* ==================== CHECKOUT MODAL / PANEL ==================== */}
        {activePaymentInfo && (
          <div className="mb-8 rounded-3xl border-2 border-[#F2B705] bg-white p-5 shadow-lg dark:bg-[#1E1912]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#B8860B]">
                  Référence unique à mentionner : {activePaymentInfo.referenceCode}
                </div>
                <h2 className="font-display text-lg font-bold">
                  {activePaymentInfo.instructions.label} —{' '}
                  <span className="tabular-nums">
                    {activePaymentInfo.amountExpected.toLocaleString('fr-FR')} {activePaymentInfo.currency}
                  </span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActivePaymentInfo(null)}
                className="text-xs underline opacity-70"
              >
                Fermer
              </button>
            </div>

            {/* Permanent Security Reminder */}
            <div className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{activePaymentInfo.securityReminder}</span>
            </div>

            {/* Receiving Account Box (fetched strictly via authenticated GET /api/payment-methods) */}
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-[#C9A227]/35 bg-[#FFF8E7]/70 p-4 dark:bg-[#262016]">
                <div className="text-xs text-[#3B2A1A]/70 dark:text-[#FFF8E7]/70">Compte / Numéro de réception</div>
                <div className="mt-1 font-mono text-base font-bold text-[#3B2A1A] dark:text-[#F2B705]">
                  {activePaymentInfo.instructions.accountValue}
                </div>
                <div className="mt-2 text-xs">
                  <strong>Titulaire :</strong> {activePaymentInfo.instructions.holderName}
                </div>
                <div className="mt-1 text-xs">
                  <strong>Devise acceptée :</strong> {activePaymentInfo.instructions.currencyNote}
                </div>
                <ol className="mt-3 list-decimal space-y-1.5 pl-4 text-xs text-[#3B2A1A]/85 dark:text-[#FFF8E7]/85">
                  {activePaymentInfo.instructions.steps.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ol>
                {activePaymentInfo.verificationDelayText && (
                  <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#B8860B]">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>{activePaymentInfo.verificationDelayText}</span>
                  </p>
                )}
              </div>

              {/* Proof Declaration Form */}
              <form onSubmit={handleSubmitProof} className="space-y-3">
                <h3 className="font-display text-sm font-semibold">Déclarer mon paiement effectué</h3>
                <div>
                  <label className="text-xs font-medium">Identifiant de transaction (ID du SMS / Bordereau)</label>
                  <input
                    type="text"
                    required
                    value={txId}
                    onChange={(e) => setTxId(e.target.value)}
                    placeholder="Ex. MP261130.1422.A8192"
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#262016]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-medium">Numéro / compte expéditeur</label>
                    <input
                      type="text"
                      required
                      value={senderAccount}
                      onChange={(e) => setSenderAccount(e.target.value)}
                      placeholder="+243..."
                      className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#262016]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium">Montant payé ({activePaymentInfo.currency})</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm tabular-nums dark:bg-[#262016]"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium">Date et heure du paiement</label>
                  <input
                    type="datetime-local"
                    required
                    value={paidAt}
                    onChange={(e) => setPaidAt(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#262016]"
                  />
                </div>
                <div>
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-[#C9A227]/50 px-3 py-2 text-xs hover:bg-[#FFF8E7] dark:hover:bg-[#262016]">
                    <Upload className="h-4 w-4 text-[#B8860B]" />
                    <span>{screenshotDataUrl ? 'Capture ajoutée ✓' : 'Capture d’écran facultative (image ≤ 2 Mo)'}</span>
                    <input type="file" accept="image/*" onChange={handleScreenshotChange} className="hidden" />
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-xl bg-[#14532D] py-3 text-sm font-semibold text-white transition-opacity disabled:opacity-60"
                >
                  {loading ? 'Envoi en cours…' : 'Soumettre la preuve de paiement'}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Aggregator Checkout Session Panel */}
        {aggregatorSession && (
          <div className="mb-8 rounded-3xl border-2 border-[#14532D] bg-white p-5 shadow-lg dark:bg-[#1E1912]">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[#14532D] dark:text-emerald-400">
                  Paiement Automatique ({aggregatorSession.checkout.aggregator.toUpperCase()}) · Réf. {aggregatorSession.referenceCode}
                </div>
                <h2 className="font-display text-lg font-bold">
                  {aggregatorSession.itemLabel} — {aggregatorSession.checkout.amountExpected.toLocaleString('fr-FR')}{' '}
                  {aggregatorSession.checkout.currency}
                </h2>
              </div>
              <button type="button" onClick={() => setAggregatorSession(null)} className="text-xs underline">
                Fermer
              </button>
            </div>
            <p className="mt-3 rounded-xl bg-[#FFF8E7] p-3 text-xs dark:bg-[#262016]">
              {aggregatorSession.checkout.notice}
            </p>
            {!aggregatorSession.checkout.liveMode && (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAggregatorSession(null);
                    setCheckoutMode('manual');
                  }}
                  className="rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7]"
                >
                  Basculer vers Paiement Manuel Vérifié (immédiat)
                </button>
              </div>
            )}
          </div>
        )}

        {/* Step 2: Select method & currency for chosen plan/pack */}
        {selectedTarget && !activePaymentInfo && !aggregatorSession && (
          <div className="mb-8 rounded-3xl border border-[#C9A227]/45 bg-white p-5 shadow-sm dark:bg-[#1E1912]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">
                Finaliser : {selectedTarget.name} — {selectedTarget.priceUsd} $ ({selectedTarget.credits.toLocaleString('fr-FR')} crédits)
              </h2>
              <button type="button" onClick={() => setSelectedTarget(null)} className="text-xs underline">
                Annuler
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setCheckoutMode('manual')}
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  checkoutMode === 'manual' ? 'border-[#B8860B] bg-[#F2B705]/20' : 'border-[#C9A227]/25'
                }`}
              >
                Paiement Manuel Vérifié (M-Pesa / Airtel / IllicoCash / Rawbank)
              </button>
              <button
                type="button"
                onClick={() => setCheckoutMode('aggregator')}
                className={`rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                  checkoutMode === 'aggregator' ? 'border-[#14532D] bg-[#14532D]/15' : 'border-[#C9A227]/25'
                }`}
              >
                Paiement Automatique Agrégateur ({aggregatorStatus?.aggregatorName.toUpperCase() || 'PAWAPAY'} ·{' '}
                {aggregatorStatus?.configured ? 'Actif' : 'Clés marchand requises'})
              </button>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold">1. Devise de votre portefeuille</label>
                <div className="mt-2 flex gap-2">
                  {(['USD', 'CDF'] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => setCurrency(cur)}
                      className={`flex-1 rounded-xl border py-2.5 text-xs font-semibold ${
                        currency === cur
                          ? 'border-[#B8860B] bg-[#F2B705]/20 text-[#3B2A1A] dark:text-[#F2B705]'
                          : 'border-[#C9A227]/25'
                      }`}
                    >
                      {cur === 'USD'
                        ? `${selectedTarget.priceUsd} USD`
                        : `${Math.round(selectedTarget.priceUsd * cdfRate).toLocaleString('fr-FR')} CDF`}
                    </button>
                  ))}
                </div>
              </div>

              {checkoutMode === 'manual' ? (
                <div>
                  <label className="text-xs font-semibold">2. Mode de paiement manuel vérifié</label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {[
                      { id: 'mpesa', label: 'M-Pesa' },
                      { id: 'airtel', label: 'Airtel Money' },
                      { id: 'illicocash', label: 'IllicoCash' },
                      { id: 'rawbank', label: 'Virement Rawbank' },
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id as typeof paymentMethod)}
                        className={`rounded-xl border py-2.5 text-xs font-semibold ${
                          paymentMethod === m.id
                            ? 'border-[#B8860B] bg-[#F2B705]/20 text-[#3B2A1A] dark:text-[#F2B705]'
                            : 'border-[#C9A227]/25'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div>
                  <label className="text-xs font-semibold">2. Canal automatique</label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {[
                      { id: 'mobile_money_auto', label: 'Mobile Money Auto' },
                      { id: 'card', label: 'Carte Bancaire' },
                    ].map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setAggregatorChannel(c.id as typeof aggregatorChannel)}
                        className={`rounded-xl border py-2.5 text-xs font-semibold ${
                          aggregatorChannel === c.id ? 'border-[#14532D] bg-[#14532D]/15' : 'border-[#C9A227]/25'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleCreateOrder}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] py-3 text-sm font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              <CreditCard className="h-4 w-4" />
              <span>
                {loading
                  ? 'Création de la commande…'
                  : checkoutMode === 'aggregator'
                  ? 'Initialiser le paiement automatique'
                  : 'Payer — Obtenir la référence et les instructions'}
              </span>
            </button>
          </div>
        )}

        {/* ==================== TAB 1: PLANS ==================== */}
        {tab === 'plans' && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((p) => {
              const isOkapiRoyal = p.id === 'okapi_royal';
              const isCurrent = user?.planId === p.id;
              return (
                <div
                  key={p.id}
                  className={`flex flex-col justify-between rounded-2xl border p-5 ${
                    isOkapiRoyal
                      ? 'border-[#B8860B] bg-gradient-to-b from-[#FFFDF7] to-[#FDF1CA] dark:from-[#261E11] dark:to-[#1E1912]'
                      : 'border-[#C9A227]/25 bg-white/90 dark:bg-[#1E1912]'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">{p.name}</h3>
                      {isCurrent && <span className="text-xs font-semibold text-[#14532D] dark:text-emerald-400">Actif</span>}
                    </div>

                    <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                      {p.originalPriceUsd && (
                        <span className="text-sm text-[#3B2A1A]/50 line-through dark:text-[#FFF8E7]/50">
                          {p.originalPriceUsd} $
                        </span>
                      )}
                      <span className="font-display text-2xl font-bold text-[#B8860B]">
                        {p.priceUsd === 0 ? 'Gratuit' : `${p.priceUsd} $`}
                      </span>
                      {p.priceUsd > 0 && (
                        <span className="text-xs text-[#3B2A1A]/65 dark:text-[#FFF8E7]/65">
                          / mois · ≈ {p.priceCdfApprox.toLocaleString('fr-FR')} CDF
                        </span>
                      )}
                    </div>

                    {isOkapiRoyal && (
                      <div className="mt-1 text-xs font-semibold text-[#14532D] dark:text-emerald-400">
                        Vous économisez 60 $
                        {promoOkapiEnd ? ` · Fin le ${new Date(promoOkapiEnd).toLocaleDateString('fr-FR')}` : ''}
                      </div>
                    )}

                    <div className="mt-2 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">{p.modelTier}</div>

                    <ul className="mt-4 space-y-1.5 text-xs">
                      {p.features.map((f, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14532D] dark:text-[#F2B705]" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {p.priceUsd > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedTarget({
                          type: 'plan',
                          id: p.id,
                          name: p.name,
                          priceUsd: p.priceUsd,
                          credits: p.creditsMonthly,
                        })
                      }
                      className="mt-5 w-full rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] transition-colors hover:bg-[#2a1d12] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
                    >
                      Choisir {p.name}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ==================== TAB 2: CREDIT PACKS ==================== */}
        {tab === 'packs' && (
          <div className="grid gap-4 sm:grid-cols-3">
            {packs.map((pk) => (
              <div
                key={pk.id}
                className="flex flex-col justify-between rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 dark:bg-[#1E1912]"
              >
                <div>
                  <h3 className="font-display text-base font-bold">{pk.name}</h3>
                  <div className="mt-2 font-display text-2xl font-bold text-[#B8860B] tabular-nums">
                    {pk.price_usd} $
                  </div>
                  <div className="text-xs text-[#3B2A1A]/65 tabular-nums dark:text-[#FFF8E7]/65">
                    ≈ {pk.priceCdfApprox.toLocaleString('fr-FR')} CDF
                  </div>
                  <p className="mt-3 text-xs">
                    +{pk.credits.toLocaleString('fr-FR')} crédits supplémentaires valables {pk.validity_months} mois.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedTarget({
                      type: 'pack',
                      id: pk.id,
                      name: pk.name,
                      priceUsd: pk.price_usd,
                      credits: pk.credits,
                    })
                  }
                  className="mt-5 w-full rounded-xl bg-[#F2B705] py-2.5 text-xs font-semibold text-[#3B2A1A]"
                >
                  Acheter ce pack
                </button>
              </div>
            ))}
          </div>
        )}

        {/* ==================== TAB 3: ORDERS & LEDGER ==================== */}
        {tab === 'orders' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-4 dark:bg-[#1E1912]">
              <h2 className="font-display text-sm font-bold">Historique des commandes</h2>
              {orders.length === 0 ? (
                <p className="mt-3 text-xs text-[#3B2A1A]/60 dark:text-[#FFF8E7]/60">Aucune commande enregistrée.</p>
              ) : (
                <div className="mt-3 divide-y divide-[#C9A227]/15">
                  {orders.map((o) => (
                    <div key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                      <div>
                        <div className="font-mono font-semibold">
                          {o.reference_code} · {o.payment_method.toUpperCase()}
                        </div>
                        <div className="text-[#3B2A1A]/70 tabular-nums dark:text-[#FFF8E7]/70">
                          {o.amount_expected.toLocaleString('fr-FR')} {o.currency_chosen} · {statusLabel(o.status)}
                        </div>
                        {o.rejection_reason && (
                          <div className="mt-1 text-red-700 dark:text-red-400">Motif : {o.rejection_reason}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {(o.status === 'awaiting_payment' || o.status === 'rejected') && (
                          <button
                            type="button"
                            onClick={() => void openOrderInstructions(o.id)}
                            className="rounded-lg bg-[#F2B705] px-3 py-1.5 font-semibold text-[#3B2A1A]"
                          >
                            {o.status === 'rejected' ? 'Corriger la preuve' : 'Déclarer paiement'}
                          </button>
                        )}
                        {o.status === 'approved' && o.receipt_number && (
                          <button
                            type="button"
                            onClick={() => void downloadReceipt(o.id, o.receipt_number!)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#14532D] px-3 py-1.5 font-semibold text-white"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Reçu PDF ({o.receipt_number})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIssueOrderId(o.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#C9A227]/35 px-2.5 py-1.5"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 text-[#B8860B]" />
                          <span>Signaler un problème</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {issueOrderId && (
              <form onSubmit={handleReportIssue} className="rounded-2xl border border-[#C9A227]/35 bg-white p-4 dark:bg-[#1E1912]">
                <h3 className="text-xs font-bold">Signaler un problème de paiement</h3>
                <textarea
                  required
                  rows={3}
                  value={issueMsg}
                  onChange={(e) => setIssueMsg(e.target.value)}
                  placeholder="Expliquez le souci (montant envoyé, SMS non reçu, erreur de référence…)"
                  className="mt-2 w-full rounded-xl border border-[#C9A227]/35 p-2 text-xs dark:bg-[#262016]"
                />
                <div className="mt-2 flex gap-2">
                  <button type="submit" className="rounded-lg bg-[#3B2A1A] px-3 py-1.5 text-xs font-semibold text-[#FFF8E7]">
                    Envoyer
                  </button>
                  <button type="button" onClick={() => setIssueOrderId(null)} className="text-xs underline">
                    Annuler
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-4 dark:bg-[#1E1912]">
              <h2 className="flex items-center gap-2 font-display text-sm font-bold">
                <FileText className="h-4 w-4 text-[#B8860B]" />
                <span>Grand livre atomique des crédits</span>
              </h2>
              {ledger.length === 0 ? (
                <p className="mt-3 text-xs text-[#3B2A1A]/60 dark:text-[#FFF8E7]/60">Aucun mouvement de crédits.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#C9A227]/20 text-[#3B2A1A]/65 dark:text-[#FFF8E7]/65">
                        <th className="py-2">Date</th>
                        <th className="py-2">Motif</th>
                        <th className="py-2 text-right">Variation</th>
                        <th className="py-2 text-right">Solde après</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#C9A227]/10">
                      {ledger.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2 tabular-nums">{new Date(item.created_at).toLocaleDateString('fr-FR')}</td>
                          <td className="py-2">{item.reason}</td>
                          <td
                            className={`py-2 text-right font-mono font-semibold tabular-nums ${
                              item.delta >= 0 ? 'text-[#14532D] dark:text-emerald-400' : 'text-[#3B2A1A] dark:text-[#FFF8E7]'
                            }`}
                          >
                            {item.delta >= 0 ? `+${item.delta}` : item.delta}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums">{item.balance_after}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
