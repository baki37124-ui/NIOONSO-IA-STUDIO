import React, { useEffect, useState } from 'react';
import { Activity, ArrowLeft, CheckCircle2, HelpCircle, LifeBuoy, Sparkles } from 'lucide-react';
import { safeFetch } from '../lib/safeFetch';
import type { UserProfile } from '../types';

interface HelpCenterProps {
  user: UserProfile | null;
  onBack: () => void;
  onOpenAuth: () => void;
}

export const HelpCenter: React.FC<HelpCenterProps> = ({ user, onBack, onOpenAuth }) => {
  const [tab, setTab] = useState<'faq' | 'support' | 'status' | 'changelog'>('faq');
  const [tickets, setTickets] = useState<{ id: string; subject: string; message: string; status: string; created_at: string }[]>([]);
  const [isPriority, setIsPriority] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [services, setServices] = useState<{
    overall: string;
    updatedAt: string;
    services: { name: string; status: string; detail: string }[];
  } | null>(null);
  const [releases, setReleases] = useState<{ phase: string; title: string }[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPublic = async () => {
    const [stRes, clRes] = await Promise.all([
      safeFetch<NonNullable<typeof services>>('/api/status/services'),
      safeFetch<{ releases: typeof releases }>('/api/changelog'),
    ]);
    if (stRes.ok && stRes.data) setServices(stRes.data);
    if (clRes.ok && clRes.data) setReleases(clRes.data.releases);
  };

  const loadTickets = async () => {
    if (!user) return;
    const res = await safeFetch<{ tickets: typeof tickets; isPriority: boolean }>('/api/support/tickets');
    if (res.ok && res.data) {
      setTickets(res.data.tickets);
      setIsPriority(res.data.isPriority);
    }
  };

  useEffect(() => {
    void loadPublic();
  }, []);

  useEffect(() => {
    void loadTickets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return onOpenAuth();
    setError(null);
    setMsg(null);
    const res = await safeFetch<{ ok: boolean; priority: boolean }>('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({ subject, message }),
    });
    if (!res.ok) {
      setError(res.error || 'Envoi impossible.');
      return;
    }
    setSubject('');
    setMessage('');
    setMsg(res.data?.priority ? 'Ticket [PRIORITAIRE] enregistré.' : 'Ticket envoyé au support Himara Group.');
    void loadTickets();
  };

  const faqs = [
    {
      q: 'Comment fonctionne l’essai gratuit de 7 messages ?',
      a: 'Chaque nouveau compte vérifié reçoit 7 messages texte gratuits pour discuter avec NIONSO IA. Les studios média lourds (Image, Voix, Vidéo, Musique, 3D, App Builder) nécessitent une offre payante ou des crédits.',
    },
    {
      q: 'Comment payer par Mobile Money (M-Pesa, Airtel, IllicoCash) ou Rawbank ?',
      a: 'Choisissez votre offre dans Abonnement, obtenez la référence unique (ex. NIO-...), effectuez le transfert puis saisissez l’identifiant de transaction SMS. Un administrateur valide après vérification (reçu PDF généré automatiquement).',
    },
    {
      q: 'Comment fonctionne le parrainage ?',
      a: 'Partagez votre code NIO-... depuis Paramètres ou Abonnement. Dès que votre filleul valide son premier paiement payant, vous recevez chacun +100 crédits bonus (plafonné à 10 parrainages récompensés par mois).',
    },
    {
      q: 'Les réponses en Lingala, Swahili, Tshiluba et Kikongo sont-elles définitives ?',
      a: 'Ces langues africaines sont proposées en version bêta avec mention de relecture par un locuteur natif. Vous pouvez changer de langue à tout moment dans Paramètres.',
    },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#FFF8E7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[#C9A227]/25 bg-[#FFFDF7]/90 px-4 py-3 backdrop-blur-md dark:bg-[#1A150F]/90">
        <button type="button" onClick={onBack} className="flex h-10 items-center gap-2 rounded-xl px-2 text-sm font-medium">
          <ArrowLeft className="h-4 w-4" />
          <span>Retour</span>
        </button>
        <h1 className="font-display text-base font-bold">Centre d’aide, Support & Statut</h1>
        <div className="w-12" />
      </header>

      <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'faq', label: 'FAQ', icon: HelpCircle },
            { id: 'support', label: 'Tickets Support', icon: LifeBuoy },
            { id: 'status', label: 'État des services', icon: Activity },
            { id: 'changelog', label: 'Nouveautés (Phases 1–5)', icon: Sparkles },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
                  tab === item.id ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]' : 'border border-[#C9A227]/30 bg-white/80 dark:bg-[#1E1912]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {tab === 'faq' && (
          <div className="space-y-3">
            {faqs.map((f, i) => (
              <div key={i} className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
                <h2 className="font-display text-sm font-bold text-[#3B2A1A] dark:text-[#F2B705]">{f.q}</h2>
                <p className="mt-2 leading-relaxed opacity-85">{f.a}</p>
              </div>
            ))}
          </div>
        )}

        {tab === 'support' && (
          <div className="space-y-4">
            {msg && <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">{msg}</div>}
            {error && <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">{error}</div>}

            {!user ? (
              <div className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
                <button type="button" onClick={onOpenAuth} className="font-semibold text-[#B8860B] underline">
                  Connectez-vous
                </button>{' '}
                pour ouvrir et suivre vos tickets d’assistance.
              </div>
            ) : (
              <>
                <form onSubmit={handleSubmitTicket} className="space-y-3 rounded-2xl border border-[#C9A227]/35 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-bold">Ouvrir un ticket d’assistance</h2>
                    {isPriority && <span className="font-bold text-[#14532D] dark:text-[#F2B705]">[SUPPORT PRIORITAIRE]</span>}
                  </div>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Objet de la demande"
                    className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
                  />
                  <textarea
                    required
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Décrivez votre besoin ou incident en détail…"
                    className="w-full rounded-xl border border-[#C9A227]/35 p-3 dark:bg-[#262016]"
                  />
                  <button type="submit" className="rounded-xl bg-[#3B2A1A] px-4 py-2.5 font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]">
                    Envoyer le ticket
                  </button>
                </form>

                <div className="rounded-2xl border border-[#C9A227]/25 bg-white/90 p-5 text-xs dark:bg-[#1E1912]">
                  <h3 className="font-display text-sm font-bold">Mes tickets ({tickets.length})</h3>
                  {tickets.length === 0 ? (
                    <p className="mt-2 opacity-65">Aucun ticket ouvert.</p>
                  ) : (
                    <div className="mt-3 divide-y divide-[#C9A227]/15">
                      {tickets.map((tk) => (
                        <div key={tk.id} className="py-3">
                          <div className="flex items-center justify-between">
                            <span className="font-bold">{tk.subject}</span>
                            <span className="tabular-nums opacity-70">
                              {tk.status} · {new Date(tk.created_at).toLocaleDateString('fr-FR')}
                            </span>
                          </div>
                          <p className="mt-1 opacity-80">{tk.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'status' && services && (
          <div className="space-y-3 rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-[#14532D] dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                <span>Statut global : {services.overall === 'operational' ? 'Opérationnel' : 'Mode dégradé'}</span>
              </div>
              <span className="tabular-nums opacity-65">Mis à jour {new Date(services.updatedAt).toLocaleTimeString('fr-FR')}</span>
            </div>
            <div className="divide-y divide-[#C9A227]/15">
              {services.services.map((s) => (
                <div key={s.name} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <div className="font-semibold">{s.name}</div>
                    <div className="opacity-70">{s.detail}</div>
                  </div>
                  <span className="font-mono font-bold uppercase text-[#14532D] dark:text-[#F2B705]">{s.status}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'changelog' && (
          <div className="space-y-3">
            {releases.map((r) => (
              <div key={r.phase} className="rounded-2xl border border-[#C9A227]/30 bg-white/95 p-5 text-xs dark:bg-[#1E1912]">
                <div className="font-mono font-bold text-[#B8860B]">{r.phase}</div>
                <div className="mt-1 font-display text-sm font-bold">{r.title}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
