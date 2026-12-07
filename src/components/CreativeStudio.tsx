import React, { useMemo, useRef, useState } from 'react';
import {
  Clapperboard,
  Download,
  Film,
  Image as ImageIcon,
  Music,
  Plus,
  Presentation,
  Trash2,
  Volume2,
} from 'lucide-react';
import { estimateCreativeGenerationCost } from '../engine/creativeEngine';
import {
  CreativeProject,
  CreativeProviderId,
  PermissionSettings,
  VoicePreset,
} from '../engine/types';

interface CreativeStudioProps {
  permissions: PermissionSettings;
  creativeProjects: CreativeProject[];
  hasApiKey: boolean;
  onRefreshState: () => Promise<void>;
}

export function CreativeStudio({
  permissions,
  creativeProjects,
  hasApiKey,
  onRefreshState,
}: CreativeStudioProps) {
  const [selectedId, setSelectedId] = useState<string>(creativeProjects[0]?.id ?? '');
  const [newTitle, setNewTitle] = useState('');
  const [newConcept, setNewConcept] = useState('');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1' | '4:3' | '3:4'>('16:9');
  const [stylePreset, setStylePreset] = useState('Clean Documentary Cinema');

  const [provider, setProvider] = useState<CreativeProviderId>('gemini-image');
  const [mediaPrompt, setMediaPrompt] = useState('');
  const [videoDuration, setVideoDuration] = useState('5s');
  const [videoResolution, setVideoResolution] = useState<'360p' | '720p' | '1080p'>('720p');
  const [voice, setVoice] = useState<VoicePreset>('Kore');
  const [costApproved, setCostApproved] = useState(false);

  // Reference image / Local Canvas resize tool
  const [refImageUrl, setRefImageUrl] = useState<string>('');
  const [refMime, setRefMime] = useState<string>('image/png');
  const [canvasExportUrl, setCanvasExportUrl] = useState<string>('');
  const refInputRef = useRef<HTMLInputElement | null>(null);

  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeProject = creativeProjects.find((p) => p.id === selectedId) ?? creativeProjects[0] ?? null;
  const costEstimate = useMemo(() => estimateCreativeGenerationCost(provider), [provider]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newConcept.trim() || working) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch('/api/creative/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: newTitle.trim(),
          concept: newConcept.trim(),
          aspectRatio,
          stylePreset,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create project.');
      setSelectedId(data.id);
      setNewTitle('');
      setNewConcept('');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Project creation failed.');
    } finally {
      setWorking(false);
    }
  };

  const handleGenerateStoryboard = async () => {
    if (!activeProject || working) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch('/api/creative/storyboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          concept: activeProject.concept,
          sceneCount: 4,
          stylePreset: activeProject.stylePreset,
          aspectRatio: activeProject.aspectRatio,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Storyboard generation failed.');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Storyboard failed.');
    } finally {
      setWorking(false);
    }
  };

  const handleGenerateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !mediaPrompt.trim() || working) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch('/api/creative/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          provider,
          prompt: mediaPrompt.trim(),
          aspectRatio: activeProject.aspectRatio,
          duration: videoDuration,
          resolution: videoResolution,
          voice,
          referenceImage: refImageUrl ? { base64Data: refImageUrl, mimeType: refMime } : undefined,
          costApproved,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Media generation failed.');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Media generation failed.');
    } finally {
      setWorking(false);
    }
  };

  const handleExportPptx = async () => {
    if (!activeProject || working) return;
    setWorking(true);
    setError(null);
    try {
      const res = await fetch('/api/creative/export-pptx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: activeProject.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'PPTX export failed.');
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PPTX export failed.');
    } finally {
      setWorking(false);
    }
  };

  const handleRefUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRefImageUrl(String(reader.result || ''));
      setRefMime(file.type || 'image/png');
      setCanvasExportUrl('');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runLocalCanvasResize = async (targetW: number, targetH: number) => {
    if (!refImageUrl) return;
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = refImageUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, targetW, targetH);
    setCanvasExportUrl(canvas.toDataURL('image/png'));
  };

  const handleDeleteProject = async (id: string) => {
    const res = await fetch(`/api/creative/projects/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (selectedId === id) setSelectedId('');
      await onRefreshState();
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              AI Creative Studio V12
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Project-scoped script &amp; storyboard generation, pre-call cost approval, AI image/video/music/TTS generation, browser canvas resizing, .srt captions, and .pptx storyboard decks.
            </p>
          </div>
          {!hasApiKey && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              GEMINI_API_KEY not detected — local canvas &amp; PPTX tools available
            </div>
          )}
        </div>

        {permissions.creativeGeneration === false && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Creative Studio generation is disabled in Security &amp; Audit.
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Project Selector & New Project Form */}
          <aside className="space-y-4 lg:col-span-4">
            <form onSubmit={handleCreateProject} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                New Creative Project
              </div>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Project Title"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <textarea
                rows={3}
                value={newConcept}
                onChange={(e) => setNewConcept(e.target.value)}
                placeholder="Creative concept or brief (Hindi, Hinglish, or English)..."
                className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Aspect Ratio"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16' | '1:1' | '4:3' | '3:4')}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="16:9">16:9 Widescreen</option>
                  <option value="9:16">9:16 Vertical Reel</option>
                  <option value="1:1">1:1 Square</option>
                  <option value="4:3">4:3 Classic</option>
                </select>
                <input
                  type="text"
                  value={stylePreset}
                  onChange={(e) => setStylePreset(e.target.value)}
                  placeholder="Visual Style"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={!newTitle.trim() || !newConcept.trim() || working}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Creative Workspace</span>
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-400">
                Creative Workspaces ({creativeProjects.length})
              </div>
              {creativeProjects.length === 0 ? (
                <div className="p-4 text-xs text-slate-500">Create a project above to organize scenes and media assets.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {creativeProjects.map((p) => (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-2 p-3 ${
                        activeProject?.id === p.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                      }`}
                    >
                      <button type="button" onClick={() => setSelectedId(p.id)} className="min-w-0 flex-1 text-left">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">{p.title}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {p.aspectRatio} · {p.scenes.length} scenes · {p.assets.length} assets
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProject(p.id)}
                        aria-label="Delete project"
                        className="text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* Active Creative Workspace */}
          <div className="space-y-5 lg:col-span-8">
            {activeProject ? (
              <>
                {/* Storyboard & PPTX / SRT Bar */}
                <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                        {activeProject.title}
                      </h3>
                      <p className="text-xs text-slate-500">{activeProject.concept}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleGenerateStoryboard}
                        disabled={working || permissions.creativeGeneration === false}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600"
                      >
                        <Clapperboard className="h-3.5 w-3.5" />
                        <span>{working ? 'Working...' : 'Generate Script & Storyboard'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPptx}
                        disabled={working}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Presentation className="h-3.5 w-3.5" />
                        <span>Export Storyboard .PPTX</span>
                      </button>
                    </div>
                  </div>

                  {activeProject.characterGuide && (
                    <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                      <strong>Continuity Guide:</strong> {activeProject.characterGuide}
                    </div>
                  )}

                  {activeProject.scenes.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {activeProject.scenes.map((sc) => (
                        <div key={sc.sceneNumber} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                          <div className="flex justify-between font-semibold text-slate-900 dark:text-white">
                            <span>
                              Scene {sc.sceneNumber}: {sc.title}
                            </span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              {sc.startSec}s–{sc.endSec}s
                            </span>
                          </div>
                          <p className="mt-1 text-slate-600 dark:text-slate-400">{sc.visualPrompt}</p>
                          <div className="mt-1 text-[11px] text-blue-700 dark:text-blue-400">
                            Voiceover: &quot;{sc.narrationText}&quot;
                          </div>
                          <button
                            type="button"
                            onClick={() => setMediaPrompt(sc.visualPrompt)}
                            className="mt-2 rounded border border-slate-200 px-2 py-0.5 text-[11px] hover:bg-slate-50 dark:border-slate-700"
                          >
                            Use Scene Prompt Below
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Media Generation & Cost Confirmation */}
                <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Generate Multimodal Creative Assets
                  </h3>

                  <form onSubmit={handleGenerateAsset} className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <select
                        aria-label="Creative AI Model"
                        value={provider}
                        onChange={(e) => {
                          setProvider(e.target.value as CreativeProviderId);
                          setCostApproved(false);
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="gemini-image">Image Gen/Edit (Gemini 3.1 Flash Image)</option>
                        <option value="gemini-image-hd">HD Studio Image (Nano Banana 2.1)</option>
                        <option value="gemini-video-omni">AI Video Clip (Gemini Omni Flash)</option>
                        <option value="lyria-music">Background Music (Lyria 3 Clip)</option>
                        <option value="gemini-tts">Voiceover Audio (Gemini 3.8 Flash TTS)</option>
                      </select>

                      {provider === 'gemini-video-omni' && (
                        <>
                          <select
                            aria-label="Video Duration"
                            value={videoDuration}
                            onChange={(e) => setVideoDuration(e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="4s">4 seconds</option>
                            <option value="5s">5 seconds</option>
                            <option value="8s">8 seconds</option>
                          </select>
                          <select
                            aria-label="Video Resolution"
                            value={videoResolution}
                            onChange={(e) => setVideoResolution(e.target.value as '360p' | '720p' | '1080p')}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="720p">720p HD</option>
                            <option value="360p">360p Preview</option>
                            <option value="1080p">1080p Full HD</option>
                          </select>
                        </>
                      )}

                      {provider === 'gemini-tts' && (
                        <select
                          aria-label="Narrator Voice"
                          value={voice}
                          onChange={(e) => setVoice(e.target.value as VoicePreset)}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="Kore">Kore</option>
                          <option value="Puck">Puck</option>
                          <option value="Charon">Charon</option>
                          <option value="Fenrir">Fenrir</option>
                          <option value="Zephyr">Zephyr</option>
                        </select>
                      )}
                    </div>

                    <textarea
                      rows={3}
                      value={mediaPrompt}
                      onChange={(e) => setMediaPrompt(e.target.value)}
                      placeholder="Describe scene lighting, composition, soundtrack mood, or Hindi/Hinglish/English voiceover script..."
                      className="w-full rounded-lg border border-slate-300 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />

                    {/* Reference Image + Local Canvas Resize Tool */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                      <input ref={refInputRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleRefUpload} />
                      <span>{refImageUrl ? 'Reference image attached (ready for edit / resize).' : 'Optional reference image for image-to-image / image-to-video / canvas resize:'}</span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => refInputRef.current?.click()}
                          className="rounded border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50 dark:border-slate-700"
                        >
                          Attach Reference
                        </button>
                        {refImageUrl && (
                          <>
                            <button
                              type="button"
                              onClick={() => void runLocalCanvasResize(1280, 720)}
                              className="rounded border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50 dark:border-slate-700"
                            >
                              Resize 1280×720
                            </button>
                            <button
                              type="button"
                              onClick={() => setRefImageUrl('')}
                              className="text-red-600"
                            >
                              Clear
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {canvasExportUrl && (
                      <div className="flex items-center justify-between rounded-lg bg-slate-50 p-2.5 text-xs dark:bg-slate-950">
                        <span>Local HTML5 Canvas 1280×720 export ready (zero API cost).</span>
                        <a href={canvasExportUrl} download="omegax-resized-1280x720.png" className="font-medium text-blue-600 underline">
                          Download Resized PNG
                        </a>
                      </div>
                    )}

                    {/* Pre-Call Cost Estimate & Paid Key Confirmation */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        Pre-Call Cost Estimate: {costEstimate.estimatedUsdRange}
                      </div>
                      <div className="mt-0.5 text-slate-600 dark:text-slate-400">{costEstimate.summary}</div>
                      {costEstimate.requiresPaidKeyConfirmation && (
                        <label className="mt-2 flex items-center gap-2 font-medium text-amber-800 dark:text-amber-300">
                          <input
                            type="checkbox"
                            checked={costApproved}
                            onChange={(e) => setCostApproved(e.target.checked)}
                          />
                          <span>Confirm paid API billing usage before calling {costEstimate.modelId}</span>
                        </label>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={working || !mediaPrompt.trim() || (costEstimate.requiresPaidKeyConfirmation && !costApproved)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                    >
                      {provider.includes('video') ? (
                        <Film className="h-3.5 w-3.5" />
                      ) : provider.includes('music') ? (
                        <Music className="h-3.5 w-3.5" />
                      ) : provider === 'gemini-tts' ? (
                        <Volume2 className="h-3.5 w-3.5" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5" />
                      )}
                      <span>{working ? 'Generating & Verifying...' : 'Generate Verified Asset'}</span>
                    </button>
                  </form>
                </section>

                {/* Verified Assets Gallery */}
                <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Verified Studio Assets ({activeProject.assets.length})
                  </h3>
                  {activeProject.assets.length === 0 ? (
                    <p className="text-xs text-slate-500">Generated storyboards, subtitles, images, videos, music, and audio will appear here after signature verification.</p>
                  ) : (
                    <div className="space-y-3">
                      {activeProject.assets.map((asset) => (
                        <div key={asset.id} className="space-y-2 rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-slate-900 dark:text-white">{asset.title}</span>{' '}
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">
                                {asset.aiGenerated ? `AI-Generated · ${asset.modelId}` : asset.modelId}
                              </span>
                            </div>
                            {asset.downloadUrl && (
                              <a
                                href={asset.downloadUrl}
                                download={asset.fileName}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 font-medium hover:bg-slate-50 dark:border-slate-700"
                              >
                                <Download className="h-3 w-3" />
                                <span>Download ({Math.max(1, Math.round(asset.sizeBytes / 1024))} KB)</span>
                              </a>
                            )}
                          </div>
                          {asset.dataUrlPreview && (
                            <img src={asset.dataUrlPreview} alt={asset.title} className="max-h-48 rounded border border-slate-200" />
                          )}
                          {asset.type === 'video' && asset.downloadUrl && (
                            <video controls src={asset.downloadUrl} className="max-h-56 w-full rounded bg-black" />
                          )}
                          {(asset.type === 'audio' || asset.type === 'music') && asset.downloadUrl && (
                            <audio controls src={asset.downloadUrl} className="w-full" />
                          )}
                          {asset.textContent && (
                            <pre className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded bg-slate-50 p-2 font-mono text-[11px] dark:bg-slate-950">
                              {asset.textContent}
                            </pre>
                          )}
                          <div className="font-mono text-[10px] text-slate-500">
                            Status: {asset.status} · Validated: {asset.validated ? 'Yes' : 'No'} · SHA256: {asset.sha256.slice(0, 14)}…
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Create or select a creative workspace on the left to begin storyboarding and media generation.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
