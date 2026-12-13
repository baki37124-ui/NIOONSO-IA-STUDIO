import React, { useEffect, useState } from 'react';
import { Loader2, Play, Plus, ShieldAlert, Trash2, Workflow } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import { safeJsonParse } from '../../lib/sanitize';
import type { UserProfile } from '../../types';

interface AutomationStudioProps {
  user: UserProfile | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

interface AutomationRecord {
  id: string;
  name: string;
  trigger_type: string;
  schedule_cron: string;
  condition_expr: string;
  steps_json: string;
  requires_confirmation: number;
  last_run_at: string | null;
}

interface AutomationRunRecord {
  id: string;
  automation_id: string;
  status: string;
  logs_json: string;
  output_text: string;
  created_at: string;
}

export const AutomationStudio: React.FC<AutomationStudioProps> = ({
  user,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [automations, setAutomations] = useState<AutomationRecord[]>([]);
  const [runs, setRuns] = useState<AutomationRunRecord[]>([]);
  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<'manual' | 'scheduled' | 'webhook_event'>('manual');
  const [conditionExpr, setConditionExpr] = useState('');
  const [aiInstruction, setAiInstruction] = useState('Résume en 5 points clés et propose les prochaines actions.');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [requiresConfirmation, setRequiresConfirmation] = useState(true);

  const [payloadMap, setPayloadMap] = useState<Record<string, string>>({});
  const [confirmPendingId, setConfirmPendingId] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    if (!user) return;
    const res = await safeFetch<{ automations: AutomationRecord[]; runs: AutomationRunRecord[] }>('/api/automations');
    if (res.ok && res.data) {
      setAutomations(res.data.automations);
      setRuns(res.data.runs);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    const steps: { type: string; instruction?: string; webhookUrl?: string }[] = [
      { type: 'ai_transform', instruction: aiInstruction },
    ];
    if (webhookUrl.trim()) {
      steps.push({ type: 'webhook', webhookUrl: webhookUrl.trim() });
    }

    const res = await safeFetch('/api/automations', {
      method: 'POST',
      body: JSON.stringify({
        name,
        triggerType,
        conditionExpr,
        steps,
        requiresConfirmation,
      }),
    });

    if (!res.ok) {
      setError(res.error || 'Création refusée.');
      return;
    }
    setName('');
    setConditionExpr('');
    setWebhookUrl('');
    await loadData();
  };

  const executeWorkflow = async (id: string, confirmed: boolean) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    setRunningId(id);
    const res = await safeFetch<{ code?: string; user?: UserProfile }>(`/api/automations/${id}/run`, {
      method: 'POST',
      body: JSON.stringify({
        payloadInput: payloadMap[id] || 'Données d’entrée par défaut',
        confirmed,
      }),
    });
    setRunningId(null);

    if (!res.ok) {
      if (res.status === 409) {
        setConfirmPendingId(id);
        return;
      }
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur lors de l’exécution.');
      return;
    }

    setConfirmPendingId(null);
    if (res.data?.user) onUserRefresh(res.data.user);
    await loadData();
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-5">
        <form onSubmit={handleCreate} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 lg:col-span-2 dark:bg-[#1E1912]">
          <h1 className="flex items-center gap-2 font-display text-base font-bold">
            <Workflow className="h-5 w-5 text-[#B8860B]" />
            <span>Nouveau Workflow d’Automatisation</span>
          </h1>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom du workflow (ex. Synthèse client + Webhook CRM)"
            className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-xs dark:bg-[#262016]"
          />
          <select
            value={triggerType}
            onChange={(e) => setTriggerType(e.target.value as typeof triggerType)}
            className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-xs dark:bg-[#262016]"
          >
            <option value="manual">Déclencheur : Manuel</option>
            <option value="scheduled">Déclencheur : Planifié</option>
            <option value="webhook_event">Déclencheur : Événement API</option>
          </select>
          <input
            type="text"
            value={conditionExpr}
            onChange={(e) => setConditionExpr(e.target.value)}
            placeholder="Condition (mot-clé requis dans l’entrée, optionnel)"
            className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-xs dark:bg-[#262016]"
          />
          <div>
            <label className="text-xs font-semibold">Étape 1 : Transformation IA (XHIGH)</label>
            <textarea
              required
              rows={3}
              value={aiInstruction}
              onChange={(e) => setAiInstruction(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#C9A227]/35 p-2.5 text-xs dark:bg-[#262016]"
            />
          </div>
          <div>
            <label className="text-xs font-semibold">Étape 2 : Webhook HTTPS externe (optionnel, protégé SSRF)</label>
            <input
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://api.votre-service.com/webhook"
              className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 font-mono text-xs dark:bg-[#262016]"
            />
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={requiresConfirmation}
              onChange={(e) => setRequiresConfirmation(e.target.checked)}
              className="h-4 w-4 accent-[#14532D]"
            />
            <span>Confirmation manuelle avant exécution</span>
          </label>
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
          >
            <Plus className="h-4 w-4" />
            <span>Enregistrer le workflow</span>
          </button>
        </form>

        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 lg:col-span-3 dark:bg-[#1E1912]">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold">Workflows actifs ({automations.length})</h2>
            <span className="text-[11px] font-semibold text-[#B8860B]">1 crédit / exécution</span>
          </div>

          {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

          {automations.length === 0 ? (
            <p className="text-xs opacity-70">Aucun workflow enregistré pour le moment.</p>
          ) : (
            <div className="space-y-3">
              {automations.map((wf) => {
                const steps = safeJsonParse<{ type: string; webhookUrl?: string }[]>(wf.steps_json, []);
                return (
                  <div key={wf.id} className="space-y-2 rounded-xl border border-[#C9A227]/25 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold">{wf.name}</div>
                        <div className="text-[11px] opacity-70">
                          Déclencheur : {wf.trigger_type} · {steps.length} étape(s)
                          {wf.condition_expr ? ` · Condition : « ${wf.condition_expr} »` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await safeFetch(`/api/automations/${wf.id}`, { method: 'DELETE' });
                          void loadData();
                        }}
                        className="text-red-500"
                        aria-label="Supprimer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <textarea
                      rows={2}
                      value={payloadMap[wf.id] || ''}
                      onChange={(e) => setPayloadMap((prev) => ({ ...prev, [wf.id]: e.target.value }))}
                      placeholder="Données d’entrée pour tester ce workflow..."
                      className="w-full rounded-xl border border-[#C9A227]/30 p-2 text-xs dark:bg-[#262016]"
                    />

                    {confirmPendingId === wf.id ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 p-2.5 dark:bg-amber-950/60">
                        <span className="flex items-center gap-1.5 text-amber-950 dark:text-amber-100">
                          <ShieldAlert className="h-4 w-4" />
                          <span>Confirmez l’exécution (inclut traitement IA / action externe) :</span>
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void executeWorkflow(wf.id, true)}
                            className="rounded-lg bg-[#14532D] px-3 py-1 font-semibold text-white"
                          >
                            Confirmer & Lancer
                          </button>
                          <button type="button" onClick={() => setConfirmPendingId(null)} className="underline">
                            Annuler
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={runningId === wf.id}
                        onClick={() => void executeWorkflow(wf.id, false)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#14532D] px-3.5 py-1.5 font-semibold text-white disabled:opacity-60"
                      >
                        {runningId === wf.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                        <span>Exécuter</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* History */}
      <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
        <h2 className="font-display text-sm font-bold">Historique des exécutions</h2>
        {runs.length === 0 ? (
          <p className="mt-2 opacity-70">Aucune exécution enregistrée.</p>
        ) : (
          <div className="mt-3 space-y-3">
            {runs.map((r) => {
              const logs = safeJsonParse<string[]>(r.logs_json, []);
              return (
                <div key={r.id} className="rounded-xl border border-[#C9A227]/20 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase">{r.status}</span>
                    <span className="opacity-65">{new Date(r.created_at).toLocaleString('fr-FR')}</span>
                  </div>
                  <ul className="mt-1 list-disc pl-5 text-[11px] opacity-80">
                    {logs.map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                  {r.output_text && (
                    <div className="mt-2 whitespace-pre-wrap rounded-lg bg-[#FFF8E7]/70 p-2.5 dark:bg-[#262016]">{r.output_text}</div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
