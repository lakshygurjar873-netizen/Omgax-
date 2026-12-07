import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  Check,
  Eye,
  RotateCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PermissionSettings,
  VisionAnalysisMode,
  VisionRecord,
  VisionSpecializedDomain,
} from '../engine/types';

interface VisionStudioProps {
  permissions: PermissionSettings;
  visionHistory: VisionRecord[];
  onRefreshState: () => Promise<void>;
}

export function VisionStudio({
  permissions,
  visionHistory,
  onRefreshState,
}: VisionStudioProps) {
  const [mode, setMode] = useState<VisionAnalysisMode>('general');
  const [domain, setDomain] = useState<VisionSpecializedDomain>('none');
  const [title, setTitle] = useState('Image Inspection');
  const [question, setQuestion] = useState('');

  const [primaryDataUrl, setPrimaryDataUrl] = useState<string>('');
  const [primaryMime, setPrimaryMime] = useState<string>('image/png');
  const [compareDataUrl, setCompareDataUrl] = useState<string>('');
  const [compareMime, setCompareMime] = useState<string>('image/png');
  const [dimensions, setDimensions] = useState<{ w: number; h: number } | null>(null);

  // Client Canvas Pre-processing state
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);
  const [brightnessPct, setBrightnessPct] = useState(100);
  const [contrastPct, setContrastPct] = useState(100);
  const [cropPreset, setCropPreset] = useState<'full' | 'center' | 'top' | 'bottom'>('full');

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const primaryInputRef = useRef<HTMLInputElement | null>(null);
  const compareInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedRecordId, setSelectedRecordId] = useState<string>(visionHistory[0]?.id ?? '');
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedRecord =
    visionHistory.find((v) => v.id === selectedRecordId) ?? visionHistory[0] ?? null;

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const readFileAsImage = (
    file: File,
    onLoaded: (dataUrl: string, mime: string, w: number, h: number) => void
  ) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        onLoaded(dataUrl, file.type || 'image/png', img.naturalWidth, img.naturalHeight);
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const handlePrimaryUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    readFileAsImage(file, (url, mime, w, h) => {
      setPrimaryDataUrl(url);
      setPrimaryMime(mime);
      setDimensions({ w, h });
      setTitle(file.name.replace(/\.[^.]+$/, ''));
      setRotationDeg(0);
      setBrightnessPct(100);
      setContrastPct(100);
      setCropPreset('full');
    });
    e.target.value = '';
  };

  const handleCompareUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    readFileAsImage(file, (url, mime) => {
      setCompareDataUrl(url);
      setCompareMime(mime);
      setMode('compare');
    });
    e.target.value = '';
  };

  const startCamera = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      cameraStreamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch (err) {
      setError(err instanceof Error ? `Camera unavailable: ${err.message}` : 'Camera access failed.');
    }
  };

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setCameraActive(false);
  };

  const captureCameraFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    setPrimaryDataUrl(dataUrl);
    setPrimaryMime('image/png');
    setDimensions({ w: canvas.width, h: canvas.height });
    setTitle('Camera Snapshot');
    stopCamera();
  };

  const applyCanvasPreprocessing = async (): Promise<{ dataUrl: string; mime: string; w: number; h: number }> => {
    if (!primaryDataUrl) throw new Error('Select an image first.');
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image on canvas.'));
      el.src = primaryDataUrl;
    });

    const sx = cropPreset === 'center' ? Math.round(img.width * 0.125) : 0;
    const sy =
      cropPreset === 'center'
        ? Math.round(img.height * 0.125)
        : cropPreset === 'bottom'
          ? Math.round(img.height * 0.5)
          : 0;
    const sw = cropPreset === 'center' ? Math.round(img.width * 0.75) : img.width;
    const sh =
      cropPreset === 'center'
        ? Math.round(img.height * 0.75)
        : cropPreset === 'top' || cropPreset === 'bottom'
          ? Math.round(img.height * 0.5)
          : img.height;

    const swap = rotationDeg === 90 || rotationDeg === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? sh : sw;
    canvas.height = swap ? sw : sh;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable.');

    ctx.filter = `brightness(${brightnessPct}%) contrast(${contrastPct}%)`;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.drawImage(img, sx, sy, sw, sh, -sw / 2, -sh / 2, sw, sh);

    const outUrl = canvas.toDataURL('image/png');
    setPrimaryDataUrl(outUrl);
    setPrimaryMime('image/png');
    setDimensions({ w: canvas.width, h: canvas.height });
    setRotationDeg(0);
    setBrightnessPct(100);
    setContrastPct(100);
    setCropPreset('full');
    return { dataUrl: outUrl, mime: 'image/png', w: canvas.width, h: canvas.height };
  };

  const handleAnalyze = async () => {
    if (!primaryDataUrl || analyzing) return;
    setAnalyzing(true);
    setError(null);
    try {
      const needsPreprocess =
        rotationDeg !== 0 || brightnessPct !== 100 || contrastPct !== 100 || cropPreset !== 'full';
      const prepared = needsPreprocess
        ? await applyCanvasPreprocessing()
        : {
            dataUrl: primaryDataUrl,
            mime: primaryMime,
            w: dimensions?.w,
            h: dimensions?.h,
          };

      const res = await fetch('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          mode,
          domain,
          question,
          imageBase64: prepared.dataUrl,
          imageMimeType: prepared.mime,
          compareImageBase64: mode === 'compare' && compareDataUrl ? compareDataUrl : undefined,
          compareImageMimeType: mode === 'compare' && compareDataUrl ? compareMime : undefined,
          imageWidth: prepared.w,
          imageHeight: prepared.h,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vision analysis failed.');
      setSelectedRecordId(data.id);
      await onRefreshState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vision analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveToMemory = async (id: string) => {
    const res = await fetch(`/api/vision/${id}/save-memory`, { method: 'POST' });
    if (res.ok) await onRefreshState();
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/vision/${id}`, { method: 'DELETE' });
    if (res.ok) {
      if (selectedRecordId === id) setSelectedRecordId('');
      await onRefreshState();
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
              Computer Vision Intelligence Studio V9
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Multimodal scene understanding, normalized object bounding boxes, Hindi/Hinglish/English OCR, diagram breakdown, side-by-side compare, and HTML5 canvas crop/rotate/EXIF stripping.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={primaryInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handlePrimaryUpload}
            />
            <input
              ref={compareInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={handleCompareUpload}
            />
            <button
              type="button"
              onClick={() => primaryInputRef.current?.click()}
              disabled={permissions.visionAnalysis === false}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Image</span>
            </button>
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : void startCamera())}
              disabled={permissions.visionAnalysis === false}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium ${
                cameraActive
                  ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
              }`}
            >
              {cameraActive ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
              <span>{cameraActive ? 'Stop Camera' : 'Camera Snapshot'}</span>
            </button>
          </div>
        </div>

        {permissions.visionAnalysis === false && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Computer Vision is disabled in Security & Audit.
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        {cameraActive && (
          <section className="space-y-3 rounded-xl border border-emerald-300 bg-emerald-50/40 p-4 dark:border-emerald-800 dark:bg-emerald-950/20">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <span>CAMERA ACTIVE — Explicit Live Capture Preview</span>
              <button
                type="button"
                onClick={captureCameraFrame}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-white hover:bg-emerald-700"
              >
                Capture Snapshot
              </button>
            </div>
            <video ref={videoRef} className="max-h-64 rounded-lg border border-slate-300 bg-black" muted playsInline />
          </section>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Controls & Canvas Preview */}
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="vision-mode" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Vision Mode
                </label>
                <select
                  id="vision-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as VisionAnalysisMode)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="general">General Scene Understanding</option>
                  <option value="objects">Object Detection + Bounding Boxes</option>
                  <option value="ocr">Multilingual OCR (Hindi / English)</option>
                  <option value="diagram_math">Diagram, Chart & Math Explainer</option>
                  <option value="compare">Compare Two Images</option>
                  <option value="specialized">Specialized Domain Inspection</option>
                </select>
              </div>

              <div>
                <label htmlFor="vision-domain" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Specialized Domain
                </label>
                <select
                  id="vision-domain"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value as VisionSpecializedDomain)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="none">Standard</option>
                  <option value="component">Electronics / Hardware</option>
                  <option value="plant">Plant / Botanical</option>
                  <option value="product">Product / Label</option>
                  <option value="vehicle">Vehicle Part</option>
                  <option value="educational">Educational Diagram</option>
                </select>
              </div>

              <div>
                <label htmlFor="vision-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Analysis Label
                </label>
                <input
                  id="vision-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            {mode === 'compare' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                <span>{compareDataUrl ? 'Second comparison image loaded.' : 'Load second image for visual comparison:'}</span>
                <button
                  type="button"
                  onClick={() => compareInputRef.current?.click()}
                  className="rounded border border-slate-300 bg-white px-3 py-1 font-medium dark:border-slate-700 dark:bg-slate-900"
                >
                  Select Second Image
                </button>
              </div>
            )}

            {/* Primary Image Preview + Bounding Box SVG Overlay */}
            <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              {!primaryDataUrl ? (
                <div className="flex h-56 items-center justify-center text-xs text-slate-500">
                  Upload a PNG, JPEG, or WEBP image (or capture camera frame) to inspect, crop, rotate, and analyze.
                </div>
              ) : (
                <div className="relative mx-auto max-h-80 w-fit overflow-hidden">
                  <img
                    src={primaryDataUrl}
                    alt={title}
                    style={{
                      transform: `rotate(${rotationDeg}deg)`,
                      filter: `brightness(${brightnessPct}%) contrast(${contrastPct}%)`,
                    }}
                    className="max-h-72 w-auto rounded object-contain transition-transform"
                  />
                  {selectedRecord && selectedRecord.objects.length > 0 && (
                    <svg
                      viewBox="0 0 1000 1000"
                      preserveAspectRatio="none"
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    >
                      {selectedRecord.objects.map((box, idx) => {
                        const [ymin, xmin, ymax, xmax] = box.box2d;
                        const w = xmax - xmin;
                        const h = ymax - ymin;
                        const color = box.uncertain ? '#f59e0b' : '#2563eb';
                        return (
                          <g key={idx}>
                            <rect
                              x={xmin}
                              y={ymin}
                              width={w}
                              height={h}
                              fill="none"
                              stroke={color}
                              strokeWidth="6"
                            />
                            <rect x={xmin} y={Math.max(0, ymin - 34)} width={Math.min(420, box.label.length * 18 + 30)} height="34" fill={color} />
                            <text x={xmin + 8} y={Math.max(24, ymin - 9)} fill="#ffffff" fontSize="24" fontWeight="bold">
                              {box.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  )}
                </div>
              )}
            </div>

            {/* Canvas Pre-processing Toolbar */}
            {primaryDataUrl && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setRotationDeg((r) => ((r + 90) % 360) as 0 | 90 | 180 | 270)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 hover:bg-slate-50 dark:border-slate-700"
                >
                  <RotateCw className="h-3 w-3" />
                  <span>Rotate ({rotationDeg}°)</span>
                </button>
                <label className="flex items-center gap-1.5">
                  <span>Crop:</span>
                  <select
                    value={cropPreset}
                    onChange={(e) => setCropPreset(e.target.value as 'full' | 'center' | 'top' | 'bottom')}
                    className="rounded border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="full">Full Frame</option>
                    <option value="center">Center 75%</option>
                    <option value="top">Top Half</option>
                    <option value="bottom">Bottom Half</option>
                  </select>
                </label>
                <label className="flex items-center gap-1.5">
                  <span>Brightness {brightnessPct}%</span>
                  <input
                    type="range"
                    min={60}
                    max={150}
                    value={brightnessPct}
                    onChange={(e) => setBrightnessPct(Number(e.target.value))}
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  <span>Contrast {contrastPct}%</span>
                  <input
                    type="range"
                    min={60}
                    max={160}
                    value={contrastPct}
                    onChange={(e) => setContrastPct(Number(e.target.value))}
                  />
                </label>
                {dimensions && (
                  <span className="ml-auto font-mono text-[11px] text-slate-500 tabular-nums">
                    {dimensions.w}×{dimensions.h}px (EXIF stripped on export)
                  </span>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a specific question about this image (optional)..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={!primaryDataUrl || analyzing || permissions.visionAnalysis === false}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>{analyzing ? 'Inspecting Image...' : 'Analyze Image'}</span>
              </button>
            </div>
          </section>

          {/* Vision Analysis Output & History */}
          <aside className="space-y-4 lg:col-span-5">
            {selectedRecord ? (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {selectedRecord.title}
                    </h3>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {selectedRecord.mode} · {selectedRecord.latencyMs}ms · {selectedRecord.objects.length} boxes
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedRecord.savedToMemory}
                      onClick={() => void handleSaveToMemory(selectedRecord.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      {selectedRecord.savedToMemory ? <Check className="h-3 w-3" /> : <Save className="h-3 w-3" />}
                      <span>{selectedRecord.savedToMemory ? 'Saved' : 'Save to Memory'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(selectedRecord.id)}
                      aria-label="Delete vision record"
                      className="rounded p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {selectedRecord.disclaimer && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                    {selectedRecord.disclaimer}
                  </div>
                )}

                <p className="text-sm text-slate-700 dark:text-slate-300">{selectedRecord.summary}</p>

                {Object.keys(selectedRecord.objectCounts).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {Object.entries(selectedRecord.objectCounts).map(([lbl, cnt]) => (
                      <span
                        key={lbl}
                        className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-medium text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                      >
                        {lbl}: {cnt}
                      </span>
                    ))}
                  </div>
                )}

                <div className="space-y-2 text-xs">
                  <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                    Directly Visible Facts
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-400">
                    {selectedRecord.visibleFacts.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>

                {selectedRecord.uncertainObservations.length > 0 && (
                  <div className="space-y-2 text-xs">
                    <div className="font-semibold text-amber-700 dark:text-amber-400">
                      Uncertain / Low-Confidence Observations
                    </div>
                    <ul className="list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-400">
                      {selectedRecord.uncertainObservations.map((u, i) => (
                        <li key={i}>{u}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedRecord.ocrText && (
                  <div>
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Extracted OCR Text ({selectedRecord.ocrLanguage || 'detected'})
                    </div>
                    <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                      {selectedRecord.ocrText}
                    </pre>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                Run an image analysis to view bounding boxes, object counts, multilingual OCR, and visible-fact verification here.
              </div>
            )}

            {visionHistory.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-2 text-xs font-semibold text-slate-500 uppercase">
                  Recent Vision History ({visionHistory.length})
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visionHistory.slice(0, 6).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedRecordId(item.id)}
                      className={`flex w-full items-center justify-between py-2 text-left text-xs ${
                        selectedRecord?.id === item.id ? 'font-semibold text-blue-600' : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="truncate">{item.title}</span>
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">{item.mode}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
