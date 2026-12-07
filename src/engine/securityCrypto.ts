import crypto from 'node:crypto';
import path from 'node:path';
import { scanAndroidManifestOrGradle } from './securityPosture';
import { SecurityFinding } from './types';

// In-memory 256-bit fallback key if OMEGAX_VAULT_KEY is unset (never hardcoded, never written to disk)
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32);

function getVaultKey(): Buffer {
  const configured = process.env.OMEGAX_VAULT_KEY?.trim();
  if (configured) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  return EPHEMERAL_FALLBACK_KEY;
}

export function computeSha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function encryptSensitiveText(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitiveText(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    return payload;
  }
  try {
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const data = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '[Encrypted record — key mismatch]';
  }
}

export function resolveSafeWorkspacePath(baseDir: string, relativePath: string): string {
  const cleanRel = relativePath.replace(/^\/+/, '').trim();
  const normalizedBase = path.resolve(baseDir);
  const resolved = path.resolve(normalizedBase, cleanRel);

  if (resolved !== normalizedBase && !resolved.startsWith(normalizedBase + path.sep)) {
    throw new Error('Access denied: path escapes workspace root.');
  }

  const segments = cleanRel.split(/[\\/]/);
  if (
    segments.some(
      (s) =>
        s === 'node_modules' ||
        s === '.git' ||
        s === '.omegax-data' ||
        s.startsWith('.env')
    )
  ) {
    throw new Error('Access denied: protected directory or environment file.');
  }

  return resolved;
}

export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowMs: number): {
    allowed: boolean;
    remaining: number;
    retryAfterMs: number;
  } {
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (prev.length >= maxRequests) {
      const oldest = prev[0] ?? now;
      this.hits.set(key, prev);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs: Math.max(1000, windowMs - (now - oldest)),
      };
    }
    prev.push(now);
    this.hits.set(key, prev);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - prev.length),
      retryAfterMs: 0,
    };
  }
}

export function timingSafeTokenMatch(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const hashA = crypto.createHash('sha256').update(provided).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function createSignedBackupEnvelope(payload: unknown): {
  envelopeJson: string;
  sha256: string;
} {
  const serialized = JSON.stringify(payload);
  const sha256 = computeSha256Hex(serialized);
  const hmac = crypto.createHmac('sha256', getVaultKey()).update(serialized).digest('hex');
  const envelope = {
    schema: 'omegax-backup-v1',
    createdAt: new Date().toISOString(),
    sha256,
    hmac,
    payload,
  };
  return {
    envelopeJson: JSON.stringify(envelope, null, 2),
    sha256,
  };
}

export function verifySignedBackupEnvelope(envelopeJson: string): {
  valid: boolean;
  sha256?: string;
  hmacVerified: boolean;
  reason?: string;
} {
  try {
    const parsed = JSON.parse(envelopeJson) as {
      schema?: string;
      sha256?: string;
      hmac?: string;
      payload?: unknown;
    };
    if (!parsed || parsed.schema !== 'omegax-backup-v1' || !parsed.payload || !parsed.sha256) {
      return { valid: false, hmacVerified: false, reason: 'Invalid backup envelope schema.' };
    }
    const recomputedSha = computeSha256Hex(JSON.stringify(parsed.payload));
    if (recomputedSha !== parsed.sha256) {
      return {
        valid: false,
        sha256: recomputedSha,
        hmacVerified: false,
        reason: 'Backup checksum mismatch — payload may have been modified or corrupted.',
      };
    }
    const expectedHmac = crypto
      .createHmac('sha256', getVaultKey())
      .update(JSON.stringify(parsed.payload))
      .digest('hex');
    const hmacVerified = Boolean(parsed.hmac && timingSafeTokenMatch(parsed.hmac, expectedHmac));
    return {
      valid: true,
      sha256: recomputedSha,
      hmacVerified,
    };
  } catch (err) {
    return {
      valid: false,
      hmacVerified: false,
      reason: err instanceof Error ? err.message : 'Unable to parse backup JSON.',
    };
  }
}

export function scanSourceContent(filePath: string, content: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const lines = content.split(/\r?\n/);

  const rules: Array<{
    id: string;
    severity: SecurityFinding['severity'];
    category: string;
    pattern: RegExp;
    title: string;
    remediation: string;
    clientOnly?: boolean;
  }> = [
    {
      id: 'secret-literal',
      severity: 'high',
      category: 'Credential Exposure',
      pattern: /(?:AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})/,
      title: 'Potential hardcoded API key or token literal',
      remediation: 'Move credentials to server-side environment variables (process.env).',
    },
    {
      id: 'dom-xss',
      severity: 'high',
      category: 'Unsafe HTML Rendering',
      pattern: /\bdangerouslySetInnerHTML\b|\binnerHTML\s*=/,
      title: 'Direct HTML injection sink detected',
      remediation: 'Render text using safe React JSX bindings rather than raw HTML insertion.',
    },
    {
      id: 'dynamic-eval',
      severity: 'high',
      category: 'Dynamic Code Execution',
      pattern: /\beval\s*\(|new\s+Function\s*\(/,
      title: 'Dynamic script evaluation detected',
      remediation: 'Replace dynamic evaluation with a safe bounded parser.',
    },
    {
      id: 'shell-exec',
      severity: 'medium',
      category: 'Command Execution Surface',
      pattern: /\bchild_process\b|\bexecSync\s*\(|\bspawn\s*\([^)]*shell\s*:\s*true/,
      title: 'Shell command execution surface detected',
      remediation: 'Avoid passing untrusted input to shell commands; prefer pure TypeScript APIs.',
    },
    {
      id: 'client-env',
      severity: 'medium',
      category: 'Client Environment Boundary',
      pattern: /process\.env\.GEMINI_API_KEY/,
      title: 'GEMINI_API_KEY reference inside client component',
      remediation: 'Keep GEMINI_API_KEY references strictly in server-side modules.',
      clientOnly: true,
    },
  ];

  const isClientFile =
    filePath.startsWith('src/components/') ||
    filePath === 'src/App.tsx' ||
    filePath === 'src/main.tsx';

  lines.forEach((line, idx) => {
    for (const rule of rules) {
      if (rule.clientOnly && !isClientFile) continue;
      if (filePath.includes('securityCrypto.ts')) continue;
      if (rule.pattern.test(line)) {
        findings.push({
          id: `${rule.id}-${filePath}-${idx + 1}`,
          severity: rule.severity,
          category: rule.category,
          location: `${filePath}:${idx + 1}`,
          title: rule.title,
          evidence: line.trim().slice(0, 120),
          remediation: rule.remediation,
        });
      }
    }
  });

  if (filePath.toLowerCase().endsWith('.xml') || filePath.toLowerCase().includes('gradle')) {
    findings.push(...scanAndroidManifestOrGradle(filePath, content));
  }

  return findings;
}

export function extractCodeSymbols(content: string): Array<{ kind: string; name: string; line: number }> {
  const symbols: Array<{ kind: string; name: string; line: number }> = [];
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const fnMatch = /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)/.exec(line);
    if (fnMatch) {
      symbols.push({ kind: 'function', name: fnMatch[1], line: idx + 1 });
    }
    const clsMatch = /(?:export\s+)?class\s+([A-Za-z0-9_]+)/.exec(line);
    if (clsMatch) {
      symbols.push({ kind: 'class', name: clsMatch[1], line: idx + 1 });
    }
    const ifaceMatch = /(?:export\s+)?(?:interface|type)\s+([A-Za-z0-9_]+)/.exec(line);
    if (ifaceMatch) {
      symbols.push({ kind: 'type', name: ifaceMatch[1], line: idx + 1 });
    }
  });

  return symbols;
}

