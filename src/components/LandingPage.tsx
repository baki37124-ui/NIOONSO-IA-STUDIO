import React, { useState } from 'react';
import { ArrowRight, Check, Menu, MessageSquare, X } from 'lucide-react';
import { safeFetch } from '../lib/safeFetch';
import type { PlanItem } from '../types';
import { HimaraAndNionsoLockup, NionsoOkapiLogo } from './BrandLogos';

interface LandingPageProps {
  plans: PlanItem[];
  onTryFree: () => void;
  onSeeOffers: () => void;
  onBackToApp: () => void;
}

const HERO_IMAGE = '/src/assets/images/nionso_hero_studio_1796072164430.jpg';

export const LandingPage: React.FC<LandingPageProps> = ({ plans, onTryFree, onSeeOffers, onBackToApp }) => {
  const [siteLang, setSiteLang] = useState<'fr' | 'en'>('fr');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSending, setContactSending] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const isFr = siteLang === 'fr';

  const navItems = [
    { href: '#studios', label: 'Studios' },
    { href: '#cas-usage', label: isFr ? 'Cas d’usage' : 'Use Cases' },
    { href: '#tarifs', label: isFr ? 'Tarifs' : 'Pricing' },
    { href: '#contact', label: 'Contact' },
  ];

  const handleContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactError(null);
    setContactSent(false);
    if (!contactEmail.includes('@') || contactMessage.trim().length < 5) {
      setContactError(
        isFr
          ? 'Veuillez saisir une adresse e-mail valide et un message d’au moins 5 caractères.'
          : 'Please enter a valid email address and a message of at least 5 characters.',
      );
      return;
    }
    setContactSending(true);
    const fullMessage = contactPhone.trim()
      ? `${contactMessage.trim()}\n\nTéléphone / WhatsApp : ${contactPhone.trim()}`
      : contactMessage.trim();
    const res = await safeFetch('/api/support', {
      method: 'POST',
      body: JSON.stringify({ email: contactEmail.trim(), subject: 'Site vitrine NIONSO', message: fullMessage }),
    });
    setContactSending(false);
    if (res.ok) {
      setContactSent(true);
      setContactEmail('');
      setContactPhone('');
      setContactMessage('');
    } else {
      setContactError(res.error || (isFr ? 'Impossible d’envoyer le message pour le moment.' : 'Unable to send message right now.'));
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#FFFDF7] text-[#1A1A1A] dark:bg-[#14110C] dark:text-[#FFF8E7]">
      {/* Strict 3-zone Top Bar Contract + accessible mobile drawer */}
      <header className="border-b border-[#C9A227]/20">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <button
            type="button"
            onClick={onBackToApp}
            className="font-display text-lg font-bold tracking-tight text-[#3B2A1A] whitespace-nowrap shrink-0 dark:text-[#FFF8E7]"
          >
            NIONSO IA Studio
          </button>

          <nav aria-label={isFr ? 'Navigation principale' : 'Primary navigation'} className="hidden md:flex items-center gap-6 text-sm font-medium text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="hover:text-[#B8860B] hover:underline underline-offset-4 whitespace-nowrap shrink-0 transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onTryFree}
              className="hidden md:inline-flex min-h-[44px] items-center rounded-xl bg-[#F2B705] px-4 py-2 text-xs font-semibold text-[#3B2A1A] whitespace-nowrap shrink-0 hover:bg-[#e0a800] transition-colors"
            >
              {isFr ? 'Essayer gratuitement (7 messages)' : 'Try Free (7 messages)'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="landing-mobile-nav"
              aria-label={mobileMenuOpen ? (isFr ? 'Fermer le menu' : 'Close menu') : (isFr ? 'Ouvrir le menu' : 'Open menu')}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#C9A227]/35 text-[#3B2A1A] md:hidden dark:text-[#FFF8E7]"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="landing-mobile-nav"
            aria-label={isFr ? 'Menu mobile' : 'Mobile navigation'}
            className="border-t border-[#C9A227]/20 bg-[#FFF8E7]/90 px-6 py-4 md:hidden dark:bg-[#1E1912]"
          >
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center rounded-lg px-2 text-sm font-medium text-[#3B2A1A] hover:bg-[#F2B705]/15 dark:text-[#FFF8E7]"
                >
                  {item.label}
                </a>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onTryFree();
                }}
                className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#F2B705] px-4 py-2.5 text-sm font-semibold text-[#3B2A1A]"
              >
                {isFr ? 'Essayer gratuitement (7 messages)' : 'Try Free (7 messages)'}
              </button>
            </div>
          </nav>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section className="mx-auto grid max-w-6xl items-stretch gap-8 px-6 py-12 lg:grid-cols-2 lg:py-16">
          <div className="flex flex-col justify-center">
            <button
              type="button"
              onClick={() => setSiteLang(isFr ? 'en' : 'fr')}
              className="mb-3 inline-flex min-h-[44px] w-fit items-center text-xs font-semibold text-[#B8860B] underline underline-offset-4"
            >
              {isFr ? 'Switch to English' : 'Passer en Français'}
            </button>
            <h1 className="font-display text-4xl font-bold tracking-tight text-[#3B2A1A] text-balance sm:text-5xl dark:text-[#FFF8E7]">
              {isFr ? 'Tout créer. Tout produire. Tout réunir.' : 'Create everything. Produce everything. Bring it all together.'}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#3B2A1A]/85 dark:text-[#FFF8E7]/85">
              {isFr
                ? 'NIONSO signifie « Tout » en lingala. Une plateforme d’intelligence artificielle universelle pensée pour l’Afrique : français, anglais, lingala, swahili, tshiluba et kikongo, routage multi-modèles transparent, mode faible débit et paiement mobile money vérifié.'
                : 'NIONSO means "Everything" in Lingala. A universal Africa-first AI workspace supporting French, English, Lingala, Swahili, Tshiluba, and Kikongo with transparent multi-model routing, data-saver mode, and verified mobile money.'}
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onTryFree}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-3 text-sm font-semibold text-[#FFF8E7] transition-colors hover:bg-[#2a1e13] dark:bg-[#F2B705] dark:text-[#1A1A1A] dark:hover:bg-[#e0a800]"
              >
                <span>{isFr ? 'Essayer gratuitement (7 messages)' : 'Try Free (7 messages)'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onSeeOffers}
                className="min-h-[44px] rounded-xl border border-[#C9A227]/50 px-5 py-3 text-sm font-semibold text-[#3B2A1A] transition-colors hover:bg-[#FFF8E7] dark:text-[#FFF8E7] dark:hover:bg-[#1E1912]"
              >
                {isFr ? 'Voir les offres' : 'View plans'}
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-3xl border border-[#C9A227]/30 bg-[#FFF8E7] dark:bg-[#1E1912]">
            {heroImgFailed ? (
              <div className="flex h-full min-h-[280px] flex-col items-center justify-center gap-3 p-8 text-center">
                <NionsoOkapiLogo size={84} variant="roundedSquare" />
                <p className="font-display text-lg font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">NIONSO IA Studio</p>
                <p className="max-w-sm text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                  {isFr ? 'Studios texte, web, vidéo, musique et 3D réunis en un espace léger.' : 'Text, web, video, music, and 3D studios in one lightweight workspace.'}
                </p>
              </div>
            ) : (
              <img
                src={HERO_IMAGE}
                alt={isFr ? 'Espace de travail créatif NIONSO IA Studio' : 'NIONSO IA Studio creative workspace'}
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="h-full min-h-[280px] w-full object-cover"
              />
            )}
          </div>
        </section>

        {/* Capabilities (6 cohesive studio blocks with asymmetric lead card) */}
        <section id="studios" className="mx-auto max-w-6xl border-t border-[#C9A227]/20 px-6 py-12">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
              {isFr ? '01. Un espace unique, des studios interconnectés' : '01. One workspace, interconnected studios'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
              {isFr
                ? 'Chaque module partage le même contexte projet sans vous obliger à jongler entre dix outils.'
                : 'Every studio shares your project context so you never have to juggle ten disconnected tools.'}
            </p>
          </div>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                featured: true,
                meta: isFr ? 'Cœur conversationnel · 6 langues' : 'Core assistant · 6 languages',
                title: isFr ? 'NIONSO IA — Chat & Dictée' : 'NIONSO IA — Chat & Voice',
                desc: isFr
                  ? 'Réponses en streaming optimisées sur téléphone, vocabulaire métier précis (droit, géologie, santé, gestion), indication claire du modèle utilisé et défense contre l’injection de consignes.'
                  : 'Mobile-first streaming answers with domain-accurate vocabulary, transparent model attribution, and prompt-injection defense.',
              },
              {
                featured: false,
                meta: isFr ? 'Routage résilient · BYOK' : 'Resilient routing · BYOK',
                title: 'Model Hub Multi-IA',
                desc: isFr
                  ? 'Routage intelligent Auto, repli automatique multi-paliers en cas de saturation, coupe-circuit de budget quotidien et connexion chiffrée de votre propre clé.'
                  : 'Smart Auto routing, automatic multi-step failover during spikes, daily budget circuit breaker, and encrypted BYOK.',
              },
              {
                featured: false,
                meta: isFr ? 'HTML5 · Cloudflare Pages' : 'HTML5 · Cloudflare Pages',
                title: isFr ? 'Webmaster & App Builder Studio' : 'Webmaster & App Builder Studio',
                desc: isFr
                  ? 'Conception en 5 étapes de sites vitrines et d’applications complètes prêts à déployer en ZIP sur Cloudflare Pages, conformes WCAG AA et mobile d’abord.'
                  : 'Five-step creation of complete websites and web apps ready for Cloudflare Pages ZIP export, WCAG AA compliant and mobile-first.',
              },
              {
                featured: false,
                meta: isFr ? 'Scénarimage · Audio · WebGL' : 'Storyboard · Audio · WebGL',
                title: isFr ? 'Studios Vidéo, Musique & 3D' : 'Video, Music & 3D Studios',
                desc: isFr
                  ? 'Découpage vidéo scène par scène, synthèse sonore temps réel, narration vocale et prévisualisation 3D interactive directement dans votre navigateur.'
                  : 'Scene-by-scene video scripting, real-time audio synthesis, voiceover, and interactive 3D viewport directly in your browser.',
              },
              {
                featured: false,
                meta: isFr ? 'Mémoire · Partage expirant' : 'Memory · Expiring shares',
                title: isFr ? 'Projets & Coffre Vault chiffré' : 'Projects & Encrypted Vault',
                desc: isFr
                  ? 'Mémoire de projet modifiable, séparation nette personnel / professionnel et stockage chiffré avec liens de partage limités dans le temps.'
                  : 'Editable project memory, clean personal/professional separation, and encrypted files with time-limited sharing links.',
              },
              {
                featured: false,
                meta: isFr ? 'Collaboration · Intégration web' : 'Collaboration · Web embed',
                title: isFr ? 'Équipes, Templates & Widget' : 'Teams, Templates & Widget',
                desc: isFr
                  ? 'Espaces d’équipe avec rôles, bibliothèque de modèles réutilisables et widget léger à intégrer sur votre propre site en une ligne.'
                  : 'Role-based team workspaces, reusable prompt templates, and a lightweight one-line embed widget for your own site.',
              },
            ].map((c) => (
              <div
                key={c.title}
                className={`rounded-2xl border border-[#C9A227]/25 bg-white p-5 dark:bg-[#1E1912] ${c.featured ? 'lg:col-span-2' : ''}`}
              >
                <div className="text-xs font-medium text-[#B8860B]">{c.meta}</div>
                <h3 className="mt-1 font-display text-base font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">{c.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">{c.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Proof / Illustrative Use Cases (explicitly marked as examples to customize) */}
        <section id="cas-usage" className="mx-auto max-w-6xl border-t border-[#C9A227]/20 px-6 py-12">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
                {isFr ? '02. Exemples concrets d’utilisation' : '02. Real-world deployment examples'}
              </h2>
              <p className="mt-2 text-sm text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                {isFr
                  ? 'Scénarios types montrant comment des organisations s’appuient sur NIONSO IA Studio (exemples indicatifs à adapter à votre contexte).'
                  : 'Representative workflows showing how organizations use NIONSO IA Studio (illustrative examples to tailor to your context).'}
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              {
                sector: isFr ? 'Commerce & Artisanat · Exemple type' : 'Retail & Craft · Sample workflow',
                title: isFr ? 'Site vitrine + commandes WhatsApp en moins d’une heure' : 'Showcase site + WhatsApp orders under an hour',
                detail: isFr
                  ? 'Génération du site complet dans Webmaster Studio, export ZIP prêt pour Cloudflare Pages et rédaction des fiches produits en français et lingala.'
                  : 'Full site generated in Webmaster Studio, ready-to-host Cloudflare Pages ZIP export, and product copy in French and Lingala.',
              },
              {
                sector: isFr ? 'Conseil & Droit OHADA · Exemple type' : 'Advisory & Legal · Sample workflow',
                title: isFr ? 'Synthèse de dossiers et modèles de courriers vérifiables' : 'Case summaries and verifiable letter templates',
                detail: isFr
                  ? 'Rédaction structurée avec distinction claire des faits, rappel des limites juridiques et archivage des pièces sensibles dans le Coffre Vault.'
                  : 'Structured drafting with clear fact separation, legal disclaimer reminders, and encrypted archiving inside the Vault.',
              },
              {
                sector: isFr ? 'Éducation & Terrain · Exemple type' : 'Education & Field · Sample workflow',
                title: isFr ? 'Supports pédagogiques adaptés aux connexions mobiles' : 'Teaching guides optimized for mobile connections',
                detail: isFr
                  ? 'Mode faible débit activé sur smartphone, explications étape par étape et adaptation linguistique selon le public local.'
                  : 'Data-saver mode enabled on smartphones, step-by-step explanations, and local language adaptation.',
              },
            ].map((item) => (
              <article key={item.title} className="rounded-2xl border border-[#C9A227]/25 bg-white p-5 dark:bg-[#1E1912]">
                <div className="text-xs font-medium text-[#B8860B]">{item.sector}</div>
                <h3 className="mt-1.5 font-display text-base font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">{item.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">{item.detail}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Public Pricing Preview (STRICTLY NO PAYMENT NUMBERS OR ACCOUNTS) */}
        <section id="tarifs" className="mx-auto max-w-6xl border-t border-[#C9A227]/20 px-6 py-12">
          <h2 className="font-display text-2xl font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
            {isFr ? '03. Des offres claires dès 9 $/mois' : '03. Transparent plans starting at $9/month'}
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {plans.slice(0, 4).map((p) => (
              <div key={p.id} className="rounded-2xl border border-[#C9A227]/25 bg-white p-5 dark:bg-[#1E1912]">
                <div className="font-display text-base font-bold">{p.name}</div>
                <div className="mt-1 font-display text-2xl font-bold text-[#B8860B] tabular-nums">
                  {p.priceUsd === 0 ? (isFr ? 'Gratuit' : 'Free') : `${p.priceUsd} $`}
                </div>
                <ul className="mt-3 space-y-1.5 text-xs">
                  {p.features.slice(0, 3).map((f, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#14532D] dark:text-[#F2B705]" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={onSeeOffers}
            className="mt-5 inline-flex min-h-[44px] items-center text-sm font-semibold text-[#B8860B] underline underline-offset-4"
          >
            {isFr ? 'Découvrir les 8 offres (jusqu’à Okapi Royal 258 $ au lieu de 318 $)' : 'See all 8 plans (up to Okapi Royal $258 instead of $318)'}
          </button>
        </section>

        {/* Final Decision CTA */}
        <section className="mx-auto max-w-6xl border-t border-[#C9A227]/20 px-6 py-12">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-[#C9A227]/30 bg-[#FFF8E7] p-6 sm:p-8 lg:flex-row lg:items-center dark:bg-[#1E1912]">
            <div className="max-w-xl">
              <h2 className="font-display text-2xl font-bold text-[#3B2A1A] dark:text-[#FFF8E7]">
                {isFr ? 'Prêt à travailler avec NIONSO IA Studio ?' : 'Ready to work with NIONSO IA Studio?'}
              </h2>
              <p className="mt-2 text-sm text-[#3B2A1A]/80 dark:text-[#FFF8E7]/80">
                {isFr
                  ? 'Testez immédiatement avec 7 messages gratuits sans carte bancaire, puis choisissez le forfait adapté à votre rythme.'
                  : 'Start immediately with 7 free messages and no credit card required, then scale when you need more.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onTryFree}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#3B2A1A] px-5 py-3 text-sm font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
              >
                <span>{isFr ? 'Démarrer gratuitement' : 'Start for free'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onBackToApp}
                className="min-h-[44px] rounded-xl border border-[#C9A227]/50 px-5 py-3 text-sm font-semibold text-[#3B2A1A] dark:text-[#FFF8E7]"
              >
                {isFr ? 'Ouvrir l’espace de travail' : 'Open workspace'}
              </button>
            </div>
          </div>
        </section>

        {/* FAQ & Contact */}
        <section id="faq" className="mx-auto grid max-w-6xl gap-8 border-t border-[#C9A227]/20 px-6 py-12 lg:grid-cols-2">
          <div className="space-y-4">
            <h2 className="font-display text-xl font-bold">FAQ</h2>
            <div className="space-y-3 text-xs leading-relaxed">
              <div>
                <strong>{isFr ? 'Comment fonctionne l’offre Free ?' : 'How does the Free tier work?'}</strong>
                <p className="mt-0.5 opacity-80">
                  {isFr
                    ? '7 messages texte gratuits après vérification de votre adresse e-mail, sans carte bancaire.'
                    : '7 free text messages after email verification, no credit card required.'}
                </p>
              </div>
              <div>
                <strong>{isFr ? 'Comment payer par Mobile Money ou virement ?' : 'How do Mobile Money or bank payments work?'}</strong>
                <p className="mt-0.5 opacity-80">
                  {isFr
                    ? 'Choisissez votre offre dans l’application : les instructions sécurisées sont générées au moment de votre commande et validées après contrôle du relevé réel.'
                    : 'Select your plan inside the app: payment instructions are generated on order and activated after real statement verification.'}
                </p>
              </div>
              <div>
                <strong>{isFr ? 'Quelles langues comprend NIONSO IA ?' : 'Which languages does NIONSO IA support?'}</strong>
                <p className="mt-0.5 opacity-80">
                  {isFr
                    ? 'Français, anglais, lingala, swahili, tshiluba et kikongo, avec indication claire lorsque la formulation en langue locale gagne à être relue par un locuteur natif.'
                    : 'French, English, Lingala, Swahili, Tshiluba, and Kikongo, with transparent confidence notices on local-language phrasing.'}
                </p>
              </div>
              <div>
                <strong>{isFr ? 'Puis-je héberger gratuitement un site généré dans le studio ?' : 'Can I host generated websites for free?'}</strong>
                <p className="mt-0.5 opacity-80">
                  {isFr
                    ? 'Oui : Webmaster Studio exporte un dossier ZIP complet avec index.html prêt à déposer en quelques clics sur Cloudflare Pages.'
                    : 'Yes: Webmaster Studio exports a complete ZIP folder with index.html ready to drag and drop onto Cloudflare Pages.'}
                </p>
              </div>
            </div>
          </div>

          <form id="contact" onSubmit={handleContact} className="space-y-3 rounded-2xl border border-[#C9A227]/30 bg-white p-5 dark:bg-[#1E1912]">
            <h2 className="flex items-center gap-2 font-display text-base font-bold">
              <MessageSquare className="h-4 w-4 text-[#B8860B]" />
              <span>{isFr ? 'Contacter Himara Group / NIONSO' : 'Contact Himara Group / NIONSO'}</span>
            </h2>
            <p className="text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
              {isFr
                ? 'Écrivez-nous directement via ce formulaire sécurisé (support, partenariat ou demande sur mesure).'
                : 'Write directly to our team via this secure form for support, partnerships, or custom requests.'}
            </p>
            {contactSent && (
              <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                {isFr ? 'Message enregistré et transmis à l’équipe Himara Group. Merci !' : 'Message saved and forwarded to Himara Group. Thank you!'}
              </div>
            )}
            {contactError && (
              <div className="rounded-xl bg-red-50 p-3 text-xs text-red-900 dark:bg-red-950/60 dark:text-red-200">
                {contactError}
              </div>
            )}
            <div>
              <label htmlFor="landing-contact-email" className="mb-1 block text-xs font-semibold text-[#3B2A1A] dark:text-[#FFF8E7]">
                {isFr ? 'Adresse e-mail' : 'Email address'}
              </label>
              <input
                id="landing-contact-email"
                type="email"
                required
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder={isFr ? 'vous@exemple.com' : 'you@example.com'}
                className="min-h-[44px] w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-sm dark:bg-[#262016]"
              />
            </div>
            <div>
              <label htmlFor="landing-contact-phone" className="mb-1 block text-xs font-semibold text-[#3B2A1A] dark:text-[#FFF8E7]">
                {isFr ? 'WhatsApp ou téléphone (optionnel)' : 'WhatsApp or phone (optional)'}
              </label>
              <input
                id="landing-contact-phone"
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+243 …"
                className="min-h-[44px] w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-sm dark:bg-[#262016]"
              />
            </div>
            <div>
              <label htmlFor="landing-contact-msg" className="mb-1 block text-xs font-semibold text-[#3B2A1A] dark:text-[#FFF8E7]">
                {isFr ? 'Votre message' : 'Your message'}
              </label>
              <textarea
                id="landing-contact-msg"
                required
                rows={3}
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                placeholder={isFr ? 'Décrivez votre besoin…' : 'Describe your request…'}
                className="w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 text-sm dark:bg-[#262016]"
              />
            </div>
            <button
              type="submit"
              disabled={contactSending}
              className="min-h-[44px] rounded-xl bg-[#3B2A1A] px-5 py-2.5 text-xs font-semibold text-[#FFF8E7] disabled:opacity-60 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
            >
              {contactSending ? (isFr ? 'Envoi…' : 'Sending…') : isFr ? 'Envoyer le message' : 'Send message'}
            </button>
          </form>
        </section>
      </main>

      <footer className="border-t border-[#C9A227]/20 px-6 py-8 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-center md:flex-row md:text-left">
          <div className="flex flex-col items-center gap-2 md:items-start">
            <HimaraAndNionsoLockup compact />
            <span className="text-[11px] opacity-80">
              © {new Date().getFullYear()} Himara Group · NIONSO IA Studio — « Tout créer. Tout produire. Tout réunir. »
            </span>
          </div>
          <nav aria-label={isFr ? 'Navigation pied de page' : 'Footer navigation'} className="flex flex-wrap items-center justify-center gap-4 text-xs font-medium">
            {navItems.map((item) => (
              <a key={item.href} href={item.href} className="hover:text-[#B8860B] hover:underline underline-offset-4">
                {item.label}
              </a>
            ))}
            <a href="#faq" className="hover:text-[#B8860B] hover:underline underline-offset-4">
              FAQ
            </a>
            <button type="button" onClick={onBackToApp} className="font-semibold text-[#B8860B] hover:underline underline-offset-4">
              {isFr ? 'Ouvrir l’application' : 'Open app'}
            </button>
          </nav>
        </div>
      </footer>
    </div>
  );
};
