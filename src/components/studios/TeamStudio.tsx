import React, { useEffect, useState } from 'react';
import { Check, Loader2, MessageSquarePlus, Palette, Plus, Trash2, UserPlus, Users } from 'lucide-react';
import { safeFetch } from '../../lib/safeFetch';
import type { UserProfile } from '../../types';

interface TeamMember {
  id: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
}

interface TeamComment {
  id: string;
  author_name: string;
  target_ref: string;
  body: string;
  created_at: string;
}

interface TeamActivity {
  id: string;
  actor_name: string;
  action: string;
  created_at: string;
}

interface TeamRecord {
  id: string;
  owner_id: string;
  name: string;
  brand_name: string;
  brand_color: string;
  brand_slogan: string;
  whiteLabelEnabled: boolean;
  members: TeamMember[];
  comments: TeamComment[];
  activity: TeamActivity[];
}

interface TeamStudioProps {
  user: UserProfile | null;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
}

export const TeamStudio: React.FC<TeamStudioProps> = ({ user, onOpenAuth, onOpenPricing }) => {
  const [teams, setTeams] = useState<TeamRecord[]>([]);
  const [maxSeats, setMaxSeats] = useState(1);
  const [whiteLabelAllowed, setWhiteLabelAllowed] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Forms
  const [newTeamName, setNewTeamName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const [commentTarget, setCommentTarget] = useState('Projet principal');
  const [commentBody, setCommentBody] = useState('');

  // White label branding
  const [brandName, setBrandName] = useState('');
  const [brandColor, setBrandColor] = useState('#F2B705');
  const [brandSlogan, setBrandSlogan] = useState('');
  const [whiteLabelEnabled, setWhiteLabelEnabled] = useState(true);

  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTeams = async () => {
    if (!user) return;
    setLoading(true);
    const res = await safeFetch<{ teams: TeamRecord[]; maxSeats: number; whiteLabelAllowed: boolean }>('/api/teams');
    setLoading(false);
    if (res.ok && res.data) {
      setTeams(res.data.teams);
      setMaxSeats(res.data.maxSeats);
      setWhiteLabelAllowed(res.data.whiteLabelAllowed);
      if (res.data.teams.length > 0 && !selectedTeamId) {
        const first = res.data.teams[0];
        setSelectedTeamId(first.id);
        setBrandName(first.brand_name || '');
        setBrandColor(first.brand_color || '#F2B705');
        setBrandSlogan(first.brand_slogan || '');
        setWhiteLabelEnabled(first.whiteLabelEnabled);
      } else if (selectedTeamId) {
        const current = res.data.teams.find((t) => t.id === selectedTeamId);
        if (current) {
          setBrandName(current.brand_name || '');
          setBrandColor(current.brand_color || '#F2B705');
          setBrandSlogan(current.brand_slogan || '');
          setWhiteLabelEnabled(current.whiteLabelEnabled);
        }
      }
    }
  };

  useEffect(() => {
    void loadTeams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const activeTeam = teams.find((t) => t.id === selectedTeamId) || teams[0] || null;

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);
    setMsg(null);
    const res = await safeFetch<{ id: string }>('/api/teams', {
      method: 'POST',
      body: JSON.stringify({ name: newTeamName }),
    });
    if (!res.ok) {
      setError(res.error || 'Création impossible.');
      return;
    }
    setNewTeamName('');
    setMsg('Espace d’équipe créé.');
    await loadTeams();
    if (res.data?.id) setSelectedTeamId(res.data.id);
  };

  const handleInviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) return;
    setError(null);
    setMsg(null);
    const res = await safeFetch(`/api/teams/${activeTeam.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
    });
    if (!res.ok) {
      if (res.status === 403) setError(res.error || 'Limite de places atteinte.');
      else setError(res.error || 'Invitation refusée.');
      return;
    }
    setInviteEmail('');
    setMsg('Membre ajouté à l’équipe.');
    void loadTeams();
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!activeTeam) return;
    setError(null);
    const res = await safeFetch(`/api/teams/${activeTeam.id}/members/${memberId}`, { method: 'DELETE' });
    if (!res.ok) {
      setError(res.error || 'Suppression refusée.');
      return;
    }
    void loadTeams();
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) return;
    setError(null);
    setMsg(null);
    const res = await safeFetch(`/api/teams/${activeTeam.id}/branding`, {
      method: 'PATCH',
      body: JSON.stringify({ brandName, brandColor, brandSlogan, whiteLabelEnabled }),
    });
    if (!res.ok) {
      setError(res.error || 'Marque blanche refusée.');
      return;
    }
    setMsg('Identité marque blanche enregistrée.');
    void loadTeams();
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTeam) return;
    setError(null);
    const res = await safeFetch(`/api/teams/${activeTeam.id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ targetRef: commentTarget, body: commentBody }),
    });
    if (!res.ok) {
      setError(res.error || 'Commentaire impossible.');
      return;
    }
    setCommentBody('');
    void loadTeams();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex items-center gap-2 font-display text-lg font-bold">
            <Users className="h-5 w-5 text-[#B8860B]" />
            <span>Team Studio — Collaboration, RBAC & Marque Blanche</span>
          </h1>
          <p className="text-xs opacity-75">
            Espaces partagés, rôles (propriétaire, admin, membre, lecteur), commentaires et marque blanche Okapi Royal.
          </p>
        </div>
        {user && (
          <span className="text-xs font-semibold tabular-nums text-[#B8860B]">
            Quota offre : {maxSeats} place{maxSeats > 1 ? 's' : ''}
          </span>
        )}
      </div>

      {msg && <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">{msg}</div>}
      {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

      {/* Create workspace */}
      <form onSubmit={handleCreateTeam} className="flex flex-wrap gap-2 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-4 text-xs dark:bg-[#1E1912]">
        <input
          type="text"
          required
          value={newTeamName}
          onChange={(e) => setNewTeamName(e.target.value)}
          placeholder="Nom du nouvel espace d’équipe (ex. Studio Kinshasa)"
          className="min-w-[220px] flex-1 rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B2A1A] px-4 py-2 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Créer l’espace</span>
        </button>
      </form>

      {loading && (
        <div className="flex items-center gap-2 text-xs opacity-70">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Chargement des équipes…</span>
        </div>
      )}

      {teams.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {teams.map((tm) => (
            <button
              key={tm.id}
              type="button"
              onClick={() => {
                setSelectedTeamId(tm.id);
                setBrandName(tm.brand_name || '');
                setBrandColor(tm.brand_color || '#F2B705');
                setBrandSlogan(tm.brand_slogan || '');
                setWhiteLabelEnabled(tm.whiteLabelEnabled);
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
                activeTeam?.id === tm.id ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/30'
              }`}
            >
              {tm.name}
            </button>
          ))}
        </div>
      )}

      {activeTeam && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Members & RBAC */}
          <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs lg:col-span-6 dark:bg-[#1E1912]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">{activeTeam.name} · Membres</h2>
              <span className="font-mono text-[11px] tabular-nums opacity-75">
                {activeTeam.members.length} / {maxSeats} places
              </span>
            </div>

            <form onSubmit={handleInviteMember} className="grid gap-2 sm:grid-cols-4">
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="collegue@entreprise.com"
                className="rounded-xl border border-[#C9A227]/35 px-3 py-2 sm:col-span-2 dark:bg-[#262016]"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as typeof inviteRole)}
                className="rounded-xl border border-[#C9A227]/35 px-2.5 py-2 dark:bg-[#262016]"
              >
                <option value="admin">Admin</option>
                <option value="member">Membre</option>
                <option value="viewer">Lecteur</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#14532D] px-3 py-2 font-semibold text-white"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Ajouter</span>
              </button>
            </form>

            {maxSeats <= 1 && (
              <div className="flex items-center justify-between rounded-xl bg-[#FFF8E7] p-3 text-[11px] dark:bg-[#262016]">
                <span>Votre offre actuelle inclut 1 place.</span>
                <button type="button" onClick={onOpenPricing} className="font-semibold text-[#B8860B] underline">
                  Passer à Rivière (3+ places)
                </button>
              </div>
            )}

            <div className="divide-y divide-[#C9A227]/15">
              {activeTeam.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-semibold">{m.email}</div>
                    <div className="text-[11px] opacity-70">
                      Rôle : {m.role} · {m.status}
                    </div>
                  </div>
                  {m.role !== 'owner' && activeTeam.owner_id === user?.id && (
                    <button type="button" onClick={() => void handleRemoveMember(m.id)} className="text-red-500">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* White Label Branding */}
            <div className="border-t border-[#C9A227]/20 pt-4">
              <h3 className="flex items-center gap-1.5 font-display text-sm font-bold">
                <Palette className="h-4 w-4 text-[#B8860B]" />
                <span>Marque blanche (Okapi Royal)</span>
              </h3>
              {!whiteLabelAllowed ? (
                <div className="mt-2 flex items-center justify-between rounded-xl bg-[#FFF8E7] p-3 text-[11px] dark:bg-[#262016]">
                  <span>Réservée à l’offre Okapi Royal (logo, couleur et slogan personnalisés).</span>
                  <button type="button" onClick={onOpenPricing} className="font-semibold text-[#B8860B] underline">
                    Découvrir
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSaveBranding} className="mt-2 space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      placeholder="Nom marque"
                      className="col-span-2 rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                    />
                    <input
                      type="color"
                      value={brandColor}
                      onChange={(e) => setBrandColor(e.target.value)}
                      className="h-9 w-full rounded-xl border border-[#C9A227]/35 bg-transparent px-1"
                    />
                  </div>
                  <input
                    type="text"
                    value={brandSlogan}
                    onChange={(e) => setBrandSlogan(e.target.value)}
                    placeholder="Slogan personnalisé"
                    className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                  />
                  <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/20 px-3 py-2">
                    <span>Activer la marque blanche</span>
                    <input
                      type="checkbox"
                      checked={whiteLabelEnabled}
                      onChange={(e) => setWhiteLabelEnabled(e.target.checked)}
                      className="accent-[#B8860B]"
                    />
                  </label>
                  <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#3B2A1A] px-3.5 py-2 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]">
                    <Check className="h-3.5 w-3.5" />
                    <span>Enregistrer l’identité</span>
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Comments & Activity Feed */}
          <div className="space-y-4 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs lg:col-span-6 dark:bg-[#1E1912]">
            <h2 className="font-display text-sm font-bold">Commentaires & Fil d’activité</h2>
            <form onSubmit={handleAddComment} className="space-y-2">
              <input
                type="text"
                value={commentTarget}
                onChange={(e) => setCommentTarget(e.target.value)}
                placeholder="Sujet / Projet concerné"
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-1.5 dark:bg-[#262016]"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Laisser un retour à l’équipe…"
                  className="flex-1 rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                />
                <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-[#F2B705] px-3.5 py-2 font-semibold text-[#3B2A1A]">
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  <span>Publier</span>
                </button>
              </div>
            </form>

            <div className="max-h-56 space-y-2 overflow-y-auto">
              {activeTeam.comments.length === 0 ? (
                <p className="opacity-60">Aucun commentaire pour le moment.</p>
              ) : (
                activeTeam.comments.map((c) => (
                  <div key={c.id} className="rounded-xl bg-[#FFF8E7] p-3 dark:bg-[#262016]">
                    <div className="font-semibold">
                      {c.author_name} · <span className="text-[#B8860B]">{c.target_ref}</span>
                    </div>
                    <div className="mt-1 leading-relaxed">{c.body}</div>
                  </div>
                ))
              )}
            </div>

            <div className="border-t border-[#C9A227]/20 pt-3">
              <h3 className="font-display text-xs font-bold uppercase tracking-wide opacity-75">Historique d’activité</h3>
              <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-[11px]">
                {activeTeam.activity.map((a) => (
                  <div key={a.id} className="flex items-center justify-between opacity-85">
                    <span>
                      <strong>{a.actor_name}</strong> · {a.action}
                    </span>
                    <span className="tabular-nums opacity-60">{new Date(a.created_at).toLocaleDateString('fr-FR')}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
