import React, { useState } from 'react';
import { Download, Loader2, Music, Sparkles } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface MusicResult {
  title: string;
  style: string;
  bpm: number;
  musicalKey: string;
  lyrics: string;
  chordProgression: string[];
  arrangementNotes: string;
  masteringTips: string;
  audioDataUrl: string;
  durationSec: number;
  model: string;
}

interface MusicStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const MusicStudio: React.FC<MusicStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [mode, setMode] = useState<'song' | 'jingle' | 'ambient' | 'instrumental'>('song');
  const [style, setStyle] = useState('Afro-rumba chaleureuse');
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<MusicResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);
    setLoading(true);
    const res = await safeFetch<MusicResult & { user?: UserProfile }>('/api/studios/music', {
      method: 'POST',
      body: JSON.stringify({ mode, style, prompt, projectId }),
    });
    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur Music Studio.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setResult(res.data);
  };

  const downloadWav = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.audioDataUrl;
    a.download = `${result.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.wav`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 font-display text-lg font-bold">
          <Music className="h-5 w-5 text-[#B8860B]" />
          <span>Music Studio — Composition, Paroles & Synthèse WAV</span>
        </h1>
        <p className="text-xs opacity-75">
          Créez mélodies, jingles, chansons originales, grilles d’accords et pistes audio WAV téléchargeables (3 crédits).
        </p>
      </div>

      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

      <form onSubmit={handleGenerate} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
        <div className="grid gap-3 sm:grid-cols-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
            className="rounded-xl border border-[#C9A227]/35 px-3 py-2 font-medium dark:bg-[#262016]"
          >
            <option value="song">Chanson complète (paroles + musique)</option>
            <option value="jingle">Jingle publicitaire / podcast</option>
            <option value="ambient">Ambiance sonore / détente</option>
            <option value="instrumental">Instrumental & grille d’accords</option>
          </select>
          <input
            type="text"
            value={style}
            onChange={(e) => setStyle(e.target.value)}
            placeholder="Genre (Afro-pop, Rumba, Lo-fi, Gospel, Classique…)"
            className="rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
          />
        </div>
        <textarea
          required
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Thème de la chanson, ambiance, instruments souhaités, message du jingle..."
          className="w-full rounded-xl border border-[#C9A227]/35 p-3 dark:bg-[#262016]"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-4 py-2.5 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          <span>{loading ? 'Composition et synthèse WAV…' : 'Composer la piste (3 cr.)'}</span>
        </button>
      </form>

      {result && (
        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9A227]/20 pb-3">
            <div>
              <h2 className="font-display text-base font-bold">{result.title}</h2>
              <div className="mt-0.5 tabular-nums opacity-75">
                {result.style} · {result.bpm} BPM · {result.musicalKey} · {result.durationSec}s
              </div>
            </div>
            <button
              type="button"
              onClick={downloadWav}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#14532D] px-3.5 py-2 font-semibold text-white"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Télécharger .WAV</span>
            </button>
          </div>

          <audio controls src={result.audioDataUrl} className="w-full" />

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="font-bold text-[#B8860B]">Paroles & Structure</h3>
              <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-[#FFF8E7] p-3 font-sans leading-relaxed dark:bg-[#262016]">
                {result.lyrics || '(Piste instrumentale)'}
              </pre>
            </div>
            <div className="space-y-3">
              <div>
                <h3 className="font-bold text-[#B8860B]">Progression d’accords</h3>
                <div className="mt-1.5 font-mono text-sm font-bold">{result.chordProgression.join('  →  ')}</div>
              </div>
              <div>
                <h3 className="font-bold text-[#B8860B]">Arrangement & Mixage</h3>
                <p className="mt-1 leading-relaxed opacity-85">{result.arrangementNotes}</p>
                <p className="mt-2 leading-relaxed opacity-75">{result.masteringTips}</p>
              </div>
              <div className="text-[11px] opacity-70">
                Généré par IA ({result.model}) · Synthèse instrumentale WAV locale immédiate (les chants vocaux neuronaux Lyria nécessitent une clé API payante).
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
