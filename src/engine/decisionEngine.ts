import {
  DecisionAnalysisRecord,
  DecisionCriterion,
  DecisionOption,
  DecisionOutcomeRecord,
  DecisionScenario,
} from './types';

export function recalculateDecisionMatrix(
  criteria: DecisionCriterion[],
  options: DecisionOption[]
): { options: DecisionOption[]; recommendedOptionId: string } {
  const totalWeight = criteria.reduce((sum, c) => sum + Math.max(1, c.weight), 0) || 1;

  const updated = options.map((opt) => {
    let weightedSum = 0;
    for (const crit of criteria) {
      const w = Math.max(1, crit.weight);
      const rawScore = Math.max(1, Math.min(10, Number(opt.scores[crit.id] ?? 5)));
      weightedSum += rawScore * w;
    }
    const weightedScore = Number(((weightedSum / totalWeight) * 10).toFixed(1)); // normalized 0..100 scale
    return {
      ...opt,
      weightedScore,
    };
  });

  const sorted = [...updated].sort((a, b) => (b.weightedScore ?? 0) - (a.weightedScore ?? 0));
  return {
    options: updated,
    recommendedOptionId: sorted[0]?.id ?? updated[0]?.id ?? '',
  };
}

export function buildQualitativeScenarios(
  recommended: DecisionOption | undefined,
  constraints: string[]
): DecisionScenario[] {
  const optName = recommended?.name ?? 'Selected option';
  return [
    {
      caseType: 'best',
      summary: `${optName} meets cost and timeline targets cleanly while all core dependencies align smoothly.`,
      keyDrivers: [
        ...(recommended?.pros.slice(0, 2) ?? ['Core strengths realized smoothly']),
        'Minimal rework or scope changes',
      ],
      likelihoodNote: 'Qualitative upside scenario — no fabricated numeric probability assigned.',
    },
    {
      caseType: 'expected',
      summary: `${optName} delivers strong weighted fit under realistic operational trade-offs and constraints.`,
      keyDrivers: [
        constraints[0] ? `Respects constraint: ${constraints[0]}` : 'Follows stated priority weights',
        ...(recommended?.dependencies.slice(0, 2) ?? ['Standard execution dependencies']),
      ],
      likelihoodNote: 'Baseline planning scenario grounded in evaluated trade-offs.',
    },
    {
      caseType: 'worst',
      summary: `${optName} hits dependency bottlenecks or cost/time overruns requiring fallback adjustment.`,
      keyDrivers: [
        ...(recommended?.cons.slice(0, 2) ?? ['Identified downside risks materialize']),
        ...(recommended?.limitations.slice(0, 1) ?? ['Unresolved external unknowns']),
      ],
      likelihoodNote: 'Mitigate via incremental milestone checkpoints before full commitment.',
    },
  ];
}

export function detectDecisionContradictions(params: {
  question: string;
  constraints: string[];
  memoryHints: string[];
}): { contradictions: string[]; missingInformation: string[] } {
  const contradictions: string[] = [];
  const missingInformation: string[] = [];
  const combined = `${params.question} ${params.constraints.join(' ')}`.toLowerCase();

  if (/\b(zero budget|free only|no cost)\b/.test(combined) && /\b(enterprise|dedicated gpu|paid tier|24\/7 sla)\b/.test(combined)) {
    contradictions.push('Prompt pairs zero-cost constraint with high-cost enterprise/SLA requirements.');
  }
  if (/\b(today|urgent|immediately|24 hours)\b/.test(combined) && /\b(custom hardware|full rewrite|multi-year)\b/.test(combined)) {
    contradictions.push('Urgent timeline conflicts with multi-phase custom implementation scope.');
  }

  for (const mem of params.memoryHints) {
    if (combined.includes('mysql') && mem.toLowerCase().includes('room') && combined.includes('android')) {
      contradictions.push(`Check alignment with stored preference: "${mem.slice(0, 90)}"`);
    }
  }

  if (!/\d|budget|cost|₹|\$|free|open source/i.test(combined)) {
    missingInformation.push('Budget cap or acceptable cost range was not specified.');
  }
  if (!/\b(week|month|day|year|deadline|timeline|urgent|quarter)\b/i.test(combined)) {
    missingInformation.push('Target timeline or delivery deadline was not specified.');
  }

  return { contradictions, missingInformation };
}

export function evaluateDecisionOutcome(
  record: DecisionAnalysisRecord,
  outcome: Omit<DecisionOutcomeRecord, 'id' | 'recordedAt'>
): {
  outcomeRecord: DecisionOutcomeRecord;
  calibrationSummary: string;
} {
  const chosenOption = record.options.find((o) => o.id === outcome.chosenOptionId);
  const matchedRec = outcome.chosenOptionId === record.recommendedOptionId;
  const now = new Date().toISOString();
  const outcomeRecord: DecisionOutcomeRecord = {
    id: `out-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    recordedAt: now,
    ...outcome,
  };

  const calibrationSummary = [
    `Chosen option: ${chosenOption?.name ?? outcome.chosenOptionId} (${matchedRec ? 'matched top recommendation' : 'user chose alternative'}).`,
    `Assumptions evaluated as: ${outcome.assumptionAccuracy.replace('_', ' ')}.`,
    outcome.lessonsLearned ? `Recorded lesson: ${outcome.lessonsLearned}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return { outcomeRecord, calibrationSummary };
}

export function buildDecisionActionGoal(record: DecisionAnalysisRecord): string {
  const rec = record.options.find((o) => o.id === record.recommendedOptionId) ?? record.options[0];
  const stepsText = record.nextSteps.slice(0, 3).join('; ');
  return `Execute approved decision "${record.title}" choosing "${rec?.name ?? 'Primary Option'}". Next steps: ${stepsText || record.objective}. Save verified decision summary to memory.`;
}
