import React, { Suspense, lazy, useCallback, useEffect, useRef, useState, startTransition } from 'react';
import Navbar from './components/Navbar';
import Sidebar from './components/Sidebar';
import AgyBridgeDrawer from './components/AgyBridgeDrawer';
import LoginPage from './components/LoginPage';
import CoursesHome from './components/CoursesHome';
import CourseView from './components/CourseView';
import ReviewSession from './components/ReviewSession';
import DesktopKeySetup from './components/DesktopKeySetup';
import RewardLayer, { StreakChip } from './components/Rewards';
import { BookOpen, FlaskConical, Compass, Wrench } from 'lucide-react';
import { TuxIcon } from './components/PenguinShadow';
import { api, useAgyEvents, loadProfile, saveProfile, setToken } from './lib/api';
import LoadingPanel from './components/LoadingPanel';
import ErrorBoundary from './components/ErrorBoundary';
import CampusGlance from './components/campus/CampusGlance';
import { campusPath, useCampusFetch } from './components/campus/format';
import { LoadingPrefs, quotesEnabled } from './lib/quotes';
import { SUBJECT_MODES } from './lib/workspaces';
import CommissarConsole from './components/CommissarConsole';
import CommissarChip from './components/CommissarChip';
import { useCommissarEvents } from './lib/useCommissarEvents';

import { KIT_TOOLS, STEM_KITS, STEM_KIT_LABEL } from './components/kits';

// Workspaces an assistant event may open: each renders without extra state ('course' and 'class' need a course or a
// class, so they are opened by id, never by a bare mode). Anything else is ignored instead of leaving a blank page.
const MODE_ALIASES = { lab: 'physics', ide: 'code', it: 'code', courses: 'home' };
const OPENABLE_MODES = new Set(['home', 'physics', 'code', 'math', 'advisor', 'campus', 'review', ...SUBJECT_MODES]);
const openableMode = (m) => { const k = MODE_ALIASES[m] || m; return OPENABLE_MODES.has(k) ? k : null; };

// The lesson viewer, the IDE and the workspaces load on demand
const TopicViewer = lazy(() => import('./components/TopicViewer'));
const ChemKit = lazy(() => import('./components/ChemKit'));
const EduStudioIDE = lazy(() => import('./components/EduStudioIDE'));
const MathLab = lazy(() => import('./components/MathLab'));
const SubjectWorkspace = lazy(() => import('./components/SubjectWorkspace'));
const AdvisorPage = lazy(() => import('./components/AdvisorPage'));
const CampusEvents = lazy(() => import('./components/campus/CampusEvents'));

// Its own boundary at every use site, so a first chunk load never suspends (and unmounts) MathLab or a workspace
const QUOTES_ON = { quotes: true };
const QUOTES_OFF = { quotes: false };
const LessonView = (props) => <Suspense fallback={<LoadingPanel compact label="Loading the lesson…" />}><TopicViewer {...props} /></Suspense>;

// Bundled sample lessons, loaded only when the server has none to give (offline, error or an empty library)
const DEFAULT_TOPIC_ID = 'rolling-without-slipping';
const loadFallbackModules = () => Promise.all([
  import('../content/topics/rolling-without-slipping.json'),
  import('../content/topics/billiard-ball-collisions.json'),
  import('../content/topics/lagrangian-mechanics.json'),
]).then((ms) => ms.map((m) => m.default));

const topicSig = new WeakMap();  // topic object -> its JSON, computed once per object
const sigOf = (t) => { let v = topicSig.get(t); if (v === undefined) { v = JSON.stringify(t); topicSig.set(t, v); } return v; };

/** The new list, reusing the previous object for every lesson whose content did not change (and the old array if none did). */
export function mergeTopics(prev, next) {
  const old = new Map(prev.map((t) => [t.id, t]));
  let changed = prev.length !== next.length;
  const out = next.map((t, i) => {
    const p = old.get(t.id);
    if (p && sigOf(p) === sigOf(t)) { if (prev[i] !== p) changed = true; return p; }
    changed = true;
    return t;
  });
  return changed ? out : prev;
}

/**
 * Where a topic opens. Course classes: their course's workspace (the server always sets source.workspace).
 * Library topics: an explicit `workspace`, or Math for a math-kit simulation; otherwise Lab. No guessing from
 * text here: physics lessons mention geometry, integrals and vectors too.
 */
export const workspaceOf = (t) => {
  if (!t) return 'lab';
  if (t.source?.workspace) return t.source.workspace;
  if (t.workspace) return t.workspace;
  if (!t.source?.courseId && t.simulation?.kind === 'math') return 'math';
  return 'lab';
};

export default function App() {
  // an account on this computer (profile.local) starts on the sign-in screen, which resumes it: its session ended with
  // the last launch, so the app must not run on the stale token
  const [user, setUser] = useState(() => { const p = loadProfile(); return p?.local ? null : p; });
  const [resume, setResume] = useState(() => { const p = loadProfile(); return p?.local ? p : null; });
  const [lockNotice, setLockNotice] = useState(null);
  const [account, setAccount] = useState(null);  // accounts on this computer: /api/auth/me (keyState, hasPassword, autoLockMin, ...)
  const [mode, setMode] = useState('home'); // home | course | physics | code | math
  const [courseId, setCourseId] = useState(null);
  // campus: one copy of the unread interest alerts for the tab badge and the My courses card
  const [campusKey, setCampusKey] = useState(0);
  const [campusTab, setCampusTab] = useState('now');  // the Campus tool to open first (set by the My courses card)
  const campusAlerts = useCampusFetch(user ? `${campusPath(user.id, '/alerts')}?unread_only=1` : null, campusKey);
  const campusIntent = useCampusFetch(user ? campusPath(user.id, '/intent') : null, campusKey);
  const campusChanged = useCallback(() => setCampusKey((n) => n + 1), []);
  // back on My courses: alerts may have arrived since (a calendar refresh); away from Campus: forget the tool the card asked for
  const campusSeenMode = useRef(mode);
  useEffect(() => {
    if (campusSeenMode.current === mode) return;
    campusSeenMode.current = mode;
    if (mode === 'home') setCampusKey((n) => n + 1);
    if (mode !== 'campus') setCampusTab('now');
  }, [mode]);
  const campusNotify = campusIntent.data ? campusIntent.data.notify !== false : true;
  const campusUnread = user && campusNotify ? (campusAlerts.data?.unread_count || 0) : 0;
  const [topics, setTopics] = useState([]);
  const [selectedTopicId, setSelectedTopicId] = useState(DEFAULT_TOPIC_ID);
  const [labView, setLabView] = useState('lesson'); // lesson | chem (the Chemistry kit) | tools (STEM kit tools)
  const [toolsKind, setToolsKind] = useState('ee');
  const [exerciseId, setExerciseId] = useState(null); // a code-class lesson opened in the normal lesson view from the IDE
  const [activeTab, setActiveTab] = useState('theory');
  const [liveSimConfig, setLiveSimConfig] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [toasts, setToasts] = useState([]);
  const [agyCli, setAgyCli] = useState(false);
  const [harnessName, setHarnessName] = useState(null);  // Connect AI: the tool the assistant uses, or null for Gemini
  const [ideRequest, setIdeRequest] = useState(null); // a practice set asked for in My courses
  const [homePreset, setHomePreset] = useState(null);
  const [progress, setProgress] = useState(null); // streak, daily goal, quests (engage.py)
  useCommissarEvents({ mode, progress });
  const [workspaceTab, setWorkspaceTab] = useState(null);  // {tab, at} for History/Languages, sent by MCP tools
  const [mathPush, setMathPush] = useState(null);  // functions or a widget sent by the assistant / MCP tools
  const [pendingPrompt, setPendingPrompt] = useState(null);
  const [desktopKey, setDesktopKey] = useState(null);  // {reason} shows the Gemini setup card
  const keyCardDismissed = useRef(false);  // "Later" on a rejected key: don't reopen it on every window focus
  const legacyAsked = useRef(false);  // the computer-wide key is offered once per sign-in
  const localUser = Boolean(user?.local);

  useEffect(() => {
    const onAgyAsk = (e) => {
      if (e.detail?.prompt) {
        setPendingPrompt({ prompt: e.detail.prompt, level: e.detail.level });
        setPanelOpen(true);
      }
    };
    window.addEventListener('agy:ask', onAgyAsk);
    return () => window.removeEventListener('agy:ask', onAgyAsk);
  }, []);

  useEffect(() => {
    // the key card is for accounts on this computer (the desktop app turns them on): its state is in /api/auth/me
    const refresh = () => api('/api/status').then((st) => {
      setAgyCli(Boolean(st.agy_cli_enabled));
      setHarnessName(st.harness_active && st.harness_active !== 'agy' ? st.harness_name : null);
    }).catch(() => {});
    refresh();
    window.addEventListener('andedu:harness-changed', refresh);
    return () => window.removeEventListener('andedu:harness-changed', refresh);
  }, []);
  // accounts on this computer: the account's key state, password and auto-lock (also after any change in its menu)
  const refreshAccount = useCallback(() => {
    if (!localUser) return Promise.resolve(null);
    return api('/api/auth/me').then((me) => {
      if (me.user && me.localAccounts) { setAccount(me); return me; }
      return null;
    }).catch(() => null);
  }, [localUser]);
  useEffect(() => {
    if (!localUser) { setAccount(null); return; }
    refreshAccount().then((me) => {
      if (!me) return;
      if (me.legacyKeyOffer && !legacyAsked.current) {
        legacyAsked.current = true;
        setDesktopKey({ reason: 'legacy' });
      } else if (me.keyInvalid) setDesktopKey({ reason: 'rejected' });
      else if (!me.geminiMode) setDesktopKey({ reason: 'choose' });
      else if (me.keyState === 'locked' || me.keyState === 'unreadable') setDesktopKey({ reason: me.keyState });
    });
  }, [localUser, user?.id, refreshAccount]);
  // fetch the lesson viewer's chunk once signed in, so the first lesson opens without a loading step
  useEffect(() => { if (user) import('./components/TopicViewer'); }, [user]);
  const versionRef = useRef(null);

  const toast = useCallback((text) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  // One refetch at a time (the version poll and TOPIC_UPDATED events often fire together). Unchanged lessons keep
  // their objects, so memoized views skip them, and the update renders as a transition that never blocks input.
  const fallbackLoad = useRef(null);  // loads the sample lessons once; server topics always win the merge
  const loadFallbackTopics = useCallback(() => {
    if (!fallbackLoad.current) {
      fallbackLoad.current = loadFallbackModules().catch((err) => { fallbackLoad.current = null; throw err; });  // retry on the next miss
    }
    return fallbackLoad.current
      .then((fb) => setTopics((p) => (p.length ? p : fb)))
      .catch((err) => console.warn('Sample lessons could not be loaded', err));
  }, []);

  const topicsFetch = useRef(null);
  const topicsDirty = useRef(false);  // asked again while a fetch was running: that fetch may predate the change
  const fetchTopics = useCallback(() => {
    if (topicsFetch.current) { topicsDirty.current = true; return topicsFetch.current; }
    const run = () => api('/api/topics')
      .then((data) => {
        if (Array.isArray(data) && data.length) startTransition(() => setTopics((prev) => mergeTopics(prev, data)));
        else loadFallbackTopics();
      })
      .catch(() => { loadFallbackTopics(); /* keep what we have, or the sample lessons if that is nothing */ })
      .then(() => { if (topicsDirty.current) { topicsDirty.current = false; return run(); } return undefined; });
    topicsFetch.current = run().finally(() => { topicsFetch.current = null; });
    return topicsFetch.current;
  }, [loadFallbackTopics]);

  // Cheap change detection: refetch the (large) topic list only when files changed
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const { version } = await api('/api/topics/version');
        setOnline(true);
        if (version !== versionRef.current) {
          versionRef.current = version;
          await fetchTopics();
        }
      } catch {
        setOnline(false);
        loadFallbackTopics();  // no-op once any lessons are loaded
      }
      if (!stop) setTimeout(tick, document.hidden ? 8000 : 3000);
    };
    tick();
    return () => { stop = true; };
  }, [fetchTopics, loadFallbackTopics]);

  // Course classes open in their own view (any subject); Lab is the physics/chemistry library.
  // A topic missing from the list (just written, or the list is still loading) is fetched, never swapped for another.
  const [classTopicId, setClassTopicId] = useState(null);
  const topicsRef = useRef(topics);
  topicsRef.current = topics;
  const openTopic = useCallback(async (id, tab = 'theory') => {
    if (!id) return;
    let t = topicsRef.current.find((x) => x.id === id);
    if (!t) {
      try {
        t = await api(`/api/topics/${encodeURIComponent(id)}`);
        setTopics((ts) => (ts.some((x) => x.id === t.id) ? ts : [...ts, t]));
      } catch {
        toast('That lesson could not be found. It may still be being written.');
        return;
      }
    }
    setActiveTab(tab);
    setExerciseId(null);
    const ws = workspaceOf(t);
    if (ws === 'math' || SUBJECT_MODES.includes(ws)) { setClassTopicId(t.id); setMode(ws); }  // library lessons too
    else if (ws === 'code') { setClassTopicId(t.id); setMode('class'); }
    else { setSelectedTopicId(t.id); setLabView('lesson'); setMode('physics'); }
  }, [toast]);

  const labTopics = topics.filter((t) => workspaceOf(t) === 'lab');
  const mathTopics = topics.filter((t) => t.source?.courseId && workspaceOf(t) === 'math');
  const activeTopic = (exerciseId && topics.find((t) => t.id === exerciseId)) || labTopics.find((t) => t.id === selectedTopicId) || labTopics[0];
  const classTopic = topics.find((t) => t.id === classTopicId) || null;
  const mathClass = classTopic && workspaceOf(classTopic) === 'math' ? classTopic : null;
  const subjectClass = classTopic && workspaceOf(classTopic) === mode ? classTopic : null;
  const subjectTopics = topics.filter((t) => workspaceOf(t) === mode);  // course classes and library lessons of this subject
  const codeClass = classTopic && workspaceOf(classTopic) === 'code' ? classTopic : null;
  const viewedTopic = mode === 'math' ? mathClass : mode === 'class' ? codeClass : SUBJECT_MODES.includes(mode) ? subjectClass : activeTopic;

  const [pendingNav, setPendingNav] = useState(null);

  useEffect(() => {
    if (!pendingNav) return;
    const timer = setTimeout(() => setPendingNav(null), 14000);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setPendingNav(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pendingNav]);

  useAgyEvents((evt) => {
    const p = evt.payload || {};
    switch (evt.type) {
      case 'GEMINI_KEY_INVALID':
        keyCardDismissed.current = false;
        openKeyCard('rejected');
        break;
      case 'SWITCH_TOPIC': {
        if (p.topicId) {
          const targetTopic = topics.find((x) => x.id === p.topicId);
          const targetTitle = targetTopic?.title || p.topicId;
          const targetTab = p.tab || 'theory';
          const isCurrentTopic = viewedTopic?.id === p.topicId;
          const isCurrentTab = activeTab === targetTab;

          if (!isCurrentTopic || !isCurrentTab) {
            setPendingNav({
              id: `topic-${p.topicId}-${evt.seq || Date.now()}`,
              message: `AGY recommends switching to "${targetTitle}"${p.tab ? ` (${targetTab})` : ''}.`,
              actionLabel: 'Switch now',
              onConfirm: () => openTopic(p.topicId, targetTab),
            });
          }
        } else if (openableMode(p.mode) && mode !== openableMode(p.mode)) {
          const target = openableMode(p.mode);
          setPendingNav({
            id: `mode-${target}-${evt.seq || Date.now()}`,
            message: `AGY recommends switching to ${target} mode.`,
            actionLabel: 'Switch mode',
            onConfirm: () => setMode(target),
          });
        }
        break;
      }
      case 'SWITCH_TAB': {
        if (p.tab && activeTab !== p.tab) {
          setPendingNav({
            id: `tab-${p.tab}-${evt.seq || Date.now()}`,
            message: `AGY recommends switching to the "${p.tab}" tab.`,
            actionLabel: `View ${p.tab}`,
            onConfirm: () => {
              setActiveTab(p.tab);
              setLabView('lesson');
              setMode((m) => (['class', 'math', ...SUBJECT_MODES].includes(m) ? m : 'physics'));
            },
          });
        }
        break;
      }
      case 'MATH_GRAPH': {
        setMathPush({ graph: p, at: evt.seq });
        if (mode !== 'math') {
          setPendingNav({
            id: `math-graph-${evt.seq || Date.now()}`,
            message: 'AGY prepared a math graph. Open in Math Lab?',
            actionLabel: 'Open Math Lab',
            onConfirm: () => setMode('math'),
          });
        }
        break;
      }
      case 'MATH_PREVIEW':
      case 'GEOMETRY_PREVIEW': {
        setMathPush({ spec: p.spec, at: evt.seq });
        if (mode !== 'math') {
          setPendingNav({
            id: `geometry-preview-${evt.seq || Date.now()}`,
            message: evt.type === 'GEOMETRY_PREVIEW' ? 'AGY prepared a geometry/FBD diagram. Open in Math Lab?' : 'AGY prepared a math preview. Open in Math Lab?',
            actionLabel: 'Open Math Lab',
            onConfirm: () => setMode('math'),
          });
        }
        break;
      }
      case 'SWITCH_STUDIO_MODE': {
        if (p.mode && !openableMode(p.mode)) break;  // an unknown workspace would leave the page blank
        const target = p.mode ? openableMode(p.mode) : null;
        const needsModeChange = target && mode !== target;
        const needsTabChange = p.tab && workspaceTab?.tab !== p.tab;
        if (needsModeChange || needsTabChange) {
          setPendingNav({
            id: `studio-${target || ''}-${evt.seq || Date.now()}`,
            message: `AGY recommends switching to ${target || 'workspace'}${p.tab ? ` (${p.tab})` : ''}.`,
            actionLabel: 'Switch now',
            onConfirm: () => {
              if (target) setMode(target);
              if (p.tab) setWorkspaceTab({ ...p, tab: p.tab, mode: p.sessionMode || target, unitId: p.unitId, at: evt.seq });
            },
          });
        }
        break;
      }
      case 'SET_SIM_CONFIG': {
        setLiveSimConfig({ ...p, _at: evt.seq });
        const isViewingSim = activeTab === 'simulation' && ((mode === 'physics' && labView === 'lesson') || mode === 'class');
        if (isViewingSim) {
          toast('AGY updated the simulation settings.');
        } else {
          setPendingNav({
            id: `sim-config-${evt.seq || Date.now()}`,
            message: 'AGY updated simulation parameters. View simulation?',
            actionLabel: 'View simulation',
            onConfirm: () => {
              setActiveTab('simulation');
              setLabView('lesson');
              setMode((m) => (m === 'class' ? 'class' : 'physics'));
            },
          });
        }
        break;
      }
      case 'TOPIC_UPDATED':
      case 'TOPIC_CREATED': {
        fetchTopics();
        if (p.topicId && p.autoSelect === true && viewedTopic?.id !== p.topicId) {
          setPendingNav({
            id: `topic-created-${p.topicId}-${evt.seq || Date.now()}`,
            message: `AGY created a new lesson: "${p.title || p.topicId}". Open it?`,
            actionLabel: 'Open lesson',
            onConfirm: () => openTopic(p.topicId),
          });
        }
        if (evt.type === 'TOPIC_CREATED' && p.title && p.autoSelect !== false) toast(`New lesson: ${p.title}`);
        break;
      }
      case 'CLASS_ADAPTED':
        toast(`Class ${p.seq} is being rewritten ${p.direction === 'easier' ? 'with more support' : 'to be more challenging'} after your ${Math.round(p.score * 100)}% quiz.`);
        break;
      case 'JOB_UPDATE':
        if (p.status === 'error' && p.kind === 'simulation') toast(`Simulation failed: ${p.error}`);
        if (p.status === 'done' && p.kind === 'simulation') toast('A new simulation is ready.');
        break;
      default:
    }
  });

  const openKeyCard = useCallback((reason) => {
    if (!localUser) return;
    refreshAccount();
    setDesktopKey({ reason });
  }, [localUser, refreshAccount]);
  // the account menu opens the card to replace or remove the key; a request that needed a key and found none opens
  // it to add one; a key Google rejected while the window was in the background shows up when it comes back
  useEffect(() => {
    if (!localUser) return undefined;
    const onManage = () => openKeyCard('manage');
    const onMissing = () => openKeyCard('missing');
    const onVisible = () => {
      if (document.hidden || keyCardDismissed.current) return;
      refreshAccount().then((me) => { if (me?.keyInvalid) setDesktopKey((k) => k || { reason: 'rejected' }); });
    };
    window.addEventListener('sciedu:key-setup', onManage);
    window.addEventListener('andedu:key-missing', onMissing);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('sciedu:key-setup', onManage);
      window.removeEventListener('andedu:key-missing', onMissing);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [openKeyCard, localUser, refreshAccount]);
  const loadProgress = useCallback(() => {
    if (!user?.id) return;
    api(`/api/engage/${user.id}`).then(setProgress).catch(() => {});
  }, [user?.id]);
  useEffect(() => { loadProgress(); }, [loadProgress, mode]);
  // a new day can start while the tab is open
  useEffect(() => {
    const onVisible = () => { if (!document.hidden) loadProgress(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadProgress]);

  const signIn = (u) => {
    saveProfile(u); setUser(u); setMode('home');
    setResume(null); setLockNotice(null); legacyAsked.current = false; keyCardDismissed.current = false;
  };
  const signOut = useCallback(() => {
    api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    saveProfile(null); setUser(null); setCourseId(null); setProgress(null); setMode('home'); setPanelOpen(false);
    setResume(null); setDesktopKey(null);
  }, []);

  useEffect(() => {
    const onExpired = (e) => {
      const p = loadProfile();
      setResume(p?.local ? p : null);  // accounts on this computer: open it again (a password account asks for it)
      // a job's key locked long ago (accounts on this computer): say why the sign-in screen is back
      setLockNotice(e?.detail?.reason === 'key_locked' ? 'Your session ended while you were away. Sign in again to continue.' : null);
      setToken(null); if (!p?.local) saveProfile(null);  // kept so a reload still picks the account
      setUser(null); setProgress(null); setMode('home'); setDesktopKey(null);
    };
    window.addEventListener('andedu:signed-out', onExpired);
    return () => window.removeEventListener('andedu:signed-out', onExpired);
  }, []);

  // Accounts on this computer: "Lock now" and the idle timer end the session and drop the key from memory; the
  // sign-in screen then asks for this account's password (the profile is kept so it is picked again).
  const lockNow = useCallback((noticeText) => {
    const p = loadProfile();
    api('/api/auth/lock', { method: 'POST' }).catch(() => {}).finally(() => {
      setToken(null);
      setResume(p?.local ? p : null); setLockNotice(noticeText || null);
      setUser(null); setAccount(null); setCourseId(null); setProgress(null); setMode('home'); setPanelOpen(false); setDesktopKey(null);
    });
  }, []);
  useEffect(() => {
    const onLock = () => lockNow(null);
    const onChanged = () => { refreshAccount(); };
    window.addEventListener('andedu:lock', onLock);
    window.addEventListener('andedu:account-changed', onChanged);
    return () => {
      window.removeEventListener('andedu:lock', onLock);
      window.removeEventListener('andedu:account-changed', onChanged);
    };
  }, [lockNow, refreshAccount]);
  // the idle timer: input only (the UI's own polls don't count); the server locks too, as a backstop
  const idleMin = localUser && account?.hasPassword ? account.autoLockMin || 0 : 0;
  useEffect(() => {
    if (!idleMin) return undefined;
    let last = Date.now();
    const limit = idleMin * 60_000;
    const check = () => {
      if (Date.now() - last < limit) return false;
      lockNow(`${user?.name || 'Your account'} locked after ${idleMin} min without activity. Enter the password to continue.`);
      return true;
    };
    const bump = () => { last = Date.now(); };
    const onVisible = () => { if (!check() && !document.hidden) bump(); };  // back after a long time away: lock first
    const inputs = ['mousemove', 'keydown', 'pointerdown', 'scroll', 'wheel', 'touchstart'];
    inputs.forEach((t) => window.addEventListener(t, bump, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(check, 15_000);
    return () => {
      inputs.forEach((t) => window.removeEventListener(t, bump, { capture: true }));
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [idleMin, lockNow, user?.name]);
  // leaving the Lab drops the lesson opened from the IDE and returns the Lab to its lesson view
  useEffect(() => { if (mode !== 'physics') { setExerciseId(null); setLabView('lesson'); } }, [mode]);
  const switchMode = (m) => { setMode(m); if (m === 'home') setCourseId(null); };
  const openCampus = (tab = 'now') => { setCampusTab(tab); setMode('campus'); };
  const openCourse = (id) => { setCourseId(id); setMode('course'); };
  const openStemTools = (k) => { setToolsKind(k); setLabView('tools'); setMode('physics'); };
  const openExercises = (id) => { setExerciseId(id); setActiveTab('practice'); setLabView('lesson'); setMode('physics'); };

  if (!user) return <LoginPage key={resume?.id || 'signin'} onSignedIn={signIn} resume={resume} notice={lockNotice} />;

  // previous/next class for whichever course class is on screen
  const siblingsOf = (t) => (t?.source?.courseId
    ? topics.filter((x) => x.source?.courseId === t.source.courseId).sort((a, b) => (a.source.classSeq || 0) - (b.source.classSeq || 0))
    : []);
  const classNav = (t) => {
    const sib = siblingsOf(t), i = sib.findIndex((x) => x.id === t?.id);
    return i < 0 ? {} : {
      prevClass: sib[i - 1], nextClass: sib[i + 1], onHome: () => switchMode('home'),
      onOpenClass: (id) => { openTopic(id); document.getElementById('main')?.scrollTo(0, 0); },
    };
  };
  const showSidebar = mode === 'physics';
  const ideMode = mode === 'code';
  const navMode = mode === 'class' ? 'code' : mode === 'course' || mode === 'review' ? 'home' : mode;

  return (
    <div className="app">
      <Navbar
        studioMode={navMode}
        onSwitchStudioMode={switchMode}
        user={user}
        onSignOut={signOut}
        online={online}
        panelOpen={panelOpen}
        onTogglePanel={() => setPanelOpen((o) => !o)}
        assistantName={agyCli ? 'AGY' : 'Assistant'}
        onOpenTopics={() => setSidebarOpen(true)}
        badges={{ campus: campusUnread }}
        streakChip={(
          <>
          <CommissarChip />
          <StreakChip
            progress={progress}
            onOpen={() => {
              if (mode === 'home') return;
              setPendingNav({
                id: `open-home-${Date.now()}`,
                message: 'Switch to My courses dashboard?',
                actionLabel: 'Go to My courses',
                onConfirm: () => switchMode('home'),
              });
            }}
          />
          </>
        )}
      />

      <div className={`workspace${showSidebar ? '' : ' no-sidebar'}${panelOpen ? ' has-panel' : ''}`}>
        {showSidebar && (
          <Sidebar topics={labTopics} selectedTopicId={activeTopic?.id} open={sidebarOpen}
            onClose={() => setSidebarOpen(false)} onSelectTopic={(id) => openTopic(id)} />
        )}

        <LoadingPrefs.Provider value={quotesEnabled(progress) ? QUOTES_ON : QUOTES_OFF}>
        <main className="main" id="main">
          {/* one broken view must not blank the app; the key clears the error when the workspace changes */}
          <ErrorBoundary key={`${mode}:${courseId || ''}`} name={mode}>
          {mode === 'home' && (
            <CoursesHome user={user} onOpenCourse={openCourse} initialPreset={homePreset}
              progress={progress} onProgress={setProgress} onOpenTopic={(id) => openTopic(id)} onReview={() => setMode('review')}
              onCodePractice={(req) => { setIdeRequest(req); setMode('code'); }}
              campus={(
                <ErrorBoundary quiet>
                  <CampusGlance key={user.id} userId={user.id} alerts={campusAlerts.data} notify={campusNotify} onOpen={openCampus} />
                </ErrorBoundary>
              )} />
          )}
          {mode === 'campus' && (
            <Suspense fallback={<LoadingPanel page />}>
              <div className="page page-wide">
                <CampusEvents key={user.id} user={user} initialTab={campusTab} onAlertsChanged={campusChanged} />
              </div>
            </Suspense>
          )}
          {SUBJECT_MODES.includes(mode) && (
            <Suspense fallback={<LoadingPanel page />}>
              <SubjectWorkspace key={mode} kind={mode} requestedTab={workspaceTab} classTopic={subjectClass} topics={subjectTopics} onOpenTopic={(id) => openTopic(id)}
                renderClass={(t) => (
                  <LessonView key={t.id} embedded topic={t} activeTab={activeTab} setActiveTab={setActiveTab}
                    liveSimConfig={liveSimConfig} userId={user.id} onOpenCourse={openCourse} {...classNav(t)} />
                )} />
            </Suspense>
          )}
          {mode === 'advisor' && (
            <Suspense fallback={<LoadingPanel page />}>
              <AdvisorPage user={user} onOpenCourse={openCourse} />
            </Suspense>
          )}
          {mode === 'review' && <ReviewSession userId={user.id} onDone={() => switchMode('home')} />}
          {mode === 'course' && courseId && (
            <CourseView key={courseId} courseId={courseId} onBack={() => switchMode('home')} onOpenTopic={(id) => openTopic(id)} />
          )}
          {mode === 'physics' && (
            <div className="page">
              <div className="btn-row" role="group" aria-label="Lab view">
                <button type="button" className={`btn btn-sm ${labView === 'lesson' ? 'btn-secondary' : 'btn-quiet'}`}
                  aria-pressed={labView === 'lesson'} onClick={() => setLabView('lesson')}>
                  <BookOpen size={14} aria-hidden="true" /> Lesson
                </button>
                <button type="button" className={`btn btn-sm ${labView === 'chem' ? 'btn-secondary' : 'btn-quiet'}`}
                  aria-pressed={labView === 'chem'} onClick={() => setLabView('chem')}>
                  <FlaskConical size={14} aria-hidden="true" /> Chemistry kit
                </button>
                <button type="button" className={`btn btn-sm ${labView === 'tools' ? 'btn-secondary' : 'btn-quiet'}`}
                  aria-pressed={labView === 'tools'} onClick={() => setLabView('tools')}>
                  <Wrench size={14} aria-hidden="true" /> STEM tools
                </button>
              </div>
              {labView === 'tools' ? (
                <section aria-labelledby="stem-tools-title">
                  <header className="page-head">
                    <div>
                      <h1 id="stem-tools-title">STEM tools</h1>
                      <p>Calculators and visualizers for the circuits, machine learning, systems, statistics and bioinformatics kits. Nothing here uses a model or costs anything.</p>
                    </div>
                  </header>
                  <div className="kt-tabs" role="radiogroup" aria-label="Kit">
                    {STEM_KITS.map((k) => (
                      <button key={k} type="button" role="radio" aria-checked={toolsKind === k} className="kt-seg" onClick={() => setToolsKind(k)}>{STEM_KIT_LABEL[k]}</button>
                    ))}
                  </div>
                  {(() => {
                    const Desk = KIT_TOOLS[toolsKind];
                    return (
                      <ErrorBoundary key={toolsKind}>
                        <Suspense fallback={<LoadingPanel compact label="Loading the tools…" />}><Desk kind={toolsKind} /></Suspense>
                      </ErrorBoundary>
                    );
                  })()}
                </section>
              ) : labView === 'chem' ? (
                <section aria-labelledby="chem-kit-title">
                  <header className="page-head">
                    <div>
                      <h1 id="chem-kit-title">Chemistry kit</h1>
                      <p>Interactive chemistry widgets: reaction rates, equilibrium, titration, gas laws and more. Press Lesson, or pick a topic from the list, to go back to the lesson.</p>
                    </div>
                  </header>
                  <Suspense fallback={<LoadingPanel compact label="Loading the Chemistry kit…" />}>
                    <ChemKit />
                  </Suspense>
                </section>
              ) : activeTopic ? (
                <LessonView embedded topic={activeTopic} activeTab={activeTab} setActiveTab={setActiveTab}
                  liveSimConfig={liveSimConfig} userId={user.id} onOpenCourse={openCourse} {...classNav(activeTopic)} />
              ) : <LoadingPanel label="Loading lessons…" />}
            </div>
          )}
          {mode === 'class' && (codeClass ? (
            <Suspense fallback={<LoadingPanel page label="Loading the IDE…" />}>
              <EduStudioIDE initialMode="code" classTopic={codeClass} {...classNav(codeClass)} userId={user.id} onOpenTopic={(id) => openTopic(id)} onOpenTools={openStemTools} onOpenExercises={openExercises} onSwitchToPhysics={() => setMode('physics')} />
            </Suspense>
          ) : <LoadingPanel page label="Loading the class…" />)}
          {ideMode && (
            <Suspense fallback={<LoadingPanel page label="Loading the IDE…" />}>
              <EduStudioIDE initialMode="code" onSwitchToPhysics={() => setMode('physics')} request={ideRequest}
                onNewPracticeSet={() => { setHomePreset({ intent: 'code', at: Date.now() }); setMode('home'); }} />
            </Suspense>
          )}
          {mode === 'math' && (
            <Suspense fallback={<LoadingPanel page label="Loading Math…" />}>
              <MathLab user={user} classTopic={mathClass} mathTopics={mathTopics} onOpenTopic={(id) => openTopic(id)} push={mathPush}
                renderClass={(t) => (
                  <LessonView key={t.id} embedded topic={t} activeTab={activeTab} setActiveTab={setActiveTab}
                    liveSimConfig={liveSimConfig} userId={user.id} onOpenCourse={openCourse} {...classNav(t)} />
                )} />
            </Suspense>
          )}
          </ErrorBoundary>
        </main>
        </LoadingPrefs.Provider>

        <ErrorBoundary name="assistant">
        <AgyBridgeDrawer open={panelOpen} onClose={() => setPanelOpen(false)} activeTopicId={viewedTopic?.id} agyCli={agyCli} harnessName={harnessName}
          courseId={mode === 'course' ? courseId : viewedTopic?.source?.courseId}
          userId={user.id} pendingPrompt={pendingPrompt} onClearPendingPrompt={() => setPendingPrompt(null)} />
        </ErrorBoundary>
      </div>

      {!panelOpen && (
        <button type="button" className={`assistant-fab${mode === 'code' || mode === 'class' ? ' fab-left' : ''}`} onClick={() => setPanelOpen(true)} aria-label={agyCli ? 'Ask AGY' : 'Open the assistant'}>
          <TuxIcon size={22} /><span>{agyCli ? 'Ask AGY' : 'Assistant'}</span>
        </button>
      )}
      {pendingNav && (
        <aside className="nav-proposal-banner" role="alert" aria-live="polite">
          <div className="nav-proposal-content">
            <Compass size={18} className="nav-proposal-icon" aria-hidden="true" />
            <span className="nav-proposal-text">{pendingNav.message}</span>
          </div>
          <div className="nav-proposal-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary nav-proposal-confirm"
              onClick={() => {
                const fn = pendingNav.onConfirm;
                setPendingNav(null);
                fn?.();
              }}
            >
              {pendingNav.actionLabel || 'Switch'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-quiet nav-proposal-dismiss"
              onClick={() => setPendingNav(null)}
              aria-label="Dismiss navigation suggestion"
            >
              Dismiss
            </button>
          </div>
        </aside>
      )}
      <CommissarConsole />
      <ErrorBoundary quiet name="rewards"><RewardLayer focusMode={progress?.focusMode} onReward={loadProgress} /></ErrorBoundary>
      {desktopKey && (
        <DesktopKeySetup key={desktopKey.reason} reason={desktopKey.reason} account={account}
          onClose={() => { keyCardDismissed.current = true; setDesktopKey(null); }}
          onDone={(msg) => {
            const adopted = desktopKey.reason === 'legacy';
            setDesktopKey(null);
            if (msg) toast(msg);
            refreshAccount().then((me) => {
              if (adopted && me && !me.geminiMode) setDesktopKey({ reason: 'choose' });
            });
          }} />
      )}
      <div className="toast-region" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}
      </div>
    </div>
  );
}
