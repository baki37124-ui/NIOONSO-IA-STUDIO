import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, Gift, Key, Layers, Shield, Trash2 } from 'lucide-react';
import { LANGUAGES, type LangCode } from '../lib/i18n';
import { safeFetch } from '../lib/safeFetch';
import type { HubModel, UserProfile } from '../types';
import { HimaraAndNionsoLockup } from './BrandLogos';
import type { StudioId } from './studios/StudioShell';

interface SettingsViewProps {
  user: UserProfile | null;
  lang: LangCode;
  darkMode: boolean;
  onToggleDark: () => void;
  onChangeLang: (lang: LangCode) => void;
  onUserUpdated: (u: UserProfile) => void;
  onBack: () => void;
  onOpenAuth: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  lang,
  darkMode,
  onToggleDark,
  onChangeLang,
  onUserUpdated,
  onBack,
  onOpenAuth,
}) => {
  const [byokKeys, setByokKeys] = useState<{ id: string; provider: string; label: string; created_at: string }[]>([]);
  const [provider, setProvider] = useState<'openai' | 'anthropic' | 'mistral' | 'openrouter' | 'google'>('openai');
  const [apiKey, setApiKey] = useState('');
  const [keyLabel, setKeyLabel] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [copiedRef, setCopiedRef] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadKeys = async () => {
    if (!user) return;
    const res = await safeFetch<{ keys: typeof byokKeys }>('/api/user-keys');
    if (res.ok && res.data) setByokKeys(res.data.keys);
  };

  useEffect(() => {
    void loadKeys();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const updatePrefs = async (patch: { preferredLang?: LangCode; lowDataMode?: boolean }) => {
    if (patch.preferredLang) onChangeLang(patch.preferredLang);
    if (!user) return;
    const res = await safeFetch<{ user: UserProfile }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    if (res.ok && res.data) onUserUpdated(res.data.user);
  };

  const handleSaveByok = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await safeFetch('/api/user-keys', {
      method: 'POST',
      body: JSON.stringify({ provider, apiKey, label: keyLabel }),
    });
    if (!res.ok) {
      setErr(res.error || 'Clé invalide.');
      return;
    }
    setApiKey('');
    setKeyLabel('');
    setMsg('Clé API chiffrée côté serveur (AES-256-GCM).');
    void loadKeys();
  };

  const handleInit2FA = async () => {
    setErr(null);
    const res = await safeFetch<{ secret: string; otpauthUri: string }>('/api/auth/2fa/setup', { method: 'POST' });
    if (res.ok && res.data) setTotpSetup(res.data);
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await safeFetch('/api/auth/2fa/verify', {
      method: 'POST',
      body: JSON.stringify({ code: totpCode }),
    });
    if (!res.ok) {
      setErr(res.error || 'Code 2FA invalide.');
      return;
    }
    setMsg('Double authentification 2FA activée.');
    setTotpSetup(null);
    setTotpCode('');
    if (user) onUserUpdated({ ...user, totpEnabled: true });
  };

  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#C9A227]/25 bg-[#FFFDF7]/90 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/90">
        <button type="button" onClick={onBack} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium">
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>
        <h1 className="font-display text-base font-bold">Paramètres & Sécurité</h1>
        <div className="w-12" />
      </header>

      <div className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
        {msg && <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">{msg}</div>}
        {err && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{err}</div>}

        {/* Language & Appearance */}
        <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 space-y-4 dark:bg-[#1E1912]">
          <h2 className="font-display text-sm font-bold">Langue, Réseau & Thème</h2>

          <div>
            <label className="text-xs font-medium">Langue de l’interface et des réponses</label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => void updatePrefs({ preferredLang: l.code })}
                  className={`rounded-xl border py-2 px-3 text-xs font-medium ${
                    lang === l.code ? 'border-[#B8860B] bg-[#F2B705]/25 font-semibold' : 'border-[#C9A227]/25'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/20 px-3 py-2.5 text-xs">
            <span>Thème sombre (optionnel, blanc doré par défaut)</span>
            <input type="checkbox" checked={darkMode} onChange={onToggleDark} className="h-4 w-4 accent-[#B8860B]" />
          </label>

          {user && (
            <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/20 px-3 py-2.5 text-xs">
              <span>Mode Économie de données (faible débit Afrique — masque l’illustration de fond)</span>
              <input
                type="checkbox"
                checked={user.lowDataMode}
                onChange={(e) => void updatePrefs({ lowDataMode: e.target.checked })}
                className="h-4 w-4 accent-[#B8860B]"
              />
            </label>
          )}
        </div>

        {/* 2FA */}
        {user ? (
          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 space-y-3 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Shield className="h-4 w-4 text-[#14532D] dark:text-[#F2B705]" />
              <span>Double authentification (2FA TOTP)</span>
            </h2>
            {user.totpEnabled ? (
              <div className="flex items-center gap-2 text-xs text-[#14532D] dark:text-emerald-400">
                <Check className="h-4 w-4" />
                <span>2FA activée sur votre compte.</span>
              </div>
            ) : !totpSetup ? (
              <div>
                <p className="text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                  Recommandée pour tous les comptes et obligatoire pour les administrateurs / service finance.
                </p>
                <button
                  type="button"
                  onClick={handleInit2FA}
                  className="mt-3 rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
                >
                  Configurer la 2FA
                </button>
              </div>
            ) : (
              <form onSubmit={handleVerify2FA} className="space-y-3">
                <div className="rounded-xl bg-[#FFF8E7] p-3 text-xs dark:bg-[#262016]">
                  <div>Ajoutez cette clé secrète dans Google Authenticator / Authy :</div>
                  <div className="mt-1 font-mono font-bold select-all text-[#B8860B]">{totpSetup.secret}</div>
                  <div className="mt-1 break-all text-[10px] opacity-70">{totpSetup.otpauthUri}</div>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="Code à 6 chiffres"
                  className="w-full rounded-xl border border-[#C9A227]/40 px-3 py-2 text-center font-mono text-sm dark:bg-[#262016]"
                />
                <button type="submit" className="rounded-xl bg-[#14532D] px-4 py-2 text-xs font-semibold text-white">
                  Activer la 2FA
                </button>
              </form>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
            <button type="button" onClick={onOpenAuth} className="font-semibold text-[#B8860B] underline">
              Connectez-vous
            </button>{' '}
            pour configurer la 2FA et vos clés API personnelles.
          </div>
        )}

        {/* BYOK */}
        {user && (
          <div className="rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 space-y-4 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold">
              <Key className="h-4 w-4 text-[#B8860B]" />
              <span>Apportez votre propre clé (BYOK — chiffrée côté serveur)</span>
            </h2>
            <form onSubmit={handleSaveByok} className="grid gap-2 sm:grid-cols-4">
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as typeof provider)}
                className="rounded-xl border border-[#C9A227]/35 px-2.5 py-2 text-xs dark:bg-[#262016]"
              >
                <option value="openai">OpenAI</option>
                <option value="anthropic">Anthropic</option>
                <option value="mistral">Mistral</option>
                <option value="openrouter">OpenRouter</option>
                <option value="google">Google Gemini</option>
              </select>
              <input
                type="password"
                required
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Clé API secrète"
                className="rounded-xl border border-[#C9A227]/35 px-3 py-2 text-xs sm:col-span-2 dark:bg-[#262016]"
              />
              <button type="submit" className="rounded-xl bg-[#3B2A1A] px-3 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]">
                Enregistrer
              </button>
            </form>
            {byokKeys.length > 0 && (
              <div className="divide-y divide-[#C9A227]/15 text-xs">
                {byokKeys.map((k) => (
                  <div key={k.id} className="flex items-center justify-between py-2">
                    <span>
                      <strong className="uppercase">{k.provider}</strong> · {k.label}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await safeFetch(`/api/user-keys/${k.id}`, { method: 'DELETE' });
                        void loadKeys();
                      }}
                      className="text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {user && user.referralCode && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C9A227]/35 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
            <div className="flex items-start gap-2.5">
              <Gift className="mt-0.5 h-4 w-4 shrink-0 text-[#B8860B]" />
              <div>
                <h2 className="font-display text-sm font-bold">Programme de Parrainage</h2>
                <p className="mt-0.5 opacity-80">
                  Offrez +100 crédits bonus à vos filleuls dès leur premier paiement validé et recevez +100 crédits.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-xl border border-[#C9A227]/40 bg-[#FFF8E7] px-3 py-1.5 font-mono font-bold dark:bg-[#262016]">
                {user.referralCode}
              </span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(user.referralCode!);
                  setCopiedRef(true);
                  setTimeout(() => setCopiedRef(false), 1800);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-[#3B2A1A] px-3 py-1.5 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
              >
                {copiedRef ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedRef ? 'Copié' : 'Copier'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const StudiosDirectoryView: React.FC<{
  models: HubModel[];
  onBack: () => void;
  onOpenChat: () => void;
  onOpenProjects: () => void;
  onOpenStudio: (studio: StudioId) => void;
}> = ({ models, onBack, onOpenChat, onOpenProjects, onOpenStudio }) => {
  const phase1Studios = [
    { name: 'NIONSO IA (Chat)', desc: 'Conversation texte & vocale en streaming, mémoire de projet et protection anti-injection.', action: onOpenChat },
    { name: 'Model Hub', desc: 'Routage Auto multi-fournisseurs, repli automatique, budget quotidien & BYOK.', action: onOpenChat },
    { name: 'Projects & Memory', desc: 'Dossiers, mémoire visible et modifiable, séparation personnel / professionnel.', action: onOpenProjects },
    { name: 'Vault', desc: 'Coffre chiffré AES-256-GCM avec liens de partage expirants.', action: onOpenProjects },
  ];
  const allStudios: { id: StudioId; name: string; desc: string }[] = [
    { id: 'text', name: 'Text Studio', desc: 'Articles, romans, rapports, traductions et exports PDF / Word (.doc) / TXT.' },
    { id: 'research', name: 'Research Studio', desc: 'Recherche web vérifiée, bibliographie et séparation faits / hypothèses / incertitudes.' },
    { id: 'data', name: 'Data Studio', desc: 'Import CSV, XLSX et JSON, anomalies IQR, graphiques, Python & SQL.' },
    { id: 'image', name: 'Image Studio', desc: 'Visuels multi-formats, analyse d’image de référence et retouche WebP/PNG.' },
    { id: 'design', name: 'Design Studio', desc: 'Identités visuelles, maquettes UI/UX, présentations et diagrammes SVG.' },
    { id: 'voice', name: 'Voice Studio', desc: 'Synthèse vocale WAV (1 ou 2 voix podcast) et transcription / traduction audio.' },
    { id: 'video', name: 'Video Studio', desc: 'Storyboard IA, voix-off TTS, sous-titres SRT et export vidéo animée .WebM.' },
    { id: 'music', name: 'Music Studio', desc: 'Composition originale, paroles, grille d’accords et synthèse audio .WAV.' },
    { id: '3d', name: '3D Studio', desc: 'Scènes WebGL Three.js interactives à 360°, matériaux PBR et export .OBJ.' },
    { id: 'code', name: 'Code Studio (XHIGH)', desc: 'Génération, débogage, refactorisation, audit statique de sécurité et tests unitaires.' },
    { id: 'app_builder', name: 'Webmaster & App Builder Studio', desc: 'Sites web complets prêts pour Cloudflare Pages (mobile d’abord, WCAG AA) et apps sandbox.' },
    { id: 'agents', name: 'Agents IA Supervisés', desc: 'Agents spécialisés avec outils autorisés, mémoire et validation humaine obligatoire.' },
    { id: 'automation', name: 'Automation Studio', desc: 'Workflows déclencheurs + IA + webhooks HTTPS protégés anti-SSRF.' },
    { id: 'widget', name: 'Widget d’intégration', desc: 'Script < 30 Ko Shadow DOM pour sites externes, RAG et domaines autorisés.' },
    { id: 'team', name: 'Team & Marque Blanche', desc: 'Espaces partagés multi-places, rôles RBAC, commentaires et identité Okapi Royal.' },
    { id: 'templates', name: 'Templates & Communauté', desc: 'Modèles OHADA, CV, sites, spots et partage communautaire prêt à l’emploi.' },
    { id: 'console', name: 'Console, Coûts & Scénarios', desc: 'Mode Maître multi-IA, API v1, optimisation des coûts et usine à scénarios.' },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#C9A227]/25 bg-[#FFFDF7]/90 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/90">
        <button type="button" onClick={onBack} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium">
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>
        <h1 className="font-display text-base font-bold">Studios & Model Hub</h1>
        <div className="w-12" />
      </header>

      <div className="mx-auto max-w-5xl space-y-8 px-4 py-6 sm:px-6">
        <div>
          <h2 className="flex items-center gap-2 font-display text-sm font-bold text-[#3B2A1A] dark:text-[#F2B705]">
            <Layers className="h-4 w-4" />
            <span>Tous les Studios actifs — Phases 1 à 5 complètes</span>
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {allStudios.map((s) => (
              <div key={s.id} className="flex flex-col justify-between rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 dark:bg-[#1E1912]">
                <div>
                  <h3 className="font-display text-base font-bold">{s.name}</h3>
                  <p className="mt-1 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">{s.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenStudio(s.id)}
                  className="mt-4 w-fit rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
                >
                  Ouvrir le studio
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 className="font-display text-sm font-bold text-[#3B2A1A] dark:text-[#F2B705]">Socle Phase 1</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {phase1Studios.map((s) => (
              <div key={s.name} className="flex flex-col justify-between rounded-2xl border border-[#C9A227]/30 bg-white/90 p-5 dark:bg-[#1E1912]">
                <div>
                  <h3 className="font-display text-base font-bold">{s.name}</h3>
                  <p className="mt-1 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">{s.desc}</p>
                </div>
                <button
                  type="button"
                  onClick={s.action}
                  className="mt-4 w-fit rounded-xl bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#3B2A1A]"
                >
                  Ouvrir
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h2 className="font-display text-sm font-bold">Connecteurs Model Hub</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {models.map((m) => (
              <div key={m.id} className="rounded-2xl border border-[#C9A227]/20 bg-white/80 p-4 text-xs dark:bg-[#1E1912]">
                <div className="font-semibold">{m.displayName}</div>
                <div className="mt-1 text-[#3B2A1A]/65 dark:text-[#FFF8E7]/65">
                  Fournisseur : {m.providerLabel} · {m.category}
                </div>
                <div className="mt-2 font-semibold">
                  {m.available ? (
                    <span className="text-[#14532D] dark:text-emerald-400">Actif côté serveur / BYOK</span>
                  ) : (
                    <span className="text-[#B8860B]">Clé serveur ou BYOK non renseignée</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const AboutView: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
    <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#C9A227]/25 bg-[#FFFDF7]/90 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/90">
      <button type="button" onClick={onBack} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium">
        <ArrowLeft className="h-4 w-4" />
        <span>Retour</span>
      </button>
      <h1 className="font-display text-base font-bold">À propos & Mentions légales</h1>
      <div className="w-12" />
    </header>

    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-xs leading-relaxed sm:px-6">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#C9A227]/30 bg-white/90 p-6 text-center dark:bg-[#1E1912]">
        <HimaraAndNionsoLockup />
        <p className="max-w-md pt-1 opacity-75">
          Un produit de Himara Group · NIONSO signifie « Tout » en lingala. Plateforme originale intégrant des modèles via leurs API officielles.
        </p>
      </div>

      <div className="space-y-4 rounded-2xl border border-[#C9A227]/25 bg-white/90 p-5 dark:bg-[#1E1912]">
        <h3 className="font-display text-sm font-bold">Modèles juridiques à faire valider par un juriste</h3>
        <div>
          <strong>Conditions d’utilisation :</strong> L’accès est réservé aux personnes respectant les lois applicables. Les contenus interdits (armes, malwares, escroqueries, exploitation de mineurs, hypertrucages sans consentement) entraînent une suspension immédiate.
        </div>
        <div>
          <strong>Politique de confidentialité :</strong> Collecte limitée au strict nécessaire (compte, journal des crédits, commandes). Aucune donnée de carte bancaire stockée. Export et suppression sur demande.
        </div>
        <div>
          <strong>Politique de remboursement :</strong> Demande possible sous 7 jours après validation d’une commande, au prorata des crédits non utilisés.
        </div>
      </div>
    </div>
  </div>
);
