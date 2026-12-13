import React, { useState } from 'react';
import { Check, Copy, Download, FileText, Lock, Sparkles } from 'lucide-react';
import { getAuthToken, safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface TextStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

const MODES = [
  { id: 'article', label: 'Article / Blog' },
  { id: 'report', label: 'Rapport / Mémoire' },
  { id: 'book', label: 'Roman / Scénario' },
  { id: 'email', label: 'Courriel pro' },
  { id: 'social', label: 'Post Réseaux' },
  { id: 'rewrite', label: 'Correction / Style' },
  { id: 'translate', label: 'Traduction' },
  { id: 'summarize', label: 'Résumé' },
];

export const TextStudio: React.FC<TextStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [mode, setMode] = useState('article');
  const [tone, setTone] = useState('Professionnel et chaleureux');
  const [targetLang, setTargetLang] = useState('fr');
  const [length, setLength] = useState('Détaillé');
  const [prompt, setPrompt] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [output, setOutput] = useState('');
  const [meta, setMeta] = useState<{ model: string; wordCount: number; artifactId?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setLoading(true);
    setError(null);
    setVaultNotice(null);

    const res = await safeFetch<{
      text: string;
      wordCount: number;
      model: string;
      artifactId: string;
      user: UserProfile;
    }>('/api/studios/text', {
      method: 'POST',
      body: JSON.stringify({ mode, tone, targetLang, length, prompt, sourceText, projectId }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur lors de la rédaction.');
      return;
    }

    setOutput(res.data.text);
    setMeta({ model: res.data.model, wordCount: res.data.wordCount, artifactId: res.data.artifactId });
    onUserRefresh(res.data.user);
  };

  const downloadBinary = async (endpoint: string, filename: string) => {
    const token = getAuthToken();
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        title: prompt.slice(0, 60) || 'Document NIONSO',
        studio: 'Text',
        content: output,
        modelUsed: meta?.model || 'NIONSO',
      }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadTxt = () => {
    const blob = new Blob([output], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nionso-texte.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const saveToVault = async () => {
    if (!meta?.artifactId) return;
    const res = await safeFetch<{ filename: string }>(`/api/studios/artifacts/${meta.artifactId}/vault`, { method: 'POST' });
    if (res.ok && res.data) {
      setVaultNotice(`Enregistré dans le Coffre Vault (${res.data.filename}).`);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <form onSubmit={handleGenerate} className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-5 dark:bg-[#1E1912]">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-lg font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">NIONSO Text Studio</h1>
          <span className="text-[11px] font-semibold text-[#B8860B]">1 crédit</span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                mode === m.id
                  ? 'border-[#B8860B] bg-[#F2B705]/25 font-semibold'
                  : 'border-[#C9A227]/20 hover:bg-[#FFF8E7] dark:hover:bg-white/5'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <label className="text-[11px] font-medium opacity-75">Ton</label>
            <input
              type="text"
              value={tone}
              onChange={(e) => setTone(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
            />
          </div>
          <div>
            <label className="text-[11px] font-medium opacity-75">Langue cible</label>
            <select
              value={targetLang}
              onChange={(e) => setTargetLang(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
              <option value="ln">Lingala (bêta)</option>
              <option value="sw">Kiswahili (bêta)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="text-[11px] font-medium opacity-75">Longueur souhaitée</label>
          <select
            value={length}
            onChange={(e) => setLength(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
          >
            <option value="Concis (150 mots)">Concis (~150 mots)</option>
            <option value="Moyen (400 mots)">Moyen (~400 mots)</option>
            <option value="Détaillé">Détaillé & structuré</option>
          </select>
        </div>

        <div>
          <label className="text-[11px] font-medium opacity-75">Sujet ou instruction</label>
          <textarea
            rows={3}
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Ex. Rédige une note stratégique sur le lancement d’un service agricole mobile en RDC…"
            className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
          />
        </div>

        <div>
          <label className="text-[11px] font-medium opacity-75">Texte source à corriger / traduire / résumer (optionnel)</label>
          <textarea
            rows={3}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="Collez un brouillon ou texte existant…"
            className="mt-1 w-full rounded-xl border border-[#C9A227]/30 px-3 py-2 text-xs dark:bg-[#262016]"
          />
        </div>

        {error && <div className="rounded-xl bg-red-50 p-2.5 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          <Sparkles className="h-4 w-4" />
          <span>{loading ? 'Rédaction en cours…' : 'Produire le texte'}</span>
        </button>
      </form>

      <div className="flex flex-col rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-7 dark:bg-[#1E1912]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9A227]/20 pb-3">
          <div className="flex items-center gap-2 text-xs">
            <FileText className="h-4 w-4 text-[#B8860B]" />
            <span className="font-display font-bold">Éditeur & Export</span>
            {meta && <span className="text-[11px] opacity-65">· {meta.wordCount} mots · {meta.model}</span>}
          </div>

          {output && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(output);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="flex items-center gap-1 rounded-lg border border-[#C9A227]/30 px-2.5 py-1.5 font-medium"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? 'Copié' : 'Copier'}</span>
              </button>
              <button
                type="button"
                onClick={downloadTxt}
                className="flex items-center gap-1 rounded-lg border border-[#C9A227]/30 px-2.5 py-1.5 font-medium"
              >
                <Download className="h-3 w-3" />
                <span>TXT</span>
              </button>
              <button
                type="button"
                onClick={() => void downloadBinary('/api/studios/export/doc', 'nionso-document.doc')}
                className="flex items-center gap-1 rounded-lg border border-[#C9A227]/30 px-2.5 py-1.5 font-medium"
              >
                <Download className="h-3 w-3" />
                <span>DOCX/DOC</span>
              </button>
              <button
                type="button"
                onClick={() => void downloadBinary('/api/studios/export/pdf', 'nionso-document.pdf')}
                className="flex items-center gap-1 rounded-lg bg-[#F2B705] px-2.5 py-1.5 font-semibold text-[#3B2A1A]"
              >
                <Download className="h-3 w-3" />
                <span>PDF</span>
              </button>
              {meta?.artifactId && (
                <button
                  type="button"
                  onClick={saveToVault}
                  className="flex items-center gap-1 rounded-lg bg-[#14532D] px-2.5 py-1.5 font-semibold text-white"
                >
                  <Lock className="h-3 w-3" />
                  <span>Vault</span>
                </button>
              )}
            </div>
          )}
        </div>

        {vaultNotice && <div className="mt-3 rounded-xl bg-emerald-50 p-2.5 text-xs text-emerald-900">{vaultNotice}</div>}

        <textarea
          value={output}
          onChange={(e) => setOutput(e.target.value)}
          placeholder="Votre document s’affichera ici et restera entièrement modifiable avant export PDF, Word (.doc), TXT ou sauvegarde chiffrée dans le Coffre Vault…"
          className="mt-3 min-h-[380px] w-full flex-1 resize-y rounded-xl border border-[#C9A227]/20 bg-[#FFFDF7] p-4 text-sm leading-relaxed focus:outline-none dark:bg-[#17130D]"
        />
      </div>
    </div>
  );
};
