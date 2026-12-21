import React, { useState } from 'react';
import { Dilemma } from '../src/components/philosophy/MoralPerspectivesLab.jsx';
import { Morale, Perspective, MoralPsychology } from '../src/components/PsychologyLab.jsx';
import data from 'virtual:andedu-study-data';
import '../src/styles/philosophy.css';

const UNITS = { morale: Morale, perspective: Perspective, 'moral-psychology': MoralPsychology };

export function Psychology() {
  const [unit, setUnit] = useState(data.units[0]);
  const Body = UNITS[unit.id];
  return (
    <div className="stack">
      <div className="btn-row" role="group" aria-label="Psychology units">
        {data.units.map((u) => (
          <button key={u.id} type="button" className={`btn btn-sm ${unit === u ? 'btn-primary' : 'btn-quiet'}`}
            aria-pressed={unit === u} onClick={() => setUnit(u)}>{u.title}</button>
        ))}
      </div>
      <Body unit={unit} />
    </div>
  );
}

const TOOLS = { psychology: ['Psychology', Psychology], moral: ['Moral perspectives', MoralPerspectives] };

/** The app's offline reflective units: never scored, ranked or paid XP. */
export default function ReflectionTools() {
  const [tool, setTool] = useState('psychology');
  const Body = TOOLS[tool][1];
  return (
    <div className="stack">
      <div className="tabs" role="tablist" aria-label="Study tools">
        {Object.entries(TOOLS).map(([id, [label]]) => (
          <button key={id} type="button" role="tab" className="tab" aria-selected={tool === id} onClick={() => setTool(id)}>{label}</button>
        ))}
      </div>
      <Body />
    </div>
  );
}

export function MoralPerspectives() {
  const [choice, setChoice] = useState(null);
  return choice ? (
    <div className="stack">
      <div className="btn-row">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setChoice(null)}>All dilemmas</button>
      </div>
      <Dilemma d={choice} axis={data.axis} frameworks={data.frameworks} />
    </div>
  ) : (
    <div className="stack">
      <p className="notice notice-info">Place your answer on a scale, then compare how four ethical frameworks approach the same case. There is no score or single right answer.</p>
      <div className="mpx-list">
        {data.dilemmas.map((d) => (
          <button key={d.id} type="button" className="panel mpx-pick" onClick={() => setChoice(d)}>
            <strong>{d.title}</strong>
            <span className="hint">{d.question}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
