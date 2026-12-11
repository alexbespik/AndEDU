import React, { useState } from 'react';
import { BookOpen, PenLine } from 'lucide-react';
import QuizEngine from '../src/components/QuizEngine.jsx';
import { TextOnlyMarkdown } from '../src/components/Md.jsx';
import { PageHead } from './ChatRequest.jsx';
import { SUBJECTS } from './lesson.js';

const pct = (score) => `${Math.round(score * 100)}%`;

/** A course: diagnostic quiz and syllabus from one request, then one class at a time (server: plan_course and build_class). */
export default function CourseView({ course, lessons, onPlan, onStart, onWriteClass, onOpenLesson, onSaveCourse }) {
  const [skipped, setSkipped] = useState(false);
  const answered = course.diagnostic.filter((q) => Object.hasOwn(course.answers, q.id)).length;
  const head = <PageHead crumb="course" title={course.title} />;

  if (course.status === 'new') {
    return (
      <section className="stack">
        {head}
        <div className="panel stack-sm">
          <p>First, a short diagnostic quiz and a plan of the classes, in one request. The quiz shows what you already know, so the classes start in the right place.</p>
          <div className="btn-row"><button type="button" className="btn btn-primary" onClick={onPlan}>Write the diagnostic and plan</button></div>
        </div>
      </section>
    );
  }

  if (course.status === 'diagnostic') {
    const record = ({ questionId, selected }) => onSaveCourse({ ...course, answers: { ...course.answers, [questionId]: selected } });
    return (
      <TextOnlyMarkdown>
        <section className="stack">
          {head}
          <p className="hint">Diagnostic · {course.concepts.map((c) => c.name).join(', ')}</p>
          {!skipped && <QuizEngine quiz={course.diagnostic} topicId={`diagnostic-${course.id}`} onAnswer={record} title="Diagnostic" localOnly sessionEvents />}
          <div className="panel stack-sm">
            <p>{answered === course.diagnostic.length
              ? `Diagnostic done. ${course.classes.length} classes are planned, each building on the last; they are written from your answers.`
              : `${answered} of ${course.diagnostic.length} answered. You can skip the rest; the classes then assume you know nothing yet about those concepts.`}</p>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" onClick={onStart}>Start the course</button>
              {!skipped && answered < course.diagnostic.length && (
                <button type="button" className="btn btn-quiet" onClick={() => setSkipped(true)}>Skip the quiz</button>
              )}
            </div>
          </div>
        </section>
      </TextOnlyMarkdown>
    );
  }

  const next = course.classes.find((k) => !k.lessonId);
  return (
    <section className="stack">
      {head}
      <div className="topic-tags">
        {course.subjectName && <span>{course.subjectName}</span>}
        {course.workspace && <span>{SUBJECTS[course.workspace]}</span>}
        <span>{course.classes.filter((k) => k.lessonId).length} of {course.classes.length} classes written</span>
      </div>
      <ol className="syllabus">
        {course.classes.map((k) => {
          const written = k.lessonId && lessons.has(k.lessonId);
          return (
            <li key={k.seq} className={`class-row${written ? '' : ' is-planned'}`}>
              <span className="class-num">{k.seq}</span>
              <div className="stack-sm">
                <h3>{written ? lessons.get(k.lessonId).lesson.title : k.title}</h3>
                {k.objectives.length > 0 && <ul className="objectives">{k.objectives.map((o, i) => <li key={i}>{o}</li>)}</ul>}
                {!written && k.instruction && (
                  <p className="hint">{k.adaptedFrom < 0.5 ? 'Will be easier' : 'Will be harder'}: you scored {pct(k.adaptedFrom)} on the class before.</p>
                )}
              </div>
              <div className="class-actions">
                {written && (
                  <>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenLesson(k.lessonId)}>
                      <BookOpen size={14} aria-hidden="true" />Open
                    </button>
                    <span className={`status ${k.score === null ? 'status-pending' : 'status-ready'}`}>
                      {k.score === null ? 'Quiz not finished' : `Quiz ${pct(k.score)}`}
                    </span>
                  </>
                )}
                {!written && k === next && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => onWriteClass(k)}>
                    <PenLine size={14} aria-hidden="true" />Write class {k.seq}
                  </button>
                )}
                {!written && k !== next && <span className="status status-pending">Planned</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="hint">Each class is written when you ask for it, from your diagnostic and your quiz scores so far. A class quiz under 50% makes the next class easier; 90% or more makes it harder.</p>
    </section>
  );
}
