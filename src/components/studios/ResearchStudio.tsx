import React, { useState } from 'react';
import { ExternalLink, Globe, Lock, Search } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import { toSafeExternalHref } from '../../lib/sanitize';
import type { UserProfile } from '../../types';

interface ResearchStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const ResearchStudio: React.FC<ResearchStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [query, setQuery] = useState('');
  const [urlsText, setUrlsText] = useState('');
  const [report, setReport] = useState('');
  const [sources, setSources] = useState<{ title: string; uri: string }[]>([]);
  const [artifactId, setArtifactId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);

  const handleResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setLoading(true);
    setError(null);
    setVaultNotice(null);

    const urls = urlsText
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter(Boolean);

    const res = await safeFetch<{
      reportMarkdown: string;
      sources: { title: string; uri: string }[];
      artifactId: string;
      user: UserProfile;
    }>('/api/studios/research', {
      method: 'POST',
      body: JSON.stringify({ query, urls, projectId }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur lors de la recherche.');
      return;
    }

    setReport(res.data.reportMarkdown);
    setSources(res.data.sources || []);
    setArtifactId(res.data.artifactId);
    onUserRefresh(res.data.user);
  };

  const saveToVault = async () => {
    if (!artifactId) return;
    const res = await safeFetch<{ filename: string }>(`/api/studios/artifacts/${artifactId}/vault`, { method: 'POST' });
    if (res.ok && res.data) setVaultNotice(`Synthèse chiffrée dans Vault (${res.data.filename}).`);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleResearch} className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 space-y-4 dark:bg-[#1E1912]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold">NIONSO Research Studio</h1>
            <p className="text-xs opacity-75">
              Recherche documentaire et web avec distinction explicite entre faits vérifiés, hypothèses et incertitudes.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#B8860B]">2 crédits · Sources Web vérifiées</span>
        </div>

        <input
          type="text"
          required
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ex. État de l’adoption du paiement mobile en Afrique centrale en 2025-2026…"
          className="w-full rounded-xl border border-[#C9A227]/35 px-4 py-3 text-sm dark:bg-[#262016]"
        />

        <div>
          <label className="text-[11px] font-medium opacity-75">URLs spécifiques à analyser (optionnel, une par ligne)</label>
          <textarea
            rows={2}
            value={urlsText}
            onChange={(e) => setUrlsText(e.target.value)}
            placeholder="https://..."
            className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
          />
        </div>

        {error && <div className="rounded-xl bg-red-50 p-2.5 text-xs text-red-900">{error}</div>}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          <Search className="h-4 w-4" />
          <span>{loading ? 'Recherche et vérification des sources…' : 'Lancer la recherche vérifiée'}</span>
        </button>
      </form>

      {report && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-8 dark:bg-[#1E1912]">
            <div className="mb-3 flex items-center justify-between border-b border-[#C9A227]/20 pb-2">
              <span className="font-display text-sm font-bold">Synthèse & Niveau de certitude</span>
              {artifactId && (
                <button
                  type="button"
                  onClick={saveToVault}
                  className="flex items-center gap-1 rounded-lg bg-[#14532D] px-2.5 py-1 text-[11px] font-semibold text-white"
                >
                  <Lock className="h-3 w-3" />
                  <span>Archiver dans Vault</span>
                </button>
              )}
            </div>
            {vaultNotice && <div className="mb-3 rounded-xl bg-emerald-50 p-2 text-xs text-emerald-900">{vaultNotice}</div>}
            <div className="whitespace-pre-wrap text-sm leading-relaxed">{report}</div>
          </div>

          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-4 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Globe className="h-4 w-4 text-[#B8860B]" />
              <span>Bibliographie & Sources ({sources.length})</span>
            </h2>
            {sources.length === 0 ? (
              <p className="mt-3 text-xs opacity-65">Aucune source web externe attachée à cette requête.</p>
            ) : (
              <ul className="mt-3 space-y-2.5 text-xs">
                {sources.map((s, idx) => {
                  const safeHref = toSafeExternalHref(s.uri);
                  return (
                    <li key={idx} className="rounded-xl border border-[#C9A227]/20 p-2.5">
                      {safeHref ? (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-start justify-between gap-2 font-medium text-[#3B2A1A] hover:text-[#B8860B] dark:text-[#FFF8E7]"
                        >
                          <span className="line-clamp-2">{s.title}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      ) : (
                        <div className="line-clamp-2 font-medium text-[#3B2A1A] dark:text-[#FFF8E7]">{s.title}</div>
                      )}
                      <div className="mt-1 truncate text-[10px] opacity-60">{s.uri}</div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
