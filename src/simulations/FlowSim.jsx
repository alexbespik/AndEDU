import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Play, Pause, RotateCcw, AlertTriangle } from 'lucide-react';
import { canvasPalette } from '../theme';
import { tryCompile } from '../lib/expr';

// kind "flow": the pipe, hose or tank itself, with water moving through it at the local speed.
// Steady, frictionless, incompressible flow: v = Q / A (continuity) and Bernoulli for P.
// solve() mirrors flowspec.solve() on the server, which checks the default settings.

const SPEEDS = [0.25, 0.5, 1, 2, 4];
const P_ATM = 101325;
const MONO = '"IBM Plex Mono", "JetBrains Mono", monospace';

function fmtP(p) {
  if (!isFinite(p)) return '—';
  return Math.abs(p) >= 1e6 ? `${(p / 1e6).toFixed(3)} MPa` : `${(p / 1000).toFixed(1)} kPa`;
}
const fmt = (v, d = 2) => (isFinite(v) ? Number(v).toFixed(d) : '—');

function useCompiled(spec) {
  return useMemo(() => {
    const errors = [];
    const c = (e, fb = 0) => {
      const [fn, err] = tryCompile(e ?? fb, fb);
      if (err) errors.push(err);
      return fn;
    };
    const drive = spec.drive || { type: 'pump' };
    return {
      rho: c(spec.fluid?.rho, 1000), g: c(spec.fluid?.g, 9.8),
      drive: { type: drive.type, label: drive.label, level: 'level' in drive ? c(drive.level) : null,
        Q: 'Q' in drive ? c(drive.Q) : null, v: 'v' in drive ? c(drive.v) : null, P: 'P' in drive ? c(drive.P) : null },
      pipe: (spec.pipe || []).map((n) => ({ x: c(n.x), y: c(n.y), d: c(n.d, 0.02), label: n.label, name: n.name })),
      scenery: (spec.scenery || []).map((s) => ({ type: s.type, label: s.label,
        x: 'x' in s ? c(s.x) : null, y: 'y' in s ? c(s.y) : null, width: 'width' in s ? c(s.width) : null, height: 'height' in s ? c(s.height) : null })),
      errors,
    };
  }, [spec]);
}

function solve(cs, spec, params) {
  const rho = cs.rho(params), g = cs.g(params);
  const patm = spec.pressure === 'gauge' ? 0 : P_ATM;
  const nodes = cs.pipe.map((n) => {
    const d = n.d(params);
    return { x: n.x(params), y: n.y(params), d, A: d > 0 ? Math.PI * d * d / 4 : NaN, label: n.label, name: n.name };
  });
  const last = nodes[nodes.length - 1];
  let Q, ref;
  if (cs.drive.type === 'tank') {
    const level = cs.drive.level ? cs.drive.level(params) : 0;
    const head = level - last.y;
    const vOut = head > 0 ? Math.sqrt(2 * g * head) : 0;
    Q = vOut * last.A;
    ref = { P: patm, v: 0, y: level, label: 'surface', level };
  } else {
    Q = cs.drive.Q ? cs.drive.Q(params) : (cs.drive.v ? cs.drive.v(params) : 0) * nodes[0].A;
    if (cs.drive.P) ref = { P: cs.drive.P(params), v: Q / nodes[0].A, y: nodes[0].y, label: nodes[0].label || 'in' };
    else ref = { P: patm, v: Q / last.A, y: last.y, label: last.label || 'out' };
  }
  const pAt = (v, y) => ref.P + 0.5 * rho * (ref.v * ref.v - v * v) + rho * g * (ref.y - y);
  for (const n of nodes) { n.v = Q / n.A; n.P = pAt(n.v, n.y); }
  // arc-length samples along the centre line (world metres) for drawing and for the moving water
  const segs = [];
  let L = 0;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push({ a, b, s0: L, len });
    L += len;
  }
  const at = (s) => {
    s = Math.min(Math.max(s, 0), L);
    let sg = segs[segs.length - 1];
    for (const k of segs) { if (s <= k.s0 + k.len) { sg = k; break; } }
    const f = sg.len > 0 ? (s - sg.s0) / sg.len : 0;
    const x = sg.a.x + f * (sg.b.x - sg.a.x), y = sg.a.y + f * (sg.b.y - sg.a.y);
    const d = sg.a.d + f * (sg.b.d - sg.a.d);
    const v = Q / (Math.PI * d * d / 4);
    const tx = sg.len > 0 ? (sg.b.x - sg.a.x) / sg.len : 1, ty = sg.len > 0 ? (sg.b.y - sg.a.y) / sg.len : 0;
    return { x, y, d, v, P: pAt(v, y), tx, ty };
  };
  const floor = spec.pressure === 'gauge' ? -P_ATM : 0;
  let minP = Infinity, maxP = -Infinity, vmax = 0;
  const N = 200;
  for (let i = 0; i <= N; i++) {
    const p = at(L * i / N);
    minP = Math.min(minP, p.P); maxP = Math.max(maxP, p.P); vmax = Math.max(vmax, p.v);
  }
  return { rho, g, patm, Q, ref, nodes, L, at, minP, maxP, vmax, broken: minP < floor, floor };
}

export default function FlowSim({ spec }) {
  const cs = useCompiled(spec);
  const initial = useMemo(() => Object.fromEntries((spec.params || []).map((p) => [p.name, Number(p.value ?? p.min ?? 0)])), [spec]);
  const [params, setParams] = useState(initial);
  const [running, setRunning] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState(null);
  useEffect(() => { setParams(initial); }, [initial]);

  const sol = useMemo(() => solve(cs, spec, params), [cs, spec, params]);
  const base = useMemo(() => solve(cs, spec, initial), [cs, spec, initial]);  // fixed gauge/arrow scales
  const labelled = sol.nodes.map((n, i) => ({ ...n, i })).filter((n) => n.label);
  const sel = labelled.find((n) => n.i === selected) || labelled[1] || labelled[0];

  const canvasRef = useRef(null);
  const live = useRef(null);
  live.current = { sol, running, speed, base, sel: sel?.i, params };
  const dots = useRef([]);
  const jets = useRef([]);

  const reset = () => { setParams(initial); dots.current = []; jets.current = []; };

  useEffect(() => {
    let raf, lastT = 0;
    const draw = (now) => {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      if (!canvas) return;
      const { sol: S, running: run, speed: spd, base: B, sel: selI } = live.current;
      const dt = lastT ? Math.min((now - lastT) / 1000, 0.05) : 0;
      lastT = now;
      const pal = canvasPalette();
      const dpr = window.devicePixelRatio || 1;
      const W = canvas.clientWidth, H = canvas.clientHeight;
      if (canvas.width !== Math.floor(W * dpr) || canvas.height !== Math.floor(H * dpr)) {
        canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = pal.surface; ctx.fillRect(0, 0, W, H);
      if (!S.nodes.length || !(S.L > 0)) return;

      // ---- world box: pipe, scenery, tank and a free jet, at one scale for x and y (true proportions)
      const xs = S.nodes.map((n) => n.x), ys = S.nodes.map((n) => n.y);
      let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(0, ...ys), y1 = Math.max(...ys);
      const tank = cs.drive.type === 'tank';
      const span0 = Math.max(x1 - x0, y1 - y0, 0.2);
      if (tank) { x0 -= span0 * 0.3; y1 = Math.max(y1, S.ref.level * 1.12); }
      if (cs.drive.type === 'pump') x0 -= span0 * 0.18;
      if (spec.outlet === 'open') x1 += span0 * 0.35;
      for (const s of cs.scenery) {
        if (s.x) { const sx = s.x(live.current.params); if (isFinite(sx)) { x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); } }
      }
      const padL = 70, padR = 30, padT = 104, padB = 56;
      const scale = Math.min((W - padL - padR) / Math.max(x1 - x0, 1e-6), (H - padT - padB) / Math.max(y1 - y0, 1e-6));
      const offX = padL + ((W - padL - padR) - (x1 - x0) * scale) / 2;
      const X = (x) => offX + (x - x0) * scale;
      const Y = (y) => H - padB - (y - y0) * scale;
      const dmax = Math.max(...S.nodes.map((n) => n.d));
      const halfPx = (d) => Math.max(3, (d / dmax) * 13);   // drawn wider than life, in true ratio
      const ink = pal.ink, soft = pal['ink-soft'], accent = pal.accent;
      const tag = (txt, x, y, color, align = 'left', bold = false) => {  // text on a backdrop, readable over hatching
        ctx.font = `${bold ? 'bold ' : ''}11px ${MONO}`; ctx.textAlign = align;
        const w = ctx.measureText(txt).width, lx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
        ctx.fillStyle = pal.surface; ctx.fillRect(lx - 2, y - 10, w + 4, 14);
        ctx.fillStyle = color; ctx.fillText(txt, x, y);
      };

      // ---- ground and scenery (the ground sits just under a pipe or pump that rests on it)
      const n0 = S.nodes[0];
      const pumpHalf = 22;
      const gy = Math.max(Y(Math.min(0, y0)), Math.max(...S.nodes.map((n) => Y(n.y) + halfPx(n.d) + 3)),
        cs.drive.type === 'pump' ? Y(n0.y) + pumpHalf : 0);
      ctx.strokeStyle = pal['rule-strong']; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(10, gy); ctx.lineTo(W - 10, gy); ctx.stroke();
      ctx.lineWidth = 1;
      for (let x = 14; x < W - 10; x += 12) { ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x - 8, gy + 8); ctx.stroke(); }
      const P = live.current.params;
      for (const s of cs.scenery) {
        const w = s.width ? s.width(P) : 0.2, h = s.height ? s.height(P) : 1;
        if (s.type === 'wall' && s.x) {
          const L = X(s.x(P)), R = X(s.x(P) + w), T = Y(h);
          ctx.strokeStyle = soft; ctx.lineWidth = 1.5; ctx.strokeRect(L, T, R - L, gy - T);
          ctx.save(); ctx.beginPath(); ctx.rect(L, T, R - L, gy - T); ctx.clip();
          ctx.lineWidth = 1; for (let k = -(gy - T); k < R - L + (gy - T); k += 9) { ctx.beginPath(); ctx.moveTo(L + k, gy); ctx.lineTo(L + k + (gy - T), T); ctx.stroke(); }
          ctx.restore();
          if (s.label) { ctx.fillStyle = soft; ctx.font = `11px ${MONO}`; ctx.textAlign = 'center'; ctx.fillText(s.label, (L + R) / 2, gy + 20); }
        } else if (s.type === 'box' && s.x) {
          const bx = X(s.x(P)), by = Y((s.y ? s.y(P) : 0) + h);
          ctx.strokeStyle = soft; ctx.lineWidth = 1.5; ctx.strokeRect(bx, by, w * scale, h * scale);
          if (s.label) { ctx.fillStyle = soft; ctx.font = `12px ${MONO}`; ctx.textAlign = 'center'; ctx.fillText(s.label, bx + w * scale / 2, by + h * scale / 2 + 4); }
        }
      }

      // ---- source: pump box, tank or a supply pipe from the left
      const water = 'rgba(64, 156, 230, 0.55)';
      if (cs.drive.type === 'pump') {
        const bw = 74, bh = 2 * pumpHalf, bx = X(n0.x) - bw, by = Math.min(Y(n0.y) - bh / 2, gy - bh);
        ctx.fillStyle = pal.sunk; ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.strokeRect(bx, by, bw, bh);
        ctx.fillStyle = ink; ctx.font = `13px ${MONO}`; ctx.textAlign = 'center';
        ctx.fillText(cs.drive.label || 'Pump', bx + bw / 2, by + bh / 2 + 4);
      } else if (tank) {
        const tl = X(x0 + span0 * 0.02), tr = X(n0.x) - 1, tb = Y(Math.min(n0.y - n0.d, y0)), tt = Y(S.ref.level * 1.1 + 0.05 * span0);
        const surf = Y(S.ref.level);
        ctx.fillStyle = water; ctx.fillRect(tl, surf, tr - tl, tb - surf);
        ctx.strokeStyle = ink; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(tl, tt); ctx.lineTo(tl, tb); ctx.lineTo(tr, tb); ctx.lineTo(tr, tt); ctx.stroke();
        ctx.strokeStyle = pal.info; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(tl, surf); ctx.lineTo(tr, surf); ctx.stroke();
        ctx.fillStyle = pal.info; ctx.beginPath(); ctx.moveTo(tr - 18, surf - 9); ctx.lineTo(tr - 8, surf - 9); ctx.lineTo(tr - 13, surf - 1); ctx.fill();
        ctx.fillStyle = soft; ctx.font = `11px ${MONO}`; ctx.textAlign = 'left';
        ctx.fillText(`surface, P = P_atm, v ≈ 0, y = ${fmt(S.ref.level)} m`, tl + 4, surf - 6);
      } else {
        ctx.strokeStyle = soft; ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(X(n0.x) - 40, Y(n0.y)); ctx.lineTo(X(n0.x), Y(n0.y)); ctx.stroke(); ctx.setLineDash([]);
      }

      // ---- the pipe: water shaded by local pressure (darker = higher), walls on both sides
      const step = Math.max(S.L / 240, 1e-4);
      const samples = [];
      for (let s = 0; s <= S.L + 1e-9; s += step) samples.push(S.at(s));
      if (samples.length < 2) samples.push(S.at(S.L));
      const pts = samples.map((p, k) => {
        const a = samples[Math.max(0, k - 1)], b = samples[Math.min(samples.length - 1, k + 1)];
        let tx = X(b.x) - X(a.x), ty = Y(b.y) - Y(a.y); const m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
        const h = halfPx(p.d);
        return { cx: X(p.x), cy: Y(p.y), nx: -ty, ny: tx, h, P: p.P };
      });
      const pr = Math.max(S.maxP - S.minP, 1);
      for (let k = 0; k < pts.length - 1; k++) {
        const a = pts[k], b = pts[k + 1];
        const f = (a.P - S.minP) / pr;
        ctx.fillStyle = a.P < S.floor ? 'rgba(220, 60, 60, 0.75)' : `hsla(207, 75%, ${68 - 30 * f}%, 0.85)`;
        ctx.beginPath();
        ctx.moveTo(a.cx + a.nx * a.h, a.cy + a.ny * a.h); ctx.lineTo(b.cx + b.nx * b.h, b.cy + b.ny * b.h);
        ctx.lineTo(b.cx - b.nx * b.h, b.cy - b.ny * b.h); ctx.lineTo(a.cx - a.nx * a.h, a.cy - a.ny * a.h);
        ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = ink; ctx.lineWidth = 2;
      for (const sgn of [1, -1]) {
        ctx.beginPath();
        pts.forEach((p, k) => { const px = p.cx + sgn * p.nx * (p.h + 1), py = p.cy + sgn * p.ny * (p.h + 1); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
        ctx.stroke();
      }

      // ---- moving water: dots carried at the local speed v = Q / A (slowed down to watchable)
      const play = Math.min(1, (S.L / 3) / Math.max(S.vmax, 1e-6));
      const want = Math.min(260, Math.max(40, Math.round(pts.length * 0.9)));
      while (dots.current.length < want) dots.current.push({ s: Math.random() * S.L, u: Math.random() * 1.5 - 0.75 });
      if (dots.current.length > want) dots.current.length = want;
      const adv = run && !S.broken && S.Q > 0 ? dt * spd * play : 0;
      const open = spec.outlet === 'open';
      for (const d of dots.current) {
        const p = S.at(d.s);
        d.s += p.v * adv;
        if (d.s > S.L) {
          if (open && adv > 0) {
            const e = S.at(S.L);
            jets.current.push({ x: e.x, y: e.y, vx: e.v * e.tx, vy: e.v * e.ty, u: d.u * e.d / 2 });
          }
          d.s -= S.L; d.u = Math.random() * 1.5 - 0.75;
        }
        const q = S.at(d.s);
        const k = Math.min(pts.length - 1, Math.round(d.s / step));
        const pp = pts[k];
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath(); ctx.arc(X(q.x) + pp.nx * pp.h * d.u, Y(q.y) + pp.ny * pp.h * d.u, 1.8, 0, Math.PI * 2); ctx.fill();
      }
      // free jet after an open outlet: each drop is a projectile
      const jdt = adv;
      jets.current = jets.current.filter((j) => {
        j.vy -= S.g * jdt; j.x += j.vx * jdt; j.y += j.vy * jdt;
        return j.y > Math.min(0, y0) && X(j.x) < W && X(j.x) > 0;
      }).slice(-500);
      ctx.fillStyle = 'rgba(64, 156, 230, 0.9)';
      for (const j of jets.current) { ctx.beginPath(); ctx.arc(X(j.x), Y(j.y), 2, 0, Math.PI * 2); ctx.fill(); }

      // ---- labelled points: circled label, height dimension, speed arrow, pressure gauge
      const vRef = Math.max(B.vmax, 1e-6) * 1.6;
      const gauges = [];
      const pFull = (() => { const top = Math.max(B.maxP, S.patm, 1) * 1.5; const e = 10 ** Math.floor(Math.log10(top)); return Math.ceil(top / e) * e; })();
      S.nodes.forEach((n, i) => {
        if (!n.label) return;
        const k = Math.min(pts.length - 1, Math.round(S.nodes.slice(0, i).reduce((acc, _, j) => acc + Math.hypot(S.nodes[j + 1].x - S.nodes[j].x, S.nodes[j + 1].y - S.nodes[j].y), 0) / step));
        const p = pts[k], cx = X(n.x), cy = Y(n.y);
        const isSel = i === selI;
        // height above the ground, like the dimension lines in a worked solution
        if (gy - cy > p.h + 44) {  // too close to the ground for a dimension line: the table has the height
          ctx.strokeStyle = pal.plum; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
          ctx.beginPath(); ctx.moveTo(cx, cy + p.h + 2); ctx.lineTo(cx, gy); ctx.stroke(); ctx.setLineDash([]);
          tag(`y${n.label} = ${fmt(n.y)} m`, cx + 5, Math.max((cy + gy) / 2, cy + p.h + 30), pal.plum);
        }
        // speed arrow along the pipe, length ~ v
        const len = 14 + 60 * Math.min(n.v / vRef, 1.4);
        const t = S.at(Math.min(S.L, k * step + (i < S.nodes.length - 1 ? step * 0.5 : 0))), tx = t.tx, ty = -t.ty;
        const side = p.ny >= 0 ? 1 : -1;  // the lower side of the pipe; gauges sit above
        const ax = cx + side * p.nx * (p.h + 16), ay = cy + side * p.ny * (p.h + 16);
        const bx = ax + tx * len, by = ay + ty * len;
        ctx.strokeStyle = pal.gold; ctx.fillStyle = pal.gold; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        const ang = Math.atan2(by - ay, bx - ax);
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx - 8 * Math.cos(ang - 0.4), by - 8 * Math.sin(ang - 0.4)); ctx.lineTo(bx - 8 * Math.cos(ang + 0.4), by - 8 * Math.sin(ang + 0.4)); ctx.fill();
        tag(`v${n.label} ${fmt(n.v)} m/s`, bx + 4, by + 12, pal.gold);
        // pressure gauge on a vertical stem above the pipe, raised until it clears the gauges already drawn
        const R = 17, topY = cy - p.h / Math.max(Math.abs(p.ny), 0.35);
        const gx = cx;
        let gyy = topY - 40;
        while (gauges.some((o) => Math.abs(o.x - gx) < 2 * R + 70 && Math.abs(o.y - gyy) < 2 * R + 20) && gyy > R + 30) gyy -= 2 * R + 22;
        gauges.push({ x: gx, y: gyy });
        ctx.strokeStyle = soft; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx, topY); ctx.lineTo(gx, gyy + R); ctx.stroke();
        ctx.fillStyle = pal.surface; ctx.beginPath(); ctx.arc(gx, gyy, R, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = isSel ? accent : ink; ctx.lineWidth = isSel ? 3 : 1.5; ctx.stroke();
        ctx.strokeStyle = soft; ctx.lineWidth = 1;
        for (let m = 0; m <= 4; m++) { const a = Math.PI * (0.75 + 1.5 * m / 4); ctx.beginPath(); ctx.moveTo(gx + Math.cos(a) * (R - 4), gyy + Math.sin(a) * (R - 4)); ctx.lineTo(gx + Math.cos(a) * R, gyy + Math.sin(a) * R); ctx.stroke(); }
        const f = Math.min(Math.max(n.P / pFull, 0), 1);
        const a = Math.PI * (0.75 + 1.5 * f);
        ctx.strokeStyle = pal.bad; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(gx, gyy); ctx.lineTo(gx + Math.cos(a) * (R - 3), gyy + Math.sin(a) * (R - 3)); ctx.stroke();
        tag(`P${n.label} ${fmtP(n.P)}`, gx, gyy - R - 6, ink, 'center', true);
        // circled point label on the pipe
        ctx.fillStyle = pal.surface; ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = pal.bad; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = pal.bad; ctx.font = `bold 11px ${MONO}`; ctx.textAlign = 'center'; ctx.fillText(n.label, cx, cy + 4);
      });

      // ---- key and the slow-motion factor
      ctx.font = `11px ${MONO}`; ctx.textAlign = 'left'; ctx.fillStyle = soft;
      ctx.fillText(`Q = ${(S.Q * 1000).toFixed(3)} L/s · ${spec.fluid?.name || 'water'} ρ = ${fmt(S.rho, 0)} kg/m³ · pipe widths drawn ×${(13 / (dmax / 2 * scale)).toFixed(0)}`, 12, 18);
      ctx.fillText('darker water = higher pressure', 12, 34);
      if (play < 0.999) { ctx.textAlign = 'right'; ctx.fillText(`slow motion ×${play < 0.1 ? play.toFixed(2) : play.toFixed(1)}`, W - 12, 18); }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [cs, spec]);

  const totalHead = (n) => n.P + 0.5 * sol.rho * n.v * n.v + sol.rho * sol.g * n.y;
  const yLow = Math.min(...sol.nodes.map((n) => n.y), 0);
  const pBase = Math.min(...labelled.map((n) => n.P));  // the part of P every point shares; bars show what is traded
  const refName = cs.drive.type === 'tank' ? 'surface' : (cs.drive.P ? (sol.nodes[0].label || '0') : (sol.nodes[sol.nodes.length - 1].label || 'out'));

  return (
    <section className="sim stack" aria-label={spec.title || 'Flow simulation'}>
      <div className="page-head" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ fontSize: '1.2rem' }}>{spec.title || 'Flow in a pipe'}</h2>
          {spec.description && <p className="hint" style={{ marginTop: 6, maxWidth: '70ch', fontSize: '0.95rem' }}>{spec.description}</p>}
        </div>
        <div className="btn-row">
          <button type="button" className={`btn btn-sm ${running ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setRunning(!running)}>
            {running ? <><Pause size={14} aria-hidden="true" /> Pause</> : <><Play size={14} aria-hidden="true" /> Play</>}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={reset}><RotateCcw size={14} aria-hidden="true" /> Reset</button>
          <label className="visually-hidden" htmlFor="flow-speed">Speed</label>
          <select id="flow-speed" className="input btn-sm" style={{ width: 'auto', minHeight: 30, padding: '0 8px' }}
            value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((v) => <option key={v} value={v}>{v}x speed</option>)}
          </select>
        </div>
      </div>

      {sol.broken && (
        <p className="notice notice-bad" role="alert">
          <AlertTriangle size={14} aria-hidden="true" /> Somewhere in the red part the pressure would have to drop below zero
          absolute. Water can't be pulled that hard: the flow breaks up (it boils at low pressure, cavitation). Lower that
          point, slow the flow or raise the supply pressure.
        </p>
      )}
      {cs.errors.length > 0 && <p className="notice notice-info">Some formulas could not be read and count as 0: {cs.errors[0]}</p>}

      <div className="sim-canvas" style={{ height: 440 }}>
        <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} role="img"
          aria-label={`${spec.title || 'Pipe'}: ${labelled.map((n) => `point ${n.label} at ${fmt(n.y)} m, speed ${fmt(n.v)} m/s, pressure ${fmtP(n.P)}`).join('; ')}`} />
      </div>

      {labelled.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
            <caption className="hint" style={{ textAlign: 'left', marginBottom: 6 }}>
              Energy per volume at each point (Bernoulli): pressure P + kinetic ½ρv² + height ρgy add up to the same total everywhere.
              The bars leave out the {fmtP(pBase)} of pressure all points share, so you see what each point trades. Pick a point to see the numbers worked out.
            </caption>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--ink-soft)' }}>
                <th style={{ padding: '4px 8px' }}>Point</th><th>Height y</th><th>Diameter</th><th>Speed v</th><th>Pressure P</th>
                <th style={{ width: '34%' }}><span style={{ color: 'hsl(207, 70%, 50%)' }}>P</span> · <span style={{ color: 'var(--gold)' }}>½ρv²</span> · <span style={{ color: 'var(--plum)' }}>ρgy</span></th>
              </tr>
            </thead>
            <tbody>
              {labelled.map((n) => {
                const pe = sol.rho * sol.g * (n.y - yLow), ke = 0.5 * sol.rho * n.v * n.v, pp = Math.max(n.P - pBase, 0);
                const tot = Math.max(...labelled.map((m) => Math.max(m.P - pBase, 0) + 0.5 * sol.rho * m.v * m.v + sol.rho * sol.g * (m.y - yLow))) || 1;
                const on = n.i === sel?.i;
                return (
                  <tr key={n.i} onClick={() => setSelected(n.i)} aria-selected={on}
                    style={{ cursor: 'pointer', borderTop: '1px solid var(--rule)', background: on ? 'var(--sunk)' : undefined }}>
                    <td style={{ padding: '6px 8px' }}><button type="button" className="btn btn-quiet btn-sm" onClick={() => setSelected(n.i)}>{n.label}{n.name ? ` · ${n.name}` : ''}</button></td>
                    <td className="num">{fmt(n.y)} m</td>
                    <td className="num">{fmt(n.d * 100, 1)} cm</td>
                    <td className="num">{fmt(n.v)} m/s</td>
                    <td className="num"><b>{fmtP(n.P)}</b></td>
                    <td>
                      <div style={{ display: 'flex', height: 14, borderRadius: 3, overflow: 'hidden', border: '1px solid var(--rule)' }}
                        title={`P − ${fmtP(pBase)}: ${fmtP(pp)} · ½ρv² ${fmtP(ke)} · ρgy ${fmtP(pe)}`}>
                        <span style={{ width: `${100 * pp / tot}%`, background: 'hsl(207, 70%, 50%)' }} />
                        <span style={{ width: `${100 * ke / tot}%`, background: 'var(--gold)' }} />
                        <span style={{ width: `${100 * pe / tot}%`, background: 'var(--plum)' }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {sel && (
        <div className="panel" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.88rem', lineHeight: 1.7 }} aria-live="polite">
          <div>Continuity: v{sel.label} = Q / A{sel.label} = {sol.Q.toPrecision(3)} m³/s ÷ (π·{fmt(sel.d, 3)}²/4 m²) = <b>{fmt(sel.v, 3)} m/s</b></div>
          <div>Bernoulli from {refName}: P{sel.label} = P_{refName} + ½ρ(v_{refName}² − v{sel.label}²) + ρg(y_{refName} − y{sel.label})</div>
          <div>
            = {fmtP(sol.ref.P)} + ½·{fmt(sol.rho, 0)}·({fmt(sol.ref.v, 3)}² − {fmt(sel.v, 3)}²) Pa + {fmt(sol.rho, 0)}·{fmt(sol.g, 2)}·({fmt(sol.ref.y)} − {fmt(sel.y)}) Pa
          </div>
          <div>
            = {fmtP(sol.ref.P)} {(() => { const k = 0.5 * sol.rho * (sol.ref.v ** 2 - sel.v ** 2); return `${k < 0 ? '−' : '+'} ${fmtP(Math.abs(k))}`; })()}
            {' '}{(() => { const h = sol.rho * sol.g * (sol.ref.y - sel.y); return `${h < 0 ? '−' : '+'} ${fmtP(Math.abs(h))}`; })()} = <b>{fmtP(sel.P)}</b>
          </div>
          <div className="hint">Total P + ½ρv² + ρgy here: {fmtP(totalHead(sel))} (the same at every point)
            {spec.pressure === 'gauge' ? ' · gauge pressures (air = 0)' : ' · absolute pressures (air = 101.3 kPa)'}</div>
        </div>
      )}

      {spec.params?.length > 0 && (
        <div className="sliders">
          {spec.params.map((p) => {
            const val = params[p.name] ?? p.value ?? p.min;
            const digits = p.step && p.step < 1 ? Math.min(3, Math.ceil(-Math.log10(p.step))) : 1;
            return (
              <div key={p.name} className="slider">
                <label htmlFor={`flow-${p.name}`}><span>{p.label || p.name}</span>
                  <b className="num">{Number(val).toFixed(digits)}{p.unit ? ` ${p.unit}` : ''}</b></label>
                <input id={`flow-${p.name}`} type="range" min={p.min} max={p.max} step={p.step || (p.max - p.min) / 100}
                  value={val} onChange={(e) => setParams((o) => ({ ...o, [p.name]: Number(e.target.value) }))} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
