import React, { useEffect, useState } from 'react';
import { Activity, Copy, Download, Key, Layers, Loader2, Play, Plus, Sparkles, Terminal, Trash2, TrendingDown, Webhook } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { HubModel, UserProfile } from '../../types';

interface ConsoleStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const ConsoleStudio: React.FC<ConsoleStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [tab, setTab] = useState<'compare' | 'api' | 'webhooks' | 'telemetry' | 'costs' | 'factory'>('compare');
  const [telemetry, setTelemetry] = useState<{
    providerStats: { provider: string; calls: number; errors: number; avg_latency: number; total_cost: number }[];
    recentUsage: { provider: string; model: string; tokens_in: number; tokens_out: number; latency_ms: number; status: string; created_at: string }[];
    models: HubModel[];
  } | null>(null);

  const [costData, setCostData] = useState<{
    usageByModel: { model: string; calls: number; total_cost: number; avg_latency: number }[];
    ecoSharePct: number;
    cacheStats: { entries: number; total_hits: number; saved_usd: number };
    recommendations: string[];
  } | null>(null);

  // Scenario Factory (Parts B, C, D)
  const [factoryDelivery, setFactoryDelivery] = useState<{
    systemPrompt: string;
    evaluationProtocol: { benchmarkTarget: string; recommendedCorpusSize: string; monthlyCadence: string };
    validationChecklist: { category: string; item: string }[];
  } | null>(null);
  const [generalistPrompt, setGeneralistPrompt] = useState<string>('');
  const [promptView, setPromptView] = useState<'nionso' | 'generalist'>('nionso');
  const [scenarioCount, setScenarioCount] = useState(100);
  const [factoryLoading, setFactoryLoading] = useState(false);
  const [factoryResult, setFactoryResult] = useState<{
    scenarios: {
      id: string;
      split: string;
      domainFamily: string;
      subdomain: string;
      task: string;
      profile: string;
      register: string;
      language: string;
      constraint: string;
      isSafetyCase: boolean;
      userPrompt: string;
      expectedRubric: string[];
    }[];
    report: {
      totalGenerated: number;
      duplicatesRemoved: number;
      uniquePrompts: number;
      safetyCasesCount: number;
      safetySharePct: number;
      splitCounts: { train: number; validation: number; test: number };
      vocabularyDiversity: {
        distinctTokens: number;
        totalTokens: number;
        typeTokenRatio: number;
        repeatedOpeningRatePct: number;
        glossaryCoveragePct: number;
      };
      theoreticalCombinationsLabel: string;
    };
  } | null>(null);

  // Keys & Webhooks
  const [keys, setKeys] = useState<{ id: string; name: string; key_prefix: string; last_used_at: string | null; created_at: string }[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKeyOnce, setRevealedKeyOnce] = useState<string | null>(null);

  const [webhooks, setWebhooks] = useState<{ id: string; url: string; events_json: string; created_at: string }[]>([]);
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [revealedSecretOnce, setRevealedSecretOnce] = useState<string | null>(null);

  // Side-by-side Mode Maître Compare
  const [comparePrompt, setComparePrompt] = useState('');
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareResult, setCompareResult] = useState<{
    panels: { modelId: string; displayName: string; provider: string; roleLabel: string; text: string; latencyMs: number }[];
    masterSynthesis: string;
  } | null>(null);

  // Live API Runner
  const [apiPrompt, setApiPrompt] = useState('Donne 3 stratégies de croissance numérique en RDC.');
  const [apiLoading, setApiLoading] = useState(false);
  const [apiResponseJson, setApiResponseJson] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  const loadConsole = async () => {
    if (!user) return;
    const [tRes, kRes, wRes, cRes, axRes] = await Promise.all([
      safeFetch<typeof telemetry>('/api/console/telemetry'),
      safeFetch<{ keys: typeof keys }>('/api/console/keys'),
      safeFetch<{ webhooks: typeof webhooks }>('/api/console/webhooks'),
      safeFetch<NonNullable<typeof costData>>('/api/console/cost-optimization'),
      safeFetch<{ delivery: NonNullable<typeof factoryDelivery>; generalistPrompt?: string }>('/api/scenarios/axes'),
    ]);
    if (tRes.ok && tRes.data) setTelemetry(tRes.data);
    if (kRes.ok && kRes.data) setKeys(kRes.data.keys);
    if (wRes.ok && wRes.data) setWebhooks(wRes.data.webhooks);
    if (cRes.ok && cRes.data) setCostData(cRes.data);
    if (axRes.ok && axRes.data?.delivery) setFactoryDelivery(axRes.data.delivery);
    if (axRes.ok && axRes.data?.generalistPrompt) setGeneralistPrompt(axRes.data.generalistPrompt);
  };

  useEffect(() => {
    void loadConsole();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleRunCompare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    setCompareLoading(true);
    const res = await safeFetch<{
      panels: NonNullable<typeof compareResult>['panels'];
      masterSynthesis: string;
      user?: UserProfile;
    }>('/api/chat/compare', {
      method: 'POST',
      body: JSON.stringify({ prompt: comparePrompt, projectId }),
    });
    setCompareLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur comparaison.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setCompareResult({ panels: res.data.panels, masterSynthesis: res.data.masterSynthesis });
    void loadConsole();
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    const res = await safeFetch<{ apiKeyOnce: string }>('/api/console/keys', {
      method: 'POST',
      body: JSON.stringify({ name: newKeyName }),
    });
    if (!res.ok || !res.data) {
      setError(res.error || 'Erreur création clé.');
      return;
    }
    setRevealedKeyOnce(res.data.apiKeyOnce);
    setNewKeyName('');
    void loadConsole();
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    const res = await safeFetch<{ signingSecretOnce: string }>('/api/console/webhooks', {
      method: 'POST',
      body: JSON.stringify({ url: newWebhookUrl }),
    });
    if (!res.ok || !res.data) {
      setError(res.error || 'Erreur webhook.');
      return;
    }
    setRevealedSecretOnce(res.data.signingSecretOnce);
    setNewWebhookUrl('');
    void loadConsole();
  };

  const handleTestApi = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    setApiLoading(true);
    const res = await safeFetch('/api/v1/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt: apiPrompt, deepReasoning: true }),
    });
    setApiLoading(false);
    setApiResponseJson(JSON.stringify(res.ok ? res.data : { error: res.error }, null, 2));
    void loadConsole();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-lg font-bold">
            <Terminal className="h-5 w-5 text-[#B8860B]" />
            <span>Console Développeur & Comparaison Multi-IA</span>
          </h1>
          <p className="text-xs opacity-75">
            Mode Maître comparatif XHIGH, API REST /api/v1/generate, clés hachées SHA-256, webhooks SSRF-protégés et télémétrie.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'compare', label: 'Comparaison Multi-IA' },
            { id: 'api', label: 'Clés API & Testeur' },
            { id: 'webhooks', label: 'Webhooks' },
            { id: 'telemetry', label: 'Télémétrie' },
            { id: 'costs', label: 'Optimisation Coûts' },
            { id: 'factory', label: 'Usine à Scénarios' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                tab === t.id ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/30'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

      {/* TAB 1: MULTI-AI SIDE-BY-SIDE COMPARISON & MASTER SYNTHESIS */}
      {tab === 'compare' && (
        <div className="space-y-4">
          <form onSubmit={handleRunCompare} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 dark:bg-[#1E1912]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-[#B8860B]">
                <Sparkles className="h-4 w-4" />
                <span>Mode Maître — Confrontation multi-modèles + Synthèse XHIGH</span>
              </div>
              <span className="text-[11px] font-semibold">2 crédits</span>
            </div>
            <textarea
              required
              rows={3}
              value={comparePrompt}
              onChange={(e) => setComparePrompt(e.target.value)}
              placeholder="Posez une question complexe, stratégique, juridique ou technique pour obtenir plusieurs angles + une Synthèse Maître vérifiée..."
              className="w-full rounded-xl border border-[#C9A227]/35 p-3 text-xs dark:bg-[#262016]"
            />
            <button
              type="submit"
              disabled={compareLoading}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              {compareLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>{compareLoading ? 'Synthèse Maître en cours…' : 'Comparer & Synthétiser'}</span>
            </button>
          </form>

          {compareResult && (
            <div className="space-y-4">
              <div className="rounded-2xl border-2 border-[#F2B705] bg-[#FFFDF7] p-5 dark:bg-[#221C13]">
                <div className="text-xs font-bold text-[#14532D] dark:text-[#F2B705]">SYNTHÈSE MAÎTRE NIONSO (XHIGH)</div>
                <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed">{compareResult.masterSynthesis}</div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {compareResult.panels.map((p, idx) => (
                  <div key={idx} className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-4 text-xs dark:bg-[#1E1912]">
                    <div className="flex items-center justify-between border-b border-[#C9A227]/20 pb-2">
                      <div>
                        <div className="font-bold">{p.displayName}</div>
                        <div className="text-[11px] text-[#B8860B]">{p.roleLabel}</div>
                      </div>
                      <span className="font-mono text-[11px] opacity-70">{p.latencyMs} ms</span>
                    </div>
                    <div className="mt-3 whitespace-pre-wrap leading-relaxed">{p.text}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: DEVELOPER API KEYS & TESTER */}
      {tab === 'api' && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Key className="h-4 w-4 text-[#B8860B]" />
              <span>Clés API Développeur (stockage haché SHA-256)</span>
            </h2>
            <form onSubmit={handleCreateKey} className="flex gap-2">
              <input
                type="text"
                required
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="Nom de la clé (ex. Backend ERP)"
                className="flex-1 rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
              />
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#3B2A1A] px-3 py-2 font-semibold text-[#FFF8E7]">
                <Plus className="h-3.5 w-3.5" />
                <span>Créer</span>
              </button>
            </form>

            {revealedKeyOnce && (
              <div className="rounded-xl border border-emerald-400 bg-emerald-50 p-3 dark:bg-emerald-950/60">
                <div className="font-bold text-emerald-900 dark:text-emerald-200">
                  Copiez cette clé maintenant (elle ne sera plus jamais réaffichée) :
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] break-all">
                  <span>{revealedKeyOnce}</span>
                  <button
                    type="button"
                    onClick={() => void navigator.clipboard.writeText(revealedKeyOnce)}
                    className="shrink-0 rounded-lg border px-2 py-1"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-[#C9A227]/15">
              {keys.map((k) => (
                <div key={k.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-semibold">{k.name}</div>
                    <div className="font-mono text-[11px] opacity-70">{k.key_prefix}••••••••</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await safeFetch(`/api/console/keys/${k.id}`, { method: 'DELETE' });
                      void loadConsole();
                    }}
                    className="text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
            <h2 className="font-display text-sm font-bold">Testeur en direct : POST /api/v1/generate</h2>
            <pre className="overflow-x-auto rounded-xl bg-[#14110C] p-3 font-mono text-[11px] text-[#FFF8E7]">
              {`curl -X POST /api/v1/generate \\\n  -H "X-Nionso-Api-Key: nio_live_..." \\\n  -H "Content-Type: application/json" \\\n  -d '{"prompt":"...","deepReasoning":true}'`}
            </pre>
            <textarea
              rows={3}
              value={apiPrompt}
              onChange={(e) => setApiPrompt(e.target.value)}
              className="w-full rounded-xl border border-[#C9A227]/35 p-2.5 dark:bg-[#262016]"
            />
            <button
              type="button"
              disabled={apiLoading}
              onClick={handleTestApi}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#14532D] px-4 py-2 font-semibold text-white"
            >
              {apiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>Tester l’endpoint (1 cr., offre payante)</span>
            </button>
            {apiResponseJson && (
              <pre className="max-h-56 overflow-auto rounded-xl bg-[#14110C] p-3 font-mono text-[11px] text-emerald-200">{apiResponseJson}</pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WEBHOOKS */}
      {tab === 'webhooks' && (
        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <Webhook className="h-4 w-4 text-[#B8860B]" />
            <span>Webhooks sortants (vérifiés anti-SSRF)</span>
          </h2>
          <form onSubmit={handleCreateWebhook} className="flex flex-wrap gap-2">
            <input
              type="url"
              required
              value={newWebhookUrl}
              onChange={(e) => setNewWebhookUrl(e.target.value)}
              placeholder="https://votre-domaine.com/hooks/nionso"
              className="min-w-[240px] flex-1 rounded-xl border border-[#C9A227]/35 px-3 py-2 font-mono dark:bg-[#262016]"
            />
            <button type="submit" className="rounded-xl bg-[#3B2A1A] px-4 py-2 font-semibold text-[#FFF8E7]">
              Ajouter Webhook
            </button>
          </form>

          {revealedSecretOnce && (
            <div className="rounded-xl border border-emerald-400 bg-emerald-50 p-3 font-mono text-[11px] dark:bg-emerald-950/60">
              Secret de signature HMAC (copiez-le maintenant) : <strong>{revealedSecretOnce}</strong>
            </div>
          )}

          <div className="divide-y divide-[#C9A227]/15">
            {webhooks.map((w) => (
              <div key={w.id} className="flex items-center justify-between py-2">
                <span className="font-mono">{w.url}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await safeFetch(`/api/console/webhooks/${w.id}`, { method: 'DELETE' });
                    void loadConsole();
                  }}
                  className="text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: TELEMETRY */}
      {tab === 'telemetry' && telemetry && (
        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <Activity className="h-4 w-4 text-[#B8860B]" />
            <span>Santé des fournisseurs & Latence</span>
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[#C9A227]/20">
                  <th className="py-1.5">Fournisseur</th>
                  <th className="py-1.5 text-right">Appels</th>
                  <th className="py-1.5 text-right">Erreurs</th>
                  <th className="py-1.5 text-right">Latence moy.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9A227]/10">
                {telemetry.providerStats.map((s) => (
                  <tr key={s.provider}>
                    <td className="py-1.5 font-bold uppercase">{s.provider}</td>
                    <td className="py-1.5 text-right tabular-nums">{s.calls}</td>
                    <td className="py-1.5 text-right tabular-nums">{s.errors}</td>
                    <td className="py-1.5 text-right tabular-nums">{Math.round(s.avg_latency)} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: COST OPTIMIZATION (PHASE 5) */}
      {tab === 'costs' && costData && (
        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <TrendingDown className="h-4 w-4 text-[#B8860B]" />
            <span>Optimisation des Coûts & Routage Éco</span>
          </h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#FFF8E7] p-3.5 dark:bg-[#262016]">
              <div className="opacity-70">Part routage Éco (Flash Lite)</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums text-[#14532D] dark:text-[#F2B705]">
                {costData.ecoSharePct} %
              </div>
            </div>
            <div className="rounded-xl bg-[#FFF8E7] p-3.5 dark:bg-[#262016]">
              <div className="opacity-70">Entrées en cache serveur</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums">
                {costData.cacheStats.entries} ({costData.cacheStats.total_hits} hits)
              </div>
            </div>
            <div className="rounded-xl bg-[#FFF8E7] p-3.5 dark:bg-[#262016]">
              <div className="opacity-70">Économie cache estimée</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums text-[#B8860B]">
                ${costData.cacheStats.saved_usd.toFixed(4)}
              </div>
            </div>
          </div>

          {costData.usageByModel.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-[#C9A227]/20">
                    <th className="py-1.5">Modèle</th>
                    <th className="py-1.5 text-right">Appels</th>
                    <th className="py-1.5 text-right">Coût est.</th>
                    <th className="py-1.5 text-right">Latence moy.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C9A227]/10">
                  {costData.usageByModel.map((m) => (
                    <tr key={m.model}>
                      <td className="py-1.5 font-mono font-semibold">{m.model}</td>
                      <td className="py-1.5 text-right tabular-nums">{m.calls}</td>
                      <td className="py-1.5 text-right tabular-nums">${(m.total_cost || 0).toFixed(4)}</td>
                      <td className="py-1.5 text-right tabular-nums">{Math.round(m.avg_latency || 0)} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <ul className="list-disc space-y-1 pl-4 opacity-85">
            {costData.recommendations.map((rec, i) => (
              <li key={i}>{rec}</li>
            ))}
          </ul>
        </div>
      )}

      {/* TAB 6: SCENARIO FACTORY, EVALUATION & DELIVERY (PARTS B, C, D) */}
      {tab === 'factory' && (
        <div className="space-y-5 text-xs">
          <div className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 dark:bg-[#1E1912]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 font-display text-sm font-bold">
                  <Layers className="h-4 w-4 text-[#B8860B]" />
                  <span>Usine à Scénarios NIONSO (6 Axes · Déduplication · 90/5/5)</span>
                </h2>
                <p className="mt-0.5 opacity-75">
                  Échantillonnage aléatoire pondéré sur domaines, tâches, profils, registres, langues et contraintes (≥ 10 % cas de refus).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={scenarioCount}
                  onChange={(e) => setScenarioCount(Number(e.target.value))}
                  className="rounded-xl border border-[#C9A227]/35 px-2.5 py-1.5 font-semibold dark:bg-[#262016]"
                >
                  <option value={50}>50 scénarios</option>
                  <option value={200}>200 scénarios</option>
                  <option value={1000}>1 000 scénarios (échantillon livrable)</option>
                </select>
                <button
                  type="button"
                  disabled={factoryLoading}
                  onClick={async () => {
                    if (!user) return onOpenAuth();
                    setFactoryLoading(true);
                    const res = await safeFetch<NonNullable<typeof factoryResult>>('/api/scenarios/generate', {
                      method: 'POST',
                      body: JSON.stringify({ count: scenarioCount }),
                    });
                    setFactoryLoading(false);
                    if (res.ok && res.data) setFactoryResult(res.data);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B2A1A] px-3.5 py-2 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
                >
                  {factoryLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                  <span>Générer & Analyser</span>
                </button>
              </div>
            </div>

            {factoryResult && (
              <div className="space-y-4 pt-2">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-xl bg-[#FFF8E7] p-3 dark:bg-[#262016]">
                    <div className="opacity-70">Uniques générés</div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums">{factoryResult.report.totalGenerated}</div>
                    <div className="text-[11px] opacity-65">{factoryResult.report.duplicatesRemoved} doublon(s) retiré(s)</div>
                  </div>
                  <div className="rounded-xl bg-[#FFF8E7] p-3 dark:bg-[#262016]">
                    <div className="opacity-70">Cas de refus / sécurité</div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums text-[#14532D] dark:text-[#F2B705]">
                      {factoryResult.report.safetySharePct} %
                    </div>
                    <div className="text-[11px] opacity-65">{factoryResult.report.safetyCasesCount} scénarios</div>
                  </div>
                  <div className="rounded-xl bg-[#FFF8E7] p-3 dark:bg-[#262016]">
                    <div className="opacity-70">Diversité lexicale (TTR)</div>
                    <div className="mt-1 font-display text-lg font-bold tabular-nums">
                      {factoryResult.report.vocabularyDiversity.typeTokenRatio}
                    </div>
                    <div className="text-[11px] opacity-65">
                      {factoryResult.report.vocabularyDiversity.distinctTokens} mots · glossaire {factoryResult.report.vocabularyDiversity.glossaryCoveragePct}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FFF8E7] p-3 dark:bg-[#262016]">
                    <div className="opacity-70">Découpage 90/5/5</div>
                    <div className="mt-1 font-mono font-bold tabular-nums">
                      {factoryResult.report.splitCounts.train} / {factoryResult.report.splitCounts.validation} / {factoryResult.report.splitCounts.test}
                    </div>
                    <div className="text-[11px] opacity-65">Train · Val · Test</div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const jsonl = factoryResult.scenarios.map((s) => JSON.stringify(s)).join('\n');
                      const blob = new Blob([jsonl], { type: 'application/x-ndjson;charset=utf-8' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `nionso-scenarios-${factoryResult.report.totalGenerated}.jsonl`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#14532D] px-3.5 py-2 font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Exporter l’échantillon (.JSONL)</span>
                  </button>
                </div>

                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {factoryResult.scenarios.slice(0, 12).map((sc) => (
                    <div key={sc.id} className="rounded-xl border border-[#C9A227]/20 bg-[#FFFDF7] p-3 dark:bg-[#262016]">
                      <div className="font-mono text-[11px] font-bold text-[#B8860B]">
                        {sc.id} · {sc.split} · {sc.subdomain} · {sc.language} · {sc.register}
                      </div>
                      <div className="mt-1 font-medium">{sc.userPrompt}</div>
                      <div className="mt-1 text-[11px] opacity-70">Grille : {sc.expectedRubric.join(' · ')}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {factoryDelivery && (
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 dark:bg-[#1E1912]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold">
                    {promptView === 'generalist'
                      ? 'Prompt Maître Officiel — Mode Généraliste'
                      : 'Prompt Système Officiel — NIONSO (Partie A)'}
                  </h3>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setPromptView('nionso')}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                        promptView === 'nionso'
                          ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                          : 'border border-[#C9A227]/30'
                      }`}
                    >
                      NIONSO Studio
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromptView('generalist')}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold ${
                        promptView === 'generalist'
                          ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                          : 'border border-[#C9A227]/30'
                      }`}
                    >
                      Généraliste
                    </button>
                  </div>
                </div>
                <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#FFF8E7] p-3 font-mono text-[11px] leading-relaxed dark:bg-[#262016]">
                  {promptView === 'generalist' && generalistPrompt ? generalistPrompt : factoryDelivery.systemPrompt}
                </pre>
              </div>
              <div className="space-y-3 rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 dark:bg-[#1E1912]">
                <h3 className="font-display text-sm font-bold">Évaluation Continue & Validations (Parties C & D)</h3>
                <p className="opacity-80">{factoryDelivery.evaluationProtocol.benchmarkTarget}</p>
                <div className="divide-y divide-[#C9A227]/15">
                  {factoryDelivery.validationChecklist.map((v, i) => (
                    <div key={i} className="py-2">
                      <div className="font-bold text-[#B8860B]">{v.category}</div>
                      <div className="opacity-85">{v.item}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
