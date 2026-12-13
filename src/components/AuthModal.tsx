import React, { useEffect, useState } from 'react';
import { Lock, Shield, X } from 'lucide-react';
import { safeFetch, setAuthToken } from '../lib/safeFetch';
import type { UserProfile } from '../types';
import { NionsoOkapiLogo } from './BrandLogos';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register' | 'verify' | 'claim_admin'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requires2fa, setRequires2fa] = useState(false);
  const [verifCode, setVerifCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [envPasscode, setEnvPasscode] = useState('');
  const [adminStatus, setAdminStatus] = useState<{ hasOwner: boolean; envPasscodeConfigured: boolean }>({
    hasOwner: true,
    envPasscodeConfigured: false,
  });

  const [captchaA] = useState(() => Math.floor(Math.random() * 7) + 2);
  const [captchaB] = useState(() => Math.floor(Math.random() * 7) + 1);
  const [captchaAnswer, setCaptchaAnswer] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void safeFetch<{ hasOwner: boolean; envPasscodeConfigured: boolean }>('/api/auth/admin-status').then((res) => {
      if (res.ok && res.data) {
        setAdminStatus(res.data);
      }
    });
  }, [open]);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await safeFetch<{ token?: string; user?: UserProfile; requires2fa?: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, totpCode: requires2fa ? totpCode : undefined }),
    });
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Connexion impossible.');
      return;
    }
    if (res.data?.requires2fa) {
      setRequires2fa(true);
      return;
    }
    if (res.data?.token && res.data?.user) {
      setAuthToken(res.data.token);
      onSuccess(res.data.user);
      onClose();
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await safeFetch<{ requiresVerification?: boolean; devVerificationCode?: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        firstName,
        lastName,
        captchaA,
        captchaB,
        captchaAnswer,
        referralCode: referralCode.trim() || undefined,
      }),
    });
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Inscription impossible.');
      return;
    }
    if (res.data?.devVerificationCode) {
      setDevCodeHint(res.data.devVerificationCode);
    }
    setMode('verify');
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await safeFetch<{ token: string; user: UserProfile }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ email, code: verifCode }),
    });
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Code invalide.');
      return;
    }
    if (res.data?.token && res.data?.user) {
      setAuthToken(res.data.token);
      onSuccess(res.data.user);
      onClose();
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const res = await safeFetch<{ token: string; user: UserProfile }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({ email, firstName, password, envPasscode }),
    });
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Configuration propriétaire refusée.');
      return;
    }
    if (res.data?.token && res.data?.user) {
      setAuthToken(res.data.token);
      onSuccess(res.data.user);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-md rounded-3xl border border-[#C9A227]/35 bg-[#FFFDF7] p-6 text-[#1A1A1A] shadow-2xl dark:bg-[#1A150F] dark:text-[#FFF8E7]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full hover:bg-[#3B2A1A]/10 dark:hover:bg-white/10"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex flex-col items-center text-center">
          <NionsoOkapiLogo size={48} />
          <h2 className="mt-3 font-display text-lg font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
            {mode === 'login' && 'Connexion à NIONSO'}
            {mode === 'register' && 'Créer un compte (7 messages gratuits)'}
            {mode === 'verify' && 'Vérifier votre adresse e-mail'}
            {mode === 'claim_admin' && 'Configuration Propriétaire'}
          </h2>
        </div>

        {/* Mode switch tabs */}
        {(mode === 'login' || mode === 'register' || mode === 'claim_admin') && (
          <div className="mt-4 flex rounded-xl bg-[#3B2A1A]/10 p-1 text-xs font-medium dark:bg-white/10">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 transition-colors ${
                mode === 'login' ? 'bg-white text-[#3B2A1A] shadow-xs dark:bg-[#2A2319] dark:text-[#F2B705]' : ''
              }`}
            >
              Connexion
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 transition-colors ${
                mode === 'register' ? 'bg-white text-[#3B2A1A] shadow-xs dark:bg-[#2A2319] dark:text-[#F2B705]' : ''
              }`}
            >
              Inscription
            </button>
            {(!adminStatus.hasOwner || adminStatus.envPasscodeConfigured) && (
              <button
                type="button"
                onClick={() => {
                  setMode('claim_admin');
                  setError(null);
                }}
                className={`flex-1 rounded-lg py-2 transition-colors ${
                  mode === 'claim_admin' ? 'bg-white text-[#3B2A1A] shadow-xs dark:bg-[#2A2319] dark:text-[#F2B705]' : ''
                }`}
              >
                Admin
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200">
            {error}
          </div>
        )}

        {mode === 'login' && (
          <form onSubmit={handleLogin} className="mt-4 space-y-3">
            <div>
              <label className="text-xs font-medium">Adresse e-mail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2.5 text-sm dark:bg-[#241E15]"
                placeholder="vous@exemple.com"
              />
            </div>
            <div>
              <label className="text-xs font-medium">Mot de passe</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2.5 text-sm dark:bg-[#241E15]"
              />
            </div>
            {requires2fa && (
              <div>
                <label className="text-xs font-medium text-[#B8860B]">Code 2FA à 6 chiffres</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#B8860B] bg-white px-3 py-2.5 text-center font-mono text-base tracking-widest dark:bg-[#241E15]"
                  placeholder="000000"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#3B2A1A] py-3 text-sm font-semibold text-[#FFF8E7] transition-opacity disabled:opacity-60 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              <Lock className="h-4 w-4" />
              <span>{loading ? 'Connexion…' : 'Se connecter'}</span>
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleRegister} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium">Prénom</label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
                  placeholder="Amina"
                />
              </div>
              <div>
                <label className="text-xs font-medium">Nom</label>
                <input
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
                  placeholder="Kabila"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium">Adresse e-mail</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
              />
            </div>
            <div>
              <label className="text-xs font-medium">Mot de passe (8 caractères min.)</label>
              <input
                type="password"
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
              />
            </div>
            <div>
              <label className="text-xs font-medium">Code de parrainage (facultatif)</label>
              <input
                type="text"
                value={referralCode}
                onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                placeholder="Ex. NIO-A1B2C3"
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 font-mono text-sm uppercase dark:bg-[#241E15]"
              />
            </div>
            <div className="rounded-xl border border-[#C9A227]/30 bg-[#FFF8E7] p-3 dark:bg-[#241E15]">
              <label className="text-xs font-medium">
                Contrôle anti-robot : combien font {captchaA} + {captchaB} ?
              </label>
              <input
                type="number"
                required
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#C9A227]/35 bg-white px-3 py-1.5 text-sm dark:bg-[#1A150F]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#F2B705] py-3 text-sm font-semibold text-[#3B2A1A] transition-opacity disabled:opacity-60"
            >
              {loading ? 'Création…' : 'Créer mon compte gratuit'}
            </button>
          </form>
        )}

        {mode === 'verify' && (
          <form onSubmit={handleVerifyEmail} className="mt-4 space-y-3">
            <p className="text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
              Un code à 6 chiffres a été envoyé à <strong>{email}</strong>.
            </p>
            {devCodeHint && (
              <div className="rounded-xl border border-[#C9A227]/40 bg-[#FFF8E7] px-3 py-2 text-xs dark:bg-[#241E15]">
                Mode aperçu (SMTP non configuré) — Code de vérification :{' '}
                <strong className="font-mono text-[#B8860B]">{devCodeHint}</strong>
              </div>
            )}
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={verifCode}
              onChange={(e) => setVerifCode(e.target.value)}
              placeholder="123456"
              className="w-full rounded-xl border border-[#C9A227]/40 bg-white py-3 text-center font-mono text-lg tracking-widest dark:bg-[#241E15]"
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#3B2A1A] py-3 text-sm font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              {loading ? 'Vérification…' : 'Valider mon e-mail'}
            </button>
          </form>
        )}

        {mode === 'claim_admin' && (
          <form onSubmit={handleClaimAdmin} className="mt-4 space-y-3">
            <div className="flex items-start gap-2 rounded-xl bg-[#14532D]/10 p-3 text-xs text-[#14532D] dark:bg-[#14532D]/30 dark:text-emerald-200">
              <Shield className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Premier démarrage : revendiquez le compte Propriétaire de cette instance pour configurer les comptes de réception et valider les paiements.
              </span>
            </div>
            <div>
              <label className="text-xs font-medium">Prénom</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
                placeholder="Fabrice"
              />
            </div>
            <div>
              <label className="text-xs font-medium">E-mail Propriétaire</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
              />
            </div>
            <div>
              <label className="text-xs font-medium">Mot de passe (10 caractères min.)</label>
              <input
                type="password"
                minLength={10}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
              />
            </div>
            {adminStatus.envPasscodeConfigured && (
              <div>
                <label className="text-xs font-medium">Code ADMIN_PASSCODE serveur</label>
                <input
                  type="password"
                  required
                  value={envPasscode}
                  onChange={(e) => setEnvPasscode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-white px-3 py-2 text-sm dark:bg-[#241E15]"
                />
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#14532D] py-3 text-sm font-semibold text-white"
            >
              {loading ? 'Initialisation…' : 'Activer le compte Propriétaire'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
