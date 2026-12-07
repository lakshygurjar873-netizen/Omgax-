import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Mic,
  MicOff,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  PermissionSettings,
  VoiceHistoryEntry,
  VoicePreferences,
  VoicePreset,
} from '../engine/types';
import { DEFAULT_VOICE_PREFERENCES, estimateAudioActivityRms } from '../engine/voiceEngine';
import { MarkdownRenderer } from './MarkdownRenderer';

interface VoiceStudioProps {
  permissions: PermissionSettings;
  voiceHistory: VoiceHistoryEntry[];
  voicePreferences?: VoicePreferences;
  onNavigateTab: (tab: string) => void;
  onNewConversation: () => Promise<void>;
  onRefreshState: () => Promise<void>;
}

const VOICES: Array<{ id: VoicePreset; label: string }> = [
  { id: 'Kore', label: 'Kore (Balanced)' },
  { id: 'Puck', label: 'Puck (Crisp)' },
  { id: 'Charon', label: 'Charon (Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Bold)' },
  { id: 'Zephyr', label: 'Zephyr (Warm)' },
];

export function VoiceStudio({
  permissions,
  voiceHistory,
  voicePreferences,
  onNavigateTab,
  onNewConversation,
  onRefreshState,
}: VoiceStudioProps) {
  const initialPrefs = voicePreferences ?? DEFAULT_VOICE_PREFERENCES;
  const [voice, setVoice] = useState<VoicePreset>(initialPrefs.voice);
  const [style, setStyle] = useState(initialPrefs.style);
  const [speed, setSpeed] = useState(initialPrefs.speed);
  const [speakReply, setSpeakReply] = useState(true);
  const [continuousMode, setContinuousMode] = useState(initialPrefs.continuousMode);
  const [vadAutoStop, setVadAutoStop] = useState(initialPrefs.vadAutoStop);
  const [saveTranscriptHistory, setSaveTranscriptHistory] = useState(initialPrefs.saveTranscriptHistory);
  const [retentionDays, setRetentionDays] = useState(initialPrefs.retentionDays);

  const [recording, setRecording] = useState(false);
  const [liveRmsDb, setLiveRmsDb] = useState<number | null>(null);
  const [speechDetected, setSpeechDetected] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [manualTranscript, setManualTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pendingReminder, setPendingReminder] = useState<{
    originalText: string;
    reminderDetail: string;
  } | null>(null);
  const [reminderSavedNotice, setReminderSavedNotice] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastSpeechAtRef = useRef<number>(Date.now());
  const hasHeardSpeechRef = useRef<boolean>(false);

  const persistPrefs = async (patch: Partial<VoicePreferences>) => {
    try {
      await fetch('/api/voice/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    } catch {
      // Best-effort sync
    }
  };

  const stopWaveform = () => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    setLiveRmsDb(null);
    setSpeechDetected(false);
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, canvas.height / 2);
        ctx.lineTo(canvas.width, canvas.height / 2);
        ctx.stroke();
      }
    }
  };

  useEffect(() => {
    stopWaveform();
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  const drawAnalyserWaveform = (
    analyser: AnalyserNode,
    activeColor: string,
    enableVadMonitoring: boolean
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    const floatSamples = new Float32Array(bufferLength);

    const renderFrame = () => {
      analyser.getByteTimeDomainData(dataArray);
      if (enableVadMonitoring) {
        analyser.getFloatTimeDomainData(floatSamples);
        const activity = estimateAudioActivityRms(floatSamples);
        setLiveRmsDb(activity.db);
        setSpeechDetected(activity.isSpeechLikely);
        if (activity.isSpeechLikely) {
          hasHeardSpeechRef.current = true;
          lastSpeechAtRef.current = Date.now();
        } else if (
          vadAutoStop &&
          hasHeardSpeechRef.current &&
          Date.now() - lastSpeechAtRef.current > (initialPrefs.silenceTimeoutMs || 1400)
        ) {
          stopRecording();
          return;
        }
      }

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.lineWidth = 2;
      ctx.strokeStyle = activeColor;
      ctx.beginPath();

      const sliceWidth = canvas.width / bufferLength;
      let x = 0;
      for (let i = 0; i < bufferLength; i += 1) {
        const v = dataArray[i] / 128.0;
        const y = (v * canvas.height) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        x += sliceWidth;
      }
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();

      animFrameRef.current = requestAnimationFrame(renderFrame);
    };
    renderFrame();
  };

  const stopSpeaking = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setSpeaking(false);
    stopWaveform();
  };

  const playBase64Wav = async (base64Audio: string, mimeType = 'audio/wav') => {
    stopSpeaking();
    const audio = new Audio(`data:${mimeType};base64,${base64Audio}`);
    audio.playbackRate = speed;
    audioRef.current = audio;
    setSpeaking(true);

    try {
      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx =
          audioCtxRef.current && audioCtxRef.current.state !== 'closed'
            ? audioCtxRef.current
            : new AudioContextCtor();
        audioCtxRef.current = ctx;
        if (ctx.state === 'suspended') await ctx.resume();
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        drawAnalyserWaveform(analyser, '#2563eb', false);
      }
    } catch {
      // Standard HTMLAudio fallback
    }

    audio.onended = () => {
      setSpeaking(false);
      stopWaveform();
      if (continuousMode) {
        void startRecording();
      }
    };
    audio.onerror = () => {
      setSpeaking(false);
      stopWaveform();
    };
    await audio.play();
  };

  const executeVoiceTurn = async (transcriptText: string) => {
    if (!transcriptText.trim()) return;
    setProcessing(true);
    setError(null);
    setPendingReminder(null);

    try {
      const res = await fetch('/api/voice/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: transcriptText.trim(),
          voice,
          style,
          speed,
          speakReply: speakReply && permissions.textToSpeech,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voice processing failed.');

      if (data.voicePreferences?.speed) {
        setSpeed(data.voicePreferences.speed);
      }

      if (data.command?.command === 'stop_speaking') {
        stopSpeaking();
      } else if (data.command?.command === 'open_screen' && (data.command.targetScreen || data.command.target)) {
        onNavigateTab(data.command.targetScreen || data.command.target);
      } else if (data.command?.command === 'new_conversation') {
        await onNewConversation();
      } else if (data.command?.command === 'set_reminder' && data.command.requiresConfirmation) {
        setPendingReminder({
          originalText: transcriptText.trim(),
          reminderDetail: data.command.argument || transcriptText.trim(),
        });
      }

      if (data.base64Audio && speakReply && permissions.textToSpeech) {
        await playBase64Wav(data.base64Audio, data.mimeType || 'audio/wav');
      }

      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Voice turn failed.');
    } finally {
      setProcessing(false);
    }
  };

  const startRecording = async () => {
    if (!permissions.voiceTranscription) {
      setError('Microphone voice transcription is disabled in Security & Audit.');
      return;
    }
    stopSpeaking();
    setError(null);
    hasHeardSpeechRef.current = false;
    lastSpeechAtRef.current = Date.now();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextCtor) {
        const ctx =
          audioCtxRef.current && audioCtxRef.current.state !== 'closed'
            ? audioCtxRef.current
            : new AudioContextCtor();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        drawAnalyserWaveform(analyser, '#059669', true);
      }

      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        stopWaveform();
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = async () => {
          const result = String(reader.result || '');
          const base64Data = result.includes(',') ? result.split(',')[1] : result;
          setProcessing(true);
          try {
            const cleanMimeType = (blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
            const trRes = await fetch('/api/audio/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ base64Data, mimeType: cleanMimeType }),
            });
            const trData = await trRes.json();
            if (!trRes.ok) throw new Error(trData.error || 'Transcription failed.');
            if (trData.transcript) {
              await executeVoiceTurn(trData.transcript);
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Transcription error.');
            setProcessing(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Microphone unavailable: ${err.message}. You can type a voice command or query below.`
          : 'Microphone unavailable.'
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleConfirmReminder = async () => {
    if (!pendingReminder) return;
    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: 'summary',
        layer: 'long_term',
        title: `Reminder: ${pendingReminder.reminderDetail.slice(0, 48)}`,
        content: pendingReminder.originalText,
        tags: ['voice-reminder'],
        importance: 4,
      }),
    });
    if (res.ok) {
      setReminderSavedNotice(`Saved reminder "${pendingReminder.reminderDetail}" to Long-Term Memory.`);
      setPendingReminder(null);
      await onRefreshState();
    }
  };

  const handleClearHistory = async () => {
    await fetch('/api/voice/history', { method: 'DELETE' });
    await onRefreshState();
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Voice Intelligence Studio V8
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Bilingual Hindi, Hinglish, and English voice pipeline with Web Audio RMS silence VAD, persisted voice preferences, barge-in interruption, and segmented language detection.
            </p>
          </div>
          {voiceHistory.length > 0 && (
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Voice History</span>
            </button>
          )}
        </div>

        {/* Voice Controls & Live Waveform */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="voice-preset" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Voice Persona
              </label>
              <select
                id="voice-preset"
                value={voice}
                onChange={(e) => {
                  const val = e.target.value as VoicePreset;
                  setVoice(val);
                  void persistPrefs({ voice: val });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="voice-speed" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Playback Speed
              </label>
              <select
                id="voice-speed"
                value={speed}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSpeed(val);
                  void persistPrefs({ speed: val });
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value={0.85}>0.85x (Slower)</option>
                <option value={1.0}>1.0x (Natural)</option>
                <option value={1.15}>1.15x (Brisk)</option>
                <option value={1.3}>1.3x (Fast)</option>
                <option value={1.5}>1.5x (Rapid)</option>
              </select>
            </div>

            <div>
              <label htmlFor="voice-style" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Vocal Delivery Style
              </label>
              <input
                id="voice-style"
                type="text"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                onBlur={() => void persistPrefs({ style })}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="voice-retention" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Retention Policy
              </label>
              <select
                id="voice-retention"
                value={retentionDays}
                onChange={(e) => {
                  const days = Number(e.target.value);
                  setRetentionDays(days);
                  void persistPrefs({ retentionDays: days }).then(() => onRefreshState());
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value={7}>Keep 7 days</option>
                <option value={30}>Keep 30 days</option>
                <option value={90}>Keep 90 days</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={speakReply}
                onChange={(e) => setSpeakReply(e.target.checked)}
              />
              <span>Speak Responses Automatically</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={vadAutoStop}
                onChange={(e) => {
                  setVadAutoStop(e.target.checked);
                  void persistPrefs({ vadAutoStop: e.target.checked });
                }}
              />
              <span>VAD Silence Auto-Stop</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={continuousMode}
                onChange={(e) => {
                  setContinuousMode(e.target.checked);
                  void persistPrefs({ continuousMode: e.target.checked });
                }}
              />
              <span>Continuous Hands-Free Loop</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={saveTranscriptHistory}
                onChange={(e) => {
                  setSaveTranscriptHistory(e.target.checked);
                  void persistPrefs({ saveTranscriptHistory: e.target.checked });
                }}
              />
              <span>Save Voice History</span>
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <canvas
              ref={canvasRef}
              width={800}
              height={72}
              className="h-16 w-full"
              aria-label="Live audio waveform visualizer"
            />
            {recording && (
              <div className="mt-1.5 flex items-center justify-between text-xs font-mono text-emerald-700 dark:text-emerald-400">
                <span>MIC ACTIVE · Recording Audio</span>
                <span>
                  {speechDetected ? 'Speech Active' : 'Silence'} {liveRmsDb !== null ? `(${liveRmsDb} dBFS)` : ''}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700"
              >
                <MicOff className="h-4 w-4" />
                <span>Stop Recording</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                disabled={processing || !permissions.voiceTranscription}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <Mic className="h-4 w-4" />
                <span>{processing ? 'Processing Audio...' : 'Push to Speak'}</span>
              </button>
            )}

            {speaking && (
              <button
                type="button"
                onClick={stopSpeaking}
                className="inline-flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
              >
                <Square className="h-4 w-4" />
                <span>Interrupt / Stop Speaking</span>
              </button>
            )}
          </div>

          {/* Direct Voice Command / Transcript Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!manualTranscript.trim() || processing) return;
              const txt = manualTranscript;
              setManualTranscript('');
              void executeVoiceTurn(txt);
            }}
            className="flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row dark:border-slate-800"
          >
            <label htmlFor="voice-text-turn" className="sr-only">
              Voice transcript or command input
            </label>
            <input
              id="voice-text-turn"
              type="text"
              value={manualTranscript}
              onChange={(e) => setManualTranscript(e.target.value)}
              placeholder='Speak or type command (e.g., "Open vision", "Ask document about budget", "Speak faster", or Hinglish)...'
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <button
              type="submit"
              disabled={!manualTranscript.trim() || processing}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send Voice Turn</span>
            </button>
          </form>
        </section>

        {pendingReminder && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <div>
              <div className="font-semibold">Confirmation Required: Save Voice Reminder</div>
              <div className="mt-0.5">{pendingReminder.reminderDetail}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmReminder}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Confirm Reminder</span>
              </button>
              <button
                type="button"
                onClick={() => setPendingReminder(null)}
                className="rounded-lg border border-amber-400 px-3 py-1.5 font-medium"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {reminderSavedNotice && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            {reminderSavedNotice}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        {/* Voice Conversation Transcript History */}
        <section className="space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Voice Conversation History ({voiceHistory.length})
          </h3>
          {voiceHistory.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No voice turns recorded yet. Use Push to Speak or send a voice command above.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {voiceHistory.map((v) => (
                <div key={v.id} className="space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="capitalize">
                      {v.detectedLanguage}
                      {v.commandTriggered ? ` · Command: ${v.commandTriggered}` : ''}
                      {v.providerUsed ? ` · ${v.providerUsed}` : ''}
                      {v.latencyMs ? ` · ${v.latencyMs}ms` : ''}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums">{new Date(v.createdAt).toLocaleTimeString()}</span>
                      {permissions.textToSpeech && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await fetch('/api/audio/tts', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ text: v.assistantText, voice, style }),
                            });
                            const data = await res.json();
                            if (res.ok && data.base64Audio) {
                              await playBase64Wav(data.base64Audio, data.mimeType || 'audio/wav');
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          {speaking ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                          <span>Replay</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white">You: {v.userText}</div>
                  {v.segments && v.segments.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {v.segments.map((seg, i) => (
                        <span
                          key={i}
                          className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
                        >
                          [{seg.language}] {seg.text}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-sm text-slate-700 dark:text-slate-300">
                    <MarkdownRenderer content={v.assistantText} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
