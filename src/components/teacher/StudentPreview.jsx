import React, { Suspense, lazy, useState } from 'react';
import { BookOpen, Compass, Award, Puzzle, Layers } from 'lucide-react';
import Md, { MdInline } from '../Md';
import MermaidViewer from '../MermaidViewer';
import QuizEngine from '../QuizEngine';
import PracticeDeck from '../PracticeDeck';
import LoadingPanel from '../LoadingPanel';
import ErrorBoundary from '../ErrorBoundary';

const SpecSim = lazy(() => import('../../simulations/SpecSim'));

/** One flashcard that flips in place (the student deck reports progress, so the preview has its own). */
function PreviewCard({ card }) {
  const [flipped, setFlipped] = useState(false);
  return (
    <button type="button" className="flashcard teach-card" data-flipped={flipped} onClick={() => setFlipped((f) => !f)}
      aria-label={flipped ? 'Show the front' : 'Show the answer'}>
      <span className="flash-side">{flipped ? 'Answer' : 'Prompt'}</span>
      <div className="flash-text"><Md>{flipped ? card.back : card.front}</Md></div>
    </button>
  );
}

/**
 * The draft as a student sees it: lesson text, formulas, simulation, quiz, practice and flashcards. Nothing here is
 * saved or recorded (no "opened" call, no XP, no quiz attempts); server-graded practice works only once saved.
 */
export default function StudentPreview({ topic }) {
  const [tab, setTab] = useState('theory');
  const tabs = [
    { id: 'theory', label: 'Lesson', icon: BookOpen },
    ...(topic.simulation ? [{ id: 'simulation', label: 'Simulation', icon: Compass }] : []),
    { id: 'quiz', label: 'Quiz', icon: Award, count: topic.quiz.length },
    { id: 'practice', label: 'Practice', icon: Puzzle, count: topic.practice.length },
    ...(topic.flashcards.length ? [{ id: 'cards', label: 'Flashcards', icon: Layers, count: topic.flashcards.length }] : []),
  ];
  const current = tabs.some((t) => t.id === tab) ? tab : 'theory';
  return (
    <div className="stack teach-preview">
      <p className="notice notice-info">Student preview of the current draft. Answers here are not recorded and nothing is saved.</p>
      <header className="topic-head">
        <h1>{topic.title || 'Untitled lesson'}</h1>
        <div className="topic-tags">
          {topic.category && <span>{topic.category}</span>}
          {topic.difficulty && <span>{topic.difficulty}</span>}
        </div>
        {topic.summary && <p className="summary"><MdInline>{topic.summary}</MdInline></p>}
        <div className="tabs" role="tablist" aria-label="Preview sections">
          {tabs.map(({ id, label, icon: Icon, count }) => (
            <button key={id} type="button" role="tab" id={`pv-tab-${id}`} aria-selected={current === id} aria-controls={`pv-panel-${id}`}
              className="tab" onClick={() => setTab(id)}>
              <Icon size={16} aria-hidden="true" /> {label}
              {count > 0 && <span className="count">{count}</span>}
            </button>
          ))}
        </div>
      </header>
      <div role="tabpanel" id={`pv-panel-${current}`} aria-labelledby={`pv-tab-${current}`}>
        <ErrorBoundary key={current}>
          {current === 'theory' && (
            <div className="stack">
              {topic.cheatSheet.length > 0 && (
                <section className="stack-sm" aria-label="Key formulas">
                  <h2 style={{ fontSize: '1.2rem' }}>Key formulas</h2>
                  <div className="formula-grid">
                    {topic.cheatSheet.map((item, i) => (
                      <div key={i} className="formula">
                        <div style={{ minWidth: 0 }}>
                          {item.label && <span className="lbl"><MdInline>{item.label}</MdInline></span>}
                          <div className="tex"><MdInline>{`$${item.formula}$`}</MdInline></div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {topic.mermaid && <MermaidViewer chart={topic.mermaid} />}
              <Md className="prose">{topic.markdownContent}</Md>
            </div>
          )}
          {current === 'simulation' && (
            <Suspense fallback={<LoadingPanel compact label="Loading the simulation…" />}>
              <SpecSim spec={topic.simulation} />
            </Suspense>
          )}
          {current === 'quiz' && <QuizEngine quiz={topic.quiz} localOnly sessionEvents={false} title="Quiz (preview)" />}
          {current === 'practice' && <PracticeDeck items={topic.practice} />}
          {current === 'cards' && (
            <div className="teach-cards">
              {topic.flashcards.map((c, i) => <PreviewCard key={i} card={c} />)}
            </div>
          )}
        </ErrorBoundary>
      </div>
    </div>
  );
}
