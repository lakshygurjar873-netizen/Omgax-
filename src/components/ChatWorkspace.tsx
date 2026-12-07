import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  ExternalLink,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  X,
} from 'lucide-react';
import { AttachmentInput, ChatMessage, ChatSession, MemoryCategory, PermissionSettings } from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatWorkspaceProps {
  session: ChatSession;
  isLoading: boolean;
  error: string | null;
  permissions: PermissionSettings;
  onSendMessage: (params: {
    message: string;
    attachments: AttachmentInput[];
  }) => Promise<void>;
  onCancelGeneration: () => Promise<void> | void;
  onSaveToMemory: (payload: {
    category: MemoryCategory;
    title: string;
    content: string;
  }) => Promise<void>;
  onSubmitFeedback: (payload: {
    message: ChatMessage;
    rating: 'helpful' | 'incorrect' | 'needs_depth';
    correctionNote?: string;
  }) => Promise<void>;
}

const STARTER_PROMPTS = [
  {
    label: 'Strategy & Budget',
    prompt:
      'Bhai mujhe ek SaaS startup ke liye 6-month roadmap banana hai. Agar monthly budget ₹45,000 hai aur 15% buffer rakhein, toh total 6 months ka kitna kharch hoga?',
  },
  {
    label: 'Hindi Explanation',
    prompt:
      'कृपया क्वांटम कंप्यूटिंग और क्लासिकल कंप्यूटिंग के बीच का मुख्य अंतर सरल हिंदी में समझाइए।',
  },
  {
    label: 'Code & Architecture',
    prompt:
      'Design an offline-first sync protocol between an Android local database and a server API with conflict resolution.',
  },
  {
    label: 'Current Research',
    prompt:
      'Research the latest 2026 edge AI inference benchmarks for mobile devices and summarize the key trade-offs.',
  },
];

export function ChatWorkspace({
  session,
  isLoading,
  error,
  permissions,
  onSendMessage,
  onCancelGeneration,
  onSaveToMemory,
  onSubmitFeedback,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachmentInput[]>([]);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, string>>({});
  const [correctionTarget, setCorrectionTarget] = useState<ChatMessage | null>(null);
  const [correctionNote, setCorrectionNote] = useState('');
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);
  const [suggestionState, setSuggestionState] = useState<Record<string, 'saved' | 'dismissed'>>({});

  const [isRecording, setIsRecording] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [session.messages.length, isLoading]);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const loaded: AttachmentInput[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      if (file.size > 10 * 1024 * 1024) {
        setVoiceError(`File "${file.name}" exceeds the 10 MB limit.`);
        continue;
      }
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      loaded.push({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
        sizeBytes: file.size,
      });
    }
    setAttachments((prev) => [...prev, ...loaded].slice(0, 3));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const toggleVoiceRecording = async () => {
    setVoiceError(null);
    if (!permissions.voiceTranscription) {
      setVoiceError('Voice input is disabled in Settings.');
      return;
    }

    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const base64Data = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const str = String(reader.result ?? '');
            resolve(str.includes(',') ? str.split(',')[1] : str);
          };
          reader.readAsDataURL(blob);
        });

        try {
          const cleanMimeType = (blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
          const res = await fetch('/api/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ base64Data, mimeType: cleanMimeType }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Transcription failed');
          if (data.transcript) {
            setInput((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Voice transcription failed');
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setVoiceError('Microphone access unavailable in this browser context.');
    }
  };

  const handlePlayTts = async (msg: ChatMessage) => {
    if (!permissions.textToSpeech) {
      setVoiceError('Voice playback is disabled in Settings.');
      return;
    }
    setSpeakingId(msg.id);
    setVoiceError(null);
    try {
      const res = await fetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: msg.content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Speech synthesis failed');
      const audio = new Audio(`data:audio/wav;base64,${data.base64Audio}`);
      audio.onended = () => setSpeakingId(null);
      audio.onerror = () => setSpeakingId(null);
      await audio.play();
    } catch (err) {
      setSpeakingId(null);
      setVoiceError(err instanceof Error ? err.message : 'Speech playback failed');
    }
  };

  const submitForm = async (overrideText?: string) => {
    const textToSend = (overrideText ?? input).trim();
    if (!textToSend || isLoading) return;
    if (!overrideText) setInput('');
    const filesToSend = attachments;
    setAttachments([]);
    setVoiceError(null);
    await onSendMessage({
      message: textToSend,
      attachments: filesToSend,
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitForm();
    }
  };

  const handleSaveInsight = async (msg: ChatMessage) => {
    await onSaveToMemory({
      category: msg.routing?.category === 'planning_decision' ? 'decision' : 'knowledge',
      title: session.title && session.title !== 'New Intelligence Session' ? session.title.slice(0, 60) : 'Saved Conversation Note',
      content: msg.content.slice(0, 500),
    });
    setSavedNoticeId(msg.id);
    setTimeout(() => setSavedNoticeId(null), 2000);
  };

  const handleSubmitCorrection = async () => {
    if (!correctionTarget) return;
    await onSubmitFeedback({
      message: correctionTarget,
      rating: 'incorrect',
      correctionNote,
    });
    setFeedbackSent((prev) => ({ ...prev, [correctionTarget.id]: 'incorrect' }));
    setCorrectionTarget(null);
    setCorrectionNote('');
  };

  return (
    <div className="flex h-full flex-col bg-[#09090B] text-[#F4F4F5]">
      {/* Conversation Thread */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-3xl space-y-6">
          {session.messages.length === 0 ? (
            <div className="py-12 sm:py-16">
              <div className="mb-10 max-w-xl">
                <p className="text-xs font-medium tracking-widest uppercase text-[#3B82F6]">
                  OMEGAX · Beyond Intelligence
                </p>
                <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-[#F4F4F5] sm:text-4xl [text-wrap:balance]">
                  How can I help you think, build, or decide today?
                </h1>
                <p className="mt-3 text-[15px] leading-relaxed text-[#A1A1AA]">
                  Communicate naturally in English, हिंदी, or Hinglish. Attach files, speak with voice, or ask complex questions in one unified conversation.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {STARTER_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => submitForm(item.prompt)}
                    className="group rounded-xl border border-[#27272A] bg-[#111318] p-4 text-left transition-colors hover:border-[#3B82F6]/60 hover:bg-[#161922]"
                  >
                    <div className="text-xs font-semibold text-[#F4F4F5] group-hover:text-white">
                      {item.label}
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-sm text-[#A1A1AA]">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            session.messages.map((msg) => {
              const isUser = msg.role === 'user';

              if (isUser) {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl border border-[#27272A] bg-[#161922] px-4 py-3 text-[#F4F4F5]">
                      <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.content}</p>
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#A1A1AA]">
                          {msg.attachments.map((a, idx) => (
                            <span
                              key={`${a.name}-${idx}`}
                              className="rounded-md border border-[#27272A] bg-[#09090B] px-2 py-0.5 font-mono text-[11px] text-[#D4D4D8]"
                            >
                              {a.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <article
                  key={msg.id}
                  className="border-b border-[#27272A]/80 pb-6 last:border-b-0"
                >
                  <div className="mb-2.5 flex items-center gap-2 text-xs text-[#A1A1AA]">
                    <span className="font-display font-semibold tracking-tight text-[#F4F4F5]">
                      OMEGAX
                    </span>
                  </div>

                  {/* Clean Conversational Response */}
                  <div className="text-[#E4E4E7]">
                    <MarkdownRenderer content={msg.content} />
                  </div>

                  {/* Action Confirmation Note for Device Requests (no internal architecture jargon) */}
                  {msg.androidActionPlan?.detected && (
                    <div className="mt-4 rounded-xl border border-[#27272A] bg-[#111318] p-3.5 text-xs text-[#D4D4D8]">
                      <div className="font-semibold text-[#F4F4F5]">
                        Confirmation Required Before Device Action
                      </div>
                      <p className="mt-1 text-[#A1A1AA]">{msg.androidActionPlan.summary}</p>
                    </div>
                  )}

                  {/* Consented Memory Suggestion */}
                  {msg.memorySuggestion && !suggestionState[msg.id] && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#27272A] bg-[#111318] px-3.5 py-2.5 text-xs">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#F4F4F5]">
                          Remember this preference or detail?
                        </div>
                        <p className="mt-0.5 truncate text-[#A1A1AA]">
                          {msg.memorySuggestion.content}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!msg.memorySuggestion) return;
                            await onSaveToMemory({
                              category: msg.memorySuggestion.category,
                              title: msg.memorySuggestion.title,
                              content: msg.memorySuggestion.content,
                            });
                            setSuggestionState((prev) => ({ ...prev, [msg.id]: 'saved' }));
                          }}
                          className="rounded-lg bg-[#2563EB] px-3 py-1.5 font-medium text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSuggestionState((prev) => ({ ...prev, [msg.id]: 'dismissed' }))
                          }
                          className="rounded-lg border border-[#27272A] px-3 py-1.5 font-medium text-[#A1A1AA] hover:bg-[#18181B] hover:text-white transition-colors whitespace-nowrap shrink-0"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  {msg.memorySuggestion && suggestionState[msg.id] === 'saved' && (
                    <div className="mt-3 text-xs font-medium text-[#3B82F6]">
                      Saved to your personal memory.
                    </div>
                  )}

                  {/* Verified External Sources */}
                  {msg.sources && msg.sources.length > 0 && (
                    <div className="mt-4 border-t border-[#27272A]/80 pt-3">
                      <div className="mb-1.5 text-xs font-medium text-[#A1A1AA]">Sources</div>
                      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                        {msg.sources.map((src, idx) => (
                          <a
                            key={`${src.url}-${idx}`}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#60A5FA] hover:text-[#93C5FD] hover:underline"
                          >
                            <span className="max-w-[240px] truncate">{src.title}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Minimal Conversational Action Bar */}
                  <div className="mt-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handlePlayTts(msg)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
                      aria-label="Listen to response"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>{speakingId === msg.id ? 'Playing...' : 'Listen'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSaveInsight(msg)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
                      aria-label="Save note"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>{savedNoticeId === msg.id ? 'Saved' : 'Save'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        await onSubmitFeedback({ message: msg, rating: 'helpful' });
                        setFeedbackSent((prev) => ({ ...prev, [msg.id]: 'helpful' }));
                      }}
                      className={`rounded-lg p-1.5 transition-colors ${
                        feedbackSent[msg.id] === 'helpful'
                          ? 'text-[#3B82F6]'
                          : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#F4F4F5]'
                      }`}
                      aria-label="Helpful response"
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCorrectionTarget(msg);
                        setCorrectionNote('');
                      }}
                      className={`rounded-lg p-1.5 transition-colors ${
                        feedbackSent[msg.id] === 'incorrect'
                          ? 'text-red-400'
                          : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#F4F4F5]'
                      }`}
                      aria-label="Suggest improvement"
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })
          )}

          {isLoading && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#27272A] bg-[#111318] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-[#D4D4D8]">
                <Loader2 className="h-4 w-4 animate-spin text-[#3B82F6]" />
                <span>OMEGAX Intelligence Active</span>
              </div>
              <button
                type="button"
                onClick={() => void onCancelGeneration()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#18181B] px-3 py-1 text-xs font-medium text-[#E4E4E7] hover:border-[#3F3F46] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Cancel</span>
              </button>
            </div>
          )}

          {(error || voiceError) && (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-sm text-red-200">
              <span>{error || voiceError}</span>
              {voiceError && !error && (
                <button
                  type="button"
                  onClick={() => setVoiceError(null)}
                  aria-label="Dismiss voice notice"
                  className="shrink-0 rounded p-0.5 text-red-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
          <div ref={threadEndRef} />
        </div>
      </div>

      {/* Feedback Modal */}
      {correctionTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Suggest improvement"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-[#27272A] bg-[#111318] p-5">
            <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
              Suggest Improvement
            </h3>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Share what could be clearer or more accurate so future replies adapt smoothly.
            </p>
            <label htmlFor="correction-note" className="mt-3 block text-xs font-medium text-[#D4D4D8]">
              Details
            </label>
            <textarea
              id="correction-note"
              rows={3}
              value={correctionNote}
              onChange={(e) => setCorrectionNote(e.target.value)}
              placeholder="What should be improved?"
              className="mt-1.5 w-full rounded-lg border border-[#27272A] bg-[#09090B] px-3 py-2 text-sm text-[#F4F4F5] placeholder:text-[#71717A] focus:border-[#3B82F6] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                className="rounded-lg border border-[#27272A] px-3 py-1.5 text-xs font-medium text-[#D4D4D8] hover:bg-[#18181B]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmitCorrection}
                className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                Submit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimal Black & Silver Composer */}
      <div className="border-t border-[#27272A] bg-[#09090B] px-4 py-3.5 sm:px-8">
        <div className="mx-auto max-w-3xl">
          {attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {attachments.map((att, idx) => (
                <div
                  key={`${att.name}-${idx}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#27272A] bg-[#111318] px-2.5 py-1 text-xs text-[#D4D4D8]"
                >
                  <span className="max-w-[200px] truncate">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={`Remove ${att.name}`}
                    className="text-[#71717A] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-[#27272A] bg-[#111318] p-2.5 transition-colors focus-within:border-[#3B82F6]">
            <label htmlFor="omegax-chat-input" className="sr-only">
              Message OMEGAX
            </label>
            <textarea
              id="omegax-chat-input"
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Message OMEGAX in English, हिंदी, or Hinglish..."
              className="w-full resize-none bg-transparent px-2 py-1 text-[15px] text-[#F4F4F5] placeholder:text-[#71717A] focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#27272A]/70 pt-2">
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.md,.json,image/*"
                  multiple
                  className="hidden"
                  onChange={handleFilePick}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#F4F4F5] transition-colors whitespace-nowrap shrink-0"
                  aria-label="Attach file or image"
                >
                  <Paperclip className="h-3.5 w-3.5" />
                  <span>Attach</span>
                </button>

                <button
                  type="button"
                  onClick={toggleVoiceRecording}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isRecording
                      ? 'bg-red-600 text-white'
                      : 'text-[#A1A1AA] hover:bg-[#18181B] hover:text-[#F4F4F5]'
                  }`}
                  aria-label={isRecording ? 'Stop microphone' : 'Microphone input'}
                >
                  {isRecording ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                  <span>{isRecording ? 'Stop' : 'Mic'}</span>
                </button>
              </div>

              {isLoading ? (
                <button
                  type="button"
                  onClick={() => void onCancelGeneration()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272A] bg-[#18181B] px-3.5 py-1.5 text-xs font-medium text-[#F4F4F5] hover:border-[#3F3F46] hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0"
                >
                  <Square className="h-3 w-3 fill-current" />
                  <span>Cancel</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => submitForm()}
                  disabled={!input.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
