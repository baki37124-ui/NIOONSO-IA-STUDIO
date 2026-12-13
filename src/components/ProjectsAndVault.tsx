import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, FolderPlus, Lock, Share2, Trash2, Upload } from 'lucide-react';
import { safeFetch } from '../lib/safeFetch';
import type { ProjectRecord, UserProfile, VaultFileRecord } from '../types';

interface ProjectsAndVaultProps {
  user: UserProfile | null;
  projects: ProjectRecord[];
  onProjectsRefresh: () => void;
  onSelectProjectForChat: (projectId: string) => void;
  onBack: () => void;
  onOpenAuth: () => void;
}

export const ProjectsAndVault: React.FC<ProjectsAndVaultProps> = ({
  user,
  projects,
  onProjectsRefresh,
  onSelectProjectForChat,
  onBack,
  onOpenAuth,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [scope, setScope] = useState<'personal' | 'professional'>('personal');
  const [memoryNotes, setMemoryNotes] = useState('');
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryText, setEditingMemoryText] = useState('');

  const [vaultFiles, setVaultFiles] = useState<VaultFileRecord[]>([]);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadVault = async () => {
    if (!user) return;
    const res = await safeFetch<{ files: VaultFileRecord[] }>('/api/vault');
    if (res.ok && res.data) setVaultFiles(res.data.files);
  };

  useEffect(() => {
    void loadVault();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  if (!user) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-[#FFF8E7] p-6 text-center dark:bg-[#14110C] dark:text-[#FFF8E7]">
        <p className="text-sm">Connectez-vous pour accéder à vos Projets, Mémoires et au Coffre chiffré Vault.</p>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={onOpenAuth} className="rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7]">
            Se connecter
          </button>
          <button type="button" onClick={onBack} className="rounded-xl border border-[#C9A227]/40 px-4 py-2 text-xs">
            Retour
          </button>
        </div>
      </div>
    );
  }

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await safeFetch('/api/projects', {
      method: 'POST',
      body: JSON.stringify({ name, description, scope, memoryNotes }),
    });
    if (!res.ok) {
      setErr(res.error || 'Erreur création projet.');
      return;
    }
    setName('');
    setDescription('');
    setMemoryNotes('');
    setMsg('Projet créé.');
    onProjectsRefresh();
  };

  const handleSaveMemory = async (id: string) => {
    const res = await safeFetch(`/api/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ memoryNotes: editingMemoryText }),
    });
    if (res.ok) {
      setEditingMemoryId(null);
      setMsg('Mémoire de projet mise à jour.');
      onProjectsRefresh();
    }
  };

  const handleDeleteProject = async (id: string) => {
    await safeFetch(`/api/projects/${id}`, { method: 'DELETE' });
    onProjectsRefresh();
  };

  const handleUploadVault = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setErr('Taille maximale par fichier : 2 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : '';
      const res = await safeFetch('/api/vault/upload', {
        method: 'POST',
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: base64,
        }),
      });
      if (!res.ok) {
        setErr(res.error || 'Échec du chiffrement.');
      } else {
        setMsg(`Fichier ${file.name} chiffré (AES-256-GCM) et rangé dans le coffre.`);
        void loadVault();
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDownloadVault = async (id: string) => {
    const res = await safeFetch<{ filename: string; mimeType: string; contentBase64: string }>(`/api/vault/${id}/download`);
    if (!res.ok || !res.data) {
      setErr(res.error || 'Téléchargement impossible.');
      return;
    }
    const a = document.createElement('a');
    a.href = `data:${res.data.mimeType};base64,${res.data.contentBase64}`;
    a.download = res.data.filename;
    a.click();
  };

  const handleShareVault = async (id: string) => {
    const res = await safeFetch<{ shareUrl: string; expiresAt: string }>(`/api/vault/${id}/share`, {
      method: 'POST',
      body: JSON.stringify({ hours: 24 }),
    });
    if (res.ok && res.data) {
      setShareUrl(`${window.location.origin}${res.data.shareUrl}`);
      setMsg('Lien de partage expirant dans 24h généré.');
    }
  };

  const handleDeleteVault = async (id: string) => {
    await safeFetch(`/api/vault/${id}`, { method: 'DELETE' });
    void loadVault();
  };

  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#C9A227]/25 bg-[#FFFDF7]/90 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/90">
        <button type="button" onClick={onBack} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium">
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>
        <h1 className="font-display text-base font-bold">Projets, Mémoire & Coffre Vault</h1>
        <div className="w-12" />
      </header>

      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-2 sm:px-6">
        {(msg || err) && (
          <div className="lg:col-span-2">
            {msg && <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">{msg}</div>}
            {err && <div className="mt-2 rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{err}</div>}
          </div>
        )}

        {/* ==================== PROJECTS & MEMORY ==================== */}
        <section className="space-y-4">
          <form onSubmit={handleCreateProject} className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <FolderPlus className="h-4 w-4 text-[#B8860B]" />
              <span>Nouveau Projet</span>
            </h2>
            <div className="mt-3 space-y-3">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nom du projet (ex. Lancement Kinshasa)"
                className="w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
              />
              <div className="flex gap-2">
                {(['personal', 'professional'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setScope(s)}
                    className={`flex-1 rounded-xl border py-1.5 text-xs font-medium ${
                      scope === s ? 'border-[#B8860B] bg-[#F2B705]/20' : 'border-[#C9A227]/25'
                    }`}
                  >
                    {s === 'personal' ? 'Espace Personnel' : 'Espace Professionnel'}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description courte"
                className="w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
              />
              <textarea
                rows={2}
                value={memoryNotes}
                onChange={(e) => setMemoryNotes(e.target.value)}
                placeholder="Mémoire de projet (préférences, contexte visible et modifiable)"
                className="w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-xs dark:bg-[#262016]"
              />
              <button type="submit" className="w-full rounded-xl bg-[#3B2A1A] py-2.5 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]">
                Créer le projet
              </button>
            </div>
          </form>

          <div className="space-y-3">
            {projects.map((p) => (
              <div key={p.id} className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-4 dark:bg-[#1E1912]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">{p.name}</div>
                    <div className="text-[11px] text-[#3B2A1A]/60 dark:text-[#FFF8E7]/60">
                      {p.scope === 'professional' ? 'Professionnel' : 'Personnel'} · {p.description || 'Sans description'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectProjectForChat(p.id)}
                      className="rounded-lg bg-[#F2B705] px-2.5 py-1 text-[11px] font-semibold text-[#3B2A1A]"
                    >
                      Ouvrir dans Chat
                    </button>
                    <button type="button" onClick={() => void handleDeleteProject(p.id)} aria-label="Supprimer projet">
                      <Trash2 className="h-4 w-4 text-red-600" />
                    </button>
                  </div>
                </div>

                {editingMemoryId === p.id ? (
                  <div className="mt-3 space-y-2">
                    <textarea
                      rows={3}
                      value={editingMemoryText}
                      onChange={(e) => setEditingMemoryText(e.target.value)}
                      className="w-full rounded-xl border border-[#C9A227]/40 p-2 text-xs dark:bg-[#262016]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveMemory(p.id)}
                        className="rounded-lg bg-[#14532D] px-3 py-1 text-xs font-semibold text-white"
                      >
                        Enregistrer la mémoire
                      </button>
                      <button type="button" onClick={() => setEditingMemoryId(null)} className="text-xs underline">
                        Annuler
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 rounded-xl bg-[#FFF8E7]/70 p-2.5 text-xs dark:bg-[#262016]">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-[#B8860B]">
                      <span>Mémoire contrôlée du projet</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMemoryId(p.id);
                          setEditingMemoryText(p.memory_notes || '');
                        }}
                        className="underline"
                      >
                        Modifier / Effacer
                      </button>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">
                      {p.memory_notes || 'Aucune note mémorisée.'}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* ==================== ENCRYPTED VAULT ==================== */}
        <section className="space-y-4">
          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Lock className="h-4 w-4 text-[#14532D] dark:text-[#F2B705]" />
              <span>Coffre Vault (chiffrement serveur AES-256-GCM)</span>
            </h2>
            <p className="mt-1 text-xs text-[#3B2A1A]/70 dark:text-[#FFF8E7]/70">
              Vos fichiers sont chiffrés avant stockage et accessibles uniquement par votre compte ou via lien expirant.
            </p>
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[#C9A227] bg-[#FFF8E7]/60 py-3 text-xs font-semibold hover:bg-[#F2B705]/15 dark:bg-[#262016]">
              <Upload className="h-4 w-4 text-[#B8860B]" />
              <span>Déposer un fichier chiffré (≤ 2 Mo)</span>
              <input type="file" onChange={handleUploadVault} className="hidden" />
            </label>

            {shareUrl && (
              <div className="mt-3 rounded-xl border border-[#14532D]/30 bg-emerald-50 p-2.5 text-xs break-all dark:bg-emerald-950/40">
                <strong>Lien expirant (24h) :</strong> {shareUrl}
              </div>
            )}
          </div>

          <div className="space-y-2">
            {vaultFiles.map((f) => (
              <div key={f.id} className="flex items-center justify-between rounded-2xl border border-[#C9A227]/25 bg-white/90 p-3.5 text-xs dark:bg-[#1E1912]">
                <div className="min-w-0 pr-2">
                  <div className="truncate font-semibold">{f.filename}</div>
                  <div className="text-[11px] text-[#3B2A1A]/60 tabular-nums dark:text-[#FFF8E7]/60">
                    {(f.size_bytes / 1024).toFixed(1)} Ko · {new Date(f.created_at).toLocaleDateString('fr-FR')}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleDownloadVault(f.id)}
                    className="rounded-lg border border-[#C9A227]/35 p-2 hover:bg-[#FFF8E7] dark:hover:bg-[#262016]"
                    title="Télécharger"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleShareVault(f.id)}
                    className="rounded-lg border border-[#C9A227]/35 p-2 hover:bg-[#FFF8E7] dark:hover:bg-[#262016]"
                    title="Lien expirant 24h"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteVault(f.id)}
                    className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                    title="Suppression définitive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
