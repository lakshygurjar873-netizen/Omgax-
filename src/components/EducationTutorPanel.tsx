import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  GraduationCap,
  Paperclip,
  Send,
  Sparkles,
} from 'lucide-react';
import { QuizQuestion, StudyPlanItem, TopicMastery } from '../engine/types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface EducationTutorPanelProps {
  topicMastery: TopicMastery[];
  studyPlan: StudyPlanItem[];
  onRefreshState: () => Promise<void>;
}

const SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Computer Science',
  'Biology',
  'Economics',
  'English & Hindi Grammar',
];

const LEVELS = [
  'Class 9–10 Foundation',
  'Class 11–12 / JEE / NEET',
  'Undergraduate Engineering',
  'Competitive & Interview Prep',
];

export function EducationTutorPanel({
  topicMastery,
  studyPlan,
  onRefreshState,
}: EducationTutorPanelProps) {
  const [subject, setSubject] = useState('Mathematics');
  const [level, setLevel] = useState('Class 11–12 / JEE / NEET');
  const [question, setQuestion] = useState('');
  const [attachment, setAttachment] = useState<{ name: string; mimeType: string; base64Data: string } | null>(null);
  const [tutorAnswer, setTutorAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  // Quiz state
  const [quizTopic, setQuizTopic] = useState('Quadratic Equations');
  const [quizDifficulty, setQuizDifficulty] = useState('Intermediate');
  const [quizCount, setQuizCount] = useState(4);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [quizResult, setQuizResult] = useState<{
    grade: {
      total: number;
      correct: number;
      scorePct: number;
      mistakes: Array<{ questionId: string; question: string; explanation: string }>;
    };
    mastery: TopicMastery;
  } | null>(null);

  // Study planner form
  const [planTopic, setPlanTopic] = useState('');
  const [planDate, setPlanDate] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [planMinutes, setPlanMinutes] = useState(45);
  const [error, setError] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAttach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const base64Data = raw.includes(',') ? raw.split(',')[1] : raw;
      setAttachment({
        name: file.name,
        mimeType: file.type || 'image/png',
        base64Data,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAskTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || asking) return;
    setAsking(true);
    setError(null);
    try {
      const res = await fetch('/api/education/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          level,
          question: question.trim(),
          attachment: attachment
            ? { mimeType: attachment.mimeType, base64Data: attachment.base64Data }
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tutor request failed.');
      setTutorAnswer(data.explanation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tutor request failed.');
    } finally {
      setAsking(false);
    }
  };

  const handleGenerateQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quizTopic.trim() || generatingQuiz) return;
    setGeneratingQuiz(true);
    setError(null);
    setQuizResult(null);
    setAnswers({});
    try {
      const res = await fetch('/api/education/quiz/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject,
          topic: quizTopic.trim(),
          difficulty: quizDifficulty,
          count: quizCount,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Quiz generation failed.');
      setQuestions(Array.isArray(data.questions) ? data.questions : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quiz generation failed.');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (questions.length === 0) return;
    const res = await fetch('/api/education/quiz/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject,
        topic: quizTopic.trim(),
        questions,
        answers,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setQuizResult(data);
      await onRefreshState();
    }
  };

  const handleAddStudyPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTopic.trim()) return;
    const res = await fetch('/api/education/study-plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject,
        topic: planTopic.trim(),
        targetDate: planDate,
        durationMinutes: planMinutes,
      }),
    });
    if (res.ok) {
      setPlanTopic('');
      await onRefreshState();
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-white">
            AI Education & Personal Tutor
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Bilingual Hindi, Hinglish, and English step-by-step tutoring, multimodal problem solving, adaptive quizzes, and SM-2 spaced repetition mastery.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/50 dark:text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Doubt Solver & Quiz Studio */}
          <div className="space-y-6 lg:col-span-8">
            {/* Tutor Doubt Solver */}
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <GraduationCap className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Step-by-Step Doubt Solver
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="tutor-subject" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Subject
                  </label>
                  <select
                    id="tutor-subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {SUBJECTS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="tutor-level" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Academic Level
                  </label>
                  <select
                    id="tutor-level"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {lv}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <form onSubmit={handleAskTutor} className="space-y-2.5">
                <label htmlFor="tutor-question" className="sr-only">
                  Ask tutor question
                </label>
                <textarea
                  id="tutor-question"
                  rows={2}
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder='Ask in English, Hindi, or Hinglish (e.g., "Newton ke second law ko everyday example se samjhao")...'
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={handleAttach}
                    />
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      <span>{attachment ? attachment.name : 'Attach Question Photo / PDF'}</span>
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={!question.trim() || asking}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{asking ? 'Teaching...' : 'Explain Concept'}</span>
                  </button>
                </div>
              </form>

              {tutorAnswer && (
                <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                  <MarkdownRenderer content={tutorAnswer} />
                </div>
              )}
            </section>

            {/* Practice Quiz Generator & Grader */}
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Adaptive Practice Quiz & Grader
                </h3>
              </div>

              <form onSubmit={handleGenerateQuiz} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <input
                  type="text"
                  required
                  value={quizTopic}
                  onChange={(e) => setQuizTopic(e.target.value)}
                  placeholder="Topic (e.g., Derivatives)"
                  aria-label="Quiz topic"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white sm:col-span-2"
                />
                <select
                  value={quizDifficulty}
                  onChange={(e) => setQuizDifficulty(e.target.value)}
                  aria-label="Quiz difficulty"
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  <option value="Foundation">Foundation</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
                <button
                  type="submit"
                  disabled={generatingQuiz}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{generatingQuiz ? 'Generating...' : 'Generate Quiz'}</span>
                </button>
              </form>

              {questions.length > 0 && (
                <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                  {questions.map((q, idx) => (
                    <div key={q.id} className="space-y-2 rounded-lg border border-slate-200 p-3.5 text-xs dark:border-slate-800">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {idx + 1}. {q.question}
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {q.options.map((opt, optIdx) => (
                          <label
                            key={optIdx}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${
                              answers[q.id] === optIdx
                                ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`quiz-${q.id}`}
                              checked={answers[q.id] === optIdx}
                              onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                            />
                            <span className="text-slate-700 dark:text-slate-300">{opt}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={handleSubmitQuiz}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Submit Answers & Update Mastery</span>
                  </button>
                </div>
              )}

              {quizResult && (
                <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                  <div className="font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
                    Score: {quizResult.grade.correct}/{quizResult.grade.total} ({quizResult.grade.scorePct}%) · Next SM-2 Review in {quizResult.mastery.intervalDays} day(s)
                  </div>
                  {quizResult.grade.mistakes.map((m) => (
                    <div key={m.questionId} className="text-slate-700 dark:text-slate-300">
                      <span className="font-medium">Review:</span> {m.question} — {m.explanation}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right: Topic Mastery & Study Planner */}
          <div className="space-y-6 lg:col-span-4">
            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Spaced Repetition Mastery ({topicMastery.length})
              </h3>
              {topicMastery.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Complete a practice quiz to record SM-2 retention intervals and weak-area diagnostics.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topicMastery.map((tm) => (
                    <div key={tm.id} className="py-2.5 text-xs">
                      <div className="flex items-center justify-between font-medium text-slate-900 dark:text-white">
                        <span>{tm.topic}</span>
                        <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
                          {tm.masteryScore}%
                        </span>
                      </div>
                      <div className="mt-0.5 text-slate-500 dark:text-slate-400 tabular-nums">
                        {tm.subject} · {tm.attempts} attempt(s) · Review in {tm.intervalDays}d
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Study Planner ({studyPlan.length})
                </h3>
              </div>

              <form onSubmit={handleAddStudyPlan} className="space-y-2">
                <input
                  type="text"
                  required
                  value={planTopic}
                  onChange={(e) => setPlanTopic(e.target.value)}
                  placeholder="Revision topic..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={planDate}
                    onChange={(e) => setPlanDate(e.target.value)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <input
                    type="number"
                    min={15}
                    max={180}
                    value={planMinutes}
                    onChange={(e) => setPlanMinutes(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-slate-900 py-1.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-blue-600"
                >
                  Schedule Study Block
                </button>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {studyPlan.map((sp) => (
                  <label key={sp.id} className="flex items-start gap-2.5 py-2 text-xs">
                    <input
                      type="checkbox"
                      checked={sp.completed}
                      onChange={async () => {
                        await fetch(`/api/education/study-plan/${sp.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ completed: !sp.completed }),
                        });
                        await onRefreshState();
                      }}
                      className="mt-0.5"
                    />
                    <div className={sp.completed ? 'line-through text-slate-400' : 'text-slate-700 dark:text-slate-300'}>
                      <div className="font-medium">{sp.topic} ({sp.subject})</div>
                      <div className="tabular-nums text-[11px] text-slate-500">
                        {sp.targetDate} · {sp.durationMinutes} min
                      </div>
                    </div>
                  </label>
                ))}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
