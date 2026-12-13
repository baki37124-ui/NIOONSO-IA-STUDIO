import React, { useState } from 'react';
import {
  CreditCard,
  FolderKanban,
  Globe,
  HelpCircle,
  Info,
  Layers,
  Lock,
  LogOut,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { t, type LangCode } from '../lib/i18n';
import type { ConversationSummary, UserProfile } from '../types';
import { HimaraAndNionsoLockup, NionsoOkapiLogo } from './BrandLogos';

export type ActiveView =
  | 'assistant'
  | 'studio'
  | 'projects'
  | 'studios'
  | 'settings'
  | 'pricing'
  | 'admin'
  | 'landing'
  | 'help'
  | 'about';

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  lang: LangCode;
  user: UserProfile | null;
  conversations: ConversationSummary[];
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onNavigate: (view: ActiveView) => void;
  onOpenAuth: () => void;
  onLogout: () => void;
}

export const SideDrawer: React.FC<SideDrawerProps> = ({
  open,
  onClose,
  lang,
  user,
  conversations,
  onSelectConversation,
  onDeleteConversation,
  onNavigate,
  onOpenAuth,
  onLogout,
}) => {
  const [search, setSearch] = useState('');
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!open) return null;

  const filtered = conversations.filter(
    (c) =>
      c.title.toLowerCase().includes(search.trim().toLowerCase()) ||
      c.folder.toLowerCase().includes(search.trim().toLowerCase())
  );

  const navTo = (view: ActiveView) => {
    onNavigate(view);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="fixed inset-0 bg-black/45 backdrop-blur-xs" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-[86%] max-w-[330px] flex-col bg-[#FFFDF7] text-[#1A1A1A] shadow-2xl pt-safe pb-safe dark:bg-[#17130D] dark:text-[#FFF8E7]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#C9A227]/20 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <NionsoOkapiLogo size={34} />
            <span className="font-display text-sm font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
              NIONSO IA Studio
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le menu"
            className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#3B2A1A]/10 dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation links */}
        <div className="space-y-1 border-b border-[#C9A227]/20 px-3 py-3">
          <button
            type="button"
            onClick={() => navTo('assistant')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <MessageSquare className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'newChat')}</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('projects')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <FolderKanban className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'projects')} & Coffre Vault</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('studios')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <Layers className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'studios')} & Model Hub</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('pricing')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <CreditCard className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'subscription')}</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('settings')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <Settings className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'settings')}</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('admin')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <ShieldCheck className="h-4 w-4 text-[#14532D] dark:text-[#F2B705]" />
            <span>{t(lang, 'admin')}</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('landing')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <Globe className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'landing')}</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('help')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <HelpCircle className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'help')}</span>
          </button>
          <button
            type="button"
            onClick={() => navTo('about')}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium hover:bg-[#F2B705]/15"
          >
            <Info className="h-4 w-4 text-[#B8860B]" />
            <span>{t(lang, 'about')}</span>
          </button>
        </div>

        {/* Conversations Search + History */}
        <div className="flex min-h-0 flex-1 flex-col px-3 py-3">
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-[#3B2A1A]/45 dark:text-[#FFF8E7]/45" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher une conversation…"
              className="w-full rounded-xl border border-[#C9A227]/30 bg-white py-2 pr-3 pl-9 text-xs focus:border-[#B8860B] focus:outline-none dark:bg-[#221C14]"
            />
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto pr-1">
            {filtered.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-[#3B2A1A]/55 dark:text-[#FFF8E7]/55">
                {user ? 'Aucune conversation trouvée.' : 'Connectez-vous pour retrouver votre historique.'}
              </p>
            ) : (
              filtered.map((conv) => (
                <div
                  key={conv.id}
                  className="group flex items-center justify-between rounded-xl px-2.5 py-2 text-xs hover:bg-[#F2B705]/15"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectConversation(conv.id);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium">{conv.title}</div>
                    <div className="text-[10px] text-[#3B2A1A]/55 dark:text-[#FFF8E7]/55">
                      {conv.folder} · {new Date(conv.updated_at).toLocaleDateString('fr-FR')}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteConversation(conv.id)}
                    aria-label="Supprimer conversation"
                    className="ml-2 p-1.5 text-[#3B2A1A]/40 hover:text-red-600 dark:text-[#FFF8E7]/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* PWA Install + Account Footer */}
        <div className="border-t border-[#C9A227]/20 px-4 py-3 space-y-2.5">
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={install}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F2B705] px-3 py-2 text-xs font-semibold text-[#3B2A1A]"
            >
              <Smartphone className="h-4 w-4" />
              <span>Installer l’application PWA</span>
            </button>
          )}
          {!isInstalled && isIOS && !isInstallable && (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#C9A227]/40 px-3 py-2 text-xs font-medium"
            >
              <Smartphone className="h-4 w-4" />
              <span>Installer sur iPhone / iPad</span>
            </button>
          )}

          {user ? (
            <div className="flex items-center justify-between text-xs">
              <div className="min-w-0">
                <div className="truncate font-semibold">{user.firstName}</div>
                <div className="truncate text-[11px] text-[#3B2A1A]/60 dark:text-[#FFF8E7]/60">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t(lang, 'signOut')}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                onOpenAuth();
                onClose();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] px-4 py-2.5 text-xs font-semibold text-[#FFF8E7]"
            >
              <Lock className="h-3.5 w-3.5 text-[#F2B705]" />
              <span>{t(lang, 'signIn')}</span>
            </button>
          )}

          <div className="pt-1.5">
            <HimaraAndNionsoLockup compact />
          </div>
        </div>
      </aside>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 dark:bg-[#1E1912]">
            <h3 className="font-display text-base font-semibold">Installer NIONSO sur iOS</h3>
            <p className="mt-2 text-xs leading-relaxed text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">
              1. Touchez le bouton <strong>Partager</strong> dans Safari.<br />
              2. Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-xl bg-[#3B2A1A] py-2 text-xs font-semibold text-[#FFF8E7]"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
