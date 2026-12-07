import {
  ComputerActionType,
  ComputerActionVerification,
  ComputerApprovalCategory,
  ComputerRiskLevel,
  ComputerSessionSnapshot,
  ComputerUseStep,
  ComputerUseTask,
} from './types';

export const SUPPORTED_SANDBOX_URLS = [
  {
    url: 'sandbox://browser-form',
    label: 'OMEGAX Form & Workflow Sandbox',
    description: 'Interactive project intake form with live buttons, text inputs, menu tabs, and confirmation state.',
  },
  {
    url: 'sandbox://file-dashboard',
    label: 'OMEGAX Workspace Console Sandbox',
    description: 'Interactive browser dashboard with filter menus, scroll log, and action buttons.',
  },
  {
    url: 'sandbox://checkout-approval-demo',
    label: 'Approval Gate Checkout & Publish Demo',
    description: 'Demonstrates mandatory human approval before purchase, publish, send, delete, or security changes.',
  },
] as const;

export const SANDBOX_URL_SET = new Set<string>(SUPPORTED_SANDBOX_URLS.map((s) => s.url));

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  // IPv4 literal checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // IPv6 local/ULA
  if (host.startsWith('fe80:') || host.startsWith('fc00:') || host.startsWith('fd')) {
    return true;
  }
  return false;
}

export function validateComputerTargetUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  isSandbox?: boolean;
  reason?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Target URL is required.' };
  }

  if (trimmed.startsWith('sandbox://')) {
    if (SANDBOX_URL_SET.has(trimmed)) {
      return { valid: true, normalizedUrl: trimmed, isSandbox: true };
    }
    return {
      valid: false,
      reason: `Unsupported sandbox target "${trimmed}". Choose one of the registered sandbox:// environments.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL format. Provide an https:// URL or sandbox:// target.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      reason: `Blocked unsafe protocol "${parsed.protocol}". Only https://, http://, and sandbox:// targets are allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      reason: 'Blocked URL containing embedded credentials.',
    };
  }

  if (isPrivateOrLocalHostname(parsed.hostname)) {
    return {
      valid: false,
      reason: `Blocked SSRF access to private/loopback/metadata host "${parsed.hostname}".`,
    };
  }

  return { valid: true, normalizedUrl: parsed.toString(), isSandbox: false };
}

export function detectUnsupportedDesktopGoal(goal: string): string | null {
  const trimmed = goal.trim();
  if (!trimmed) return null;

  const desktopPatterns = [
    /\b(photoshop|illustrator|premiere|after effects|blender|excel desktop|ms word|powerpoint desktop|outlook desktop|whatsapp desktop|telegram desktop|finder|windows explorer|registry|regedit|system settings|control panel|macos|windows os|desktop icon|native desktop app|xcode|android studio window|steam)\b/i,
    /\b(click on desktop|open desktop app|minimize all windows|switch desktop window)\b/i,
  ];

  if (desktopPatterns.some((pat) => pat.test(trimmed))) {
    return 'Native OS desktop window automation (GUI clicking outside headless Chromium / sandboxed workspace) is unsupported in this Linux web runtime because no desktop display server, Accessibility API, or OS window controller (xdotool/wmctrl) is available. Supported environments: headless Chromium web workflows, .omegax-workspace/ files, and Coding Assistant.';
  }

  return null;
}

export function classifyComputerActionRisk(params: {
  action: ComputerActionType;
  targetLabel?: string;
  targetSelector?: string;
  textInput?: string;
  url?: string;
  filePath?: string;
}): {
  riskLevel: ComputerRiskLevel;
  requiresApproval: boolean;
  approvalCategory?: ComputerApprovalCategory;
  reason?: string;
} {
  if (params.action === 'unsupported_desktop') {
    return {
      riskLevel: 'unsupported',
      requiresApproval: false,
      reason: 'Native desktop GUI automation is unsupported in this container runtime.',
    };
  }

  if (params.action === 'delete_file') {
    return {
      riskLevel: 'requires_approval',
      requiresApproval: true,
      approvalCategory: 'delete_file',
      reason: 'Deleting files is destructive and requires explicit human approval.',
    };
  }

  if (params.url) {
    const check = validateComputerTargetUrl(params.url);
    if (!check.valid) {
      return {
        riskLevel: 'blocked',
        requiresApproval: false,
        reason: check.reason || 'Blocked unsafe target URL.',
      };
    }
  }

  const combinedText = [params.targetLabel, params.targetSelector, params.textInput]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/\b(pay|buy|purchase|checkout|place order|confirm order|subscribe|billing|payment)\b/i.test(combinedText)) {
    return {
      riskLevel: 'requires_approval',
      requiresApproval: true,
      approvalCategory: 'make_purchase',
      reason: 'Purchasing or payment submission requires explicit human approval.',
    };
  }

  if (/\b(send|email|message|dm|chat|reply|post message|submit ticket)\b/i.test(combinedText)) {
    return {
      riskLevel: 'requires_approval',
      requiresApproval: true,
      approvalCategory: 'send_message',
      reason: 'Sending messages externally requires explicit human approval.',
    };
  }

  if (/\b(publish|deploy|release|broadcast|go live|upload publicly)\b/i.test(combinedText)) {
    return {
      riskLevel: 'requires_approval',
      requiresApproval: true,
      approvalCategory: 'publish_content',
      reason: 'Publishing content requires explicit human approval.',
    };
  }

  if (/\b(security|password|token|api key|2fa|permission|firewall|revoke|auth|credential)\b/i.test(combinedText)) {
    return {
      riskLevel: 'requires_approval',
      requiresApproval: true,
      approvalCategory: 'change_security_settings',
      reason: 'Changing security or credential settings requires explicit human approval.',
    };
  }

  if (/\b(delete|remove|erase|wipe|drop|reset|destroy|overwrite|terminate|irreversible)\b/i.test(combinedText)) {
    return {
      riskLevel: 'requires_approval',
      requiresApproval: true,
      approvalCategory: 'irreversible_action',
      reason: 'Potentially irreversible UI action requires explicit human approval.',
    };
  }

  return {
    riskLevel: 'safe',
    requiresApproval: false,
  };
}

export function buildComputerTaskPlan(params: {
  goal: string;
  targetUrl?: string;
  memoryHints?: string[];
}): {
  targetEnvironment: ComputerUseTask['targetEnvironment'];
  steps: ComputerUseStep[];
  unsupportedReason?: string;
} {
  const goal = params.goal.trim();
  const unsupportedReason = detectUnsupportedDesktopGoal(goal);
  const nowId = Date.now();
  const steps: ComputerUseStep[] = [];
  let order = 1;

  if (unsupportedReason) {
    steps.push({
      id: `custep-${nowId}-${order}`,
      order,
      title: 'Verify desktop automation capability boundary',
      action: 'unsupported_desktop',
      riskLevel: 'unsupported',
      requiresApproval: false,
      status: 'unsupported',
      error: unsupportedReason,
    });
    return {
      targetEnvironment: 'native_desktop',
      steps,
      unsupportedReason,
    };
  }

  const wantsFiles = /\b(file|folder|directory|workspace|delete file|write file|save file|note|markdown)\b/i.test(goal);
  const wantsCoding = /\b(code|source|src\/|typescript|audit code|inspect code|compile)\b/i.test(goal);
  const effectiveUrl = params.targetUrl?.trim() || 'sandbox://browser-form';

  const wantsBrowser =
    Boolean(params.targetUrl?.trim()) ||
    /\b(browser|page|website|url|click|type|fill|form|scroll|button|menu|screen|checkout|publish|send|sandbox)\b/i.test(
      goal
    ) ||
    (!wantsFiles && !wantsCoding);

  if (wantsBrowser) {
    const navRisk = classifyComputerActionRisk({ action: 'navigate', url: effectiveUrl });
    steps.push({
      id: `custep-${nowId}-${order}`,
      order: order++,
      title: `Open target in headless Chromium (${effectiveUrl})`,
      action: 'navigate',
      targetUrl: effectiveUrl,
      riskLevel: navRisk.riskLevel,
      requiresApproval: false,
      status: navRisk.riskLevel === 'blocked' ? 'failed' : 'pending',
      error: navRisk.riskLevel === 'blocked' ? navRisk.reason : undefined,
    });

    steps.push({
      id: `custep-${nowId}-${order}`,
      order: order++,
      title: 'Capture screenshot and detect interactive UI elements',
      action: 'inspect_ui',
      targetUrl: effectiveUrl,
      riskLevel: 'safe',
      requiresApproval: false,
      status: 'pending',
    });

    // Detect quoted text to type e.g. type "Alpha Release" into ...
    const quotedType = /(?:type|enter|fill|write)\s+"([^"]{1,160})"/i.exec(goal);
    if (quotedType?.[1]) {
      const textVal = quotedType[1];
      const typeRisk = classifyComputerActionRisk({
        action: 'type',
        targetLabel: 'Primary text input',
        textInput: textVal,
      });
      steps.push({
        id: `custep-${nowId}-${order}`,
        order: order++,
        title: `Type "${textVal}" into primary text input`,
        action: 'type',
        targetSelector: 'input[type="text"], input:not([type]), textarea',
        targetLabel: 'Primary text input',
        textInput: textVal,
        riskLevel: typeRisk.riskLevel,
        requiresApproval: typeRisk.requiresApproval,
        approvalCategory: typeRisk.approvalCategory,
        approvalReason: typeRisk.reason,
        status: 'pending',
      });
    }

    if (/\bscroll\b/i.test(goal)) {
      steps.push({
        id: `custep-${nowId}-${order}`,
        order: order++,
        title: 'Scroll page down and verify viewport shift',
        action: 'scroll',
        scrollDeltaY: 420,
        riskLevel: 'safe',
        requiresApproval: false,
        status: 'pending',
      });
    }

    // Detect explicit click target
    const quotedClick = /(?:click|press|open|select|submit|trigger)\s+"([^"]{1,80})"/i.exec(goal);
    const sensitiveClickMatch = /\b(delete|send|publish|purchase|buy|checkout|security|reset|save note|submit)\b/i.exec(goal);
    if (quotedClick?.[1] || sensitiveClickMatch?.[1]) {
      const clickLabel = quotedClick?.[1] ?? sensitiveClickMatch?.[1] ?? 'Submit';
      const clickRisk = classifyComputerActionRisk({
        action: 'click',
        targetLabel: clickLabel,
      });
      steps.push({
        id: `custep-${nowId}-${order}`,
        order: order++,
        title: `Click UI control "${clickLabel}"`,
        action: 'click',
        targetLabel: clickLabel,
        riskLevel: clickRisk.riskLevel,
        requiresApproval: clickRisk.requiresApproval,
        approvalCategory: clickRisk.approvalCategory,
        approvalReason: clickRisk.reason,
        status: 'pending',
      });
    }
  }

  if (wantsFiles) {
    steps.push({
      id: `custep-${nowId}-${order}`,
      order: order++,
      title: 'List files inside .omegax-workspace/',
      action: 'list_files',
      riskLevel: 'safe',
      requiresApproval: false,
      status: 'pending',
    });

    const delMatch = /delete\s+(?:file\s+)?([a-zA-Z0-9._/-]+)/i.exec(goal);
    if (delMatch?.[1]) {
      const delRisk = classifyComputerActionRisk({
        action: 'delete_file',
        filePath: delMatch[1],
        targetLabel: delMatch[1],
      });
      steps.push({
        id: `custep-${nowId}-${order}`,
        order: order++,
        title: `Delete workspace file "${delMatch[1]}"`,
        action: 'delete_file',
        filePath: delMatch[1],
        targetLabel: delMatch[1],
        riskLevel: delRisk.riskLevel,
        requiresApproval: true,
        approvalCategory: 'delete_file',
        approvalReason: delRisk.reason,
        status: 'pending',
      });
    } else if (/\b(write|create|save)\s+(?:a\s+)?(?:file|note|report)\b/i.test(goal)) {
      const targetName = `computer-note-${nowId % 10000}.md`;
      steps.push({
        id: `custep-${nowId}-${order}`,
        order: order++,
        title: `Write workspace summary file (.omegax-workspace/${targetName})`,
        action: 'write_file',
        filePath: targetName,
        textInput: `# OMEGAX Computer Use Output\n\nGoal: ${goal}\n`,
        riskLevel: 'safe',
        requiresApproval: false,
        status: 'pending',
      });
    }
  }

  if (wantsCoding) {
    steps.push({
      id: `custep-${nowId}-${order}`,
      order: order++,
      title: 'Inspect workspace source files in Coding Environment',
      action: 'code_inspect',
      riskLevel: 'safe',
      requiresApproval: false,
      status: 'pending',
    });
  }

  const targetEnvironment: ComputerUseTask['targetEnvironment'] =
    wantsBrowser && (wantsFiles || wantsCoding)
      ? 'mixed'
      : wantsFiles && !wantsBrowser
        ? 'files'
        : wantsCoding && !wantsBrowser
          ? 'coding'
          : 'browser';

  return { targetEnvironment, steps };
}

export function verifyComputerActionEffect(
  before: Pick<ComputerSessionSnapshot, 'url' | 'screenshotHash' | 'domSignature' | 'title' | 'elements'>,
  after: Pick<ComputerSessionSnapshot, 'url' | 'screenshotHash' | 'domSignature' | 'title' | 'elements'>,
  action: ComputerActionType
): ComputerActionVerification {
  const urlChanged = before.url !== after.url;
  const domChanged = before.domSignature !== after.domSignature;
  const screenshotHashChanged = before.screenshotHash !== after.screenshotHash;

  if (action === 'screenshot' || action === 'inspect_ui') {
    const verified = Boolean(after.screenshotHash);
    return {
      verified,
      summary: verified
        ? `Captured verified screen (${after.elements.length} UI elements detected, SHA-256 ${after.screenshotHash.slice(0, 12)}).`
        : 'Screenshot capture returned empty hash.',
      urlChanged,
      domChanged,
      screenshotHashChanged,
      beforeHash: before.screenshotHash,
      afterHash: after.screenshotHash,
      beforeUrl: before.url,
      afterUrl: after.url,
    };
  }

  const changed = urlChanged || domChanged || screenshotHashChanged;
  const notes: string[] = [];
  if (urlChanged) notes.push(`URL changed to ${after.url}`);
  if (domChanged) notes.push('DOM state updated');
  if (screenshotHashChanged) notes.push(`screen pixels changed (${after.screenshotHash.slice(0, 10)})`);

  return {
    verified: changed,
    summary: changed
      ? `Verified effect after ${action}: ${notes.join(', ')}.`
      : `Action "${action}" executed, but no observable URL, DOM, or visual pixel change was detected.`,
    urlChanged,
    domChanged,
    screenshotHashChanged,
    beforeHash: before.screenshotHash,
    afterHash: after.screenshotHash,
    beforeUrl: before.url,
    afterUrl: after.url,
  };
}

export function recoverInterruptedComputerTask(task: ComputerUseTask): ComputerUseTask {
  if (task.status !== 'running') return task;
  return {
    ...task,
    status: 'interrupted',
    steps: task.steps.map((s) =>
      s.status === 'running'
        ? { ...s, status: 'failed', error: 'Interrupted by server restart before action verification completed.' }
        : s
    ),
    updatedAt: new Date().toISOString(),
  };
}

export function cancelComputerUseTask(task: ComputerUseTask, reason = 'Cancelled by user or Emergency Stop.'): ComputerUseTask {
  return {
    ...task,
    status: 'cancelled',
    finalSummary: reason,
    steps: task.steps.map((s) =>
      s.status === 'pending' || s.status === 'awaiting_approval' || s.status === 'running'
        ? { ...s, status: 'cancelled', error: reason }
        : s
    ),
    updatedAt: new Date().toISOString(),
  };
}
