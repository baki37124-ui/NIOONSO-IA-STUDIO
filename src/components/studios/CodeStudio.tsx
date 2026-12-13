import React, { useState } from 'react';
import { AlertTriangle, Check, Code2, Copy, Download, Loader2, ShieldCheck } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface CodeStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

interface CodeResult {
  language: string;
  action: string;
  code: string;
  explanation: string;
  unitTests: string;
  securityReview: string;
  complexityNotes: string;
  staticWarnings: string[];
  model: string;
}

const LANGUAGES = [
  'typescript',
  'javascript',
  'python',
  'sql',
  'java',
  'kotlin',
  'swift',
  'php',
  'go',
  'rust',
  'cpp',
  'csharp',
  'html_css',
];

const ACTIONS = [
  { id: 'generate', label: 'Générer' },
  { id: 'debug', label: 'Déboguer' },
  { id: 'refactor', label: 'Refactoriser' },
  { id: 'security_audit', label: 'Audit Sécurité' },
  { id: 'tests', label: 'Tests unitaires' },
  { id: 'explain', label: 'Expliquer' },
  { id: 'docs', label: 'Documentation' },
];

const EXT_MAP: Record<string, string> = {
  typescript: 'ts',
  javascript: 'js',
  python: 'py',
  sql: 'sql',
  java: 'java',
  kotlin: 'kt',
  swift: 'swift',
  php: 'php',
  go: 'go',
  rust: 'rs',
  cpp: 'cpp',
  csharp: 'cs',
  html_css: 'html',
};

export const CodeStudio: React.FC<CodeStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [language, setLanguage] = useState('typescript');
  const [action, setAction] = useState('generate');
  const [prompt, setPrompt] = useState('');
  const [sourceCode, setSourceCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CodeResult | null>(null);
  const [activeTab, setActiveTab] = useState<'code' | 'tests' | 'security' | 'explain'>('code');
  const [copied, setCopied] = useState(false);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    setError(null);
    setLoading(true);
    const res = await safeFetch<CodeResult & { user?: UserProfile }>('/api/studios/code', {
      method: 'POST',
      body: JSON.stringify({ language, action, prompt, sourceCode, projectId }),
    });
    setLoading(false);

    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur Code Studio.');
      return;
    }
    if (res.data.user) onUserRefresh(res.data.user);
    setResult(res.data);
    setActiveTab('code');
  };

  const handleDownload = (content: string, suffix = '') => {
    const ext = EXT_MAP[result?.language || language] || 'txt';
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nionso-code${suffix}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 dark:bg-[#1E1912]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="flex items-center gap-2 font-display text-lg font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
              <Code2 className="h-5 w-5 text-[#B8860B]" />
              <span>Code Studio — Raisonnement Profond XHIGH</span>
            </h1>
            <p className="mt-1 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
              Génération, audit de sécurité statique, débogage, refactorisation et tests unitaires multi-langages.
            </p>
          </div>
          <span className="rounded-xl bg-[#F2B705]/20 px-2.5 py-1 text-[11px] font-semibold text-[#3B2A1A] dark:text-[#F2B705]">
            2 crédits / requête
          </span>
        </div>

        <form onSubmit={handleRun} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-semibold">Langage</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
              >
                {LANGUAGES.map((l) => (
                  <option key={l} value={l}>
                    {l.toUpperCase()}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold">Action</label>
              <select
                value={action}
                onChange={(e) => setAction(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
              >
                {ACTIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold">Objectif ou problème à résoudre</label>
            <textarea
              required
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ex. Créer un service d’authentification JWT + rotation de jetons avec validation stricte et tests..."
              className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white p-3 text-xs dark:bg-[#262016]"
            />
          </div>

          <div>
            <label className="text-xs font-semibold">Code existant (optionnel — pour audit, debug, refactor ou tests)</label>
            <textarea
              rows={5}
              value={sourceCode}
              onChange={(e) => setSourceCode(e.target.value)}
              placeholder="Collez votre code source ici..."
              className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white p-3 font-mono text-xs dark:bg-[#262016]"
            />
          </div>

          {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-60 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
            <span>{loading ? 'Analyse XHIGH en cours…' : 'Exécuter dans Code Studio'}</span>
          </button>
        </form>
      </div>

      {result && (
        <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 dark:bg-[#1E1912]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'code', label: 'Code produit' },
                { id: 'tests', label: 'Tests unitaires' },
                { id: 'security', label: 'Audit Sécurité' },
                { id: 'explain', label: 'Explication & Complexité' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as typeof activeTab)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                    activeTab === t.id
                      ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                      : 'border border-[#C9A227]/30'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy(activeTab === 'tests' ? result.unitTests : result.code)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#C9A227]/35 px-3 py-1.5 text-xs font-semibold"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copié' : 'Copier'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownload(activeTab === 'tests' ? result.unitTests : result.code, activeTab === 'tests' ? '.test' : '')}
                className="inline-flex items-center gap-1 rounded-xl bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Télécharger</span>
              </button>
            </div>
          </div>

          {result.staticWarnings.length > 0 ? (
            <div className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950 dark:bg-amber-950/60 dark:text-amber-100">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4" />
                <span>Alertes d’analyse statique locale :</span>
              </div>
              <ul className="mt-1 list-disc pl-5">
                {result.staticWarnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
              <ShieldCheck className="h-4 w-4" />
              <span>Contrôle statique local : aucune fuite de secret ou primitive dangereuse détectée.</span>
            </div>
          )}

          {activeTab === 'code' && (
            <pre className="max-h-[480px] overflow-auto rounded-xl bg-[#14110C] p-4 font-mono text-xs text-[#FFF8E7]">{result.code}</pre>
          )}
          {activeTab === 'tests' && (
            <pre className="max-h-[480px] overflow-auto rounded-xl bg-[#14110C] p-4 font-mono text-xs text-emerald-200">
              {result.unitTests || 'Aucun test généré pour cette action.'}
            </pre>
          )}
          {activeTab === 'security' && (
            <div className="whitespace-pre-wrap rounded-xl bg-[#FFF8E7]/70 p-4 text-xs leading-relaxed dark:bg-[#262016]">
              {result.securityReview}
            </div>
          )}
          {activeTab === 'explain' && (
            <div className="space-y-3 rounded-xl bg-[#FFF8E7]/70 p-4 text-xs leading-relaxed dark:bg-[#262016]">
              <div className="whitespace-pre-wrap">{result.explanation}</div>
              {result.complexityNotes && (
                <div className="border-t border-[#C9A227]/25 pt-3">
                  <strong>Complexité & Performance :</strong>
                  <div className="mt-1 whitespace-pre-wrap">{result.complexityNotes}</div>
                </div>
              )}
            </div>
          )}

          <div className="text-[11px] opacity-65">Généré par IA NIONSO ({result.model}) — relecture humaine recommandée avant mise en production.</div>
        </div>
      )}
    </div>
  );
};
