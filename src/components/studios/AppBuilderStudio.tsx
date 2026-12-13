import React, { useState } from 'react';
import JSZip from 'jszip';
import { CheckCircle2, CloudUpload, Download, Eye, FileCode, FolderArchive, Globe, Layers, Loader2, Palette, Shield } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface AppBuilderStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

interface AppBuilderResult {
  appName: string;
  assumptions?: string;
  architectureSummary: string;
  designBrief?: {
    palette: string[];
    fonts: string[];
    layoutSummary: string;
    visitorFlow: string;
  };
  previewHtml: string;
  files: { path: string; description: string; content: string }[];
  securityChecklist: string[];
  deploymentGuide?: string[];
  customizationList?: string[];
  qualityChecklist?: { item: string; passed: boolean }[];
  model: string;
}

export const AppBuilderStudio: React.FC<AppBuilderStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [appType, setAppType] = useState<'webmaster' | 'landing' | 'webapp' | 'dashboard' | 'ecommerce' | 'api_fullstack'>('webmaster');
  const [prompt, setPrompt] = useState('');
  const [currencyHint, setCurrencyHint] = useState('USD ($)');
  const [whatsappHint, setWhatsappHint] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AppBuilderResult | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'files'>('preview');
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);

  const handleBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    setLoading(true);
    const enrichedPrompt =
      appType === 'webmaster' || appType === 'landing'
        ? `${prompt.trim()}\nDevise souhaitée : ${currencyHint}.${whatsappHint.trim() ? `\nContact WhatsApp à intégrer : ${whatsappHint.trim()}` : ''}`
        : prompt.trim();

    const res = await safeFetch<AppBuilderResult & { user?: UserProfile }>('/api/studios/app-builder', {
      method: 'POST',
      body: JSON.stringify({ appType, prompt: enrichedPrompt, projectId }),
    });
    setLoading(false);

    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur App Builder / Webmaster.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setResult(res.data);
    setSelectedFileIdx(0);
    setViewMode('preview');
  };

  const downloadHtmlPreview = () => {
    if (!result) return;
    const blob = new Blob([result.previewHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'index.html';
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadProjectBundleJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify({ appName: result.appName, files: result.files }, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-project.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadZipBundle = async () => {
    if (!result) return;
    const zip = new JSZip();
    let hasIndex = false;
    for (const file of result.files) {
      const normalizedPath = file.path.replace(/^\/+/, '');
      if (!normalizedPath) continue;
      if (normalizedPath.toLowerCase() === 'index.html') hasIndex = true;
      zip.file(normalizedPath, file.content);
    }
    if (!hasIndex && result.previewHtml) {
      zip.file('index.html', result.previewHtml);
    }
    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${result.appName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'site-web'}-cloudflare-pages.zip`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 dark:bg-[#1E1912]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 font-display text-lg font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
              <Layers className="h-5 w-5 text-[#B8860B]" />
              <span>Webmaster & App Builder Studio — Sandbox Isolé</span>
            </h1>
            <p className="mt-1 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
              Concevez un site web complet prêt à déployer sur Cloudflare Pages (mobile d’abord, WCAG AA, zéro lorem ipsum) ou une application interactive.
            </p>
          </div>
          <span className="rounded-xl bg-[#F2B705]/20 px-2.5 py-1 text-[11px] font-semibold">3 crédits · Offres payantes</span>
        </div>

        <form onSubmit={handleBuild} className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'webmaster', label: 'Webmaster Pro (Site prêt à déployer)' },
              { id: 'landing', label: 'Site Vitrine' },
              { id: 'webapp', label: 'Application Web' },
              { id: 'dashboard', label: 'Tableau de bord' },
              { id: 'ecommerce', label: 'Boutique' },
              { id: 'api_fullstack', label: 'Full-Stack + API' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setAppType(t.id as typeof appType)}
                className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                  appType === t.id ? 'border-[#B8860B] bg-[#F2B705]/25' : 'border-[#C9A227]/25'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {(appType === 'webmaster' || appType === 'landing') && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold opacity-80">Devise affichée (optionnel)</label>
                <input
                  type="text"
                  value={currencyHint}
                  onChange={(e) => setCurrencyHint(e.target.value)}
                  placeholder="USD ($), FC, XAF…"
                  className="w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold opacity-80">Numéro WhatsApp / Contact (optionnel)</label>
                <input
                  type="text"
                  value={whatsappHint}
                  onChange={(e) => setWhatsappHint(e.target.value)}
                  placeholder="Ex. +243 810 000 000 (sinon à personnaliser)"
                  className="w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-semibold opacity-80">Brief du site ou de l’application</label>
            <textarea
              required
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ex. Site professionnel pour une boulangerie artisanale à Lubumbashi (commandes gâteaux sur WhatsApp, carte des pains, horaires, ton chaleureux)..."
              className="w-full rounded-xl border border-[#C9A227]/35 bg-white p-3 text-xs dark:bg-[#262016]"
            />
          </div>

          {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-60 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
            <span>{loading ? 'Conception & vérification en cours…' : 'Concevoir & générer le site complet'}</span>
          </button>
        </form>
      </div>

      {result && (
        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 dark:bg-[#1E1912]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold">{result.appName}</h2>
              <p className="text-xs opacity-75">{result.architectureSummary}</p>
              {result.assumptions && (
                <p className="mt-1 text-[11px] font-medium text-[#B8860B]">Hypothèses : {result.assumptions}</p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setViewMode('preview')}
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  viewMode === 'preview' ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/30'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Aperçu direct</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('files')}
                className={`inline-flex min-h-[40px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  viewMode === 'files' ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/30'
                }`}
              >
                <FileCode className="h-3.5 w-3.5" />
                <span>Fichiers ({result.files.length})</span>
              </button>
              <button
                type="button"
                onClick={downloadHtmlPreview}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>index.html</span>
              </button>
              <button
                type="button"
                onClick={downloadZipBundle}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#F2B705] px-3 py-1.5 text-xs font-semibold text-[#3B2A1A]"
              >
                <FolderArchive className="h-3.5 w-3.5" />
                <span>Dossier ZIP</span>
              </button>
              <button
                type="button"
                onClick={downloadProjectBundleJson}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-[#C9A227]/40 px-3 py-1.5 text-xs font-semibold"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Projet JSON</span>
              </button>
            </div>
          </div>

          {result.designBrief && (
            <div className="grid gap-3 rounded-xl border border-[#C9A227]/25 bg-[#FFF8E7]/70 p-3.5 text-xs dark:bg-[#262016] sm:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-[#B8860B]">
                  <Palette className="h-3.5 w-3.5" />
                  <span>Direction artistique (Étape 2)</span>
                </div>
                <div>
                  <strong>Palette :</strong> {result.designBrief.palette.join(' · ')}
                </div>
                <div>
                  <strong>Polices :</strong> {result.designBrief.fonts.join(', ')}
                </div>
              </div>
              <div className="space-y-1">
                <div>
                  <strong>Structure :</strong> {result.designBrief.layoutSummary}
                </div>
                <div>
                  <strong>Parcours visiteur :</strong> {result.designBrief.visitorFlow}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            <Shield className="h-4 w-4 shrink-0" />
            <span>Isolation stricte : l’aperçu s’exécute dans un bac à sable sans accès à votre session ni au DOM parent.</span>
          </div>

          {viewMode === 'preview' ? (
            <iframe
              title={result.appName}
              sandbox="allow-scripts"
              srcDoc={result.previewHtml}
              className="h-[520px] w-full rounded-2xl border border-[#C9A227]/35 bg-white"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-4">
              <div className="space-y-1.5">
                {result.files.map((f, idx) => (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedFileIdx(idx)}
                    className={`w-full rounded-xl px-3 py-2 text-left font-mono text-xs ${
                      selectedFileIdx === idx ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/20'
                    }`}
                  >
                    {f.path}
                  </button>
                ))}
              </div>
              <div className="md:col-span-3">
                {result.files[selectedFileIdx] && (
                  <div>
                    <div className="mb-2 text-xs opacity-75">{result.files[selectedFileIdx].description}</div>
                    <pre className="max-h-[460px] overflow-auto rounded-xl bg-[#14110C] p-4 font-mono text-xs text-[#FFF8E7]">
                      {result.files[selectedFileIdx].content}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {result.qualityChecklist && result.qualityChecklist.length > 0 && (
              <div className="rounded-xl border border-[#C9A227]/25 p-3.5 text-xs">
                <div className="font-semibold">Contrôle qualité final (Webmaster) :</div>
                <ul className="mt-2 space-y-1.5">
                  {result.qualityChecklist.map((c, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <CheckCircle2
                        className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${c.passed ? 'text-[#14532D] dark:text-[#F2B705]' : 'text-amber-600'}`}
                      />
                      <span>{c.item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-3 rounded-xl border border-[#C9A227]/25 p-3.5 text-xs">
              {result.deploymentGuide && result.deploymentGuide.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 font-semibold text-[#14532D] dark:text-[#F2B705]">
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>Mise en ligne gratuite (Cloudflare Pages) :</span>
                  </div>
                  <ol className="mt-1.5 space-y-1 opacity-90">
                    {result.deploymentGuide.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                </div>
              )}

              {result.customizationList && result.customizationList.length > 0 && (
                <div>
                  <div className="font-semibold">Éléments à personnaliser avant mise en ligne :</div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 opacity-90">
                    {result.customizationList.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
