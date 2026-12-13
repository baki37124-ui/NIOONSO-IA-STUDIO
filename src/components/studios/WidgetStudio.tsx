import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe, MessageSquare, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface WidgetItem {
  id: string;
  site_key: string;
  name: string;
  allowedDomains: string[];
  primary_color: string;
  accent_color: string;
  welcome_message: string;
  position: string;
  knowledge_base_text: string;
  whiteLabel: boolean;
  daily_visitor_limit: number;
  isActive: boolean;
  stats: {
    totalMessages: number;
    totalCredits: number;
    topQuestions: { question: string; cnt: number }[];
  };
}

interface WidgetStudioProps {
  user: UserProfile | null;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const WidgetStudio: React.FC<WidgetStudioProps> = ({ user, onOpenAuth, onOpenPricing }) => {
  const [widgets, setWidgets] = useState<WidgetItem[]>([]);
  const [maxSites, setMaxSites] = useState(0);
  const [whiteLabelAllowed, setWhiteLabelAllowed] = useState(false);

  const [name, setName] = useState('');
  const [domains, setDomains] = useState('monsite.com');
  const [primaryColor, setPrimaryColor] = useState('#F2B705');
  const [accentColor, setAccentColor] = useState('#3B2A1A');
  const [welcomeMessage, setWelcomeMessage] = useState('Bonjour ! Posez-nous vos questions.');
  const [knowledgeBase, setKnowledgeBase] = useState('');
  const [whiteLabel, setWhiteLabel] = useState(false);

  const [selectedWidget, setSelectedWidget] = useState<WidgetItem | null>(null);
  const [testQuestion, setTestQuestion] = useState('');
  const [testAnswer, setTestAnswer] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadWidgets = async () => {
    if (!user) return;
    const res = await safeFetch<{ widgets: WidgetItem[]; maxSites: number; whiteLabelAllowed: boolean }>('/api/widgets');
    if (res.ok && res.data) {
      setWidgets(res.data.widgets);
      setMaxSites(res.data.maxSites);
      setWhiteLabelAllowed(res.data.whiteLabelAllowed);
      if (res.data.widgets.length > 0 && !selectedWidget) {
        setSelectedWidget(res.data.widgets[0]);
      }
    }
  };

  useEffect(() => {
    void loadWidgets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);

    const res = await safeFetch<{ id: string; siteKey: string }>('/api/widgets', {
      method: 'POST',
      body: JSON.stringify({
        name,
        allowedDomains: domains.split(/[,\s]+/).filter(Boolean),
        primaryColor,
        accentColor,
        welcomeMessage,
        knowledgeBaseText: knowledgeBase,
        whiteLabel,
      }),
    });

    if (!res.ok) {
      if (res.status === 403) onOpenPricing();
      setError(res.error || 'Impossible de créer le widget.');
      return;
    }

    setName('');
    setKnowledgeBase('');
    await loadWidgets();
  };

  const handleTestChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWidget || !testQuestion.trim()) return;
    setTestAnswer('Réflexion…');
    const res = await safeFetch<{ answer: string }>('/api/widget/chat', {
      method: 'POST',
      body: JSON.stringify({ siteKey: selectedWidget.site_key, question: testQuestion }),
    });
    setTestAnswer(res.ok && res.data ? res.data.answer : res.error || 'Erreur');
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://votre-domaine-nionso';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-lg font-bold">Widget d’intégration Web (Section 9)</h1>
          <p className="text-xs opacity-75">
            Intégrez NIONSO en une ligne (&lt; 30 Ko, Shadow DOM) avec base documentaire RAG, domaines autorisés et zéro secret exposé.
          </p>
        </div>
        {user && (
          <span className="rounded-xl bg-[#F2B705]/25 px-3 py-1.5 text-xs font-semibold">
            Sites utilisés : {widgets.length} / {maxSites}
          </span>
        )}
      </div>

      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900">{error}</div>}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Create widget form */}
        <form onSubmit={handleCreate} className="space-y-3 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-5 dark:bg-[#1E1912]">
          <h2 className="flex items-center gap-2 font-display text-sm font-bold">
            <Plus className="h-4 w-4 text-[#B8860B]" />
            <span>Nouveau widget de site</span>
          </h2>

          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom du site (ex. Boutique Kinshasa)"
            className="w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
          />

          <div>
            <label className="text-[11px] font-medium opacity-75">Domaines autorisés (séparés par virgule)</label>
            <input
              type="text"
              required
              value={domains}
              onChange={(e) => setDomains(e.target.value)}
              placeholder="monsite.com, app.monsite.com"
              className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/25 px-3 py-2">
              <span>Couleur principale</span>
              <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="h-6 w-6" />
            </label>
            <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/25 px-3 py-2">
              <span>En-tête</span>
              <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="h-6 w-6" />
            </label>
          </div>

          <input
            type="text"
            value={welcomeMessage}
            onChange={(e) => setWelcomeMessage(e.target.value)}
            placeholder="Message d’accueil"
            className="w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
          />

          <div>
            <label className="text-[11px] font-medium opacity-75">Base de connaissances du site (RAG — tarifs, horaires, FAQ)</label>
            <textarea
              rows={4}
              value={knowledgeBase}
              onChange={(e) => setKnowledgeBase(e.target.value)}
              placeholder="Collez ici les informations de votre entreprise ou site…"
              className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
            />
          </div>

          <label className={`flex items-center justify-between rounded-xl border border-[#C9A227]/20 px-3 py-2 text-xs ${!whiteLabelAllowed ? 'opacity-50' : ''}`}>
            <span>Marque blanche (Okapi Royal uniquement)</span>
            <input
              type="checkbox"
              disabled={!whiteLabelAllowed}
              checked={whiteLabel}
              onChange={(e) => setWhiteLabel(e.target.checked)}
              className="accent-[#B8860B]"
            />
          </label>

          <button
            type="submit"
            className="w-full rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
          >
            Créer le widget & générer la clé publique
          </button>
        </form>

        {/* Widgets list & live preview */}
        <div className="space-y-4 lg:col-span-7">
          {widgets.length === 0 ? (
            <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-6 text-center text-xs opacity-70 dark:bg-[#1E1912]">
              <Globe className="mx-auto mb-2 h-8 w-8 text-[#B8860B]" />
              {maxSites === 0
                ? 'Activez une offre dès Sève (9 $/mois) pour intégrer NIONSO sur votre site web.'
                : 'Créez votre premier widget pour obtenir son code d’intégration en une ligne.'}
            </div>
          ) : (
            widgets.map((w) => {
              const snippet = `<script src="${origin}/widget.js" data-site-key="${w.site_key}" async></script>`;
              return (
                <div
                  key={w.id}
                  onClick={() => setSelectedWidget(w)}
                  className={`cursor-pointer rounded-2xl border p-5 transition-colors dark:bg-[#1E1912] ${
                    selectedWidget?.id === w.id ? 'border-[#B8860B] bg-white' : 'border-[#C9A227]/25 bg-white/80'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display text-sm font-bold">{w.name}</h3>
                        <span className="rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                          {w.allowedDomains.join(', ')}
                        </span>
                      </div>
                      <div className="mt-1 font-mono text-[11px] opacity-70">Clé publique : {w.site_key}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await safeFetch(`/api/widgets/${w.id}`, { method: 'DELETE' });
                        if (selectedWidget?.id === w.id) setSelectedWidget(null);
                        void loadWidgets();
                      }}
                      className="p-1 text-red-600"
                      aria-label="Supprimer le widget"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#1A1A1A] p-2.5 font-mono text-[11px] text-[#FFF8E7]">
                    <code className="flex-1 overflow-x-auto whitespace-nowrap">{snippet}</code>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        navigator.clipboard?.writeText(snippet);
                        setCopiedId(w.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="shrink-0 rounded-lg bg-[#F2B705] px-2.5 py-1 text-[10px] font-bold text-[#3B2A1A]"
                    >
                      {copiedId === w.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] opacity-75">
                    <span>{w.stats.totalMessages} échanges visiteurs</span>
                    <span>{w.stats.totalCredits} crédits consommés</span>
                    <span className="flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#14532D]" />
                      Zéro paiement & zéro secret exposés
                    </span>
                  </div>
                </div>
              );
            })
          )}

          {selectedWidget && (
            <form onSubmit={handleTestChat} className="rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 space-y-3 dark:bg-[#1E1912]">
              <div className="flex items-center gap-2 font-display text-sm font-bold">
                <MessageSquare className="h-4 w-4 text-[#B8860B]" />
                <span>Simulateur visiteur — {selectedWidget.name}</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={testQuestion}
                  onChange={(e) => setTestQuestion(e.target.value)}
                  placeholder="Posez une question comme un visiteur du site…"
                  className="flex-1 rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                />
                <button type="submit" className="rounded-xl bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#3B2A1A]">
                  Tester
                </button>
              </div>
              {testAnswer && (
                <div className="rounded-xl bg-[#FFF8E7] p-3 text-xs dark:bg-[#262016]">{testAnswer}</div>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
