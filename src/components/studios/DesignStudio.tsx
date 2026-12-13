import React, { useState } from 'react';
import { Download, Lock, Palette, Sparkles } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import { sanitizeSvgMarkup, svgToSafeDataUrl } from '../../lib/sanitize';
import type { UserProfile } from '../../types';

interface DesignStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

const DESIGN_TYPES = [
  { id: 'brand_identity', label: 'Identité visuelle' },
  { id: 'ui_mockup', label: 'Maquette UI/UX' },
  { id: 'presentation', label: 'Présentation (Slides)' },
  { id: 'infographic', label: 'Infographie' },
  { id: 'diagram', label: 'Diagramme & Flux' },
] as const;

export const DesignStudio: React.FC<DesignStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [designType, setDesignType] = useState<(typeof DESIGN_TYPES)[number]['id']>('brand_identity');
  const [prompt, setPrompt] = useState('');
  const [result, setResult] = useState<{
    title: string;
    subtitle: string;
    palette: { name: string; hex: string }[];
    fonts: { heading: string; body: string };
    blocks: { heading: string; body: string; badge: string }[];
    svgPreview: string;
    artifactId?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setLoading(true);
    setError(null);
    setVaultNotice(null);

    const res = await safeFetch<NonNullable<typeof result> & { user: UserProfile }>('/api/studios/design', {
      method: 'POST',
      body: JSON.stringify({ designType, prompt, projectId }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur Design Studio.');
      return;
    }
    setResult(res.data);
    onUserRefresh(res.data.user);
  };

  const exportSvg = () => {
    if (!result?.svgPreview) return;
    const cleanSvg = sanitizeSvgMarkup(result.svgPreview);
    if (!cleanSvg) return;
    const blob = new Blob([cleanSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nionso-design.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveToVault = async () => {
    if (!result?.artifactId) return;
    const res = await safeFetch<{ filename: string }>(`/api/studios/artifacts/${result.artifactId}/vault`, { method: 'POST' });
    if (res.ok && res.data) setVaultNotice(`Système design archivé dans Vault (${res.data.filename}).`);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleGenerate} className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 space-y-4 dark:bg-[#1E1912]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-lg font-bold">NIONSO Design Studio</h1>
            <p className="text-xs opacity-75">Maquettes UI/UX, identités visuelles, présentations, infographies et diagrammes éditables.</p>
          </div>
          <span className="text-[11px] font-semibold text-[#B8860B]">2 crédits</span>
        </div>

        <div className="flex flex-wrap gap-2">
          {DESIGN_TYPES.map((dt) => (
            <button
              key={dt.id}
              type="button"
              onClick={() => setDesignType(dt.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium ${
                designType === dt.id ? 'border-[#B8860B] bg-[#F2B705]/25 font-semibold' : 'border-[#C9A227]/25'
              }`}
            >
              {dt.label}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          required
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Ex. Identité visuelle et maquette mobile pour une coopérative de cacao durable au Kivu…"
          className="w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
        />

        {error && <div className="rounded-xl bg-red-50 p-2.5 text-xs text-red-900">{error}</div>}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          <Sparkles className="h-4 w-4" />
          <span>{loading ? 'Conception en cours…' : 'Concevoir le design'}</span>
        </button>
      </form>

      {result && (
        <div className="space-y-6 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 dark:bg-[#1E1912]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9A227]/20 pb-3">
            <div>
              <input
                type="text"
                value={result.title}
                onChange={(e) => setResult({ ...result, title: e.target.value })}
                className="font-display text-lg font-bold bg-transparent focus:outline-none"
              />
              <div className="text-xs opacity-70">{result.subtitle}</div>
            </div>
            <div className="flex gap-2 text-xs">
              {result.svgPreview && (
                <button type="button" onClick={exportSvg} className="inline-flex items-center gap-1 rounded-xl bg-[#F2B705] px-3 py-1.5 font-semibold text-[#3B2A1A]">
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter SVG</span>
                </button>
              )}
              {result.artifactId && (
                <button type="button" onClick={saveToVault} className="inline-flex items-center gap-1 rounded-xl bg-[#14532D] px-3 py-1.5 font-semibold text-white">
                  <Lock className="h-3.5 w-3.5" />
                  <span>Vault</span>
                </button>
              )}
            </div>
          </div>

          {vaultNotice && <div className="rounded-xl bg-emerald-50 p-2.5 text-xs text-emerald-900">{vaultNotice}</div>}

          {/* Palette & Typography */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h2 className="mb-2 flex items-center gap-1.5 text-xs font-bold">
                <Palette className="h-3.5 w-3.5 text-[#B8860B]" />
                <span>Palette éditable</span>
              </h2>
              <div className="flex flex-wrap gap-2">
                {result.palette.map((c, idx) => (
                  <div key={idx} className="flex items-center gap-2 rounded-xl border border-[#C9A227]/20 p-2 text-[11px]">
                    <input
                      type="color"
                      value={/^#[0-9A-Fa-f]{6}$/.test(c.hex) ? c.hex : '#F2B705'}
                      onChange={(e) => {
                        const next = [...result.palette];
                        next[idx] = { ...c, hex: e.target.value };
                        setResult({ ...result, palette: next });
                      }}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                    />
                    <div>
                      <div className="font-semibold">{c.name}</div>
                      <div className="font-mono text-[10px] opacity-70">{c.hex}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[#C9A227]/20 p-3 text-xs">
              <div className="font-bold">Typographies recommandées</div>
              <div className="mt-1.5">Titres : <strong>{result.fonts.heading}</strong></div>
              <div>Corps : <strong>{result.fonts.body}</strong></div>
            </div>
          </div>

          {result.svgPreview && (() => {
            const safeSvgUrl = svgToSafeDataUrl(result.svgPreview);
            return safeSvgUrl ? (
              <div className="overflow-hidden rounded-2xl border border-[#C9A227]/25 bg-[#FFFDF7] p-4">
                <img src={safeSvgUrl} alt="Maquette vectorielle Design Studio" className="max-h-96 w-full object-contain" />
              </div>
            ) : null;
          })()}

          {/* Editable Blocks / Slides / Wireframe sections */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {result.blocks.map((blk, i) => (
              <div key={i} className="rounded-xl border border-[#C9A227]/25 p-4 text-xs space-y-1.5">
                <span className="inline-block rounded-md bg-[#F2B705]/25 px-2 py-0.5 text-[10px] font-bold text-[#3B2A1A] dark:text-[#F2B705]">
                  {blk.badge}
                </span>
                <input
                  type="text"
                  value={blk.heading}
                  onChange={(e) => {
                    const next = [...result.blocks];
                    next[i] = { ...blk, heading: e.target.value };
                    setResult({ ...result, blocks: next });
                  }}
                  className="w-full bg-transparent font-display text-sm font-bold focus:outline-none"
                />
                <textarea
                  rows={3}
                  value={blk.body}
                  onChange={(e) => {
                    const next = [...result.blocks];
                    next[i] = { ...blk, body: e.target.value };
                    setResult({ ...result, blocks: next });
                  }}
                  className="w-full resize-none bg-transparent text-xs opacity-80 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
