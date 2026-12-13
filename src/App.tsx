import React, { useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AssistantHome } from './components/AssistantHome';
import { AuthModal } from './components/AuthModal';
import { HelpCenter } from './components/HelpCenter';
import { LandingPage } from './components/LandingPage';
import { PricingAndCheckout } from './components/PricingAndCheckout';
import { ProjectsAndVault } from './components/ProjectsAndVault';
import { AboutView, SettingsView, StudiosDirectoryView } from './components/SettingsAndStudios';
import { SideDrawer, type ActiveView } from './components/SideDrawer';
import { SplashScreen } from './components/SplashScreen';
import { AgentsStudio } from './components/studios/AgentsStudio';
import { AppBuilderStudio } from './components/studios/AppBuilderStudio';
import { AutomationStudio } from './components/studios/AutomationStudio';
import { CodeStudio } from './components/studios/CodeStudio';
import { ConsoleStudio } from './components/studios/ConsoleStudio';
import { DataStudio } from './components/studios/DataStudio';
import { DesignStudio } from './components/studios/DesignStudio';
import { ImageStudio } from './components/studios/ImageStudio';
import { MusicStudio } from './components/studios/MusicStudio';
import { ResearchStudio } from './components/studios/ResearchStudio';
import { StudioShell, type StudioId } from './components/studios/StudioShell';
import { TeamStudio } from './components/studios/TeamStudio';
import { TemplatesStudio } from './components/studios/TemplatesStudio';
import { TextStudio } from './components/studios/TextStudio';
import { ThreeDStudio } from './components/studios/ThreeDStudio';
import { VideoStudio } from './components/studios/VideoStudio';
import { VoiceStudio } from './components/studios/VoiceStudio';
import { WidgetStudio } from './components/studios/WidgetStudio';
import { useOnlineStatus } from './hooks/usePWAInstall';
import type { LangCode } from './lib/i18n';
import { loadOfflineConversations, safeFetch, saveOfflineConversations, setAuthToken } from './lib/safeFetch';
import type { ChatMessage, ConversationSummary, HubModel, PlanItem, ProjectRecord, UserProfile } from './types';

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [appReady, setAppReady] = useState(false);

  const [view, setView] = useState<ActiveView>('assistant');
  const [activeStudio, setActiveStudio] = useState<StudioId>('text');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [lang, setLang] = useState<LangCode>('fr');
  const [darkMode, setDarkMode] = useState(false);

  const [models, setModels] = useState<HubModel[]>([]);
  const [selectedModelId, setSelectedModelId] = useState<string>('auto');
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reportMsgId, setReportMsgId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('Contenu inapproprié');
  const [toast, setToast] = useState<string | null>(null);

  const isOnline = useOnlineStatus();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const loadBootstrap = async () => {
    const [mRes, pRes] = await Promise.all([
      safeFetch<{ models: HubModel[] }>('/api/models'),
      safeFetch<{ plans: PlanItem[] }>('/api/plans'),
    ]);
    if (mRes.ok && mRes.data) setModels(mRes.data.models);
    if (pRes.ok && pRes.data) setPlans(pRes.data.plans);
    setAppReady(true);
  };

  useEffect(() => {
    void loadBootstrap();
  }, []);

  const loadUserWorkspace = async (u: UserProfile) => {
    setLang(u.preferredLang || 'fr');
    const [mRes, cRes, prRes] = await Promise.all([
      safeFetch<{ models: HubModel[] }>('/api/models'),
      safeFetch<{ conversations: ConversationSummary[] }>('/api/conversations'),
      safeFetch<{ projects: ProjectRecord[] }>('/api/projects'),
    ]);
    if (mRes.ok && mRes.data) setModels(mRes.data.models);
    if (cRes.ok && cRes.data) setConversations(cRes.data.conversations);
    if (prRes.ok && prRes.data) setProjects(prRes.data.projects);
  };

  const handleAuthSuccess = (u: UserProfile) => {
    setUser(u);
    void loadUserWorkspace(u);
  };

  const handleLogout = async () => {
    await safeFetch('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
    saveOfflineConversations([]);
    setUser(null);
    setConversations([]);
    setProjects([]);
    setActiveConversationId(null);
    setMessages([]);
  };

  const handleSelectConversation = async (id: string) => {
    setView('assistant');
    if (!isOnline) {
      const cached = loadOfflineConversations().find((c) => c.id === id);
      if (cached) {
        setActiveConversationId(cached.id);
        setMessages(cached.messages as ChatMessage[]);
      }
      return;
    }
    const res = await safeFetch<{ conversation: ConversationSummary; messages: ChatMessage[] }>(`/api/conversations/${id}`);
    if (res.ok && res.data) {
      setActiveConversationId(id);
      setMessages(res.data.messages);
      const existingOffline = loadOfflineConversations().filter((c) => c.id !== id);
      saveOfflineConversations([
        { id, title: res.data.conversation.title, updated_at: res.data.conversation.updated_at, messages: res.data.messages },
        ...existingOffline,
      ]);
    }
  };

  const handleDeleteConversation = async (id: string) => {
    await safeFetch(`/api/conversations/${id}`, { method: 'DELETE' });
    setConversations((prev) => prev.filter((c) => c.id !== id));
    if (activeConversationId === id) {
      setActiveConversationId(null);
      setMessages([]);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportMsgId) return;
    const res = await safeFetch('/api/report', {
      method: 'POST',
      body: JSON.stringify({ messageId: reportMsgId, reason: reportReason }),
    });
    setReportMsgId(null);
    if (res.ok) {
      setToast('Signalement envoyé. Merci.');
      setTimeout(() => setToast(null), 2500);
    }
  };

  return (
    <>
      {showSplash && <SplashScreen isReady={appReady} onComplete={() => setShowSplash(false)} />}

      {!isOnline && (
        <div className="fixed top-2 left-1/2 z-40 -translate-x-1/2 rounded-full bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white shadow-md">
          Mode hors ligne — Historique en cache consultable
        </div>
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#3B2A1A] px-4 py-2 text-xs font-medium text-[#FFF8E7] shadow-lg">
          {toast}
        </div>
      )}

      {view === 'assistant' && (
        <AssistantHome
          user={user}
          lang={lang}
          models={models}
          selectedModelId={selectedModelId}
          onSelectModel={setSelectedModelId}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          activeConversationId={activeConversationId}
          messages={messages}
          onMessagesChange={setMessages}
          onConversationCreated={(id) => {
            setActiveConversationId(id);
            if (user) void loadUserWorkspace(user);
          }}
          onNewChat={() => {
            setActiveConversationId(null);
            setMessages([]);
          }}
          onOpenMenu={() => setDrawerOpen(true)}
          onOpenAuth={() => setAuthOpen(true)}
          onOpenPricing={() => setView('pricing')}
          onOpenSettings={() => setView('settings')}
          onOpenStudio={(studioId) => {
            setActiveStudio(studioId);
            setView('studio');
          }}
          onUserRefresh={(u) => setUser(u)}
          onReportMessage={(id) => setReportMsgId(id)}
        />
      )}

      {view === 'pricing' && (
        <PricingAndCheckout
          user={user}
          onBack={() => setView('assistant')}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}

      {view === 'projects' && (
        <ProjectsAndVault
          user={user}
          projects={projects}
          onProjectsRefresh={() => user && void loadUserWorkspace(user)}
          onSelectProjectForChat={(pid) => {
            setSelectedProjectId(pid);
            setActiveConversationId(null);
            setMessages([]);
            setView('assistant');
          }}
          onBack={() => setView('assistant')}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}

      {view === 'settings' && (
        <SettingsView
          user={user}
          lang={lang}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((d) => !d)}
          onChangeLang={setLang}
          onUserUpdated={(u) => setUser(u)}
          onBack={() => setView('assistant')}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}

      {view === 'studios' && (
        <StudiosDirectoryView
          models={models}
          onBack={() => setView('assistant')}
          onOpenChat={() => setView('assistant')}
          onOpenProjects={() => setView('projects')}
          onOpenStudio={(studioId) => {
            setActiveStudio(studioId);
            setView('studio');
          }}
        />
      )}

      {view === 'studio' && (
        <StudioShell
          activeStudio={activeStudio}
          onSelectStudio={setActiveStudio}
          onBack={() => setView('assistant')}
          user={user}
          projects={projects}
          selectedProjectId={selectedProjectId}
          onSelectProject={setSelectedProjectId}
          onOpenAuth={() => setAuthOpen(true)}
          onOpenPricing={() => setView('pricing')}
        >
          {activeStudio === 'text' && (
            <TextStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'research' && (
            <ResearchStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'data' && (
            <DataStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'image' && (
            <ImageStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'design' && (
            <DesignStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'voice' && (
            <VoiceStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'video' && (
            <VideoStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'music' && (
            <MusicStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === '3d' && (
            <ThreeDStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'code' && (
            <CodeStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'app_builder' && (
            <AppBuilderStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'agents' && (
            <AgentsStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'automation' && (
            <AutomationStudio
              user={user}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'widget' && (
            <WidgetStudio
              user={user}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'team' && (
            <TeamStudio
              user={user}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'templates' && (
            <TemplatesStudio
              user={user}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
          {activeStudio === 'console' && (
            <ConsoleStudio
              user={user}
              projectId={selectedProjectId}
              onUserRefresh={setUser}
              onOpenAuth={() => setAuthOpen(true)}
              onOpenPricing={() => setView('pricing')}
            />
          )}
        </StudioShell>
      )}

      {view === 'admin' && (
        <AdminDashboard
          user={user}
          onBack={() => setView('assistant')}
          onOpenAuth={() => setAuthOpen(true)}
          onOpenSettings={() => setView('settings')}
        />
      )}

      {view === 'landing' && (
        <LandingPage
          plans={plans}
          onTryFree={() => {
            setView('assistant');
            if (!user) setAuthOpen(true);
          }}
          onSeeOffers={() => setView('pricing')}
          onBackToApp={() => setView('assistant')}
        />
      )}

      {view === 'help' && (
        <HelpCenter
          user={user}
          onBack={() => setView('assistant')}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}

      {view === 'about' && <AboutView onBack={() => setView('assistant')} />}

      <SideDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        lang={lang}
        user={user}
        conversations={conversations}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        onNavigate={setView}
        onOpenAuth={() => setAuthOpen(true)}
        onLogout={handleLogout}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={handleAuthSuccess}
      />

      {reportMsgId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <form onSubmit={handleSubmitReport} className="w-full max-w-sm rounded-2xl bg-white p-5 text-xs dark:bg-[#1E1912]">
            <h3 className="font-display text-sm font-bold">Signaler une réponse</h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="mt-3 w-full rounded-xl border border-[#C9A227]/35 px-3 py-2 dark:bg-[#262016]"
            >
              <option value="Contenu inapproprié">Contenu inapproprié</option>
              <option value="Information inexacte">Information inexacte</option>
              <option value="Droits d'auteur">Droits d’auteur</option>
              <option value="Sécurité / Abus">Sécurité / Abus</option>
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setReportMsgId(null)} className="px-3 py-1.5 underline">
                Annuler
              </button>
              <button type="submit" className="rounded-xl bg-[#3B2A1A] px-4 py-1.5 font-semibold text-[#FFF8E7]">
                Envoyer
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
