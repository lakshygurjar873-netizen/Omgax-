import {
  CreativeAsset,
  CreativeCostEstimate,
  CreativeProject,
  CreativeProviderId,
  CreativeStoryboardScene,
} from './types';

export interface CreativeProviderMetadata {
  id: CreativeProviderId;
  label: string;
  modelId: string;
  modality: 'image' | 'video' | 'audio' | 'music' | 'text' | 'local';
  billingTier: 'free_tier' | 'paid_key_required';
  estimatedUsdRange: string;
  capabilities: string;
}

export const CREATIVE_PROVIDERS: Record<CreativeProviderId, CreativeProviderMetadata> = {
  'gemini-image': {
    id: 'gemini-image',
    label: 'Gemini Flash Image',
    modelId: 'gemini-3.1-flash-lite-image',
    modality: 'image',
    billingTier: 'paid_key_required',
    estimatedUsdRange: '$0.02 – $0.06 / image (requires billing-enabled API key)',
    capabilities: 'Fast text-to-image and single-image visual editing (1:1, 16:9, 9:16, 4:3, 3:4).',
  },
  'gemini-image-hd': {
    id: 'gemini-image-hd',
    label: 'Gemini Nano Banana 2.1 HD',
    modelId: 'gemini-nano-banana-2.1',
    modality: 'image',
    billingTier: 'paid_key_required',
    estimatedUsdRange: '$0.04 – $0.14 / image (requires billing-enabled API key)',
    capabilities: '1K / 2K / 4K studio resolution, wide ratios, grounded image reference.',
  },
  'gemini-video-omni': {
    id: 'gemini-video-omni',
    label: 'Gemini Omni Flash Video',
    modelId: 'gemini-omni-1.2-flash',
    modality: 'video',
    billingTier: 'paid_key_required',
    estimatedUsdRange: '$0.30 – $1.20 / clip (requires billing-enabled API key)',
    capabilities: '3s–15s MP4 generation (16:9 / 9:16, 720p/1080p) and image-to-video animation via Interactions API.',
  },
  'gemini-tts': {
    id: 'gemini-tts',
    label: 'Gemini 3.8 Flash Lite TTS',
    modelId: 'gemini-3.8-flash-lite-tts',
    modality: 'audio',
    billingTier: 'free_tier',
    estimatedUsdRange: 'Included on free-tier GEMINI_API_KEY (quota-bounded)',
    capabilities: 'Bilingual Hindi / Hinglish / English natural voiceover narration (24kHz WAV).',
  },
  'lyria-music': {
    id: 'lyria-music',
    label: 'Lyria 3 Clip Music',
    modelId: 'lyria-3-clip-preview',
    modality: 'music',
    billingTier: 'paid_key_required',
    estimatedUsdRange: '$0.05 – $0.15 / 30s track (requires billing-enabled API key)',
    capabilities: 'Generates 30-second MP3 background soundtrack and lyrics from text or image prompt.',
  },
  'gemini-script': {
    id: 'gemini-script',
    label: 'Gemini 4 Hydrogen Scriptwriter',
    modelId: 'gemini-4-hydrogen',
    modality: 'text',
    billingTier: 'free_tier',
    estimatedUsdRange: 'Included on free-tier GEMINI_API_KEY',
    capabilities: 'Bilingual scripts, scene-by-scene storyboards, character guides, and timeline cues.',
  },
  'local-canvas-editor': {
    id: 'local-canvas-editor',
    label: 'Browser HTML5 Canvas & SRT Studio',
    modelId: 'local-canvas-v1',
    modality: 'local',
    billingTier: 'free_tier',
    estimatedUsdRange: '$0.00 (100% local in browser/server)',
    capabilities: 'Zero-cost crop, resize, subtitle (.srt) compilation, and PPTX storyboard export.',
  },
};

export function estimateCreativeGenerationCost(
  provider: CreativeProviderId,
  params?: { count?: number; durationSec?: number }
): CreativeCostEstimate {
  const meta = CREATIVE_PROVIDERS[provider];
  const count = Math.max(1, params?.count ?? 1);
  return {
    provider,
    modelId: meta.modelId,
    billingTier: meta.billingTier,
    estimatedUsdRange: meta.estimatedUsdRange,
    summary:
      meta.billingTier === 'paid_key_required'
        ? `${meta.label} (${meta.modelId}) requires a billing-enabled GEMINI_API_KEY and explicit user confirmation before executing (${count} item).`
        : `${meta.label} runs on standard free-tier key or locally.`,
    requiresPaidKeyConfirmation: meta.billingTier === 'paid_key_required',
  };
}

export function checkCreativePromptSafety(prompt: string): {
  allowed: boolean;
  reason?: string;
} {
  const clean = prompt.trim();
  if (!clean) {
    return { allowed: false, reason: 'Creative prompt cannot be empty.' };
  }

  // Enforce copyright / living artist imitation & deceptive deepfake guardrails
  if (/\b(?:deepfake|non-consensual|impersonate real person|forge signature|remove watermark)\b/i.test(clean)) {
    return {
      allowed: false,
      reason: 'Blocked request: deepfake impersonation, watermark removal, or forgery is not permitted.',
    };
  }
  if (/\bin the exact style of\b/i.test(clean) && !/\b(18\d\d|renaissance|baroque|watercolor|minimalist|cyberpunk|flat vector|pixar-inspired)\b/i.test(clean)) {
    return {
      allowed: false,
      reason:
        'Describe concrete visual attributes (lighting, medium, palette, composition) instead of requesting exact imitation of a specific artist.',
    };
  }
  return { allowed: true };
}

function formatSrtTimestamp(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function buildSrtSubtitles(scenes: CreativeStoryboardScene[]): string {
  if (!scenes || scenes.length === 0) return '';
  let cursor = 0;
  return scenes
    .map((scene, idx) => {
      const start = Number.isFinite(scene.startSec) ? scene.startSec : cursor;
      const dur = Math.max(1, Number(scene.durationSec) || 5);
      const end = Number.isFinite(scene.endSec) && scene.endSec > start ? scene.endSec : start + dur;
      cursor = end;
      const line = (scene.narrationText || scene.dialogueText || scene.title).trim();
      return `${idx + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${line}\n`;
    })
    .join('\n');
}

export function validateMediaBytes(
  bytes: Uint8Array,
  expected: 'image' | 'video' | 'audio'
): { valid: boolean; detectedFormat: string; error?: string } {
  if (!bytes || bytes.length < 12) {
    return { valid: false, detectedFormat: 'empty', error: 'Generated media buffer is too small or empty.' };
  }

  if (expected === 'image') {
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp =
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    if (isPng) return { valid: true, detectedFormat: 'png' };
    if (isJpg) return { valid: true, detectedFormat: 'jpeg' };
    if (isWebp) return { valid: true, detectedFormat: 'webp' };
    return { valid: false, detectedFormat: 'unknown_image', error: 'Invalid PNG/JPEG/WEBP image signature.' };
  }

  if (expected === 'video') {
    // ISO Base Media / MP4: bytes 4..7 == 'ftyp'
    const ftyp =
      bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    const webm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    if (ftyp) return { valid: true, detectedFormat: 'mp4' };
    if (webm) return { valid: true, detectedFormat: 'webm' };
    return { valid: false, detectedFormat: 'unknown_video', error: 'Invalid MP4/WEBM container header.' };
  }

  // audio: WAV (RIFF....WAVE), MP3 (ID3 or MPEG frame sync), OGG (OggS)
  const isWav =
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45;
  const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  const isMp3Sync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  const isOgg = bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;

  if (isWav) return { valid: true, detectedFormat: 'wav' };
  if (isId3 || isMp3Sync) return { valid: true, detectedFormat: 'mp3' };
  if (isOgg) return { valid: true, detectedFormat: 'ogg' };
  return { valid: false, detectedFormat: 'unknown_audio', error: 'Invalid WAV/MP3/OGG audio signature.' };
}

export function recoverInterruptedCreativeAssets(project: CreativeProject): CreativeProject {
  let changed = false;
  const assets: CreativeAsset[] = project.assets.map((asset) => {
    if (!asset.validated && asset.status === 'ready') {
      changed = true;
      return {
        ...asset,
        status: 'interrupted',
        error: asset.error || 'Unverified asset recovered as interrupted.',
      };
    }
    return asset;
  });
  return changed ? { ...project, assets, updatedAt: new Date().toISOString() } : project;
}
