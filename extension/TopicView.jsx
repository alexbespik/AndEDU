import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Award, BookOpen, CalendarRange, Check, ChevronLeft, ChevronRight, Compass, Copy, Layers, MessageCircleQuestion, Plus, Puzzle, Sparkles, X, Zap,
} from 'lucide-react';
import prompts from 'virtual:andedu-lesson-prompt';
import Md, { MdInline, TextOnlyMarkdown } from '../src/components/Md.jsx';
import QuizEngine from '../src/components/QuizEngine.jsx';
import { useCommissar } from '../src/lib/commissar.js';
import PracticeDeck from '../src/components/PracticeDeck.jsx';
import { FlashcardDeck, SpeedRound, TimelineView } from '../src/components/Activities.jsx';
import MermaidViewer, { diagramLabels } from '../src/components/MermaidViewer.jsx';
import ErrorBoundary from '../src/components/ErrorBoundary.jsx';
import LoadingPanel from '../src/components/LoadingPanel.jsx';
import { ExplainAnswerContext } from '../src/components/ExplainDialog.jsx';
import { buildExplainPrompt, buildSimulationPrompt, buildTutorPrompt, parseExplainReply, parseSimulationReply, parseTutorReply } from './asks.js';
import { DECK_LIMIT, buildExtraPrompt, parseExtraReply } from './lessonServices.js';
import LessonWalkthrough from './LessonWalkthrough.jsx';
import { KEYS, get, scheduleReview, set } from './store.js';

const SpecSim = lazy(() => import('../src/simulations/SpecSim.jsx'));
const MATH_RE = /math|calculus|algebra|geometry|trigonometr|statistic|probabilit|limit|derivative|integra|series|vector|matri/i;

function LessonTab({ topic, provider, ask, onSaveTopic }) {
  const [copied, setCopied] = useState(null);
  const rootRef = useRef(null);
  async function copy(text, i) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
    } catch { /* the page refused the clipboard; the formula stays visible */ }
  }
  return (
    <div className="stack" ref={rootRef}>
      <LessonWalkthrough topic={topic} rootRef={rootRef} provider={provider} ask={ask} onSaveTopic={onSaveTopic} />
      {topic.cheatSheet?.length > 0 && (
        <section className="stack-sm" aria-labelledby="formulas-h">
          <h2 id="formulas-h" style={{ fontSize: '1.2rem' }}>Key formulas</h2>
          <div className="formula-grid">
            {topic.cheatSheet.map((item, i) => (
              <div key={i} className="formula" data-explain={`f${i}`} data-explain-text={`${item.label ? `${item.label}: ` : ''}${item.formula}`}>
                <div style={{ minWidth: 0 }}>
                  {item.label && <span className="lbl"><MdInline>{item.label}</MdInline></span>}
                  <div className="tex"><MdInline>{`$${item.formula}$`}</MdInline></div>
                </div>
                <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => copy(item.formula, i)}
                  aria-label={copied === i ? 'Copied' : `Copy LaTeX for ${item.label || 'formula'}`}>
                  {copied === i ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {topic.mermaid && (
        <div data-explain="diagram" data-explain-text={diagramLabels(topic.mermaid)}>
          <ErrorBoundary quiet><MermaidViewer chart={topic.mermaid} /></ErrorBoundary>
        </div>
      )}
      <section className="panel"><Md className="prose" explainIds>{topic.markdownContent}</Md></section>
    </div>
  );
}

/** Five more flashcards or practice items written by the chat, added after the ones already graded. */
function MoreItems({ topic, kind, provider, ask, onSaveTopic }) {
  const cards = kind === 'flashcards';
  const count = topic[kind]?.length || 0;
  async function more() {
    try {
      const list = await ask({
        crumb: cards ? 'more flashcards' : 'more practice', title: `More ${cards ? 'flashcards' : 'practice'}: ${topic.title}`,
        submitLabel: 'Add them', prompt: (requestId) => buildExtraPrompt(prompts, topic, kind, requestId),
        parse: (raw, requestId) => parseExtraReply(raw, requestId, topic, kind),
      });
      onSaveTopic({ ...topic, [kind]: list });
    } catch { /* cancelled */ }
  }
  if (count >= DECK_LIMIT) return null;
  return (
    <div className="btn-row">
      <button type="button" className="btn btn-quiet btn-sm" onClick={more}>
        <Plus size={14} aria-hidden="true" />{count ? 'More' : 'Write some'} {cards ? 'flashcards' : 'practice'} with {provider}
      </button>
    </div>
  );
}

/** The class quiz: answers stay on this device, a miss joins spaced review, a finished quiz reports its score. */
function LessonQuiz({ topic, onScore, onAskTutor }) {
  const [answers, setAnswers] = useState({});
  const [storageError, setStorageError] = useState('');
  const { id, quiz } = topic;

  useEffect(() => {
    let open = true;
    get(quiz.map((q) => KEYS.answer(id, q.id))).then(
      (saved) => { if (open) setAnswers((current) => ({ ...saved, ...current })); },
      () => { if (open) setStorageError('Previous quiz answers could not be loaded. You can still take the quiz.'); },
    );
    return () => { open = false; };
  }, [id, quiz]);

  useEffect(() => {
    const results = quiz.map((q) => answers[KEYS.answer(id, q.id)]);
    if (results.every(Boolean)) onScore?.(results.filter((r) => r.isCorrect).length / quiz.length);
  }, [answers, id, quiz, onScore]);

  async function recordAnswer({ questionId, selected, isCorrect }) {
    const key = KEYS.answer(id, questionId);
    const result = { selected, isCorrect };
    setAnswers((current) => ({ ...current, [key]: result }));
    try {
      await set({ [key]: result });
      if (!isCorrect) {
        const reviewKey = KEYS.review(id, questionId);
        const { [reviewKey]: entry } = await get(reviewKey);
        await set({ [reviewKey]: scheduleReview(entry ?? { lessonId: id, questionId, step: 0 }, false) });
      }
    } catch {
      setStorageError('A quiz answer could not be saved to this browser. You can keep practicing.');
    }
  }

  const results = Object.values(answers);
  return (
    <div className="stack-sm">
      {results.length > 0 && (
        <p className="hint num">{results.length} of {quiz.length} answered · {results.filter((a) => a.isCorrect).length} correct</p>
      )}
      {storageError && <p className="notice notice-bad" role="status">{storageError}</p>}
      <QuizEngine quiz={quiz} topicId={id} onAnswer={recordAnswer} onAskTutor={onAskTutor} localOnly sessionEvents />
    </div>
  );
}

function SimulationTab({ topic, provider, ask, onSaveTopic }) {
  async function build() {
    const math = MATH_RE.test(`${topic.category} ${topic.title}`);
    try {
      const simulation = await ask({
        crumb: 'simulation', title: `Build a simulation of ${topic.title}`, submitLabel: 'Add the simulation',
        prompt: (requestId) => buildSimulationPrompt(prompts, { topic, math }, requestId), parse: parseSimulationReply,
      });
      onSaveTopic({ ...topic, simulation });
    } catch { /* cancelled */ }
  }
  if (!topic.simulation) {
    return (
      <div className="panel stack-sm">
        <p>This lesson has no simulation yet. {provider} can design one in the &amp;.edu simulation format, which plays here.</p>
        <div className="btn-row"><button type="button" className="btn btn-primary" onClick={build}><Compass size={16} aria-hidden="true" />Build a simulation</button></div>
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <ErrorBoundary name="simulation">
        <Suspense fallback={<LoadingPanel compact label="Loading the simulation…" />}><SpecSim spec={topic.simulation} /></Suspense>
      </ErrorBoundary>
      <div className="btn-row">
        <button type="button" className="btn btn-quiet btn-sm" onClick={build}>Build a different simulation</button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => onSaveTopic({ ...topic, simulation: null })}>Remove simulation</button>
      </div>
    </div>
  );
}

function TutorTab({ topic, provider, ask, focus, onFocusUsed }) {
  const [history, setHistory] = useState([]);
  const commissarOn = useCommissar().enabled;  // the Commissar's tone (style only) while the mode is on
  const [message, setMessage] = useState('');

  const send = useCallback(async (text, quizFocus) => {
    const said = text.trim() || (quizFocus ? 'Help me understand this question.' : "I'm ready. Where should I start?");
    try {
      const reply = await ask({
        crumb: 'tutor', title: 'Ask the tutor', submitLabel: 'Show the answer',
        prompt: (requestId) => buildTutorPrompt(prompts, { topic, history, message: said, focus: quizFocus, style: commissarOn ? 'commissar' : undefined }, requestId),
        parse: parseTutorReply,
      });
      setHistory((current) => [...current, { role: 'student', content: said }, { role: 'tutor', content: reply }]);
      setMessage('');
    } catch { /* cancelled */ }
  }, [ask, topic, history, commissarOn]);

  useEffect(() => {
    if (!focus) return;
    onFocusUsed();
    void send('', focus);
  }, [focus, onFocusUsed, send]);

  return (
    <div className="tutor">
      <p className="hint">A Socratic tutor: short answers that end with a question, no spoilers. Each message goes to {provider}.</p>
      {history.length > 0 && (
        <div className="tutor-log" aria-live="polite">
          {history.map((turn, i) => (
            <div key={i} className={`msg ${turn.role === 'tutor' ? 'msg-agy' : 'msg-user'}`}>
              <span className="who">{turn.role === 'tutor' ? 'Tutor' : 'You'}</span>
              {turn.role === 'tutor' ? <Md>{turn.content}</Md> : turn.content}
            </div>
          ))}
        </div>
      )}
      <form className="stack-sm" onSubmit={(event) => { event.preventDefault(); void send(message); }}>
        <label className="visually-hidden" htmlFor="studio-tutor">Message to the tutor</label>
        <textarea id="studio-tutor" className="textarea" rows={3} maxLength={2000} value={message}
          onChange={(event) => setMessage(event.target.value)} placeholder="Ask about anything in this lesson" />
        <div className="btn-row"><button type="submit" className="btn btn-primary">Ask</button></div>
      </form>
    </div>
  );
}

export default function TopicView({ record, provider, ask, onSaveTopic, onRetrySave, onScore, course }) {
  const { lesson: topic, state } = record;
  const [tab, setTab] = useState('theory');
  const [tutorFocus, setTutorFocus] = useState(null);
  const [explanation, setExplanation] = useState(null);
  const focusUsed = useCallback(() => setTutorFocus(null), []);

  const explain = useCallback(async (item) => {
    try {
      const text = await ask({
        crumb: 'explain', title: 'Explain my answer', submitLabel: 'Show the explanation',
        prompt: (requestId) => buildExplainPrompt(prompts, item, requestId), parse: parseExplainReply,
      });
      setExplanation({ question: item.question, text });
    } catch { /* cancelled */ }
  }, [ask]);

  const tabs = [
    { id: 'theory', label: 'Lesson', icon: BookOpen },
    { id: 'simulation', label: 'Simulation', icon: Compass },
    ...(topic.quiz.length ? [{ id: 'quiz', label: 'Quiz', icon: Award, count: topic.quiz.length }] : []),
    { id: 'practice', label: 'Practice', icon: Puzzle, count: topic.practice?.length },
    { id: 'cards', label: 'Flashcards', icon: Layers, count: topic.flashcards?.length },
    ...(topic.quiz.length >= 3 ? [{ id: 'speed', label: 'Speed round', icon: Zap }] : []),
    ...(topic.timeline?.length ? [{ id: 'timeline', label: 'Timeline', icon: CalendarRange, count: topic.timeline.length }] : []),
    { id: 'tutor', label: 'Tutor', icon: MessageCircleQuestion },
  ];

  return (
    <TextOnlyMarkdown>
      <ExplainAnswerContext.Provider value={explain}>
        <article className="stack" aria-labelledby="studio-lesson-title">
          <header className="topic-head">
            {course ? (
              <div className="class-bar">
                <nav className="crumbs" aria-label="Breadcrumb">
                  <button type="button" onClick={course.onOpen}>{course.title}</button>
                  <span aria-hidden="true">/</span>
                  <span>Class {course.seq} of {course.total}</span>
                </nav>
                <div className="btn-row">
                  <button type="button" className="btn btn-quiet btn-sm" disabled={!course.onPrev} onClick={course.onPrev}>
                    <ChevronLeft size={14} aria-hidden="true" /> Previous class
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!course.onNext} onClick={course.onNext}>
                    Next class <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : <p className="crumbs"><span>lessons</span></p>}
            <h1 id="studio-lesson-title">{topic.title}</h1>
            {(topic.category || topic.difficulty) && (
              <div className="topic-tags">
                {topic.category && <span>{topic.category}</span>}
                {topic.difficulty && <span>{topic.difficulty}</span>}
              </div>
            )}
            <p className="summary"><MdInline>{topic.summary}</MdInline></p>
            {course?.adaptedBecause && <p className="notice notice-info">{course.adaptedBecause}</p>}
            <div className="btn-row">
              {state === 'saved' && <span className="status status-ready">Saved on this device</span>}
              {state === 'saving' && <span className="status status-working" role="status">Saving…</span>}
              {state === 'unsaved' && (
                <>
                  <span className="status status-error" role="status">Not saved. It stays readable in this tab.</span>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onRetrySave}>Retry saving</button>
                </>
              )}
            </div>
            <div className="tabs" role="tablist" aria-label="Lesson sections">
              {tabs.map(({ id, label, icon: Icon, count }) => (
                <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`}
                  className="tab" onClick={() => setTab(id)}>
                  <Icon size={16} aria-hidden="true" /> {label}
                  {count > 0 && <span className="count">{count}</span>}
                </button>
              ))}
            </div>
          </header>

          {explanation && (
            <aside className="panel stack-sm" aria-label="Explanation">
              <div className="btn-row studio-explain-head">
                <h2><Sparkles size={16} aria-hidden="true" /> Explanation</h2>
                <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="Close the explanation" onClick={() => setExplanation(null)}>
                  <X size={14} />
                </button>
              </div>
              {explanation.question && <p className="hint"><MdInline>{explanation.question}</MdInline></p>}
              <Md className="prose">{explanation.text}</Md>
            </aside>
          )}

          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'theory' && <LessonTab topic={topic} provider={provider} ask={ask} onSaveTopic={onSaveTopic} />}
            {tab === 'simulation' && <SimulationTab topic={topic} provider={provider} ask={ask} onSaveTopic={onSaveTopic} />}
            {tab === 'quiz' && <LessonQuiz topic={topic} onScore={onScore} onAskTutor={(focus) => { setTutorFocus(focus); setTab('tutor'); }} />}
            {tab === 'practice' && (
              <div className="stack">
                {topic.practice?.length > 0 && <PracticeDeck items={topic.practice} topicId={topic.id} />}
                <MoreItems topic={topic} kind="practice" provider={provider} ask={ask} onSaveTopic={onSaveTopic} />
              </div>
            )}
            {tab === 'cards' && (
              <div className="stack">
                {topic.flashcards?.length > 0 && <FlashcardDeck cards={topic.flashcards} topicId={topic.id} />}
                <MoreItems topic={topic} kind="flashcards" provider={provider} ask={ask} onSaveTopic={onSaveTopic} />
              </div>
            )}
            {tab === 'speed' && <SpeedRound quiz={topic.quiz} topicId={topic.id} userId="local" />}
            {tab === 'timeline' && <TimelineView events={topic.timeline} topicId={topic.id} />}
            {tab === 'tutor' && <TutorTab topic={topic} provider={provider} ask={ask} focus={tutorFocus} onFocusUsed={focusUsed} />}
          </div>
        </article>
      </ExplainAnswerContext.Provider>
    </TextOnlyMarkdown>
  );
}
