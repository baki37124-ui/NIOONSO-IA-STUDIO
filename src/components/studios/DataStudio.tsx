import React, { useState } from 'react';
import { AlertTriangle, BarChart3, Code2, Database, Sparkles, Upload } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface DataColumnStat {
  name: string;
  type: 'number' | 'text';
  missingCount: number;
  uniqueCount: number;
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  outliersCount?: number;
}

interface ParsedStats {
  rowCount: number;
  colCount: number;
  headers: string[];
  columns: DataColumnStat[];
  sampleRows: Record<string, string | number | null>[];
  anomalies: { row: number; column: string; value: number; reason: string }[];
}

interface DataStudioProps {
  user: UserProfile | null;
  projectId: string | null;
  onUserRefresh: (u: UserProfile) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

const SAMPLE_CSV = `Mois,Ventes_USD,Clients,Ville
Janvier,4200,110,Kinshasa
Fevrier,4850,126,Kinshasa
Mars,5100,134,Lubumbashi
Avril,19500,141,Kinshasa
Mai,5300,148,Goma
Juin,5900,162,Lubumbashi`;

export const DataStudio: React.FC<DataStudioProps> = ({
  user,
  projectId,
  onUserRefresh,
  onOpenAuth,
  onOpenPricing,
}) => {
  const [stats, setStats] = useState<ParsedStats | null>(null);
  const [question, setQuestion] = useState('Identifie les tendances principales, le mois atypique et propose une requête SQL et Python.');
  const [analysis, setAnalysis] = useState<{
    summary: string;
    cleaningSteps: string[];
    chart: { type: 'bar' | 'line'; title: string; points: { label: string; value: number }[] };
    pythonCode: string;
    sqlQuery: string;
  } | null>(null);
  const [codeTab, setCodeTab] = useState<'python' | 'sql'>('python');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parseDataset = async (payload: { format: 'csv' | 'json' | 'xlsx'; rawText?: string; fileBase64?: string }) => {
    if (!user) return onOpenAuth();
    setError(null);
    setAnalysis(null);
    const res = await safeFetch<{ stats: ParsedStats }>('/api/studios/data/parse', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (!res.ok || !res.data) {
      setError(res.error || 'Erreur de lecture du fichier.');
      return;
    }
    setStats(res.data.stats);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    const reader = new FileReader();
    if (ext === 'xlsx') {
      reader.onload = () => {
        const b64 = String(reader.result || '').split(',')[1] || '';
        void parseDataset({ format: 'xlsx', fileBase64: b64 });
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = () => {
        void parseDataset({
          format: ext === 'json' ? 'json' : 'csv',
          rawText: String(reader.result || ''),
        });
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  const handleAnalyze = async () => {
    if (!user) return onOpenAuth();
    if (!stats) return;
    setLoading(true);
    setError(null);

    const res = await safeFetch<
      NonNullable<typeof analysis> & { user: UserProfile }
    >('/api/studios/data/analyze', {
      method: 'POST',
      body: JSON.stringify({ stats, question, projectId }),
    });

    setLoading(false);
    if (!res.ok || !res.data) {
      if (res.status === 402) onOpenPricing();
      setError(res.error || 'Erreur d’analyse.');
      return;
    }
    setAnalysis(res.data);
    onUserRefresh(res.data.user);
  };

  const maxChartVal = Math.max(1, ...(analysis?.chart?.points.map((p) => Math.abs(p.value)) || [1]));

  return (
    <div className="space-y-6">
      {/* Import card */}
      <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 space-y-4 dark:bg-[#1E1912]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-bold">NIONSO Data Studio</h1>
            <p className="text-xs opacity-75">Import CSV, XLSX et JSON · Statistiques réelles, détection d’anomalies IQR, graphiques, Python & SQL.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#3B2A1A]">
              <Upload className="h-4 w-4" />
              <span>Importer CSV / XLSX / JSON</span>
              <input type="file" accept=".csv,.tsv,.json,.xlsx" onChange={handleFileUpload} className="hidden" />
            </label>
            <button
              type="button"
              onClick={() => void parseDataset({ format: 'csv', rawText: SAMPLE_CSV })}
              className="rounded-xl border border-[#C9A227]/40 px-3 py-2 text-xs font-medium"
            >
              Charger un exemple
            </button>
          </div>
        </div>
        {error && <div className="rounded-xl bg-red-50 p-2.5 text-xs text-red-900">{error}</div>}
      </div>

      {stats && (
        <>
          {/* Deterministic KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-[#C9A227]/25 bg-white p-4 dark:bg-[#1E1912]">
              <div className="text-[11px] opacity-65">Lignes</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums">{stats.rowCount}</div>
            </div>
            <div className="rounded-2xl border border-[#C9A227]/25 bg-white p-4 dark:bg-[#1E1912]">
              <div className="text-[11px] opacity-65">Colonnes</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums">{stats.colCount}</div>
            </div>
            <div className="rounded-2xl border border-[#C9A227]/25 bg-white p-4 dark:bg-[#1E1912]">
              <div className="text-[11px] opacity-65">Valeurs manquantes</div>
              <div className="mt-1 font-display text-xl font-bold tabular-nums">
                {stats.columns.reduce((acc, c) => acc + c.missingCount, 0)}
              </div>
            </div>
            <div className="rounded-2xl border border-[#C9A227]/25 bg-white p-4 dark:bg-[#1E1912]">
              <div className="text-[11px] opacity-65">Anomalies IQR</div>
              <div className="mt-1 font-display text-xl font-bold text-[#B8860B] tabular-nums">{stats.anomalies.length}</div>
            </div>
          </div>

          {/* Column profile & anomalies */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="overflow-x-auto rounded-2xl border border-[#C9A227]/30 bg-white/95 p-4 lg:col-span-7 dark:bg-[#1E1912]">
              <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-bold">
                <Database className="h-4 w-4 text-[#B8860B]" />
                <span>Profil statistique des colonnes</span>
              </h2>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#C9A227]/20 opacity-70">
                    <th className="py-1.5 pr-3">Colonne</th>
                    <th className="py-1.5 pr-3">Type</th>
                    <th className="py-1.5 pr-3">Min / Max</th>
                    <th className="py-1.5 pr-3">Moy. / Méd.</th>
                    <th className="py-1.5">Vides</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C9A227]/15">
                  {stats.columns.map((c) => (
                    <tr key={c.name}>
                      <td className="py-2 pr-3 font-semibold">{c.name}</td>
                      <td className="py-2 pr-3">{c.type === 'number' ? 'Numérique' : 'Texte'}</td>
                      <td className="py-2 pr-3 tabular-nums">
                        {c.type === 'number' ? `${c.min} / ${c.max}` : `${c.uniqueCount} uniques`}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {c.type === 'number' ? `${c.mean} / ${c.median}` : '—'}
                      </td>
                      <td className="py-2 tabular-nums">{c.missingCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-4 lg:col-span-5 dark:bg-[#1E1912]">
              <h2 className="mb-3 flex items-center gap-2 font-display text-sm font-bold">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Anomalies détectées</span>
              </h2>
              {stats.anomalies.length === 0 ? (
                <p className="text-xs opacity-70">Aucune valeur extrême détectée selon la méthode IQR.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {stats.anomalies.map((a, idx) => (
                    <li key={idx} className="rounded-xl bg-amber-50 p-2.5 text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                      <strong>Ligne {a.row} · {a.column} = {a.value}</strong>
                      <div className="text-[11px] opacity-80">{a.reason}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* AI Question */}
          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 space-y-3 dark:bg-[#1E1912]">
            <label className="text-xs font-semibold">Analyse IA, nettoyage & génération Python / SQL (2 crédits)</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                className="flex-1 rounded-xl border border-[#C9A227]/35 px-3 py-2.5 text-xs dark:bg-[#262016]"
              />
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={loading}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-50 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
              >
                <Sparkles className="h-4 w-4" />
                <span>{loading ? 'Analyse…' : 'Générer le rapport'}</span>
              </button>
            </div>
          </div>
        </>
      )}

      {analysis && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-6 dark:bg-[#1E1912]">
            <h2 className="font-display text-sm font-bold">Synthèse & Nettoyage</h2>
            <p className="whitespace-pre-wrap text-xs leading-relaxed">{analysis.summary}</p>
            {analysis.cleaningSteps.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-[#B8860B]">Actions de nettoyage recommandées</h3>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs">
                  {analysis.cleaningSteps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="space-y-4 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-6 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <BarChart3 className="h-4 w-4 text-[#B8860B]" />
              <span>{analysis.chart.title}</span>
            </h2>
            <div className="space-y-2 pt-2">
              {analysis.chart.points.map((pt, idx) => (
                <div key={idx} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="truncate font-medium">{pt.label}</span>
                    <span className="tabular-nums opacity-75">{pt.value.toLocaleString('fr-FR')}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#FFF8E7] dark:bg-[#2A2319]">
                    <div
                      className="h-full rounded-full bg-[#F2B705]"
                      style={{ width: `${Math.min(100, Math.round((Math.abs(pt.value) / maxChartVal) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 lg:col-span-12 dark:bg-[#1E1912]">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 font-display text-sm font-bold">
                <Code2 className="h-4 w-4 text-[#B8860B]" />
                <span>Aide Python & SQL</span>
              </div>
              <div className="flex gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCodeTab('python')}
                  className={`rounded-lg px-3 py-1 font-semibold ${codeTab === 'python' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30'}`}
                >
                  Python (pandas)
                </button>
                <button
                  type="button"
                  onClick={() => setCodeTab('sql')}
                  className={`rounded-lg px-3 py-1 font-semibold ${codeTab === 'sql' ? 'bg-[#3B2A1A] text-[#FFF8E7]' : 'border border-[#C9A227]/30'}`}
                >
                  SQL
                </button>
              </div>
            </div>
            <pre className="overflow-x-auto rounded-xl bg-[#1A1A1A] p-4 font-mono text-xs text-[#FFF8E7]">
              {codeTab === 'python' ? analysis.pythonCode : analysis.sqlQuery}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
};
