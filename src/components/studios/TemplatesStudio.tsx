import React, { useEffect, useState } from 'react';
import { BookTemplate, Check, Copy, Download, Loader2, Plus, Sparkles } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface StudioTemplate {
  id: string;
  author_name: string;
  title: string;
  category: string;
  description: string;
  target_studio: string;
  fields_json: string;
  prompt_template: string;
  is_community: number;
  uses_count: number;
}

interface TemplatesStudioProps {
  user: UserProfile | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const TemplatesStudio: React.FC<TemplatesStudioProps> = ({
  user,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [templates, setTemplates] = useState<StudioTemplate[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('Tous');
  const [selected, setSelected] = useState<StudioTemplate | null>(null);
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [modelUsed, setModelUsed] = useState('');
  const [copied, setCopied] = useState(false);

  // Publish community template
  const [showPublish, setShowPublish] = useState(false);
  const [pubTitle, setPubTitle] = useState('');
  const [pubCat, setPubCat] = useState('Communauté');
  const [pubDesc, setPubDesc] = useState('');
  const [pubFieldsRaw, setPubFieldsRaw] = useState('Sujet, Public cible');
  const [pubPrompt, setPubPrompt] = useState('Rédige un contenu structuré sur {{Sujet}} adapté pour {{Public cible}}.');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTemplates = async () => {
    const res = await safeFetch<{ templates: StudioTemplate[] }>('/api/templates');
    if (res.ok && res.data) {
      setTemplates(res.data.templates);
      if (!selected && res.data.templates.length > 0) {
        setSelected(res.data.templates[0]);
      }
    }
  };

  useEffect(() => {
    void loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const parseFields = (tpl: StudioTemplate): string[] => {
    try {
      const arr = JSON.parse(tpl.fields_json || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };

  const categories = ['Tous', ...Array.from(new Set(templates.map((t) => t.category)))];
  const filtered = categoryFilter === 'Tous' ? templates : templates.filter((t) => t.category === categoryFilter);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    if (!user) return onOpenAuth();
    setError(null);
    setGenerating(true);
    const res = await safeFetch<{ content: string; model: string; user?: UserProfile }>(
      `/api/templates/${selected.id}/generate`,
      {
        method: 'POST',
        body: JSON.stringify({ values: fieldValues }),
      }
    );
    setGenerating(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur lors de la génération.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setOutput(res.data.content);
    setModelUsed(res.data.model);
    void loadTemplates();
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);
    const fields = pubFieldsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await safeFetch('/api/templates', {
      method: 'POST',
      body: JSON.stringify({
        title: pubTitle,
        category: pubCat,
        description: pubDesc,
        targetStudio: 'text',
        fields,
        promptTemplate: pubPrompt,
      }),
    });
    if (!res.ok) {
      setError(res.error || 'Publication impossible.');
      return;
    }
    setPubTitle('');
    setPubDesc('');
    setShowPublish(false);
    setMsg('Modèle publié dans la bibliothèque communautaire.');
    void loadTemplates();
  };

  const downloadTxt = () => {
    if (!output || !selected) return;
    const blob = new Blob([output], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selected.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-lg font-bold">
            <BookTemplate className="h-5 w-5 text-[#B8860B]" />
            <span>Templates & Bibliothèque Communautaire</span>
          </h1>
          <p className="text-xs opacity-75">
            Modèles prêts à personnaliser (OHADA, CV, sites, spots vidéo, contrats) et partage de modèles communautaires.
          </p>
        </div>

        <button
          type="button"
          onClick={() => (user ? setShowPublish((s) => !s) : onOpenAuth())}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B2A1A] px-3.5 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Publier un modèle</span>
        </button>
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

      {showPublish && (
        <form onSubmit={handlePublish} className="space-y-3 rounded-2xl border border-[#C9A227]/40 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
          <h2 className="font-display text-sm font-bold">Partager un modèle avec la communauté</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              value={pubTitle}
              onChange={(e) => setPubTitle(e.target.value)}
              placeholder="Titre du modèle"
              className="rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
            />
            <input
              type="text"
              required
              value={pubCat}
              onChange={(e) => setPubCat(e.target.value)}
              placeholder="Catégorie (ex. Agriculture, Commerce)"
              className="rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
            />
          </div>
          <input
            type="text"
            value={pubDesc}
            onChange={(e) => setPubDesc(e.target.value)}
            placeholder="Courte description"
            className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
          />
          <input
            type="text"
            value={pubFieldsRaw}
            onChange={(e) => setPubFieldsRaw(e.target.value)}
            placeholder="Champs dynamiques séparés par virgule (ex. Ville, Produit)"
            className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
          />
          <textarea
            required
            rows={3}
            value={pubPrompt}
            onChange={(e) => setPubPrompt(e.target.value)}
            placeholder="Consigne avec variables {{Nom du champ}}"
            className="w-full rounded-xl border border-[#C9A227]/35 p-3 dark:bg-[#262016]"
          />
          <div className="flex gap-2">
            <button type="submit" className="rounded-xl bg-[#14532D] px-4 py-2 font-semibold text-white">
              Publier maintenant
            </button>
            <button type="button" onClick={() => setShowPublish(false)} className="px-3 py-2 underline">
              Annuler
            </button>
          </div>
        </form>
      )}

      {/* Category tabs */}
      <div className="flex flex-wrap gap-1.5">
        {categories.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategoryFilter(c)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
              categoryFilter === c ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/30'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Template list */}
        <div className="grid gap-3 lg:col-span-5">
          {filtered.map((tpl) => {
            const active = selected?.id === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => {
                  setSelected(tpl);
                  setFieldValues({});
                  setOutput(null);
                }}
                className={`rounded-2xl border p-4 text-left text-xs transition-colors ${
                  active
                    ? 'border-[#B8860B] bg-[#FFFDF7] shadow-xs dark:bg-[#262016]'
                    : 'border-[#C9A227]/25 bg-white/85 hover:bg-[#FFFDF7] dark:bg-[#1E1912]'
                }`}
              >
                <div className="font-display text-sm font-bold">{tpl.title}</div>
                <div className="mt-1 text-[11px] opacity-70">
                  {tpl.category} · {tpl.author_name} · <span className="tabular-nums">{tpl.uses_count} utilisations</span>
                </div>
                <p className="mt-2 leading-relaxed opacity-85">{tpl.description}</p>
              </button>
            );
          })}
        </div>

        {/* Customizer & output */}
        <div className="space-y-4 lg:col-span-7">
          {selected && (
            <form onSubmit={handleGenerate} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
              <div className="font-display text-base font-bold">{selected.title}</div>
              <p className="opacity-75">{selected.description}</p>

              <div className="grid gap-3 sm:grid-cols-2">
                {parseFields(selected).map((f) => (
                  <div key={f}>
                    <label className="font-semibold">{f}</label>
                    <input
                      type="text"
                      required
                      value={fieldValues[f] || ''}
                      onChange={(e) => setFieldValues((prev) => ({ ...prev, [f]: e.target.value }))}
                      placeholder={f}
                      className="mt-1 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                    />
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-2 rounded-xl bg-[#F2B705] px-4 py-2.5 font-semibold text-[#3B2A1A]"
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                <span>{generating ? 'Génération personnalisée…' : 'Générer depuis ce modèle (1 cr. ou essai)'}</span>
              </button>
            </form>
          )}

          {output && (
            <div className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#14532D] dark:text-[#F2B705]">Résultat généré ({modelUsed})</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(output);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#C9A227]/35 px-2.5 py-1"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copié' : 'Copier'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={downloadTxt}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#3B2A1A] px-2.5 py-1 font-semibold text-[#FFF8E7]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>.TXT</span>
                  </button>
                </div>
              </div>
              <pre className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#FFF8E7] p-4 font-sans leading-relaxed dark:bg-[#262016]">
                {output}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
