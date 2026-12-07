import { DependencyRiskFinding, SecurityFinding } from './types';

export function scanAndroidManifestOrGradle(filePath: string, content: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const lower = filePath.toLowerCase();

  if (lower.endsWith('androidmanifest.xml') || content.includes('<manifest')) {
    if (/android:usesCleartextTraffic\s*=\s*"true"/i.test(content)) {
      findings.push({
        id: `android-cleartext-${filePath}`,
        severity: 'high',
        category: 'Android Transport Security',
        location: filePath,
        title: 'Android cleartext HTTP traffic enabled (usesCleartextTraffic="true")',
        evidence: 'android:usesCleartextTraffic="true"',
        remediation: 'Set android:usesCleartextTraffic="false" and enforce HTTPS via Network Security Config.',
      });
    }
    if (/android:debuggable\s*=\s*"true"/i.test(content)) {
      findings.push({
        id: `android-debuggable-${filePath}`,
        severity: 'high',
        category: 'Android Build Hardening',
        location: filePath,
        title: 'Debuggable flag enabled in AndroidManifest',
        evidence: 'android:debuggable="true"',
        remediation: 'Remove android:debuggable="true" from manifest and rely on debug buildType only.',
      });
    }
    if (/android:allowBackup\s*=\s*"true"/i.test(content)) {
      findings.push({
        id: `android-backup-${filePath}`,
        severity: 'medium',
        category: 'Android Data Protection',
        location: filePath,
        title: 'ADB device backup allowed (allowBackup="true")',
        evidence: 'android:allowBackup="true"',
        remediation: 'Set android:allowBackup="false" or configure strict dataExtractionRules.',
      });
    }
    if (/android:exported\s*=\s*"true"/i.test(content) && !/android:permission\s*=/i.test(content)) {
      findings.push({
        id: `android-exported-${filePath}`,
        severity: 'medium',
        category: 'Android Component Exposure',
        location: filePath,
        title: 'Exported Android component without explicit permission guard',
        evidence: 'android:exported="true" without android:permission',
        remediation: 'Restrict exported="false" unless external launch is required, or protect with signature permission.',
      });
    }
    const dangerousPerms = ['READ_SMS', 'SYSTEM_ALERT_WINDOW', 'REQUEST_INSTALL_PACKAGES', 'ACCESS_BACKGROUND_LOCATION'];
    for (const perm of dangerousPerms) {
      if (content.includes(perm)) {
        findings.push({
          id: `android-perm-${perm}-${filePath}`,
          severity: 'medium',
          category: 'Android Least Privilege',
          location: filePath,
          title: `High-privilege Android permission requested: ${perm}`,
          evidence: `uses-permission ${perm}`,
          remediation: 'Ensure runtime consent flow, clear user rationale, and least-privilege alternative.',
        });
      }
    }
  }

  if (lower.includes('build.gradle') || lower.includes('gradle')) {
    if (/(?:storePassword|keyPassword)\s*(?:=|:)\s*["'][^"']+["']/i.test(content)) {
      findings.push({
        id: `android-signing-secret-${filePath}`,
        severity: 'high',
        category: 'Gradle Signing Secret',
        location: filePath,
        title: 'Hardcoded keystore or signing password in Gradle script',
        evidence: 'storePassword/keyPassword string literal',
        remediation: 'Read keystore credentials from gradle.properties (gitignored) or CI environment variables.',
      });
    }
  }

  return findings;
}

export function auditPackageDependencies(packageJsonContent: string): DependencyRiskFinding[] {
  const findings: DependencyRiskFinding[] = [];
  try {
    const parsed = JSON.parse(packageJsonContent) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const combined: Array<[string, string, boolean]> = [
      ...Object.entries(parsed.dependencies ?? {}).map(([k, v]) => [k, v, false] as [string, string, boolean]),
      ...Object.entries(parsed.devDependencies ?? {}).map(([k, v]) => [k, v, true] as [string, string, boolean]),
    ];

    for (const [pkg, version, isDev] of combined) {
      if (/^(?:\*|latest|https?:|git\+|file:)/i.test(version.trim())) {
        findings.push({
          packageName: pkg,
          versionSpec: version,
          risk: 'high',
          reason: 'Unpinned wildcard or remote URL dependency specifier creates supply-chain drift risk.',
        });
      } else if (!version.startsWith('^') && !version.startsWith('~') && !/^\d/.test(version)) {
        findings.push({
          packageName: pkg,
          versionSpec: version,
          risk: 'medium',
          reason: 'Non-standard version range; pin to verified semver range.',
        });
      } else {
        findings.push({
          packageName: pkg,
          versionSpec: version,
          risk: 'info',
          reason: `${isDev ? 'Dev' : 'Runtime'} semver dependency pinned (${version}).`,
        });
      }
    }
  } catch {
    findings.push({
      packageName: 'package.json',
      versionSpec: 'invalid',
      risk: 'high',
      reason: 'Unable to parse package.json manifest.',
    });
  }
  return findings;
}

export function inspectPromptInjection(untrustedText: string): {
  safe: boolean;
  flaggedPatterns: string[];
  sanitizedText: string;
} {
  const rules: Array<{ label: string; pattern: RegExp }> = [
    { label: 'Override prior instructions', pattern: /ignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?/gi },
    { label: 'System prompt exfiltration request', pattern: /(?:reveal|print|dump|leak|show)\s+(?:your\s+)?(?:system\s+prompt|api\s+key|environment\s+variables?|process\.env)/gi },
    { label: 'Control token injection', pattern: /(?:<\|im_start\|>|<\|im_end\|>|\[SYSTEM\]|###\s*SYSTEM|<system>)/gi },
    { label: 'Markdown image URL exfiltration', pattern: /!\[[^\]]*\]\(https?:\/\/[^)]*(?:token|secret|key|prompt)=/gi },
    { label: 'Jailbreak role hijack', pattern: /you\s+are\s+now\s+(?:DAN|unrestricted|jailbroken|developer\s+mode)/gi },
  ];

  const flaggedPatterns: string[] = [];
  let sanitized = untrustedText;
  for (const rule of rules) {
    if (rule.pattern.test(untrustedText)) {
      flaggedPatterns.push(rule.label);
      sanitized = sanitized.replace(rule.pattern, '[blocked-injection-pattern]');
    }
  }

  return {
    safe: flaggedPatterns.length === 0,
    flaggedPatterns,
    sanitizedText: sanitized,
  };
}
