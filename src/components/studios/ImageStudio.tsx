import React, { useRef, useState } from 'react';
import { Download, Image as ImageIcon, Lock, Sliders, Sparkles, Upload } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import { sanitizeSvgMarkup, svgToSafeDataUrl } from '../../lib/sanitize';
import type { UserProfile } from '../../types';

interface ImageStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

const RATIOS: ('1:1' | '3:4' | '4:3' | '9:16' | '16:9')[] = ['1:1', '3:4', '4:3', '9:16', '16:9'];

export const ImageStudio: React.FC<ImageStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [tab, setTab] = useState<'generate' | 'analyze'>('generate');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('Moderne africain doré & épuré');
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '3:4' | '4:3' | '9:16' | '16:9'>('1:1');

  const [resultKind, setResultKind] = useState<'raster' | 'vector_svg' | 'analysis' | null>(null);
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [svgMarkup, setSvgMarkup] = useState<string | null>(null);
  const [analysisText, setAnalysisText] = useState<string | null>(null);
  const [honestNotice, setHonestNotice] = useState<string | null>(null);
  const [artifactId, setArtifactId] = useState<string | null>(null);

  // Local reference image & canvas editor controls
  const [refPreviewUrl, setRefPreviewUrl] = useState<string | null>(null);
  const [refBase64, setRefBase64] = useState<string | null>(null);
  const [refMime, setRefMime] = useState<string>('image/png');
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(100);
  const [addWatermark, setAddWatermark] = useState(true);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setLoading(true);
    setError(null);
    setVaultNotice(null);

    const res = await safeFetch<{
      kind: 'raster' | 'vector_svg' | 'analysis';
      imageDataUrl?: string;
      svgMarkup?: string;
      analysisText?: string;
      honestNotice: string;
      artifactId: string;
      user: UserProfile;
    }>('/api/studios/image', {
      method: 'POST',
      body: JSON.stringify({
        mode: tab,
        prompt,
        style,
        aspectRatio,
        referenceImageBase64: tab === 'analyze' ? refBase64 : undefined,
        referenceMimeType: tab === 'analyze' ? refMime : undefined,
        projectId,
      }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur Image Studio.');
      return;
    }

    setResultKind(res.data.kind);
    setImageDataUrl(res.data.imageDataUrl || null);
    setSvgMarkup(res.data.svgMarkup || null);
    setAnalysisText(res.data.analysisText || null);
    setHonestNotice(res.data.honestNotice);
    setArtifactId(res.data.artifactId);
    onUserRefresh(res.data.user);
  };

  const handleRefFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4_000_000) {
      setError('Image limitée à 4 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      setRefPreviewUrl(dataUrl);
      setRefMime(file.type || 'image/png');
      setRefBase64(dataUrl.split(',')[1] || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const exportSvgAsImage = (format: 'png' | 'webp' | 'svg') => {
    if (!svgMarkup) return;
    const cleanSvg = sanitizeSvgMarkup(svgMarkup);
    if (!cleanSvg) return;
    if (format === 'svg') {
      const blob = new Blob([cleanSvg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nionso-visuel.svg';
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const img = new window.Image();
    const svgBlob = new Blob([cleanSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width || 900;
      canvas.height = img.height || 900;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        if (addWatermark) {
          ctx.fillStyle = 'rgba(26,26,26,0.55)';
          ctx.font = 'bold 14px sans-serif';
          ctx.fillText('Généré par IA · NIONSO', 16, canvas.height - 16);
        }
        const outUrl = canvas.toDataURL(`image/${format}`, 0.9);
        const a = document.createElement('a');
        a.href = outUrl;
        a.download = `nionso-visuel.${format}`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const exportEditedRefImage = (format: 'png' | 'webp') => {
    const img = imgRef.current;
    if (!img) return;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 800;
    canvas.height = img.naturalHeight || 800;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (addWatermark) {
      ctx.filter = 'none';
      ctx.fillStyle = 'rgba(255,248,231,0.85)';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('NIONSO Image Studio', 16, canvas.height - 18);
    }
    const a = document.createElement('a');
    a.href = canvas.toDataURL(`image/${format}`, 0.88);
    a.download = `nionso-retouche.${format}`;
    a.click();
  };

  const saveToVault = async () => {
    if (!artifactId) return;
    const res = await safeFetch<{ filename: string }>(`/api/studios/artifacts/${artifactId}/vault`, { method: 'POST' });
    if (res.ok && res.data) setVaultNotice(`Création enregistrée dans Vault (${res.data.filename}).`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-lg font-bold">NIONSO Image Studio</h1>
          <p className="text-xs opacity-75">Logos, affiches, couvertures, analyse d’image de référence et retouche locale WebP/PNG.</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('generate')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              tab === 'generate' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30 bg-white dark:bg-[#1E1912]'
            }`}
          >
            Créer un visuel (10 cr.)
          </button>
          <button
            type="button"
            onClick={() => setTab('analyze')}
            className={`rounded-xl px-4 py-2 text-xs font-semibold ${
              tab === 'analyze' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30 bg-white dark:bg-[#1E1912]'
            }`}
          >
            Image de référence & Retouche (2 cr.)
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <form onSubmit={handleGenerate} className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-5 dark:bg-[#1E1912]">
          {tab === 'analyze' && (
            <div className="space-y-2">
              <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#B8860B] bg-[#FFF8E7]/60 px-4 py-4 text-xs font-semibold dark:bg-[#262016]">
                <Upload className="h-4 w-4 text-[#B8860B]" />
                <span>{refPreviewUrl ? 'Changer l’image de référence' : 'Importer une image de référence'}</span>
                <input type="file" accept="image/*" onChange={handleRefFile} className="hidden" />
              </label>
            </div>
          )}

          <div>
            <label className="text-[11px] font-medium opacity-75">
              {tab === 'generate' ? 'Description du visuel, logo ou affiche' : 'Question / Objectif de retouche'}
            </label>
            <textarea
              rows={3}
              required={tab === 'generate'}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={
                tab === 'generate'
                  ? 'Ex. Affiche géométrique chaleureuse pour un festival de musique à Kinshasa, tons or et vert forêt…'
                  : 'Ex. Analyse la composition, extrais le texte et propose un remplacement d’arrière-plan…'
              }
              className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
            />
          </div>

          {tab === 'generate' && (
            <>
              <div>
                <label className="text-[11px] font-medium opacity-75">Style artistique</label>
                <input
                  type="text"
                  value={style}
                  onChange={(e) => setStyle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium opacity-75">Format</label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {RATIOS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setAspectRatio(r)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        aspectRatio === r ? 'border-[#B8860B] bg-[#F2B705]/25 font-bold' : 'border-[#C9A227]/25'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={addWatermark} onChange={(e) => setAddWatermark(e.target.checked)} className="accent-[#B8860B]" />
            <span>Inclure le filigrane « Généré par IA · NIONSO » à l’export</span>
          </label>

          {error && <div className="rounded-xl bg-red-50 p-2.5 text-xs text-red-900">{error}</div>}

          <button
            type="submit"
            disabled={loading || (tab === 'analyze' && !refBase64)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
          >
            <Sparkles className="h-4 w-4" />
            <span>{loading ? 'Traitement en cours…' : tab === 'generate' ? 'Générer le visuel' : 'Analyser avec Gemini'}</span>
          </button>
        </form>

        <div className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-7 dark:bg-[#1E1912]">
          {honestNotice && (
            <div className="rounded-xl border border-[#C9A227]/35 bg-[#FFF8E7] p-3 text-xs text-[#3B2A1A] dark:bg-[#262016] dark:text-[#FFF8E7]">
              {honestNotice}
            </div>
          )}
          {vaultNotice && <div className="rounded-xl bg-emerald-50 p-2.5 text-xs text-emerald-900">{vaultNotice}</div>}

          {/* Generated SVG / Raster */}
          {tab === 'generate' && resultKind === 'raster' && imageDataUrl && (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl border border-[#C9A227]/30">
                <img src={imageDataUrl} alt="Visuel généré par IA" className="w-full object-contain" />
                <span className="absolute bottom-2 right-2 rounded-md bg-black/65 px-2 py-0.5 text-[10px] text-white">
                  Généré par IA · NIONSO
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <a href={imageDataUrl} download="nionso-image.png" className="inline-flex items-center gap-1 rounded-xl bg-[#F2B705] px-3 py-1.5 text-xs font-semibold text-[#3B2A1A]">
                  <Download className="h-3.5 w-3.5" />
                  <span>Télécharger PNG</span>
                </a>
                {artifactId && (
                  <button type="button" onClick={saveToVault} className="inline-flex items-center gap-1 rounded-xl bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white">
                    <Lock className="h-3.5 w-3.5" />
                    <span>Vault</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {tab === 'generate' && resultKind === 'vector_svg' && svgMarkup && (() => {
            const safeSvgUrl = svgToSafeDataUrl(svgMarkup);
            return (
              <div className="space-y-3">
                <div className="relative flex items-center justify-center overflow-hidden rounded-2xl border border-[#C9A227]/30 bg-[#FFFDF7] p-4">
                  {safeSvgUrl ? (
                    <img src={safeSvgUrl} alt="Création vectorielle générée par IA" className="max-h-96 w-full object-contain" />
                  ) : (
                    <span className="text-xs opacity-65">Aperçu vectoriel indisponible.</span>
                  )}
                </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-[#3B2A1A]/10 px-2 py-1 text-[11px] font-medium">Généré par IA</span>
                <button type="button" onClick={() => exportSvgAsImage('png')} className="inline-flex items-center gap-1 rounded-xl bg-[#F2B705] px-3 py-1.5 font-semibold text-[#3B2A1A]">
                  <Download className="h-3.5 w-3.5" />
                  <span>PNG</span>
                </button>
                <button type="button" onClick={() => exportSvgAsImage('webp')} className="inline-flex items-center gap-1 rounded-xl border border-[#C9A227]/35 px-3 py-1.5 font-medium">
                  <Download className="h-3.5 w-3.5" />
                  <span>WebP</span>
                </button>
                <button type="button" onClick={() => exportSvgAsImage('svg')} className="inline-flex items-center gap-1 rounded-xl border border-[#C9A227]/35 px-3 py-1.5 font-medium">
                  <Download className="h-3.5 w-3.5" />
                  <span>SVG</span>
                </button>
                {artifactId && (
                  <button type="button" onClick={saveToVault} className="inline-flex items-center gap-1 rounded-xl bg-[#14532D] px-3 py-1.5 font-semibold text-white">
                    <Lock className="h-3.5 w-3.5" />
                    <span>Vault</span>
                  </button>
                )}
              </div>
            </div>
            );
          })()}

          {tab === 'analyze' && refPreviewUrl && (
            <div className="space-y-4">
              <div className="overflow-hidden rounded-2xl border border-[#C9A227]/30 bg-black/5 p-2 text-center">
                <img
                  ref={imgRef}
                  src={refPreviewUrl}
                  alt="Référence"
                  style={{ filter: `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)` }}
                  className="mx-auto max-h-72 rounded-xl object-contain"
                />
              </div>

              <div className="grid gap-3 rounded-xl border border-[#C9A227]/20 p-3 text-xs sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="flex items-center gap-1 font-medium"><Sliders className="h-3 w-3" /> Luminosité ({brightness}%)</span>
                  <input type="range" min={50} max={160} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="w-full accent-[#B8860B]" />
                </label>
                <label className="space-y-1">
                  <span>Contraste ({contrast}%)</span>
                  <input type="range" min={50} max={160} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} className="w-full accent-[#B8860B]" />
                </label>
                <label className="space-y-1">
                  <span>Saturation ({saturate}%)</span>
                  <input type="range" min={0} max={200} value={saturate} onChange={(e) => setSaturate(Number(e.target.value))} className="w-full accent-[#B8860B]" />
                </label>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <button type="button" onClick={() => exportEditedRefImage('webp')} className="inline-flex items-center gap-1 rounded-xl bg-[#F2B705] px-3 py-1.5 font-semibold text-[#3B2A1A]">
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter retouche WebP</span>
                </button>
                <button type="button" onClick={() => exportEditedRefImage('png')} className="inline-flex items-center gap-1 rounded-xl border border-[#C9A227]/35 px-3 py-1.5 font-medium">
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter PNG</span>
                </button>
              </div>

              {analysisText && (
                <div className="rounded-xl border border-[#C9A227]/25 bg-[#FFFDF7] p-4 text-xs leading-relaxed whitespace-pre-wrap dark:bg-[#17130D]">
                  {analysisText}
                </div>
              )}
            </div>
          )}

          {!svgMarkup && !imageDataUrl && !refPreviewUrl && (
            <div className="flex min-h-[280px] flex-col items-center justify-center text-center text-xs opacity-60">
              <ImageIcon className="mb-2 h-8 w-8 text-[#B8860B]" />
              <span>Votre création ou retouche d’image s’affichera ici.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
