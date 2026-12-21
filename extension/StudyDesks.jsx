import React, { Suspense, lazy, useMemo, useState } from 'react';
import ErrorBoundary from '../src/components/ErrorBoundary.jsx';
import LoadingPanel from '../src/components/LoadingPanel.jsx';
import '../src/styles/philosophy.css';

// The &.edu app's workspaces, unchanged, over the lessons in this browser. Their server calls go to apiShim.js:
// conversations and math practice through the chat, psychology, dilemmas and the German course from bundled data.
const MathLab = lazy(() => import('../src/components/MathLab.jsx'));
const HistoryLab = lazy(() => import('../src/components/HistoryLab.jsx'));
const LanguageLab = lazy(() => import('../src/components/LanguageLab.jsx'));
const PsychologyLab = lazy(() => import('../src/components/PsychologyLab.jsx'));
const ThoughtExperimentsLab = lazy(() => import('../src/components/philosophy/ThoughtExperimentsLab.jsx'));
const MoralPerspectivesLab = lazy(() => import('../src/components/philosophy/MoralPerspectivesLab.jsx'));
const InformalCatalog = lazy(() => import('../src/components/philosophy/FallacyLab.jsx').then((m) => ({ default: m.InformalCatalog })));

const DESKS = [
  { id: 'math', label: 'Math', match: /math|calcul|algebra|geometr|trigonometr|statistic|probabilit/i },
  { id: 'history', label: 'History', match: /histor/i },
  { id: 'language', label: 'Languages', match: /language|german|spanish|french|italian|japanese|chinese|vocabular|grammar/i },
  { id: 'philosophy', label: 'Philosophy and ethics' },
  { id: 'psychology', label: 'Psychology' },
];
const PHILOSOPHY = [
  { id: 'thought', label: 'Thought experiments', Body: ThoughtExperimentsLab },
  { id: 'fallacies', label: 'Informal fallacies', Body: InformalCatalog },
  { id: 'moral', label: 'Moral perspectives', Body: MoralPerspectivesLab },
];
const KEY = 'andedu_studio_desk';

/** Which desk a lesson belongs to: the subject it was made for, else its category. */
export function deskOf(lesson) {
  const desk = DESKS.find((d) => d.id === lesson.workspace);
  return desk ? desk.id : DESKS.find((d) => d.match?.test(`${lesson.category || ''}`))?.id ?? null;
}

function Philosophy() {
  const [tab, setTab] = useState('thought');
  const { Body } = PHILOSOPHY.find((t) => t.id === tab);
  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Philosophy tools">
        {PHILOSOPHY.map((t) => (
          <button key={t.id} type="button" role="tab" className="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>
      <p className="hint">Reflective tools: never scored or ranked. The logic workbench and the argument analyzer need the full &amp;.edu app.</p>
      <Body />
    </div>
  );
}

/**
 * `records`: the library's lessons ({lesson, courseId, seq}); `courses`: id -> course (for class titles).
 * A lesson opens in the studio's lesson view through onOpenLesson.
 */
export default function StudyDesks({ records, courses, onOpenLesson }) {
  const [desk, setDesk] = useState(() => {
    const saved = localStorage.getItem(KEY);
    return DESKS.some((d) => d.id === saved) ? saved : 'math';
  });
  const choose = (id) => { setDesk(id); localStorage.setItem(KEY, id); };
  const topics = useMemo(() => records.filter((r) => deskOf(r.lesson) === desk).map(({ lesson, courseId, seq }) => {
    const course = courseId && courses.get(courseId);
    return course ? { ...lesson, source: { ...lesson.source, courseId, courseTitle: course.title, classSeq: seq } } : lesson;
  }), [records, courses, desk]);
  const open = (id) => onOpenLesson(id);
  return (
    <div className="stack studio-desks">
      <div className="tabs" role="tablist" aria-label="Study desks">
        {DESKS.map((d) => (
          <button key={d.id} type="button" role="tab" className="tab" aria-selected={desk === d.id} onClick={() => choose(d.id)}>{d.label}</button>
        ))}
      </div>
      <ErrorBoundary key={desk} name="study desk">
        <Suspense fallback={<LoadingPanel compact label="Opening the desk…" />}>
          {desk === 'math' && <MathLab user={{}} mathTopics={topics} onOpenTopic={open} />}
          {desk === 'history' && <HistoryLab topics={topics} onOpenTopic={open} />}
          {desk === 'language' && <LanguageLab topics={topics} onOpenTopic={open} />}
          {desk === 'philosophy' && <Philosophy />}
          {desk === 'psychology' && <PsychologyLab />}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
