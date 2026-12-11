import React from 'react';
import { Award, Check, Flame, Lock, Trophy } from 'lucide-react';
import { GoalRing } from '../src/components/Rewards.jsx';
import { PageHead } from './ChatRequest.jsx';
import { GAMES, GOALS, SOURCES } from './progress.js';
import './progress.css';

const shortDay = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

function Today({ progress: p }) {
  const levelPct = 100 * (p.totalXp - p.levelStart) / (p.nextLevel - p.levelStart);
  return (
    <section className="today-grid" aria-label="Today">
      <div className="today-card">
        <div className="today-big">
          <GoalRing value={p.todayXp} goal={p.goal} size={56} stroke={6} />
          <div>
            <div className="today-num num">{p.todayXp}<span className="today-of">/{p.goal} XP</span></div>
            <div className="hint" role="status">{p.todayXp >= p.goal ? 'Daily goal reached' : `${p.goal - p.todayXp} XP to today's goal`}</div>
          </div>
        </div>
        <div className="field">
          <label htmlFor="studio-goal-xp">Daily goal</label>
          <select className="select" id="studio-goal-xp" value={p.goal} onChange={(e) => p.setGoal(Number(e.target.value))}>
            {GOALS.map((goal) => <option key={goal} value={goal}>{goal} XP a day</option>)}
          </select>
        </div>
      </div>
      <div className="today-card">
        <div className="today-big">
          <Flame size={34} aria-hidden="true" className={p.doneToday ? 'flame lit' : 'flame'} />
          <div>
            <div className="today-num num">{p.streak}</div>
            <div className="hint">day streak · best {p.longestStreak}</div>
          </div>
        </div>
        <div className="week" role="group" aria-label="Last 7 days">
          {p.week.map(({ day, date, xp }) => {
            const label = `${fullDay.format(date)}: ${xp} XP`;
            return (
              <span key={day} className="week-day" data-state={xp ? 'active' : 'idle'} data-today={day === p.day} title={label}>
                <span className="dot" aria-hidden="true">{xp > 0 && <Check size={12} />}</span>
                <span aria-hidden="true">{shortDay.format(date)}</span>
                <span className="visually-hidden">{label}</span>
              </span>
            );
          })}
        </div>
        <p className="hint">{p.doneToday ? 'Come back tomorrow to keep it going.' : `Earn XP today to ${p.streak ? 'keep' : 'start'} your streak.`}</p>
      </div>
      <div className="today-card">
        <div className="today-big">
          <Trophy size={32} aria-hidden="true" className="trophy" />
          <div>
            <div className="today-num num">Level {p.level}</div>
            <div className="hint">{p.totalXp} XP total</div>
          </div>
        </div>
        <div className="meter" aria-hidden="true"><span style={{ width: `${levelPct}%` }} /></div>
        <p className="hint">{p.nextLevel - p.totalXp} XP to level {p.level + 1}</p>
      </div>
    </section>
  );
}

function Rounds({ games }) {
  const rows = Object.entries(games);
  if (!rows.length) return null;
  return (
    <section className="panel stack-sm">
      <h2>Latest game results</h2>
      {rows.map(([kind, { day, correct, total, points }]) => (
        <div key={kind} className="studio-progress-row">
          <span>{GAMES[kind]} <span className="hint">· {fullDay.format(new Date(`${day}T12:00:00`))}</span></span>
          <span className="num">{kind === 'flashcards' ? `${correct} cards · ${total - correct} repeats` : `${correct}/${total}`}
            {kind === 'speed' && ` · ${points} points`}</span>
        </div>
      ))}
    </section>
  );
}

export default function Progress({ progress: p }) {
  return (
    <section className="studio-progress stack">
      <PageHead crumb="progress" title="Your progress" />
      {p.error && (
        <div className="notice notice-bad btn-row" role="alert">
          {p.error}<button className="btn btn-quiet btn-sm" type="button" onClick={p.reload}>Reload progress</button>
        </div>
      )}
      {p.loading ? <p role="status">Loading progress…</p> : (
        <>
          <Today progress={p} />
          <section className="panel stack-sm">
            <h2>Today’s XP</h2>
            {Object.entries(SOURCES).map(([source, { name, xp, cap }]) => {
              const count = p.today[source] ?? 0;
              return (
                <div className="studio-progress-row" key={source}>
                  <span>{name} <span className="hint">· {xp} XP each{cap ? ` · up to ${cap} a day` : ''}</span></span>
                  <strong className="num">{count * xp} XP</strong>
                </div>
              );
            })}
            <p className="hint">Correct quiz, review and speed-round answers, solved practice items, completed flashcard decks and correctly ordered timelines each count once per day. Days reset at local midnight.</p>
          </section>
          <Rounds games={p.games} />
          <section aria-labelledby="studio-badges-title">
            <h2 id="studio-badges-title">Badges <span className="hint">{p.badges.filter((b) => b.earned).length} of {p.badges.length} earned</span></h2>
            <div className="badges">
              {p.badges.map(({ name, description, earned }) => (
                <div key={name} className="badge" data-earned={earned}>
                  <span className="badge-icon">{earned ? <Award size={20} aria-hidden="true" /> : <Lock size={16} aria-hidden="true" />}</span>
                  <strong>{name}<span className="visually-hidden"> · {earned ? 'Earned' : 'Locked'}</span></strong>
                  <span className="hint">{description}</span>
                </div>
              ))}
            </div>
          </section>
          <p className="hint">Progress is saved in this browser and shared across your Studio tabs.</p>
        </>
      )}
    </section>
  );
}
