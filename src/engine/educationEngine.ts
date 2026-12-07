import { QuizQuestion, TopicMastery } from './types';

export function gradeQuizSubmission(
  questions: QuizQuestion[],
  selectedAnswers: Record<string, number>
): {
  total: number;
  correct: number;
  scorePct: number;
  mistakes: Array<{ question: string; topic: string; explanation: string }>;
} {
  let correct = 0;
  const mistakes: Array<{ question: string; topic: string; explanation: string }> = [];

  for (const q of questions) {
    const picked = selectedAnswers[q.id];
    if (picked === q.correctIndex) {
      correct += 1;
    } else {
      mistakes.push({
        question: q.question,
        topic: q.topic,
        explanation: q.explanation,
      });
    }
  }

  const total = questions.length;
  const scorePct = total > 0 ? Math.round((correct / total) * 100) : 0;
  return { total, correct, scorePct, mistakes };
}

export function updateTopicMastery(
  existing: TopicMastery | undefined,
  params: {
    subject: string;
    topic: string;
    scorePct: number;
    mistakeNote?: string;
    nowIso?: string;
  }
): TopicMastery {
  const now = params.nowIso ? new Date(params.nowIso) : new Date();
  const prevScore = existing?.masteryScore ?? 0;
  const attempts = (existing?.attempts ?? 0) + 1;

  // Weighted mastery update grounded in real performance
  const blendedScore = existing
    ? Math.round(prevScore * 0.45 + params.scorePct * 0.55)
    : Math.round(params.scorePct);

  // Spaced repetition interval (SM-2 inspired)
  let intervalDays = 1;
  if (params.scorePct >= 85) {
    intervalDays = existing ? Math.min(30, Math.max(3, existing.intervalDays * 2)) : 3;
  } else if (params.scorePct >= 60) {
    intervalDays = existing ? Math.min(14, Math.max(2, existing.intervalDays + 1)) : 2;
  } else {
    intervalDays = 1;
  }

  const nextReview = new Date(now.getTime() + intervalDays * 24 * 60 * 60 * 1000);

  return {
    id: existing?.id ?? `mastery-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    subject: params.subject.trim(),
    topic: params.topic.trim(),
    masteryScore: Math.max(0, Math.min(100, blendedScore)),
    attempts,
    intervalDays,
    nextReviewAt: nextReview.toISOString(),
    lastMistakeNote: params.mistakeNote || existing?.lastMistakeNote,
  };
}

export function getTopicsNeedingRevision(
  masteryList: TopicMastery[],
  nowIso?: string
): TopicMastery[] {
  const nowMs = (nowIso ? new Date(nowIso) : new Date()).getTime();
  return masteryList
    .filter((t) => t.masteryScore < 75 || new Date(t.nextReviewAt).getTime() <= nowMs)
    .sort((a, b) => a.masteryScore - b.masteryScore);
}
