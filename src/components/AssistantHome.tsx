import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioLines,
  ChevronDown,
  Copy,
  Flag,
  Menu,
  Mic,
  MicOff,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { t, type LangCode } from '../lib/i18n';
import { getAuthToken, getDeviceId } from '../lib/safeFetch';
import type { ChatMessage, HubModel, ProjectRecord, UserProfile } from '../types';
import { NionsoOkapiLogo } from './BrandLogos';
import { STUDIO_META, type StudioId } from './studios/StudioShell';

interface AssistantHomeProps {
  user: UserProfile | null;
  lang: LangCode;
  models: HubModel[];
  selectedModelId: string;
  onSelectModel: (id: string) => void;
  projects: ProjectRecord[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  activeConversationId: string | null;
  messages: ChatMessage[];
  onMessagesChange: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onConversationCreated: (convId: string) => void;
  onNewChat: () => void;
  onOpenMenu: () => void;
  onOpenAuth: () => void;
  onOpenPricing: () => void;
  onOpenSettings: () => void;
  onOpenStudio: (studio: StudioId) => void;
  onUserRefresh: (u: UserProfile) => void;
  onReportMessage: (messageId: string) => void;
}

const OKAPI_FOREST_BG = '/src/assets/images/okapi_forest_mobile_1796072164042.jpg';

export const AssistantHome: React.FC<AssistantHomeProps> = ({
  user,
  lang,
  models,
  selectedModelId,
  onSelectModel,
  projects,
  selectedProjectId,
  onSelectProject,
  activeConversationId,
  messages,
  onMessagesChange,
  onConversationCreated,
  onNewChat,
  onOpenMenu,
  onOpenAuth,
  onOpenPricing,
  onOpenSettings,
  onOpenStudio,
  onUserRefresh,
  onReportMessage,
}) => {
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamNotice, setStreamNotice] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [showStudioSheet, setShowStudioSheet] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [attachmentText, setAttachmentText] = useState<string | null>(null);
  const [simulateOutage, setSimulateOutage] = useState(false);
  const [deepReasoning, setDeepReasoning] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [voiceTranscript, setVoiceTranscript] = useState('');
  const [voiceReply, setVoiceReply] = useState('');
  const [assistantPersona, setAssistantPersona] = useState<'nionso' | 'generalist'>(() => {
    try {
      return localStorage.getItem('nionso_prompt_mode') === 'generalist' ? 'generalist' : 'nionso';
    } catch {
      return 'nionso';
    }
  });
  const [messagePersonas, setMessagePersonas] = useState<Record<string, 'nionso' | 'generalist'>>({});

  const selectPersona = (p: 'nionso' | 'generalist') => {
    setAssistantPersona(p);
    try {
      localStorage.setItem('nionso_prompt_mode', p);
    } catch {
      // ignore storage errors
    }
  };

  const activePersonaLabel = assistantPersona === 'generalist' ? 'NIONSO Généraliste' : 'NIONSO IA';
  const activePlaceholder = t(lang, 'askPlaceholder');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isChatActive = messages.length > 0 || isStreaming;

  useEffect(() => {
    if (isChatActive) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isChatActive]);

  const currentModelLabel =
    selectedModelId === 'auto'
      ? t(lang, 'auto')
      : models.find((m) => m.id === selectedModelId)?.displayName.split('·')[0].trim() || selectedModelId;

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_000_000) {
      setErrorBanner('Fichier limité à 1 Mo pour analyse directe.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setAttachmentName(file.name);
      setAttachmentText(content.slice(0, 12000));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const toggleDictation = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorBanner('La dictée vocale n’est pas prise en charge par ce navigateur.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const recognition = new (SpeechRec as any)();
      recognition.lang = lang === 'en' ? 'en-US' : lang === 'sw' ? 'sw-KE' : 'fr-FR';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      setIsListening(true);

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      recognition.onresult = (event: any) => {
        const spoken = event?.results?.[0]?.[0]?.transcript || '';
        if (spoken) {
          setInput((prev) => (prev ? `${prev} ${spoken}` : spoken));
          if (showVoiceModal) {
            setVoiceTranscript(spoken);
            void sendMessage(spoken, true);
          }
        }
      };
      recognition.onerror = () => {
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
      };
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const sendMessage = async (overrideText?: string, speakBack = false) => {
    const text = (overrideText ?? input).trim();
    if (!text || isStreaming) return;

    if (!user) {
      onOpenAuth();
      return;
    }

    setErrorBanner(null);
    setStreamNotice(null);
    if (!overrideText) setInput('');

    const tempUserMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
    };
    const tempAssistantId = `a_${Date.now()}`;
    const tempAssistantMsg: ChatMessage = {
      id: tempAssistantId,
      role: 'assistant',
      content: '',
      model_used: selectedModelId === 'auto' ? 'Auto' : selectedModelId,
      created_at: new Date().toISOString(),
    };

    const requestPersona = assistantPersona;
    setMessagePersonas((prev) => ({ ...prev, [tempAssistantId]: requestPersona }));
    onMessagesChange((prev) => [...prev, tempUserMsg, tempAssistantMsg]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const token = getAuthToken();
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Id': getDeviceId(),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          message: text,
          conversationId: activeConversationId,
          projectId: selectedProjectId,
          modelId: selectedModelId,
          attachmentText: attachmentText || undefined,
          simulateOutage,
          deepReasoning,
          assistantPersona: requestPersona,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        onMessagesChange((prev) => prev.filter((m) => m.id !== tempAssistantId));
        if (errData?.code === 'FREE_LIMIT_REACHED' || errData?.code === 'INSUFFICIENT_CREDITS') {
          setErrorBanner(errData.error || 'Crédits insuffisants');
          onOpenPricing();
        } else {
          setErrorBanner(errData?.error || 'Connexion instable, réessayez');
        }
        setIsStreaming(false);
        return;
      }

      setAttachmentName(null);
      setAttachmentText(null);

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Flux indisponible');
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          try {
            const payload = JSON.parse(line.slice(5).trim());
            if (payload.type === 'meta') {
              if (payload.conversationId && !activeConversationId) {
                onConversationCreated(payload.conversationId);
              }
              if (payload.notice) setStreamNotice(payload.notice);
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === tempAssistantId ? { ...m, model_used: payload.model, provider_used: payload.provider } : m
                )
              );
            } else if (payload.type === 'chunk') {
              accumulated += payload.text;
              onMessagesChange((prev) =>
                prev.map((m) => (m.id === tempAssistantId ? { ...m, content: accumulated } : m))
              );
            } else if (payload.type === 'done') {
              if (payload.messageId) {
                setMessagePersonas((prev) => ({
                  ...prev,
                  [payload.messageId]: prev[tempAssistantId] || assistantPersona,
                }));
              }
              onMessagesChange((prev) =>
                prev.map((m) =>
                  m.id === tempAssistantId
                    ? { ...m, id: payload.messageId || tempAssistantId, model_used: payload.model, provider_used: payload.provider, is_ai_labeled: 1 }
                    : m
                )
              );
              if (payload.user) onUserRefresh(payload.user);
              if (speakBack && 'speechSynthesis' in window) {
                setVoiceReply(accumulated);
                const utter = new SpeechSynthesisUtterance(accumulated.slice(0, 600));
                utter.lang = lang === 'en' ? 'en-US' : 'fr-FR';
                window.speechSynthesis.speak(utter);
              }
            } else if (payload.type === 'error') {
              setErrorBanner(payload.error || 'Fournisseur indisponible');
            }
          } catch {
            // ignore incomplete SSE JSON
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorBanner('Connexion instable, réessayez');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
  };

  const copyText = (id: string, content: string) => {
    navigator.clipboard?.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const greetingText = user ? `${t(lang, 'greeting')} ${user.firstName}` : t(lang, 'greeting');

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-gradient-to-b from-[#FFFDF7] via-[#FFF8E7] to-[#FDF2D6] text-[#1A1A1A] dark:from-[#12100C] dark:via-[#18140E] dark:to-[#1F1A12] dark:text-[#FFF8E7]">
      {/* Equatorial forest background with TWO okapis (15–25% transparency under soft veil, hidden in Low Data Mode) */}
      {!user?.lowDataMode && !isChatActive && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <img
            src={OKAPI_FOREST_BG}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover object-center opacity-[0.22] dark:opacity-[0.14]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#FFF8E7]/75 via-[#FFF8E7]/55 to-[#FFF8E7]/85 dark:from-[#14110C]/80 dark:via-[#14110C]/65 dark:to-[#14110C]/90" />
        </div>
      )}

      {/* ==================== HEADER (~7.5% height) ==================== */}
      <header className="relative z-20 flex shrink-0 items-start justify-between px-4 pt-safe pt-3 sm:px-6">
        {/* Left: Menu (☰) or Back to Home */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Ouvrir le menu"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#3B2A1A] transition-colors hover:bg-[#3B2A1A]/10 dark:text-[#FFF8E7] dark:hover:bg-white/10"
          >
            <Menu className="h-6 w-6" />
          </button>
          {isChatActive && (
            <button
              type="button"
              onClick={onNewChat}
              aria-label="Nouvelle discussion"
              className="flex h-11 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[#3B2A1A] transition-colors hover:bg-[#3B2A1A]/10 dark:text-[#FFF8E7] dark:hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">{t(lang, 'newChat')}</span>
            </button>
          )}
        </div>

        {/* Center: ONLY NIONSO Logo (44px) without text + small Auto ▾ selector underneath */}
        <div className="relative flex flex-col items-center">
          <button
            type="button"
            onClick={onNewChat}
            aria-label="Accueil NIONSO"
            className="rounded-xl transition-transform active:scale-95"
          >
            <NionsoOkapiLogo size={44} variant="roundedSquare" className="shadow-sm" />
          </button>
          <button
            type="button"
            onClick={() => setShowModelDropdown((v) => !v)}
            className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#C9A227]/35 bg-white/80 px-2.5 py-0.5 text-xs font-medium text-[#3B2A1A] backdrop-blur-sm transition-colors hover:border-[#B8860B] dark:border-[#C9A227]/30 dark:bg-[#231D14]/85 dark:text-[#FFF8E7]"
          >
            <span className="max-w-[160px] truncate">
              {assistantPersona === 'generalist' ? `Généraliste · ${currentModelLabel}` : currentModelLabel}
            </span>
            <ChevronDown className="h-3 w-3 opacity-70" />
          </button>

          {showModelDropdown && (
            <div className="absolute top-20 z-40 w-64 rounded-2xl border border-[#C9A227]/30 bg-white p-2 shadow-xl dark:border-[#C9A227]/25 dark:bg-[#1E1912]">
              <div className="px-2 py-1 text-[11px] font-semibold text-[#3B2A1A]/65 dark:text-[#FFF8E7]/65">
                Profil d’assistante IA
              </div>
              <div className="mb-1.5 grid grid-cols-2 gap-1 rounded-xl bg-[#FFF8E7] p-1 dark:bg-[#2A2319]">
                <button
                  type="button"
                  onClick={() => selectPersona('nionso')}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                    assistantPersona === 'nionso'
                      ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                      : 'text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75'
                  }`}
                >
                  NIONSO Studio
                </button>
                <button
                  type="button"
                  onClick={() => selectPersona('generalist')}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                    assistantPersona === 'generalist'
                      ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                      : 'text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75'
                  }`}
                >
                  Généraliste
                </button>
              </div>
              <div className="my-1 border-t border-[#C9A227]/15" />
              <button
                type="button"
                onClick={() => {
                  onSelectModel('auto');
                  setShowModelDropdown(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors ${
                  selectedModelId === 'auto'
                    ? 'bg-[#F2B705]/20 text-[#3B2A1A] dark:text-[#F2B705]'
                    : 'hover:bg-[#FFF8E7] dark:hover:bg-white/5'
                }`}
              >
                <span>Auto (Routage intelligent)</span>
                <span className="text-[11px] text-[#B8860B]">Recommandé</span>
              </button>
              <div className="my-1 border-t border-[#C9A227]/15" />
              {models.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!m.available}
                  onClick={() => {
                    onSelectModel(m.id);
                    setShowModelDropdown(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                    !m.available
                      ? 'cursor-not-allowed opacity-45'
                      : selectedModelId === m.id
                        ? 'bg-[#F2B705]/20 font-semibold text-[#3B2A1A] dark:text-[#F2B705]'
                        : 'hover:bg-[#FFF8E7] dark:hover:bg-white/5'
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-medium">{m.displayName}</div>
                    <div className="text-[11px] text-[#3B2A1A]/60 dark:text-[#FFF8E7]/50">
                      {m.providerLabel} · {m.creditsPerMessage} cr.
                    </div>
                  </div>
                  {!m.available && <span className="shrink-0 text-[10px] text-[#B8860B]">Clé requise</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Round User Avatar (~56px) */}
        <button
          type="button"
          onClick={onOpenAuth}
          aria-label="Profil utilisateur"
          className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border-2 border-[#C9A227]/60 bg-[#3B2A1A] text-sm font-semibold text-[#FFF8E7] shadow-sm transition-transform active:scale-95"
        >
          {user ? (
            <span>{user.firstName.slice(0, 2).toUpperCase()}</span>
          ) : (
            <User className="h-5 w-5 text-[#F2B705]" />
          )}
        </button>
      </header>

      {/* ==================== MAIN CANVAS (Écran n°2 Greeting OR Chat Stream) ==================== */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col overflow-hidden">
        {!isChatActive ? (
          /* ÉCRAN N°2 EXACT PROPORTIONS: Greeting centered around ~47% of viewport height */
          <div className="flex flex-1 flex-col items-center justify-center px-6 pb-16 text-center">
            <h1 className="font-display bg-gradient-to-r from-[#8B6508] via-[#B8860B] to-[#C9A227] bg-clip-text text-[28px] sm:text-[32px] font-semibold tracking-tight text-transparent">
              {greetingText}
            </h1>

            {/* Free trial counter or credit alert (clean unboxed text) */}
            {user && user.planId === 'free' && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                <span className="tabular-nums">{t(lang, 'trialLeft', { n: user.freeMessagesRemaining })}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onOpenPricing}
                  className="font-semibold text-[#B8860B] underline underline-offset-2 hover:text-[#3B2A1A] dark:hover:text-[#F2B705]"
                >
                  Voir les offres
                </button>
              </div>
            )}

            {user && user.planId !== 'free' && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                <span className="tabular-nums">{user.totalCredits.toLocaleString('fr-FR')} crédits disponibles</span>
                {user.creditAlert80Pct && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={onOpenPricing}
                      className="font-semibold text-amber-700 underline dark:text-amber-400"
                    >
                      Alerte : 80 % des crédits mensuels utilisés
                    </button>
                  </>
                )}
              </div>
            )}

            {!user && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-4 text-xs font-medium text-[#3B2A1A]/80 underline underline-offset-4 hover:text-[#B8860B] dark:text-[#FFF8E7]/80"
              >
                {t(lang, 'signIn')} — 7 messages d’essai gratuits
              </button>
            )}

            {(lang === 'ln' || lang === 'sw' || lang === 'lua' || lang === 'kg') && (
              <p className="mt-2 text-[11px] text-[#3B2A1A]/60 dark:text-[#FFF8E7]/60">{t(lang, 'betaNotice')}</p>
            )}
          </div>
        ) : (
          /* ACTIVE NIONSO CHAT THREAD */
          <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
            <div className="mx-auto max-w-3xl space-y-5">
              {streamNotice && (
                <div className="rounded-xl border border-[#C9A227]/40 bg-[#FFF8E7] px-3 py-2 text-xs font-medium text-[#3B2A1A] dark:bg-[#2A2216] dark:text-[#F2B705]">
                  {streamNotice}
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] sm:max-w-[80%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#C9A227] dark:text-[#1A1A1A]'
                        : 'border border-[#C9A227]/25 bg-white/90 text-[#1A1A1A] dark:border-[#C9A227]/20 dark:bg-[#211B13]/95 dark:text-[#FFF8E7]'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">
                      {msg.content || (isStreaming && msg.role === 'assistant' ? `${(messagePersonas[msg.id] || assistantPersona) === 'generalist' ? 'NIONSO Généraliste' : 'NIONSO IA'} réfléchit…` : '')}
                    </div>
                  </div>

                  {msg.role === 'assistant' && msg.content && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 px-1 text-[11px] text-[#3B2A1A]/60 dark:text-[#FFF8E7]/60">
                      <span>{(messagePersonas[msg.id] || assistantPersona) === 'generalist' ? 'NIONSO Généraliste' : 'NIONSO IA'} · Modèle : {msg.model_used || 'Auto'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Généré par IA</span>
                      <button
                        type="button"
                        onClick={() => copyText(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 hover:text-[#3B2A1A] dark:hover:text-[#FFF8E7]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{copiedId === msg.id ? 'Copié' : 'Copier'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onReportMessage(msg.id)}
                        className="inline-flex items-center gap-1 hover:text-red-700 dark:hover:text-red-400"
                      >
                        <Flag className="h-3 w-3" />
                        <span>Signaler</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          </div>
        )}
      </main>

      {/* Error banner above input bar */}
      {errorBanner && (
        <div className="relative z-20 mx-auto mb-2 flex w-[94%] max-w-3xl items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/70 dark:text-red-200">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} aria-label="Fermer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ==================== BOTTOM INPUT BAR (85% to 97% height, 3% horizontal margin) ==================== */}
      <div className="relative z-20 px-[3%] pb-safe">
        <div className="mx-auto w-full max-w-3xl rounded-[28px] border border-[#C9A227]/45 bg-white/85 px-4 pt-3 pb-2.5 shadow-sm backdrop-blur-md dark:border-[#C9A227]/30 dark:bg-[#1E1912]/90">
          {attachmentName && (
            <div className="mb-2 flex items-center justify-between rounded-lg bg-[#FFF8E7] px-2.5 py-1 text-xs text-[#3B2A1A] dark:bg-[#2C2419] dark:text-[#FFF8E7]">
              <span className="truncate">Pièce jointe : {attachmentName}</span>
              <button
                type="button"
                onClick={() => {
                  setAttachmentName(null);
                  setAttachmentText(null);
                }}
                aria-label="Retirer la pièce jointe"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendMessage();
              }
            }}
            placeholder={activePlaceholder}
            aria-label={activePlaceholder}
            className="w-full resize-none bg-transparent text-[15px] text-[#1A1A1A] placeholder-[#3B2A1A]/45 focus:outline-none dark:text-[#FFF8E7] dark:placeholder-[#FFF8E7]/45"
          />

          <div className="mt-2 flex items-center justify-between">
            {/* Left controls: + (photo/file) & Settings (two sliders) */}
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.csv,.json,.ts,.js,.py,.html"
                onChange={handleFilePick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label={t(lang, 'attachFile')}
                title={t(lang, 'attachFile')}
                className="flex h-11 w-11 items-center justify-center rounded-full text-[#3B2A1A] transition-colors hover:bg-[#3B2A1A]/10 dark:text-[#FFF8E7] dark:hover:bg-white/10"
              >
                <Plus className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => setShowStudioSheet(true)}
                aria-label="Choix du studio et du modèle"
                title="Réglages studio & modèle"
                className="flex h-11 w-11 items-center justify-center rounded-full text-[#3B2A1A] transition-colors hover:bg-[#3B2A1A]/10 dark:text-[#FFF8E7] dark:hover:bg-white/10"
              >
                <SlidersHorizontal className="h-5 w-5" />
              </button>
            </div>

            {/* Right controls: Mic (dictation) + Send OR Round Voice Mode button (sound waves + spark) */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleDictation}
                aria-label={t(lang, 'dictate')}
                title={t(lang, 'dictate')}
                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                  isListening
                    ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                    : 'text-[#3B2A1A] hover:bg-[#3B2A1A]/10 dark:text-[#FFF8E7] dark:hover:bg-white/10'
                }`}
              >
                {isListening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
              </button>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  aria-label="Arrêter la réponse"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#3B2A1A] text-[#FFF8E7] transition-transform active:scale-95 dark:bg-[#F2B705] dark:text-[#1A1A1A]"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : input.trim().length > 0 ? (
                <button
                  type="button"
                  onClick={() => void sendMessage()}
                  aria-label="Envoyer"
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F2B705] text-[#3B2A1A] shadow-sm transition-transform hover:bg-[#e0a800] active:scale-95"
                >
                  <Send className="h-5 w-5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowVoiceModal(true)}
                  aria-label={t(lang, 'voiceMode')}
                  title={t(lang, 'voiceMode')}
                  className="relative flex h-11 w-11 items-center justify-center rounded-full bg-[#F2B705] text-[#3B2A1A] shadow-sm transition-transform hover:bg-[#e0a800] active:scale-95"
                >
                  <AudioLines className="h-5 w-5" />
                  <Sparkles className="absolute top-1.5 right-1.5 h-2.5 w-2.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Fine bottom gesture bar */}
        <div className="flex justify-center pt-2 pb-1.5" aria-hidden="true">
          <div className="h-1 w-28 rounded-full bg-[#3B2A1A]/20 dark:bg-[#FFF8E7]/25" />
        </div>
      </div>

      {/* ==================== STUDIO & MODEL SETTINGS BOTTOM SHEET ==================== */}
      {showStudioSheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 backdrop-blur-xs sm:items-center">
          <div className="w-full max-w-lg rounded-t-3xl border border-[#C9A227]/30 bg-white p-5 shadow-2xl sm:rounded-3xl dark:bg-[#1E1912]">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#3B2A1A]/20 sm:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#3B2A1A] dark:text-[#FFF8E7]">
                Studio & Routage Model Hub
              </h2>
              <button type="button" onClick={() => setShowStudioSheet(false)} className="p-2">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <div className="text-xs font-medium text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                  Profil d’assistante IA
                </div>
                <div className="mt-1 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => selectPersona('nionso')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      assistantPersona === 'nionso'
                        ? 'border-[#B8860B] bg-[#F2B705]/20 text-[#3B2A1A] dark:text-[#F2B705]'
                        : 'border-[#C9A227]/30'
                    }`}
                  >
                    <div>NIONSO Studio</div>
                    <div className="mt-0.5 text-[10px] font-normal opacity-75">Prompt système NIONSO</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPersona('generalist')}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      assistantPersona === 'generalist'
                        ? 'border-[#B8860B] bg-[#F2B705]/20 text-[#3B2A1A] dark:text-[#F2B705]'
                        : 'border-[#C9A227]/30'
                    }`}
                  >
                    <div>NIONSO Généraliste</div>
                    <div className="mt-0.5 text-[10px] font-normal opacity-75">Rédaction, Données & Conseil</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                  Projet actif (mémoire contextuelle)
                </label>
                <select
                  value={selectedProjectId || ''}
                  onChange={(e) => onSelectProject(e.target.value || null)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-[#FFF8E7]/60 px-3 py-2.5 text-sm dark:bg-[#2A2319]"
                >
                  <option value="">Aucun projet sélectionné</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.scope === 'professional' ? 'Pro' : 'Personnel'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">
                  Modèle IA
                </label>
                <select
                  value={selectedModelId}
                  onChange={(e) => onSelectModel(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#C9A227]/35 bg-[#FFF8E7]/60 px-3 py-2.5 text-sm dark:bg-[#2A2319]"
                >
                  <option value="auto">Auto — Routage intelligent</option>
                  {models.map((m) => (
                    <option key={m.id} value={m.id} disabled={!m.available}>
                      {m.displayName} ({m.providerLabel}) {m.available ? '' : '— clé non configurée'}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/35 bg-[#F2B705]/10 px-3 py-2.5 text-xs">
                <span>Raisonnement Profond XHIGH (qualité maximale sur analyse, code & stratégie)</span>
                <input
                  type="checkbox"
                  checked={deepReasoning}
                  onChange={(e) => setDeepReasoning(e.target.checked)}
                  className="h-4 w-4 accent-[#14532D]"
                />
              </label>

              <label className="flex items-center justify-between rounded-xl border border-[#C9A227]/25 px-3 py-2.5 text-xs">
                <span>Tester le repli automatique (simuler une panne du 1er fournisseur)</span>
                <input
                  type="checkbox"
                  checked={simulateOutage}
                  onChange={(e) => setSimulateOutage(e.target.checked)}
                  className="h-4 w-4 accent-[#B8860B]"
                />
              </label>

              <div>
                <div className="text-xs font-medium text-[#3B2A1A]/75 dark:text-[#FFF8E7]/75">Ouvrir un studio spécialisé</div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {STUDIO_META.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setShowStudioSheet(false);
                        onOpenStudio(s.id);
                      }}
                      className="rounded-lg border border-[#C9A227]/35 bg-[#FFF8E7] px-2.5 py-1 text-xs font-semibold text-[#3B2A1A] hover:bg-[#F2B705]/25 dark:bg-[#2A2319] dark:text-[#FFF8E7]"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowStudioSheet(false);
                    onOpenSettings();
                  }}
                  className="text-xs font-semibold text-[#B8860B] underline"
                >
                  Gérer mes clés API (BYOK) & Langues
                </button>
                <button
                  type="button"
                  onClick={() => setShowStudioSheet(false)}
                  className="rounded-xl bg-[#3B2A1A] px-4 py-2 text-xs font-semibold text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]"
                >
                  Valider
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== VOICE CONVERSATION MODAL ==================== */}
      {showVoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-[#C9A227]/40 bg-[#FFF8E7] p-6 text-center shadow-2xl dark:bg-[#1E1912]">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#F2B705] text-[#3B2A1A]">
              <Volume2 className="h-8 w-8" />
            </div>
            <h2 className="mt-4 font-display text-lg font-semibold text-[#3B2A1A] dark:text-[#FFF8E7]">
              Conversation vocale — {activePersonaLabel}
            </h2>
            <p className="mt-1 text-xs text-[#3B2A1A]/70 dark:text-[#FFF8E7]/70">
              Appuyez sur le micro pour parler. {activePersonaLabel} vous répond à voix haute et enregistre la transcription dans le fil.
            </p>

            {voiceTranscript && (
              <div className="mt-4 rounded-xl bg-white/80 p-3 text-left text-xs dark:bg-[#2A2319]">
                <span className="font-semibold">Vous :</span> {voiceTranscript}
              </div>
            )}
            {voiceReply && (
              <div className="mt-2 max-h-36 overflow-y-auto rounded-xl bg-white/80 p-3 text-left text-xs dark:bg-[#2A2319]">
                <span className="font-semibold text-[#B8860B]">{activePersonaLabel} :</span> {voiceReply}
              </div>
            )}

            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={toggleDictation}
                className={`flex h-14 items-center gap-2 rounded-full px-6 text-sm font-semibold shadow-sm ${
                  isListening ? 'bg-red-600 text-white' : 'bg-[#3B2A1A] text-[#FFF8E7] dark:bg-[#F2B705] dark:text-[#1A1A1A]'
                }`}
              >
                <Mic className="h-5 w-5" />
                <span>{isListening ? 'Écoute en cours…' : 'Parler maintenant'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  window.speechSynthesis?.cancel();
                  setShowVoiceModal(false);
                }}
                className="flex h-14 w-14 items-center justify-center rounded-full border border-[#C9A227]/40 bg-white text-[#3B2A1A] dark:bg-[#2A2319] dark:text-[#FFF8E7]"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
