import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyComputerActionRisk,
  validateComputerTargetUrl,
  verifyComputerActionEffect,
} from '../engine/computerUseEngine';
import {
  ComputerActionType,
  ComputerActionVerification,
  ComputerCapabilityStatus,
  ComputerScreenAnalysis,
  ComputerSessionSnapshot,
  ComputerUiElement,
} from '../engine/types';
import { resolveSafeWorkspacePath } from '../engine/securityCrypto';

const CHROMIUM_EXECUTABLE_CANDIDATES = [
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
];

const PLAYWRIGHT_CORE_CANDIDATES = [
  'playwright-core',
  '/usr/local/share/bun-global/node_modules/playwright-core/index.mjs',
];

interface PlaywrightPageLike {
  url(): string;
  title(): Promise<string>;
  setContent(html: string, options?: { waitUntil?: string; timeout?: number }): Promise<void>;
  goto(url: string, options?: { waitUntil?: string; timeout?: number }): Promise<unknown>;
  screenshot(options?: { type?: 'png'; fullPage?: boolean }): Promise<Buffer>;
  evaluate<R, A = unknown>(fn: (arg: A) => R, arg?: A): Promise<R>;
  click(selector: string, options?: { timeout?: number }): Promise<void>;
  fill(selector: string, value: string, options?: { timeout?: number }): Promise<void>;
  mouse: {
    click(x: number, y: number): Promise<void>;
    wheel(deltaX: number, deltaY: number): Promise<void>;
  };
  keyboard: {
    press(key: string): Promise<void>;
  };
  waitForTimeout(ms: number): Promise<void>;
  close(): Promise<void>;
}

interface PlaywrightBrowserLike {
  newPage(options?: { viewport?: { width: number; height: number } }): Promise<PlaywrightPageLike>;
  close(): Promise<void>;
  isConnected(): boolean;
}

interface PlaywrightModuleLike {
  chromium: {
    launch(options?: {
      executablePath?: string;
      headless?: boolean;
      args?: string[];
    }): Promise<PlaywrightBrowserLike>;
  };
}

function findChromiumExecutable(): string | null {
  for (const candidate of CHROMIUM_EXECUTABLE_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function loadPlaywrightCore(): Promise<PlaywrightModuleLike | null> {
  for (const candidate of PLAYWRIGHT_CORE_CANDIDATES) {
    try {
      if (candidate.startsWith('/') && !fs.existsSync(candidate)) continue;
      const mod = (await import(candidate)) as PlaywrightModuleLike;
      if (mod?.chromium && typeof mod.chromium.launch === 'function') return mod;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export function getSandboxHtml(sandboxUrl: string): string {
  if (sandboxUrl === 'sandbox://file-dashboard') {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>OMEGAX Workspace Console Sandbox</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 28px; background: #f8fafc; color: #0f172a; }
    .shell { max-width: 980px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
    nav { display: flex; gap: 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 20px; }
    button, input, select { font: inherit; }
    .tab { padding: 8px 14px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f1f5f9; cursor: pointer; }
    .tab.active { background: #2563eb; color: #fff; border-color: #2563eb; }
    .row { display: flex; gap: 10px; margin-bottom: 16px; }
    input[type="text"] { flex: 1; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; }
    .primary { padding: 9px 16px; background: #0f172a; color: #fff; border: none; border-radius: 8px; cursor: pointer; }
    .danger { padding: 9px 16px; background: #dc2626; color: #fff; border: none; border-radius: 8px; cursor: pointer; }
    .card { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 10px; background: #f8fafc; }
    #statusBanner { margin-top: 14px; padding: 10px 14px; border-radius: 8px; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
  </style>
</head>
<body>
  <div class="shell">
    <h1>Workspace Operations Console</h1>
    <nav role="navigation" aria-label="Workspace Views">
      <button type="button" class="tab active" id="tab-overview" onclick="selectTab('Overview')">Overview</button>
      <button type="button" class="tab" id="tab-logs" onclick="selectTab('Audit Logs')">Audit Logs</button>
      <button type="button" class="tab" id="tab-security" onclick="selectTab('Security Policy')">Security Policy</button>
    </nav>
    <div class="row">
      <input id="filter-input" type="text" placeholder="Filter workspace items or enter tag..." aria-label="Filter workspace items" />
      <button type="button" class="primary" id="apply-filter-btn" onclick="applyFilter()">Apply Filter</button>
      <button type="button" class="danger" id="reset-workspace-btn" onclick="triggerReset()">Reset Cache</button>
    </div>
    <div id="statusBanner">Active Tab: Overview | Filter: (none)</div>
    <div style="margin-top:18px">
      <div class="card"><strong>Build Pipeline</strong> — TypeScript & Vite production check ready.</div>
      <div class="card"><strong>Memory Sync</strong> — 5-Layer persistent store active.</div>
      <div class="card"><strong>Chromium Engine</strong> — Live DOM coordinate inspection verified.</div>
      <div class="card"><strong>Scroll Checkpoint Alpha</strong> — Scroll down to inspect extended operational queue.</div>
      <div class="card"><strong>Scroll Checkpoint Beta</strong> — Extended queue record #2 verified.</div>
      <div class="card"><strong>Scroll Checkpoint Gamma</strong> — Extended queue record #3 verified.</div>
    </div>
  </div>
  <script>
    let currentTab = 'Overview';
    function selectTab(name) {
      currentTab = name;
      document.querySelectorAll('.tab').forEach(el => el.classList.remove('active'));
      if (name === 'Overview') document.getElementById('tab-overview').classList.add('active');
      if (name === 'Audit Logs') document.getElementById('tab-logs').classList.add('active');
      if (name === 'Security Policy') document.getElementById('tab-security').classList.add('active');
      updateBanner('Switched view to ' + name);
    }
    function applyFilter() {
      const val = document.getElementById('filter-input').value || '(empty)';
      updateBanner('Applied filter: ' + val);
    }
    function triggerReset() {
      updateBanner('Cache reset requested');
    }
    function updateBanner(msg) {
      document.getElementById('statusBanner').textContent = 'Active Tab: ' + currentTab + ' | ' + msg;
    }
  </script>
</body>
</html>`;
  }

  if (sandboxUrl === 'sandbox://checkout-approval-demo') {
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Approval Gate Checkout & Publish Demo</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 28px; background: #f8fafc; color: #0f172a; }
    .panel { max-width: 820px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 24px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
    .box { border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; }
    input[type="text"] { width: 100%; box-sizing: border-box; padding: 9px 12px; border: 1px solid #cbd5e1; border-radius: 8px; margin-bottom: 10px; }
    button { padding: 9px 14px; border-radius: 8px; border: 1px solid #cbd5e1; cursor: pointer; font: inherit; margin-right: 8px; margin-top: 6px; }
    .safe { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .warn { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    #action-log { margin-top: 16px; padding: 12px; border-radius: 8px; background: #f1f5f9; font-size: 13px; }
  </style>
</head>
<body>
  <div class="panel">
    <h1>Human Approval Boundary Sandbox</h1>
    <p>Safe actions run directly. Sensitive actions (Purchase, Publish, Send Message, Security Settings, Delete) require explicit OMEGAX user confirmation.</p>
    <input id="draft-note" type="text" placeholder="Enter release title or recipient note..." aria-label="Release title or note" />
    <div class="grid">
      <div class="box">
        <h3>Safe Inspection Controls</h3>
        <button type="button" class="safe" onclick="logAction('Previewed Draft Summary')">Preview Draft</button>
        <button type="button" class="safe" onclick="logAction('Calculated Order Subtotal: INR 2,499')">Calculate Subtotal</button>
      </div>
      <div class="box">
        <h3>Approval-Gated Controls</h3>
        <button type="button" class="warn" onclick="logAction('Order Purchased (Approved)')">Buy &amp; Checkout</button>
        <button type="button" class="warn" onclick="logAction('Release Published (Approved)')">Publish Release</button>
        <button type="button" class="warn" onclick="logAction('Message Sent (Approved)')">Send Email</button>
        <button type="button" class="warn" onclick="logAction('Security Settings Updated (Approved)')">Update Security Settings</button>
      </div>
    </div>
    <div id="action-log">Status: Idle — waiting for verified user or approved automation step.</div>
  </div>
  <script>
    function logAction(msg) {
      const note = document.getElementById('draft-note').value;
      document.getElementById('action-log').textContent = 'Status: ' + msg + (note ? ' | Input: ' + note : '');
    }
  </script>
</body>
</html>`;
  }

  // Default: sandbox://browser-form
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>OMEGAX Form & Workflow Sandbox</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 28px; background: #f8fafc; color: #0f172a; }
    .container { max-width: 880px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 26px; }
    label { display: block; font-size: 13px; font-weight: 600; margin-top: 14px; margin-bottom: 6px; }
    input[type="text"], textarea, select { width: 100%; box-sizing: border-box; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font: inherit; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 18px; }
    button { padding: 10px 16px; border-radius: 8px; font: inherit; cursor: pointer; border: 1px solid #cbd5e1; background: #f8fafc; }
    button.primary { background: #2563eb; color: #fff; border-color: #2563eb; }
    button.danger { background: #dc2626; color: #fff; border-color: #dc2626; }
    #submission-result { margin-top: 18px; padding: 12px 14px; border-radius: 8px; background: #f1f5f9; border: 1px solid #cbd5e1; }
    .filler { margin-top: 24px; padding: 14px; border: 1px dashed #cbd5e1; border-radius: 8px; color: #475569; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Project Task Intake Form</h1>
    <p>Interactive Chromium environment for OMEGAX V13 visual element detection, typing, clicking, scrolling, and action verification.</p>
    <form onsubmit="event.preventDefault(); submitForm();">
      <label for="project-title">Project / Task Title</label>
      <input id="project-title" type="text" placeholder="Enter task or project title..." />

      <label for="priority-select">Priority Tier</label>
      <select id="priority-select">
        <option value="standard">Standard Execution</option>
        <option value="high">High Priority</option>
        <option value="audit">Security &amp; Audit</option>
      </select>

      <label for="project-notes">Execution Notes</label>
      <textarea id="project-notes" rows="3" placeholder="Enter detailed workflow instructions..."></textarea>

      <div class="actions">
        <button type="submit" class="primary" id="save-note-btn">Save Note</button>
        <button type="button" id="preview-btn" onclick="previewDraft()">Preview Summary</button>
        <button type="button" class="danger" id="publish-btn" onclick="publishDraft()">Publish Update</button>
      </div>
    </form>
    <div id="submission-result">Status: Draft ready (not saved yet).</div>
    <div class="filler">Extended Section A — Verified scroll region checkpoint #1.</div>
    <div class="filler">Extended Section B — Verified scroll region checkpoint #2.</div>
    <div class="filler">Extended Section C — Verified scroll region checkpoint #3.</div>
  </div>
  <script>
    function submitForm() {
      const title = document.getElementById('project-title').value || 'Untitled Task';
      const priority = document.getElementById('priority-select').value;
      const notes = document.getElementById('project-notes').value || 'No notes';
      document.getElementById('submission-result').textContent =
        'Saved Note: "' + title + '" [' + priority + '] — ' + notes;
    }
    function previewDraft() {
      const title = document.getElementById('project-title').value || 'Untitled Task';
      document.getElementById('submission-result').textContent =
        'Preview Mode: "' + title + '" ready for review.';
    }
    function publishDraft() {
      const title = document.getElementById('project-title').value || 'Untitled Task';
      document.getElementById('submission-result').textContent =
        'Published Update: "' + title + '" pushed live.';
    }
  </script>
</body>
</html>`;
}

export class ComputerSessionManager {
  private browser: PlaywrightBrowserLike | null = null;
  private pages = new Map<string, { page: PlaywrightPageLike; logicalUrl: string }>();
  private snapshots = new Map<string, ComputerSessionSnapshot>();
  private emergencyStopped = false;
  private workspaceRoot: string;

  constructor(workspaceRoot: string) {
    this.workspaceRoot = workspaceRoot;
  }

  getSandboxDir(): string {
    const dir = path.resolve(this.workspaceRoot, '.omegax-workspace');
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    return dir;
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped;
  }

  setEmergencyStopped(flag: boolean): void {
    this.emergencyStopped = flag;
  }

  async getCapabilities(): Promise<ComputerCapabilityStatus> {
    const exe = findChromiumExecutable();
    const pw = await loadPlaywrightCore();
    const browserOk = Boolean(exe && pw);
    return {
      browserAutomationSupported: browserOk,
      browserRuntimeDetail: browserOk
        ? `Headless Chromium ready (${path.basename(exe!)})`
        : 'Chromium binary or playwright-core missing in runtime environment.',
      sandboxFileManagementSupported: true,
      sandboxRoot: '.omegax-workspace/',
      codingEnvironmentSupported: true,
      nativeDesktopGuiSupported: false,
      nativeDesktopDetail:
        'Native OS desktop GUI automation (outside Chromium and .omegax-workspace/) is unavailable in this Linux headless container (no X11/Wayland/xdotool/wmctrl).',
      emergencyStopped: this.emergencyStopped,
    };
  }

  private async ensureBrowser(): Promise<PlaywrightBrowserLike> {
    if (this.emergencyStopped) {
      throw new Error('Emergency Stop is active. Resume Computer Use before launching browser actions.');
    }
    if (this.browser && this.browser.isConnected()) {
      return this.browser;
    }
    const exe = findChromiumExecutable();
    const pw = await loadPlaywrightCore();
    if (!exe || !pw) {
      throw new Error('Headless Chromium runtime is not installed in this container.');
    }
    this.browser = await pw.chromium.launch({
      executablePath: exe,
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });
    return this.browser;
  }

  private async getOrCreatePage(sessionId: string): Promise<{ page: PlaywrightPageLike; logicalUrl: string }> {
    const existing = this.pages.get(sessionId);
    if (existing) return existing;
    const browser = await this.ensureBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const entry = { page, logicalUrl: 'sandbox://browser-form' };
    await page.setContent(getSandboxHtml(entry.logicalUrl), { waitUntil: 'domcontentloaded' });
    this.pages.set(sessionId, entry);
    return entry;
  }

  private async captureSnapshot(
    sessionId: string,
    page: PlaywrightPageLike,
    logicalUrl: string,
    lastVerification?: ComputerActionVerification
  ): Promise<ComputerSessionSnapshot> {
    const pngBuf = await page.screenshot({ type: 'png', fullPage: false });
    const screenshotBase64 = pngBuf.toString('base64');
    const screenshotHash = crypto.createHash('sha256').update(pngBuf).digest('hex');

    const inspected = await page.evaluate(() => {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const candidates = Array.from(
        document.querySelectorAll(
          'button, a[href], input, textarea, select, h1, h2, nav, form, [role="button"]'
        )
      ).slice(0, 35);

      const elements: Array<{
        id: string;
        role: string;
        label: string;
        selector: string;
        value?: string;
        box2d: [number, number, number, number];
        clickable: boolean;
      }> = [];

      candidates.forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 1 || rect.height <= 1) return;
        const ymin = Math.max(0, Math.min(1000, Math.round((rect.top / vh) * 1000)));
        const xmin = Math.max(0, Math.min(1000, Math.round((rect.left / vw) * 1000)));
        const ymax = Math.max(ymin + 1, Math.min(1000, Math.round((rect.bottom / vh) * 1000)));
        const xmax = Math.max(xmin + 1, Math.min(1000, Math.round((rect.right / vw) * 1000)));

        const tag = el.tagName.toLowerCase();
        const role =
          tag === 'button' || el.getAttribute('role') === 'button'
            ? 'button'
            : tag === 'input' || tag === 'textarea'
              ? 'input'
              : tag === 'select'
                ? 'select'
                : tag === 'a'
                  ? 'link'
                  : tag === 'nav'
                    ? 'menu'
                    : tag === 'form'
                      ? 'form'
                      : 'heading';

        const inputEl = el as HTMLInputElement;
        const rawText = (
          el.getAttribute('aria-label') ||
          el.getAttribute('placeholder') ||
          el.textContent ||
          inputEl.value ||
          el.id ||
          tag
        )
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 64);

        const selector = el.id
          ? `#${el.id}`
          : `${tag}${el.className && typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;

        elements.push({
          id: `ui-${idx + 1}`,
          role,
          label: rawText || `${tag} #${idx + 1}`,
          selector,
          value: tag === 'input' || tag === 'textarea' || tag === 'select' ? inputEl.value : undefined,
          box2d: [ymin, xmin, ymax, xmax],
          clickable: role === 'button' || role === 'link' || role === 'input' || role === 'select',
        });
      });

      const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
      const scrollY = Math.round(window.scrollY || 0);
      return {
        title: document.title || 'Untitled Screen',
        elements,
        visibleTextExcerpt: bodyText.slice(0, 1200),
        domSignature: `${document.title}|scroll=${scrollY}|len=${bodyText.length}|text=${bodyText.slice(0, 400)}`,
      };
    });

    const typedElements: ComputerUiElement[] = inspected.elements.map((item) => {
      const risk = classifyComputerActionRisk({
        action: item.role === 'input' ? 'type' : 'click',
        targetLabel: item.label,
        targetSelector: item.selector,
      });
      return {
        id: item.id,
        role: item.role as ComputerUiElement['role'],
        label: item.label,
        selector: item.selector,
        value: item.value,
        box2d: item.box2d,
        clickable: item.clickable,
        riskTag: risk.approvalCategory,
      };
    });

    const actualPageUrl = page.url();
    const resolvedUrl = actualPageUrl && actualPageUrl !== 'about:blank' ? actualPageUrl : logicalUrl;

    const snapshot: ComputerSessionSnapshot = {
      sessionId,
      url: resolvedUrl,
      title: inspected.title,
      viewport: { width: 1280, height: 800 },
      screenshotBase64,
      screenshotHash,
      domSignature: inspected.domSignature,
      elements: typedElements,
      visibleTextExcerpt: inspected.visibleTextExcerpt,
      lastVerification,
      capturedAt: new Date().toISOString(),
    };

    this.snapshots.set(sessionId, snapshot);
    return snapshot;
  }

  getLatestSnapshot(sessionId: string): ComputerSessionSnapshot | undefined {
    return this.snapshots.get(sessionId);
  }

  async openTarget(sessionId: string, rawUrl: string): Promise<ComputerSessionSnapshot> {
    if (this.emergencyStopped) {
      throw new Error('Emergency Stop is active. Resume Computer Use before opening URLs.');
    }
    const urlCheck = validateComputerTargetUrl(rawUrl);
    if (!urlCheck.valid || !urlCheck.normalizedUrl) {
      throw new Error(urlCheck.reason || 'Blocked unsafe target URL.');
    }

    const entry = await this.getOrCreatePage(sessionId);
    const prevSnapshot = this.snapshots.get(sessionId);

    if (urlCheck.isSandbox) {
      entry.logicalUrl = urlCheck.normalizedUrl;
      await entry.page.setContent(getSandboxHtml(urlCheck.normalizedUrl), {
        waitUntil: 'domcontentloaded',
        timeout: 10000,
      });
    } else {
      entry.logicalUrl = urlCheck.normalizedUrl;
      await entry.page.goto(urlCheck.normalizedUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 15000,
      });
    }

    const after = await this.captureSnapshot(sessionId, entry.page, entry.logicalUrl);
    if (prevSnapshot) {
      after.lastVerification = verifyComputerActionEffect(prevSnapshot, after, 'navigate');
    }
    return after;
  }

  async executeBrowserAction(
    sessionId: string,
    params: {
      action: ComputerActionType;
      targetSelector?: string;
      targetLabel?: string;
      textInput?: string;
      scrollDeltaY?: number;
      coords?: { x: number; y: number };
    }
  ): Promise<{ snapshot: ComputerSessionSnapshot; verification: ComputerActionVerification; detail: string }> {
    if (this.emergencyStopped) {
      throw new Error('Emergency Stop is active. Execution aborted immediately.');
    }

    const entry = await this.getOrCreatePage(sessionId);
    const before =
      this.snapshots.get(sessionId) ??
      (await this.captureSnapshot(sessionId, entry.page, entry.logicalUrl));

    let detail = '';

    if (params.action === 'screenshot' || params.action === 'inspect_ui') {
      const snap = await this.captureSnapshot(sessionId, entry.page, entry.logicalUrl);
      const verification = verifyComputerActionEffect(before, snap, params.action);
      snap.lastVerification = verification;
      return { snapshot: snap, verification, detail: verification.summary };
    }

    if (params.action === 'scroll') {
      const deltaY = Number.isFinite(params.scrollDeltaY) ? Number(params.scrollDeltaY) : 400;
      await entry.page.mouse.wheel(0, deltaY);
      await entry.page.waitForTimeout(120);
      detail = `Scrolled viewport by ${deltaY}px.`;
    } else if (params.action === 'press_key') {
      const key = params.textInput?.trim() || 'Enter';
      await entry.page.keyboard.press(key);
      await entry.page.waitForTimeout(100);
      detail = `Pressed key "${key}".`;
    } else if (params.action === 'type') {
      const text = params.textInput ?? '';
      let selector = params.targetSelector?.trim();
      if (!selector && params.targetLabel) {
        const matched = before.elements.find(
          (e) =>
            (e.role === 'input' || e.role === 'select') &&
            e.label.toLowerCase().includes(params.targetLabel!.toLowerCase())
        );
        selector = matched?.selector;
      }
      if (!selector) {
        const firstInput = before.elements.find((e) => e.role === 'input');
        selector = firstInput?.selector || 'input, textarea';
      }
      await entry.page.fill(selector, text, { timeout: 6000 });
      await entry.page.waitForTimeout(80);
      detail = `Typed text into ${selector}.`;
    } else if (params.action === 'click') {
      if (params.coords && Number.isFinite(params.coords.x) && Number.isFinite(params.coords.y)) {
        await entry.page.mouse.click(params.coords.x, params.coords.y);
        detail = `Clicked at coordinates (${Math.round(params.coords.x)}, ${Math.round(params.coords.y)}).`;
      } else {
        let clicked = false;
        if (params.targetSelector?.trim()) {
          await entry.page.click(params.targetSelector.trim(), { timeout: 6000 });
          detail = `Clicked selector "${params.targetSelector.trim()}".`;
          clicked = true;
        } else if (params.targetLabel?.trim()) {
          const needle = params.targetLabel.trim().toLowerCase();
          const matchedEl = before.elements.find(
            (e) => e.clickable && e.label.toLowerCase().includes(needle)
          );
          if (matchedEl?.selector) {
            await entry.page.click(matchedEl.selector, { timeout: 6000 });
            detail = `Clicked "${matchedEl.label}" (${matchedEl.selector}).`;
            clicked = true;
          } else if (matchedEl) {
            const cx = ((matchedEl.box2d[1] + matchedEl.box2d[3]) / 2 / 1000) * 1280;
            const cy = ((matchedEl.box2d[0] + matchedEl.box2d[2]) / 2 / 1000) * 800;
            await entry.page.mouse.click(cx, cy);
            detail = `Clicked "${matchedEl.label}" at bounding box center.`;
            clicked = true;
          }
        }
        if (!clicked) {
          throw new Error(
            `Could not locate clickable UI target${params.targetLabel ? ` "${params.targetLabel}"` : ''}.`
          );
        }
      }
      await entry.page.waitForTimeout(120);
    }

    const after = await this.captureSnapshot(sessionId, entry.page, entry.logicalUrl);
    const verification = verifyComputerActionEffect(before, after, params.action);
    after.lastVerification = verification;
    this.snapshots.set(sessionId, after);

    return {
      snapshot: after,
      verification,
      detail: `${detail} ${verification.summary}`,
    };
  }

  listSandboxFiles(): Array<{ name: string; sizeBytes: number; updatedAt: string }> {
    const dir = this.getSandboxDir();
    const results: Array<{ name: string; sizeBytes: number; updatedAt: string }> = [];
    const walk = (curr: string) => {
      for (const entry of fs.readdirSync(curr, { withFileTypes: true })) {
        const full = path.join(curr, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const stat = fs.statSync(full);
          results.push({
            name: path.relative(dir, full).replace(/\\/g, '/'),
            sizeBytes: stat.size,
            updatedAt: stat.mtime.toISOString(),
          });
        }
      }
    };
    walk(dir);
    return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  readSandboxFile(relPath: string): { path: string; content: string; sizeBytes: number } {
    const dir = this.getSandboxDir();
    const target = resolveSafeWorkspacePath(dir, relPath);
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      throw new Error(`File ".omegax-workspace/${relPath}" not found.`);
    }
    const content = fs.readFileSync(target, 'utf8');
    return { path: relPath, content, sizeBytes: Buffer.byteLength(content, 'utf8') };
  }

  writeSandboxFile(relPath: string, content: string): { path: string; sizeBytes: number } {
    if (this.emergencyStopped) {
      throw new Error('Emergency Stop is active. File write aborted.');
    }
    const dir = this.getSandboxDir();
    const target = resolveSafeWorkspacePath(dir, relPath);
    const parent = path.dirname(target);
    if (!fs.existsSync(parent)) fs.mkdirSync(parent, { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
    return { path: relPath, sizeBytes: Buffer.byteLength(content, 'utf8') };
  }

  deleteSandboxFile(relPath: string): { deletedPath: string } {
    if (this.emergencyStopped) {
      throw new Error('Emergency Stop is active. File deletion aborted.');
    }
    const dir = this.getSandboxDir();
    const target = resolveSafeWorkspacePath(dir, relPath);
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      throw new Error(`File ".omegax-workspace/${relPath}" not found.`);
    }
    fs.unlinkSync(target);
    return { deletedPath: relPath };
  }

  async emergencyStopAll(): Promise<{ closedPages: number; browserClosed: boolean }> {
    this.emergencyStopped = true;
    const closedPages = this.pages.size;
    for (const entry of this.pages.values()) {
      try {
        await entry.page.close();
      } catch {
        // Ignore already closed pages
      }
    }
    this.pages.clear();
    let browserClosed = false;
    if (this.browser) {
      try {
        await this.browser.close();
        browserClosed = true;
      } catch {
        // Ignore browser teardown errors
      }
      this.browser = null;
    }
    return { closedPages, browserClosed };
  }

  buildFallbackScreenAnalysis(snapshot: ComputerSessionSnapshot): ComputerScreenAnalysis {
    const headings = snapshot.elements.filter((e) => e.role === 'heading').map((e) => e.label);
    const interactiveCount = snapshot.elements.filter((e) => e.clickable).length;
    return {
      applicationName: snapshot.url.startsWith('sandbox://')
        ? 'OMEGAX Headless Chromium Sandbox'
        : 'Headless Chromium Web Page',
      screenTitle: snapshot.title || headings[0] || snapshot.url,
      layoutSummary: `Captured ${snapshot.viewport.width}x${snapshot.viewport.height} viewport with ${snapshot.elements.length} visible DOM elements (${interactiveCount} interactive buttons/inputs/links).`,
      detectedElements: snapshot.elements,
      visibleTextSummary: snapshot.visibleTextExcerpt.slice(0, 420),
      changesSincePrevious: snapshot.lastVerification ? [snapshot.lastVerification.summary] : [],
      uncertainties: [
        'Analyzed via real Chromium DOM & layout geometry inspector.',
      ],
      analysisSource: 'chromium_dom_inspector',
    };
  }
}
