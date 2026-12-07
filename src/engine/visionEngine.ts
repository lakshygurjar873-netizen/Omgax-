import {
  VisionAnalysisMode,
  VisionBoundingBox,
  VisionSpecializedDomain,
} from './types';

export const SPECIALIZED_VISION_DISCLAIMERS: Record<VisionSpecializedDomain, string> = {
  none: '',
  plant:
    'Visual observation only — not certified botanical or agricultural pathology advice. Verify plant species/treatment locally.',
  component:
    'Visual hardware observation only — verify exact part numbers, pinouts, and voltage ratings against official datasheets before powering hardware.',
  product:
    'Visual inspection only — packaging, serial authenticity, and specifications should be cross-checked against manufacturer documentation.',
  vehicle:
    'Visual vehicle inspection only — never substitute visual AI remarks for certified mechanical diagnostics or safety inspections.',
  educational:
    'Study and diagram interpretation aid — double-check critical steps, units, and measurements.',
};

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

export function validateVisionUpload(params: {
  mimeType: string;
  base64Data: string;
  maxBytes?: number;
}): { valid: boolean; detectedMime?: string; sizeBytes: number; error?: string } {
  const maxBytes = params.maxBytes ?? 10 * 1024 * 1024;
  if (!ALLOWED_IMAGE_MIMES.has(params.mimeType.toLowerCase())) {
    return {
      valid: false,
      sizeBytes: 0,
      error: `Unsupported image MIME type "${params.mimeType}". Allowed: PNG, JPEG, WEBP.`,
    };
  }
  const cleanB64 = params.base64Data.includes(',')
    ? params.base64Data.split(',')[1]
    : params.base64Data;
  if (!cleanB64 || cleanB64.length < 16) {
    return { valid: false, sizeBytes: 0, error: 'Image payload is empty or malformed.' };
  }

  const approxSize = Math.floor((cleanB64.length * 3) / 4);
  if (approxSize > maxBytes) {
    return {
      valid: false,
      sizeBytes: approxSize,
      error: `Image exceeds ${(maxBytes / (1024 * 1024)).toFixed(0)} MB limit.`,
    };
  }

  // Decode first 16 bytes cleanly across browser and Node
  let headBytes: Uint8Array;
  try {
    const sample = cleanB64.slice(0, 24);
    const bin = typeof atob === 'function'
      ? atob(sample)
      : Buffer.from(sample, 'base64').toString('binary');
    headBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) headBytes[i] = bin.charCodeAt(i);
  } catch {
    return { valid: false, sizeBytes: approxSize, error: 'Invalid base64 image data.' };
  }

  const isPng =
    headBytes.length >= 4 &&
    headBytes[0] === 0x89 &&
    headBytes[1] === 0x50 &&
    headBytes[2] === 0x4e &&
    headBytes[3] === 0x47;
  const isJpg =
    headBytes.length >= 3 &&
    headBytes[0] === 0xff &&
    headBytes[1] === 0xd8 &&
    headBytes[2] === 0xff;
  const isWebp =
    headBytes.length >= 12 &&
    headBytes[0] === 0x52 &&
    headBytes[1] === 0x49 &&
    headBytes[2] === 0x46 &&
    headBytes[3] === 0x46 &&
    headBytes[8] === 0x57 &&
    headBytes[9] === 0x45 &&
    headBytes[10] === 0x42 &&
    headBytes[11] === 0x50;

  if (!isPng && !isJpg && !isWebp) {
    return {
      valid: false,
      sizeBytes: approxSize,
      error: 'Uploaded image failed magic-byte signature verification (expected PNG, JPEG, or WEBP).',
    };
  }

  return {
    valid: true,
    detectedMime: isPng ? 'image/png' : isJpg ? 'image/jpeg' : 'image/webp',
    sizeBytes: approxSize,
  };
}

export function normalizeBoundingBoxes(rawBoxes: VisionBoundingBox[]): {
  boxes: VisionBoundingBox[];
  counts: Record<string, number>;
} {
  const boxes: VisionBoundingBox[] = [];
  const counts: Record<string, number> = {};

  for (const item of rawBoxes) {
    if (!item || !Array.isArray(item.box2d) || item.box2d.length !== 4 || !item.label?.trim()) {
      continue;
    }
    const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(Number(n) || 0)));
    const y1 = clamp(item.box2d[0]);
    const x1 = clamp(item.box2d[1]);
    const y2 = clamp(item.box2d[2]);
    const x2 = clamp(item.box2d[3]);
    const ymin = Math.min(y1, y2);
    const ymax = Math.max(y1, y2);
    const xmin = Math.min(x1, x2);
    const xmax = Math.max(x1, x2);

    if (ymax - ymin < 2 || xmax - xmin < 2) continue;
    const label = item.label.trim().slice(0, 48);
    counts[label] = (counts[label] ?? 0) + 1;
    boxes.push({
      label,
      confidence:
        typeof item.confidence === 'number'
          ? Number(Math.max(0, Math.min(1, item.confidence)).toFixed(2))
          : undefined,
      uncertain: Boolean(item.uncertain || (typeof item.confidence === 'number' && item.confidence < 0.65)),
      box2d: [ymin, xmin, ymax, xmax],
      note: item.note?.trim() || undefined,
    });
  }

  return { boxes, counts };
}

export function computeCropPixels(
  imageWidth: number,
  imageHeight: number,
  box2d: [number, number, number, number]
): { x: number; y: number; width: number; height: number } {
  const [ymin, xmin, ymax, xmax] = box2d;
  const x = Math.max(0, Math.round((xmin / 1000) * imageWidth));
  const y = Math.max(0, Math.round((ymin / 1000) * imageHeight));
  const width = Math.max(1, Math.round(((xmax - xmin) / 1000) * imageWidth));
  const height = Math.max(1, Math.round(((ymax - ymin) / 1000) * imageHeight));
  return { x, y, width, height };
}

export function buildVisionPrompt(params: {
  mode: VisionAnalysisMode;
  domain: VisionSpecializedDomain;
  userQuestion?: string;
}): string {
  const modeGuidance: Record<VisionAnalysisMode, string> = {
    general:
      'Describe scene composition, primary subjects, spatial relationships, visible facts, and list any uncertain/occluded details separately.',
    objects:
      'Detect distinct visible objects with normalized [ymin, xmin, ymax, xmax] bounding boxes (0-1000 scale). Do not guess hidden objects.',
    ocr:
      'Perform high-accuracy OCR preserving Hindi (Devanagari), Hinglish, and English text, line layout, and key-value fields or tables. Mark blurry/unreadable characters explicitly as [unreadable].',
    diagram_math:
      'Explain the diagram, flowchart, chart/graph, or handwritten math equations step-by-step. Report unreadable labels honestly without guessing values.',
    compare:
      'Compare both images side-by-side detailing visual differences, additions, removals, layout shifts, and shared elements.',
    specialized:
      `Analyze the subject under specialized domain "${params.domain}" with cautious visual observations only; clearly note what cannot be verified from a single photo alone.`,
  };

  return [
    modeGuidance[params.mode],
    params.userQuestion?.trim() ? `User Question: ${params.userQuestion.trim()}` : '',
    'Truthfulness Rule: Strictly separate directly visible facts from uncertain interpretations. Never fabricate unreadable text, counts, or measurements.',
  ]
    .filter(Boolean)
    .join('\n\n');
}
