import {
  AndroidAnalysisReport,
  ArchitectureSummary,
  CodeQualityFinding,
  CodingWorkflowStage,
  StackTraceAnalysis,
  StackTraceFrame,
  SupportedCodeLanguage,
} from './types';

export const SUPPORTED_LANGUAGES: SupportedCodeLanguage[] = [
  'kotlin',
  'java',
  'python',
  'javascript',
  'typescript',
  'cpp',
  'html',
  'css',
  'sql',
];

export const CODING_WORKFLOW_STAGES: Array<{ id: CodingWorkflowStage; label: string }> = [
  { id: 'understand', label: '1. Understand' },
  { id: 'inspect', label: '2. Inspect' },
  { id: 'plan', label: '3. Plan' },
  { id: 'generate', label: '4. Generate' },
  { id: 'apply', label: '5. Apply' },
  { id: 'build', label: '6. Build' },
  { id: 'test', label: '7. Test' },
  { id: 'verify', label: '8. Verify' },
  { id: 'report', label: '9. Report' },
];

export function detectCodeLanguage(filePath: string, content = ''): SupportedCodeLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.kt') || lower.endsWith('.kts')) return 'kotlin';
  if (lower.endsWith('.java')) return 'java';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs')) return 'javascript';
  if (lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.hpp') || lower.endsWith('.h')) return 'cpp';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.sql')) return 'sql';

  // Fallback content heuristics
  if (/\b@Composable\b|\bfun\s+\w+\s*\(/.test(content)) return 'kotlin';
  if (/\bpublic\s+class\b|\bSystem\.out\.println\b/.test(content)) return 'java';
  if (/\bdef\s+\w+\s*\(|\bimport\s+\w+\s*$/m.test(content)) return 'python';
  if (/#include\s+<|std::/.test(content)) return 'cpp';
  if (/\bSELECT\b[\s\S]+\bFROM\b/i.test(content)) return 'sql';
  return 'other';
}

export function extractMultiLanguageSymbols(
  filePath: string,
  content: string
): Array<{ kind: string; name: string; line: number; language: SupportedCodeLanguage }> {
  const language = detectCodeLanguage(filePath, content);
  const lines = content.split(/\r?\n/);
  const symbols: Array<{ kind: string; name: string; line: number; language: SupportedCodeLanguage }> = [];

  lines.forEach((line, idx) => {
    const ln = idx + 1;
    if (language === 'typescript' || language === 'javascript' || language === 'other') {
      const fn = /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)/.exec(line);
      if (fn) symbols.push({ kind: 'function', name: fn[1], line: ln, language });
      const cls = /(?:export\s+)?class\s+([A-Za-z0-9_]+)/.exec(line);
      if (cls) symbols.push({ kind: 'class', name: cls[1], line: ln, language });
      const typ = /(?:export\s+)?(?:interface|type)\s+([A-Za-z0-9_]+)/.exec(line);
      if (typ) symbols.push({ kind: 'type', name: typ[1], line: ln, language });
    } else if (language === 'kotlin') {
      const fn = /\bfun\s+([A-Za-z0-9_]+)/.exec(line);
      if (fn) symbols.push({ kind: 'fun', name: fn[1], line: ln, language });
      const cls = /\b(?:class|interface|object|data\s+class)\s+([A-Za-z0-9_]+)/.exec(line);
      if (cls) symbols.push({ kind: 'class', name: cls[1], line: ln, language });
    } else if (language === 'java') {
      const cls = /\b(?:class|interface|enum)\s+([A-Za-z0-9_]+)/.exec(line);
      if (cls) symbols.push({ kind: 'class', name: cls[1], line: ln, language });
      const m = /(?:public|private|protected)\s+(?:static\s+)?[\w<>[\]]+\s+([A-Za-z0-9_]+)\s*\(/.exec(line);
      if (m) symbols.push({ kind: 'method', name: m[1], line: ln, language });
    } else if (language === 'python') {
      const fn = /^(?:async\s+)?def\s+([A-Za-z0-9_]+)/.exec(line.trim());
      if (fn) symbols.push({ kind: 'def', name: fn[1], line: ln, language });
      const cls = /^class\s+([A-Za-z0-9_]+)/.exec(line.trim());
      if (cls) symbols.push({ kind: 'class', name: cls[1], line: ln, language });
    } else if (language === 'cpp') {
      const cls = /\b(?:class|struct)\s+([A-Za-z0-9_]+)/.exec(line);
      if (cls) symbols.push({ kind: 'struct/class', name: cls[1], line: ln, language });
    } else if (language === 'sql') {
      const tbl = /CREATE\s+(?:TABLE|VIEW|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."]+)/i.exec(line);
      if (tbl) symbols.push({ kind: 'sql_object', name: tbl[1], line: ln, language });
    }
  });

  return symbols;
}

export function analyzeCodeQuality(filePath: string, content: string): CodeQualityFinding[] {
  const findings: CodeQualityFinding[] = [];
  const lines = content.split(/\r?\n/);

  // 1. Detect duplicate significant code lines (repeated >= 3 times)
  const lineCounts = new Map<string, { count: number; firstLine: number }>();
  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (trimmed.length < 36 || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('import ')) {
      return;
    }
    const existing = lineCounts.get(trimmed);
    if (existing) {
      existing.count += 1;
    } else {
      lineCounts.set(trimmed, { count: 1, firstLine: idx + 1 });
    }
  });

  for (const [snippet, info] of lineCounts.entries()) {
    if (info.count >= 3) {
      findings.push({
        id: `dup-${filePath}-${info.firstLine}`,
        severity: 'low',
        kind: 'duplication',
        location: `${filePath}:${info.firstLine}`,
        title: `Repeated identical statement (${info.count} occurrences)`,
        suggestion: `Consider extracting shared logic for "${snippet.slice(0, 60)}" into a reusable helper.`,
      });
    }
  }

  // 2. Detect nested loop O(n^2) performance hotspot heuristic
  let loopDepth = 0;
  let braceBalance = 0;
  const loopDepthStack: number[] = [];
  lines.forEach((line, idx) => {
    const isLoop = /\b(for|while)\s*\(/.test(line) || /\.forEach\s*\(|\.map\s*\(/.test(line);
    if (isLoop) {
      loopDepth += 1;
      loopDepthStack.push(braceBalance);
      if (loopDepth >= 2) {
        findings.push({
          id: `perf-nested-${filePath}-${idx + 1}`,
          severity: 'medium',
          kind: 'performance',
          location: `${filePath}:${idx + 1}`,
          title: 'Nested iteration / potential O(n^2) hotspot',
          suggestion: 'If iterating large collections, pre-index with a Map or Set to reduce lookup complexity to O(n).',
        });
      }
    }
    for (const ch of line) {
      if (ch === '{') braceBalance += 1;
      if (ch === '}') {
        braceBalance = Math.max(0, braceBalance - 1);
        while (loopDepthStack.length > 0 && braceBalance <= loopDepthStack[loopDepthStack.length - 1]) {
          loopDepthStack.pop();
          loopDepth = Math.max(0, loopDepth - 1);
        }
      }
    }
  });

  // 3. Detect synchronous FS I/O inside async functions
  if (/\basync\s+/.test(content) && /\b(?:readFileSync|writeFileSync|readdirSync)\b/.test(content)) {
    const syncIdx = lines.findIndex((l) => /\b(?:readFileSync|writeFileSync|readdirSync)\b/.test(l));
    if (syncIdx >= 0) {
      findings.push({
        id: `perf-syncio-${filePath}-${syncIdx + 1}`,
        severity: 'medium',
        kind: 'performance',
        location: `${filePath}:${syncIdx + 1}`,
        title: 'Synchronous filesystem call inside module with async handlers',
        suggestion: 'Prefer fs.promises (readFile/writeFile) inside high-concurrency async request handlers.',
      });
    }
  }

  // 4. Empty catch blocks
  lines.forEach((line, idx) => {
    if (/catch\s*(?:\([^)]*\))?\s*\{\s*\}/.test(line)) {
      findings.push({
        id: `err-empty-catch-${filePath}-${idx + 1}`,
        severity: 'medium',
        kind: 'error_handling',
        location: `${filePath}:${idx + 1}`,
        title: 'Empty catch block silently swallows exceptions',
        suggestion: 'Log, handle, or rethrow with contextual error information.',
      });
    }
  });

  // 5. SQL string interpolation check (only flag actual SQL template literals with clause pairs)
  const sqlTemplatePattern = /`[^`]*\b(?:SELECT\s+[^`\n]+\s+FROM|INSERT\s+INTO\s+\w+|UPDATE\s+\w+\s+SET|DELETE\s+FROM\s+\w+)\b[^`]*\$\{[^`]*`/i;
  if (sqlTemplatePattern.test(content)) {
    findings.push({
      id: `sql-interp-${filePath}`,
      severity: 'high',
      kind: 'maintainability',
      location: filePath,
      title: 'Potential interpolated SQL template literal',
      suggestion: 'Use parameterized SQL queries / prepared statements instead of template interpolation.',
    });
  }

  return findings.slice(0, 12);
}

export function parseStackTrace(traceText: string): StackTraceAnalysis {
  const lines = traceText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const frames: StackTraceFrame[] = [];
  let runtime: StackTraceAnalysis['runtime'] = 'unknown';
  let errorType = 'Error';
  let message = lines[0] ?? 'Unknown error';

  if (lines.some((l) => l.startsWith('Traceback (most recent call last)'))) {
    runtime = 'python';
    const lastLine = lines[lines.length - 1] ?? '';
    const pyErr = /^([A-Za-z0-9_.]+Error|Exception):\s*(.*)$/.exec(lastLine);
    if (pyErr) {
      errorType = pyErr[1];
      message = pyErr[2] || lastLine;
    }
    for (const l of lines) {
      const m = /^File\s+"([^"]+)",\s+line\s+(\d+),\s+in\s+(.+)$/.exec(l);
      if (m) {
        frames.push({ raw: l, file: m[1], line: Number(m[2]), symbol: m[3] });
      }
    }
  } else if (lines.some((l) => /\.kt:\d+|\.java:\d+|Exception in thread|NullPointerException/.test(l))) {
    runtime = 'jvm_kotlin';
    const jvmHead = /^([A-Za-z0-9_.$]+(?:Exception|Error)):\s*(.*)$/.exec(lines[0] ?? '');
    if (jvmHead) {
      errorType = jvmHead[1];
      message = jvmHead[2] || lines[0];
    }
    for (const l of lines) {
      const m = /^at\s+([\w.$<>]+)\(([^:)]+):(\d+)\)/.exec(l);
      if (m) {
        frames.push({ raw: l, symbol: m[1], file: m[2], line: Number(m[3]) });
      }
    }
  } else {
    runtime = 'node_ts';
    const nodeHead = /^([A-Za-z0-9_]+(?:Error|Exception)):\s*(.*)$/.exec(lines[0] ?? '');
    if (nodeHead) {
      errorType = nodeHead[1];
      message = nodeHead[2] || lines[0];
    }
    for (const l of lines) {
      const m = /^at\s+(?:(.+?)\s+\()?([^():\s]+(?:\.[a-z]+)):(\d+):(\d+)\)?$/.exec(l);
      if (m) {
        frames.push({ raw: l, symbol: m[1], file: m[2], line: Number(m[3]) });
      }
    }
  }

  const lowerMsg = `${errorType} ${message}`.toLowerCase();
  let rootCauseHint = 'Inspect the top application frame above to verify nullability, argument types, and boundaries.';
  const suggestedFixSteps: string[] = [];

  if (/cannot read propert|undefined|nullpointer|nonetype/.test(lowerMsg)) {
    rootCauseHint = 'Null or undefined dereference before checking object availability.';
    suggestedFixSteps.push('Add explicit null/undefined guard or optional chaining before accessing member.');
    suggestedFixSteps.push('Verify upstream producer returns an initialized object on empty/error paths.');
  } else if (/econnrefused|timeout|network|socket/.test(lowerMsg)) {
    rootCauseHint = 'Network or upstream service connection failure/timeout.';
    suggestedFixSteps.push('Check service availability, port configuration, and bounded retry/timeout policy.');
  } else if (/enoent|no such file|filenotfound/.test(lowerMsg)) {
    rootCauseHint = 'Missing file or incorrect relative path resolution.';
    suggestedFixSteps.push('Verify path.resolve base directory and ensure parent directory exists before reading/writing.');
  } else if (/syntaxerror|unexpected token|indentationerror/.test(lowerMsg)) {
    rootCauseHint = 'Syntax or serialization format mismatch (e.g., invalid JSON or unclosed delimiter).';
    suggestedFixSteps.push('Validate payload or source syntax at the flagged line before parsing.');
  }

  if (frames[0]?.file) {
    suggestedFixSteps.unshift(`Inspect ${frames[0].file}${frames[0].line ? `:${frames[0].line}` : ''} first.`);
  }

  return {
    runtime,
    errorType,
    message,
    frames: frames.slice(0, 12),
    rootCauseHint,
    suggestedFixSteps,
  };
}

export function analyzeAndroidArtifacts(filePath: string, content: string): AndroidAnalysisReport {
  const lower = filePath.toLowerCase();
  const isKotlin = lower.endsWith('.kt');
  const isGradle = lower.endsWith('build.gradle') || lower.endsWith('build.gradle.kts');
  const isManifest = lower.endsWith('androidmanifest.xml');

  if (!isKotlin && !isGradle && !isManifest) {
    return {
      isAndroidFile: false,
      artifactType: 'none',
      detectedFeatures: [],
      permissionsFound: [],
      recommendations: [],
      apkGenerationNote:
        'This web runtime cannot compile or distribute APK binaries directly because Android SDK/Gradle build tools are absent.',
    };
  }

  const detectedFeatures: string[] = [];
  const permissionsFound: string[] = [];
  const recommendations: string[] = [];

  if (isKotlin) {
    if (/@Composable/.test(content)) detectedFeatures.push('Jetpack Compose UI');
    if (/ViewModel|StateFlow|MutableStateFlow/.test(content)) detectedFeatures.push('MVVM Reactive State');
    if (/@Entity|@Dao|RoomDatabase/.test(content)) detectedFeatures.push('Room Persistence');
    if (/AndroidKeyStore|EncryptedSharedPreferences/.test(content)) detectedFeatures.push('Android Keystore Encryption');
    if (/GlobalScope\.launch/.test(content)) {
      recommendations.push('Replace GlobalScope.launch with lifecycle-aware viewModelScope or rememberCoroutineScope.');
    }
    if (/remember\s*\{[^}]*mutableStateOf/.test(content) && !/rememberSaveable/.test(content)) {
      recommendations.push('Consider rememberSaveable for UI state that should survive configuration changes.');
    }
    return {
      isAndroidFile: true,
      artifactType: 'kotlin_compose',
      detectedFeatures,
      permissionsFound,
      recommendations,
      apkGenerationNote:
        'Kotlin/Compose source verified statically; compile locally in Android Studio / Gradle to produce an APK.',
    };
  }

  if (isGradle) {
    const deps = content.match(/(?:implementation|api|ksp|kapt)\s*\(?["']([^"']+)["']\)?/g) ?? [];
    detectedFeatures.push(`${deps.length} Gradle dependency declarations`);
    if (/compileSdk\s*=?\s*(\d+)/.exec(content)?.[1]) {
      detectedFeatures.push(`compileSdk ${/compileSdk\s*=?\s*(\d+)/.exec(content)?.[1]}`);
    }
    if (/\+\s*["']/.test(content)) {
      recommendations.push('Avoid dynamic "+" version specifiers in Gradle dependencies for reproducible builds.');
    }
    return {
      isAndroidFile: true,
      artifactType: 'gradle',
      detectedFeatures,
      permissionsFound,
      recommendations,
      apkGenerationNote:
        'Gradle dependency analysis complete; APK compilation requires Android SDK & Gradle toolchain.',
    };
  }

  // AndroidManifest.xml
  const permMatches = content.matchAll(/android:name\s*=\s*["'](android\.permission\.[A-Z0-9_]+)["']/g);
  for (const m of permMatches) {
    permissionsFound.push(m[1]);
  }
  if (/android:usesCleartextTraffic\s*=\s*["']true["']/.test(content)) {
    recommendations.push('Disable android:usesCleartextTraffic="true" in production and enforce HTTPS.');
  }
  if (/android:exported\s*=\s*["']true["']/.test(content)) {
    recommendations.push('Verify intent-filter restrictions on exported Android components.');
  }

  return {
    isAndroidFile: true,
    artifactType: 'manifest',
    detectedFeatures: ['AndroidManifest Permission Audit'],
    permissionsFound,
    recommendations,
    apkGenerationNote:
      'Manifest audited statically; no unverified APK link is generated in this web container.',
  };
}

export function summarizeWorkspaceArchitecture(
  files: Array<{ path: string; content: string }>,
  packageJsonContent?: string
): ArchitectureSummary {
  const languages: Record<string, number> = {};
  const areaMap = new Map<string, string[]>();
  let edgeCount = 0;

  for (const f of files) {
    const lang = detectCodeLanguage(f.path, f.content);
    languages[lang] = (languages[lang] ?? 0) + 1;

    const parts = f.path.split('/');
    const area = parts.length > 1 ? `${parts[0]}/${parts[1] ?? ''}`.replace(/\/$/, '') : 'root';
    const list = areaMap.get(area) ?? [];
    list.push(f.path);
    areaMap.set(area, list);

    const imports = f.content.match(/^\s*import\s+.*from\s+['"][^'"]+['"]/gm);
    edgeCount += imports?.length ?? 0;
  }

  const modules = Array.from(areaMap.entries())
    .map(([area, list]) => ({
      area,
      fileCount: list.length,
      sampleFiles: list.slice(0, 4),
    }))
    .sort((a, b) => b.fileCount - a.fileCount);

  let topDependencies: string[] = [];
  if (packageJsonContent) {
    try {
      const pkg = JSON.parse(packageJsonContent) as { dependencies?: Record<string, string> };
      topDependencies = Object.keys(pkg.dependencies ?? {}).slice(0, 12);
    } catch {
      // Ignore malformed package.json
    }
  }

  return {
    totalFiles: files.length,
    languages,
    modules,
    topDependencies,
    edgeCount,
  };
}

export function generateUnitTestScaffold(
  filePath: string,
  content: string,
  symbols: Array<{ kind: string; name: string; line: number }>
): { language: SupportedCodeLanguage; testFileName: string; testCode: string } {
  const language = detectCodeLanguage(filePath, content);
  const baseName = (filePath.split('/').pop() || 'module').replace(/\.[^.]+$/, '');
  const fnNames = symbols
    .filter((s) => s.kind === 'function' || s.kind === 'fun' || s.kind === 'def' || s.kind === 'method')
    .map((s) => s.name)
    .slice(0, 4);

  if (language === 'kotlin') {
    const methods = fnNames.length > 0 ? fnNames : ['sampleBehavior'];
    const body = methods
      .map(
        (fn) => `    @Test\n    fun \`${fn} handles valid and edge inputs\`() {\n        // Arrange & Act: invoke ${fn}(...)\n        assertTrue(true)\n    }`
      )
      .join('\n\n');
    return {
      language,
      testFileName: `${baseName}Test.kt`,
      testCode: `import org.junit.Assert.assertTrue\nimport org.junit.Test\n\nclass ${baseName}Test {\n${body}\n}\n`,
    };
  }

  if (language === 'python') {
    const funcs = fnNames.length > 0 ? fnNames : ['sample_behavior'];
    const body = funcs
      .map((fn) => `def test_${fn}():\n    # Verify ${fn} expected output\n    assert True\n`)
      .join('\n');
    return {
      language,
      testFileName: `test_${baseName}.py`,
      testCode: `import pytest\n\n${body}`,
    };
  }

  const tsFuncs = fnNames.length > 0 ? fnNames : ['targetFunction'];
  const importsLine =
    fnNames.length > 0
      ? `import { ${tsFuncs.join(', ')} } from './${baseName}';\n`
      : '';
  const body = tsFuncs
    .map(
      (fn) =>
        `test('${fn} verifies expected contract and edge cases', () => {\n  assert.equal(typeof ${fnNames.length > 0 ? fn : `'${fn}'`}, '${fnNames.length > 0 ? 'function' : 'string'}');\n});`
    )
    .join('\n\n');

  return {
    language,
    testFileName: `${baseName}.test.ts`,
    testCode: `import test from 'node:test';\nimport assert from 'node:assert/strict';\n${importsLine}\n${body}\n`,
  };
}
