import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eye,
  Globe,
  GraduationCap,
  Menu,
  MessageSquare,
  Monitor,
  MoreVertical,
  Plus,
  Search,
  Settings,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ComputerUseStudio } from './components/ComputerUseStudio';
import { EducationTutorPanel } from './components/EducationTutorPanel';
import { MarketIntelligencePanel } from './components/MarketIntelligencePanel';
import { ProtectedSettingsView } from './components/ProtectedSettingsView';
import { ResearchPanel } from './components/ResearchPanel';
import { VisionStudio } from './components/VisionStudio';
import {
  AttachmentInput,
  ChatMessage,
  ChatSession,
  MemoryCategory,
  MemoryLayer,
  OmegaxPersistentState,
  PermissionSettings,
  RouterConfig,
} from './engine/types';
import { filterChatSessions } from './utils/sessionSearch';

type ActiveView = 'chat' | 'research' | 'vision' | 'computer' | 'education' | 'market' | 'settings';

interface ServerStateResponse extends OmegaxPersistentState {
  hasApiKey: boolean;
}

const QUICK_ACCESS_ITEMS: Array<{
  id: Exclude<ActiveView, 'chat' | 'settings'>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'research', label: 'Web Research', icon: Globe },
  { id: 'vision', label: 'Vision Studio', icon: Eye },
  { id: 'computer', label: 'Computer Use', icon: Monitor },
  { id: 'education', label: 'Education Tutor', icon: GraduationCap },
  { id: 'market', label: 'Market & Paper Trade', icon: TrendingUp },
];

function OmegaxEmblem() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-[#3B82F6]"
    >
      <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.75" />
      <path
        d="M7.5 16.5L16.5 7.5M7.5 7.5L16.5 16.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="2.25" fill="currentColor" />
    </svg>
  );
}

export default function App() {
  const [state, setState] = useState<ServerStateResponse | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('chat');
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [sessionSearchQuery, setSessionSearchQuery] = useState<string>('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const activeRequestRef = useRef<{ requestId: string; sessionId: string; controller: AbortController } | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

  const fetchState = useCallback(async () => {
    const res = await fetch('/api/state');
    if (!res.ok) throw new Error('Failed to connect to OMEGAX server');
    const data = (await res.json()) as ServerStateResponse;
    setState(data);
    setActiveSessionId((prev) => {
      if (prev && data.sessions.some((s) => s.id === prev)) return prev;
      return data.sessions[0]?.id ?? '';
    });
  }, []);

  useEffect(() => {
    void fetchState().catch((err) => {
      setChatError(err instanceof Error ? err.message : 'Unable to connect to server');
    });
  }, [fetchState]);

  const handleCreateSession = async () => {
    const res = await fetch('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'New Intelligence Session' }),
    });
    if (res.ok) {
      const session = (await res.json()) as ChatSession;
      await fetchState();
      setActiveSessionId(session.id);
      setActiveView('chat');
      setChatError(null);
      setMobileMenuOpen(false);
      setMoreMenuOpen(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    await fetch(`/api/sessions/${id}`, { method: 'DELETE' });
    await fetchState();
    setMoreMenuOpen(false);
  };

  const handleCancelGeneration = async () => {
    const current = activeRequestRef.current;
    if (!current) return;
    current.controller.abort();
    activeRequestRef.current = null;
    setChatLoading(false);
    try {
      await fetch('/api/chat/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: current.sessionId,
          requestId: current.requestId,
        }),
      });
    } catch {
      // Ignore network errors while cancelling
    }
  };

  const handleSendMessage = async (params: {
    message: string;
    attachments: AttachmentInput[];
  }) => {
    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    const targetSessionId = activeSessionId;
    activeRequestRef.current = { requestId, sessionId: targetSessionId, controller };

    setChatLoading(true);
    setChatError(null);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          sessionId: targetSessionId,
          requestId,
          message: params.message,
          attachments: params.attachments,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 499 || data?.cancelled) return;
        throw new Error(data.error || 'Request could not be completed.');
      }
      await fetchState();
      if (data.session?.id) setActiveSessionId(data.session.id);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setChatError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      if (activeRequestRef.current?.requestId === requestId) {
        activeRequestRef.current = null;
      }
      setChatLoading(false);
    }
  };

  const handleCreateMemory = async (payload: {
    category: MemoryCategory;
    layer?: MemoryLayer;
    projectId?: string;
    title: string;
    content: string;
    tags?: string[];
    importance?: 1 | 2 | 3 | 4 | 5;
  }) => {
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) await fetchState();
  };

  const handleUpdateMemory = async (
    id: string,
    patch: { title?: string; content?: string; reason?: string; approved?: boolean }
  ) => {
    const res = await fetch(`/api/memories/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) await fetchState();
  };

  const handleDeleteMemory = async (id: string) => {
    const res = await fetch(`/api/memories/${id}`, { method: 'DELETE' });
    if (res.ok) await fetchState();
  };

  const handleSubmitFeedback = async (payload: {
    message: ChatMessage;
    rating: 'helpful' | 'incorrect' | 'needs_depth';
    correctionNote?: string;
  }) => {
    await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messageId: payload.message.id,
        sessionId: activeSessionId,
        category: payload.message.routing?.category ?? 'general_conversation',
        modelUsed: payload.message.modelUsed ?? 'gemini-4-hydrogen',
        rating: payload.rating,
        correctionNote: payload.correctionNote,
      }),
    });
    await fetchState();
  };

  const handleUpdateRouterConfig = async (patch: Partial<RouterConfig>) => {
    await fetch('/api/router-config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await fetchState();
  };

  const handleResetHealth = async () => {
    await fetch('/api/router-health/reset', { method: 'POST' });
    await fetchState();
  };

  const handleUpdatePermissions = async (patch: Partial<PermissionSettings>) => {
    await fetch('/api/permissions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    await fetchState();
  };

  const filteredSessionMatches = useMemo(() => {
    if (!state) return [];
    return filterChatSessions(state.sessions, sessionSearchQuery);
  }, [state, sessionSearchQuery]);

  if (!state) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#09090B] text-sm text-[#A1A1AA]">
        {chatError ? chatError : 'Initializing OMEGAX...'}
      </div>
    );
  }

  const activeSession =
    state.sessions.find((s) => s.id === activeSessionId) ?? state.sessions[0];

  const handleExportActiveSession = () => {
    if (!activeSession) return;
    const lines = [
      `# ${activeSession.title}`,
      `Exported: ${new Date().toISOString()}`,
      '',
      ...activeSession.messages.flatMap((m) => [
        `## ${m.role === 'user' ? 'User' : 'OMEGAX'} (${new Date(m.createdAt).toLocaleString()})`,
        m.content,
        '',
      ]),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `omegax-${activeSession.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
    setMoreMenuOpen(false);
  };

  const headerTitle = (() => {
    switch (activeView) {
      case 'research':
        return 'Web Research';
      case 'vision':
        return 'Vision Studio';
      case 'computer':
        return 'Computer Use';
      case 'education':
        return 'Education Tutor';
      case 'market':
        return 'Market & Paper Trade';
      case 'settings':
        return 'Settings';
      default:
        return activeSession?.title || 'OMEGAX';
    }
  })();

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0D0F14] text-[#F4F4F5]">
      {/* Brand Lockup */}
      <div className="flex shrink-0 items-center justify-between border-b border-[#27272A] px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <OmegaxEmblem />
          <div className="leading-tight">
            <div className="font-display text-sm font-bold tracking-tight text-[#F4F4F5] whitespace-nowrap">
              OMEGAX
            </div>
            <div className="text-[11px] text-[#71717A] whitespace-nowrap">
              Beyond Intelligence
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1 text-[#A1A1AA] hover:bg-[#18181B] hover:text-white md:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Action: New Session */}
      <div className="shrink-0 p-3 pb-2">
        <button
          type="button"
          onClick={handleCreateSession}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#27272A] bg-[#111318] px-3.5 py-2.5 text-xs font-medium text-[#F4F4F5] hover:border-[#3B82F6]/70 hover:bg-[#161922] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5 text-[#3B82F6]" />
          <span>New Session</span>
        </button>
      </div>

      {/* Restored 5 Quick Access Tools */}
      <nav aria-label="Quick Access" className="shrink-0 border-b border-[#27272A] px-3 pb-3">
        <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          Quick Access
        </div>
        <div className="space-y-1">
          {QUICK_ACCESS_ITEMS.map((item) => {
            const Icon = item.icon;
            const selected = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selected
                    ? 'border border-[#3B82F6]/50 bg-[#161922] text-[#F4F4F5]'
                    : 'border border-transparent text-[#A1A1AA] hover:bg-[#141418] hover:text-[#F4F4F5]'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${selected ? 'text-[#3B82F6]' : 'text-[#71717A]'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Search & Filtered Chat History */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-2.5">
          <label htmlFor="sidebar-chat-search" className="sr-only">
            Search chat history
          </label>
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#71717A]" />
            <input
              id="sidebar-chat-search"
              type="search"
              value={sessionSearchQuery}
              onChange={(e) => setSessionSearchQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search chat history"
              className="w-full rounded-lg border border-[#27272A] bg-[#111318] py-1.5 pl-8 pr-7 text-xs text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#3B82F6] focus:outline-none"
            />
            {sessionSearchQuery && (
              <button
                type="button"
                onClick={() => setSessionSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 rounded p-0.5 text-[#71717A] hover:text-[#F4F4F5]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          <span>Chat History</span>
          {sessionSearchQuery.trim() && (
            <span className="font-mono text-[10px] tabular-nums text-[#A1A1AA]">
              {filteredSessionMatches.length}/{state.sessions.length}
            </span>
          )}
        </div>

        {filteredSessionMatches.length === 0 ? (
          <div className="rounded-lg border border-[#27272A] bg-[#111318] px-3 py-3 text-xs text-[#A1A1AA]">
            No matching conversations for &ldquo;{sessionSearchQuery.trim()}&rdquo;.
          </div>
        ) : (
          <div className="space-y-1">
            {filteredSessionMatches.map(({ session: s, matchedSnippet }) => {
              const selected = s.id === activeSession?.id && activeView === 'chat';
              return (
                <div
                  key={s.id}
                  className={`group flex items-start justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                    selected
                      ? 'bg-[#18181B] font-medium text-[#F4F4F5] border border-[#27272A]'
                      : 'text-[#A1A1AA] hover:bg-[#141418] hover:text-[#E4E4E7] border border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSessionId(s.id);
                      setActiveView('chat');
                      setMobileMenuOpen(false);
                    }}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  >
                    <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{s.title}</div>
                      {matchedSnippet && (
                        <div className="mt-0.5 truncate text-[11px] font-normal text-[#71717A]">
                          {matchedSnippet}
                        </div>
                      )}
                    </div>
                  </button>
                  {state.sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSession(s.id)}
                      aria-label={`Delete session ${s.title}`}
                      className="ml-2 shrink-0 rounded p-1 text-[#71717A] opacity-0 hover:text-red-400 group-hover:opacity-100 focus:opacity-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Settings Entry */}
      <div className="shrink-0 border-t border-[#27272A] p-3">
        <button
          type="button"
          onClick={() => {
            setActiveView('settings');
            setMobileMenuOpen(false);
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            activeView === 'settings'
              ? 'bg-[#18181B] text-[#F4F4F5] border border-[#27272A]'
              : 'text-[#A1A1AA] hover:bg-[#141418] hover:text-[#F4F4F5]'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#09090B] text-[#F4F4F5]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-[#27272A] md:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-64 border-r border-[#27272A]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#09090B]">
        {/* Minimal Obsidian Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#27272A] bg-[#09090B] px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#18181B] hover:text-white md:hidden"
              aria-label="Open chat history"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate font-display text-sm font-semibold text-[#F4F4F5]">
              {headerTitle}
            </span>
          </div>

          <div className="hidden text-xs font-medium text-[#A1A1AA] sm:block whitespace-nowrap">
            OMEGAX Intelligence Active
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {activeView !== 'chat' && (
              <button
                type="button"
                onClick={() => setActiveView('chat')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#111318] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:border-[#3F3F46] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Chat</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveView(activeView === 'settings' ? 'chat' : 'settings')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#111318] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:border-[#3F3F46] hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Settings</span>
            </button>
            <button
              type="button"
              onClick={handleCreateSession}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Session</span>
            </button>

            {/* Three-Dot Action Menu */}
            <div ref={moreMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                aria-label="More options"
                aria-expanded={moreMenuOpen}
                className="inline-flex items-center justify-center rounded-lg border border-[#27272A] bg-[#111318] p-1.5 text-[#D4D4D8] hover:border-[#3F3F46] hover:text-white transition-colors"
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {moreMenuOpen && (
                <div
                  role="menu"
                  aria-label="Session and workspace actions"
                  className="absolute right-0 z-40 mt-2 w-52 rounded-xl border border-[#27272A] bg-[#111318] p-1.5 shadow-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActiveView('chat');
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#E4E4E7] hover:bg-[#18181B]"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[#3B82F6]" />
                    <span>Unified Chat</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleExportActiveSession}
                    disabled={!activeSession}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#E4E4E7] hover:bg-[#18181B] disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5 text-[#A1A1AA]" />
                    <span>Export Conversation (.md)</span>
                  </button>

                  {activeSession && state.sessions.length > 1 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleDeleteSession(activeSession.id)}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-red-400 hover:bg-[#18181B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete Current Session</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-[#27272A]" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActiveView('settings');
                      setMoreMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs text-[#E4E4E7] hover:bg-[#18181B]"
                  >
                    <Settings className="h-3.5 w-3.5 text-[#A1A1AA]" />
                    <span>Settings &amp; Diagnostics</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active Viewport */}
        <main className="min-h-0 flex-1 bg-[#09090B]">
          {activeView === 'chat' && activeSession && (
            <ChatWorkspace
              session={activeSession}
              isLoading={chatLoading}
              error={chatError}
              permissions={state.permissions}
              onSendMessage={handleSendMessage}
              onCancelGeneration={handleCancelGeneration}
              onSaveToMemory={handleCreateMemory}
              onSubmitFeedback={handleSubmitFeedback}
            />
          )}

          {activeView === 'research' && (
            <ResearchPanel
              permissions={state.permissions}
              researchHistory={state.researchHistory ?? []}
              onRefreshState={fetchState}
            />
          )}

          {activeView === 'vision' && (
            <VisionStudio
              permissions={state.permissions}
              visionHistory={state.visionHistory ?? []}
              onRefreshState={fetchState}
            />
          )}

          {activeView === 'computer' && (
            <ComputerUseStudio
              permissions={state.permissions}
              computerUseTasks={state.computerUseTasks ?? []}
              emergencyStopped={Boolean(state.computerEmergencyStopped)}
              onRefreshState={fetchState}
            />
          )}

          {activeView === 'education' && (
            <EducationTutorPanel
              topicMastery={state.topicMastery ?? []}
              studyPlan={state.studyPlan ?? []}
              onRefreshState={fetchState}
            />
          )}

          {activeView === 'market' && (
            <MarketIntelligencePanel
              permissions={state.permissions}
              paperPortfolio={state.paperPortfolio}
              onRefreshState={fetchState}
            />
          )}

          {activeView === 'settings' && (
            <ProtectedSettingsView
              state={state}
              onBackToChat={() => setActiveView('chat')}
              onCreateSession={handleCreateSession}
              onCreateMemory={handleCreateMemory}
              onUpdateMemory={handleUpdateMemory}
              onDeleteMemory={handleDeleteMemory}
              onUpdateRouterConfig={handleUpdateRouterConfig}
              onResetHealth={handleResetHealth}
              onUpdatePermissions={handleUpdatePermissions}
              onRefreshState={fetchState}
            />
          )}
        </main>
      </div>
    </div>
  );
}
