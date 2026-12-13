import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  BookTemplate,
  Bot,
  Box,
  Code2,
  Database,
  Film,
  Image as ImageIcon,
  Layers,
  Mic,
  Music,
  Palette,
  Search,
  Shield,
  Sparkles,
  Terminal,
  Users,
  Workflow,
} from 'lucide-react';
import type { ProjectRecord, UserProfile } from '../../types';

export type StudioId =
  | 'text'
  | 'research'
  | 'data'
  | 'image'
  | 'design'
  | 'voice'
  | 'video'
  | 'music'
  | '3d'
  | 'code'
  | 'app_builder'
  | 'agents'
  | 'automation'
  | 'widget'
  | 'team'
  | 'templates'
  | 'console';

export const STUDIO_META: { id: StudioId; label: string; badge: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'text', label: 'Text', badge: '1 cr.', icon: BookOpen },
  { id: 'research', label: 'Research', badge: '2 cr.', icon: Search },
  { id: 'data', label: 'Data', badge: '2 cr.', icon: Database },
  { id: 'image', label: 'Image', badge: '10 cr.', icon: ImageIcon },
  { id: 'design', label: 'Design', badge: '2 cr.', icon: Palette },
  { id: 'voice', label: 'Voice', badge: '2-5 cr.', icon: Mic },
  { id: 'video', label: 'Video', badge: '4 cr.', icon: Film },
  { id: 'music', label: 'Music', badge: '3 cr.', icon: Music },
  { id: '3d', label: '3D', badge: '3 cr.', icon: Box },
  { id: 'code', label: 'Code', badge: '2 cr.', icon: Code2 },
  { id: 'app_builder', label: 'App Builder', badge: '3 cr.', icon: Layers },
  { id: 'agents', label: 'Agents', badge: '2 cr.', icon: Bot },
  { id: 'automation', label: 'Automation', badge: '1 cr.', icon: Workflow },
  { id: 'widget', label: 'Widget', badge: 'Site', icon: Sparkles },
  { id: 'team', label: 'Team', badge: 'Équipe', icon: Users },
  { id: 'templates', label: 'Templates', badge: '1 cr.', icon: BookTemplate },
  { id: 'console', label: 'Console', badge: 'API', icon: Terminal },
];

interface StudioShellProps {
  activeStudio: StudioId;
  onSelectStudio: (id: StudioId) => void;
  onBack: () => void;
  user: UserProfile | null;
  projects: ProjectRecord[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
  children: React.ReactNode;
}

export const StudioShell: React.FC<StudioShellProps> = ({
  activeStudio,
  onSelectStudio,
  onBack,
  user,
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenAuth,
  onOpenPricing,
  children,
}) => {
  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      <header className="sticky top-0 z-20 border-b border-[#C9A227]/25 bg-[#FFFDF7]/95 backdrop-blur-md dark:bg-[#1A150F]/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 items-center gap-1.5 rounded-xl px-2 text-xs font-semibold hover:bg-[#3B2A1A]/10 dark:hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Accueil</span>
          </button>

          <div className="flex items-center gap-2">
            {projects.length > 0 && (
              <select
                value={selectedProjectId || ''}
                onChange={(e) => onSelectProject(e.target.value || null)}
                aria-label="Projet actif"
                className="max-w-[150px] rounded-xl border border-[#C9A227]/35 bg-white px-2.5 py-1.5 text-xs dark:bg-[#262016]"
              >
                <option value="">Sans projet</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {user ? (
              <button
                type="button"
                onClick={onOpenPricing}
                className="rounded-xl border border-[#C9A227]/40 bg-[#F2B705]/20 px-2.5 py-1.5 text-[11px] font-semibold tabular-nums"
              >
                {user.planId === 'free'
                  ? `${user.freeMessagesRemaining}/7 essais`
                  : `${user.totalCredits.toLocaleString('fr-FR')} cr.`}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-xl bg-[#3B2A1A] px-3 py-1.5 text-xs font-semibold text-[#FFF8E7]"
              >
                Connexion
              </button>
            )}
          </div>
        </div>

        {/* Studio switcher tabs */}
        <div className="mx-auto flex max-w-6xl gap-1.5 overflow-x-auto px-4 pb-2.5 sm:px-6">
          {STUDIO_META.map((s) => {
            const Icon = s.icon;
            const active = activeStudio === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectStudio(s.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                    : 'border border-[#C9A227]/25 bg-white/80 text-[#3B2A1A] hover:bg-[#F2B705]/15 dark:bg-[#221C14] dark:text-[#FFF8E7]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {!user && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C9A227]/40 bg-white p-4 text-xs dark:bg-[#1E1912]">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[#B8860B]" />
              <span>Connectez-vous pour enregistrer vos créations, utiliser vos crédits et accéder à vos projets.</span>
            </div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-xl bg-[#F2B705] px-4 py-2 font-semibold text-[#3B2A1A]"
            >
              Se connecter / Créer un compte
            </button>
          </div>
        )}
        {children}
      </main>
    </div>
  );
};
