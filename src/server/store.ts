import fs from 'node:fs';
import path from 'node:path';
import { recoverInterruptedTask } from '../engine/agentEngine';
import { recoverInterruptedComputerTask } from '../engine/computerUseEngine';
import { recoverInterruptedCreativeAssets } from '../engine/creativeEngine';
import { createInitialProviderHealth } from '../engine/routerResilience';
import {
  AuditLogEntry,
  ChatSession,
  FeedbackEntry,
  MemoryItem,
  OmegaxPersistentState,
  PermissionSettings,
  RouterConfig,
} from '../engine/types';
import { DEFAULT_VOICE_PREFERENCES } from '../engine/voiceEngine';

const DATA_DIR = path.resolve(process.cwd(), '.omegax-data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

function createSeedState(): OmegaxPersistentState {
  const now = new Date().toISOString();

  const seedMemories: MemoryItem[] = [
    {
      id: 'mem-pref-lang',
      category: 'preference',
      title: 'Primary Communication Languages',
      content:
        'User communicates naturally in English, Hindi (Devanagari), and Hinglish. Match the user language automatically with clear technical precision.',
      tags: ['language', 'hindi', 'hinglish', 'english'],
      importance: 5,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'mem-proj-omegax',
      category: 'project',
      title: 'OMEGAX AI Core Architecture',
      content:
        'OMEGAX AI ("Beyond Intelligence") is a modular personal intelligence system featuring Multi-Stage Reasoning, Intelligent Task Router, Self-Check Verification, and Auditable Memory.',
      tags: ['omegax', 'architecture', 'phase-1', 'phase-2'],
      importance: 5,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'mem-dec-android',
      category: 'decision',
      title: 'Android Target Stack Specification',
      content:
        'Mobile target architecture uses Kotlin, Jetpack Compose, MVVM + Clean Architecture, Room Database, and Android Keystore encrypted API credential handling.',
      tags: ['android', 'kotlin', 'compose', 'room', 'mvvm'],
      importance: 4,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'mem-know-security',
      category: 'knowledge',
      title: 'Security & Permission Governance',
      content:
        'Never expose API keys to client bundles, require explicit confirmation before destructive memory actions, and log every inference and mutation in the audit trail.',
      tags: ['security', 'permissions', 'audit'],
      importance: 5,
      approved: true,
      revisions: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  const defaultRouterConfig: RouterConfig = {
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.1-flash-lite',
    autoRoute: true,
    enableCache: true,
    timeoutMs: 25000,
    maxRetries: 1,
    offlineMode: false,
  };

  const defaultPermissions: PermissionSettings = {
    webSearchGrounding: true,
    memoryEnabled: true,
    memoryAutoSuggest: true,
    voiceTranscription: true,
    textToSpeech: true,
    documentAnalysis: true,
    agentExecution: true,
    requireConfirmForDestructiveMemory: true,
    visionAnalysis: true,
    creativeGeneration: true,
    computerUse: true,
  };

  const initialSession: ChatSession = {
    id: 'session-welcome',
    title: 'OMEGAX Intelligence Workspace',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };

  const initialAudit: AuditLogEntry[] = [
    {
      id: 'audit-init-1',
      timestamp: now,
      action: 'router_config_change',
      actor: 'system_router',
      status: 'allowed',
      detail: 'Initialized OMEGAX V1–V12 engines with automatic task routing and security defense.',
    },
  ];

  return {
    sessions: [initialSession],
    memories: seedMemories.map((m) => ({
      ...m,
      layer: m.category === 'preference' ? 'long_term' : m.category === 'knowledge' ? 'knowledge' : 'project',
      projectId: m.category === 'project' || m.category === 'decision' ? 'proj-omegax' : undefined,
    })),
    memoryProjects: [
      {
        id: 'proj-omegax',
        name: 'OMEGAX AI Core',
        goal: 'Build a modular personal super intelligence with verified reasoning and multi-layer memory.',
        architecture: 'Modular engines + Express server + React/Compose UI',
        status: 'active',
        createdAt: now,
      },
    ],
    feedback: [],
    auditLogs: initialAudit,
    routerConfig: defaultRouterConfig,
    permissions: defaultPermissions,
    providerHealth: createInitialProviderHealth(),
    researchHistory: [],
    voiceHistory: [],
    voicePreferences: { ...DEFAULT_VOICE_PREFERENCES },
    documents: [],
    generatedDocuments: [],
    agentTasks: [],
    workflows: [
      {
        id: 'wf-research-brief',
        name: 'Multi-Source Research & Brief',
        description: 'Search grounded web sources, cross-check memory, and prepare a summary.',
        goalTemplate: 'Research the latest developments in {topic} and save key findings to memory.',
        enabled: true,
      },
      {
        id: 'wf-code-audit',
        name: 'Workspace Architecture & Security Review',
        description: 'Inspect code structure, verify security posture, and summarize findings.',
        goalTemplate: 'Inspect workspace code and security posture and summarize recommendations.',
        enabled: true,
      },
      {
        id: 'wf-study-plan',
        name: 'Subject Mastery & Study Plan',
        description: 'Retrieve learning progress and prepare a structured revision schedule.',
        goalTemplate: 'Create a balanced weekly study plan based on my current topic mastery.',
        enabled: true,
      },
    ],
    codeChanges: [],
    topicMastery: [],
    studyPlan: [],
    securityScans: [],
    securityThreats: [],
    securityBackups: [],
    visionHistory: [],
    decisions: [],
    creativeProjects: [],
    computerUseTasks: [],
    computerEmergencyStopped: false,
    paperPortfolio: {
      initialCapitalInr: 1000000,
      cashBalanceInr: 1000000,
      positions: [],
      orders: [],
      watchlist: ['NIFTY 50', 'BANKNIFTY', 'SENSEX', 'TCS', 'RELIANCE', 'HDFCBANK', 'INFY'],
    },
  };
}

class OmegaxStore {
  private state: OmegaxPersistentState;

  constructor() {
    this.state = this.load();
  }

  private load(): OmegaxPersistentState {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = fs.readFileSync(STATE_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as OmegaxPersistentState;
        if (parsed && Array.isArray(parsed.sessions) && Array.isArray(parsed.memories)) {
          const seed = createSeedState();
          return {
            ...seed,
            ...parsed,
            routerConfig: {
              ...seed.routerConfig,
              ...(parsed.routerConfig ?? {}),
            },
            permissions: {
              ...seed.permissions,
              ...(parsed.permissions ?? {}),
            },
            voicePreferences: {
              ...DEFAULT_VOICE_PREFERENCES,
              ...(parsed.voicePreferences ?? {}),
            },
            providerHealth: {
              ...createInitialProviderHealth(),
              ...(parsed.providerHealth ?? {}),
            },
            generatedDocuments: Array.isArray(parsed.generatedDocuments) ? parsed.generatedDocuments : [],
            securityThreats: Array.isArray(parsed.securityThreats) ? parsed.securityThreats : [],
            securityBackups: Array.isArray(parsed.securityBackups) ? parsed.securityBackups : [],
            visionHistory: Array.isArray(parsed.visionHistory) ? parsed.visionHistory : [],
            decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
            creativeProjects: Array.isArray(parsed.creativeProjects)
              ? parsed.creativeProjects.map(recoverInterruptedCreativeAssets)
              : [],
            computerUseTasks: Array.isArray(parsed.computerUseTasks)
              ? parsed.computerUseTasks.map(recoverInterruptedComputerTask)
              : [],
            computerEmergencyStopped: Boolean(parsed.computerEmergencyStopped),
            agentTasks: Array.isArray(parsed.agentTasks)
              ? parsed.agentTasks.map(recoverInterruptedTask)
              : [],
          };
        }
      }
    } catch {
      // Fallback to fresh seed if store file is corrupted
    }
    const seed = createSeedState();
    this.persist(seed);
    return seed;
  }

  private persist(nextState: OmegaxPersistentState = this.state): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(STATE_FILE, JSON.stringify(nextState, null, 2), 'utf-8');
    } catch {
      // Non-fatal in read-only edge environments
    }
  }

  getState(): OmegaxPersistentState {
    return this.state;
  }

  save(): void {
    this.persist(this.state);
  }

  addAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
    const log: AuditLogEntry = {
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.state.auditLogs = [log, ...this.state.auditLogs].slice(0, 250);
    this.save();
    return log;
  }

  addFeedback(entry: FeedbackEntry): void {
    this.state.feedback = [entry, ...this.state.feedback].slice(0, 200);
    this.save();
  }
}

export const omegaxStore = new OmegaxStore();
