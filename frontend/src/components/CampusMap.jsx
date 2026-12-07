import { useEffect, useMemo, useRef, useState } from "react";

import "../styles/campus-map.css";

/*
| The clickable campus map (accessibility feature). Gates and buildings can be clicked; a route is drawn on top and a
| marker walks along it. `route` is the route to animate, `other` is the second one drawn faintly for comparison.
*/

const trees = [[40, 140, 11], [40, 250, 9], [40, 470, 10], [40, 600, 11], [150, 235, 9], [300, 90, 9], [440, 520, 12], [470, 580, 10], [560, 250, 10], [620, 340, 12], [700, 200, 11], [760, 300, 12], [820, 420, 13], [880, 220, 11], [700, 520, 12], [800, 600, 13], [900, 560, 12], [600, 600, 10], [250, 690, 9], [420, 690, 9], [580, 150, 10], [650, 90, 11], [780, 100, 12], [880, 90, 10]];

const KIND = { teaching: "cm-b teaching", exam: "cm-b exam", support: "cm-b support", other: "cm-b other" };

function lengths(points) {
  const parts = [];
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    parts.push(d);
    total += d;
  }
  return { parts, total };
}

function pointAt(points, parts, total, progress) {
  let left = total * progress;
  for (let i = 0; i < parts.length; i += 1) {
    if (left <= parts[i] || i === parts.length - 1) {
      const t = parts[i] ? Math.min(1, left / parts[i]) : 0;
      return { x: points[i].x + (points[i + 1].x - points[i].x) * t, y: points[i].y + (points[i + 1].y - points[i].y) * t };
    }
    left -= parts[i];
  }
  return points[0];
}

export default function CampusMap({ campus, from, to, route, other, mode, progress, onPick, studentGatesOnly = false }) {
  const at = useMemo(() => new Map(campus.nodes.map((n) => [n.key, n])), [campus]);
  const path = route?.ok ? route.points : null;
  const { parts, total } = useMemo(() => (path ? lengths(path) : { parts: [], total: 0 }), [path]);
  const marker = path && total ? pointAt(path, parts, total, progress) : null;
  const d = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const done = path && total ? Math.max(1, Math.round(path.length * progress)) : 0;

  return (
    <svg className="cm-svg" viewBox={`0 0 ${campus.width} ${campus.height}`} role="img" aria-label="Campus map. Click a gate or a building to choose it.">
      <defs>
        <filter id="cm-shadow" x="-10%" y="-10%" width="125%" height="130%">
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodOpacity="0.18" />
        </filter>
        <pattern id="cm-grass" width="14" height="14" patternUnits="userSpaceOnUse">
          <rect width="14" height="14" className="cm-grass-base" />
          <circle cx="3" cy="4" r="1" className="cm-grass-dot" />
          <circle cx="10" cy="10" r="1" className="cm-grass-dot" />
        </pattern>
      </defs>
      <rect className="cm-ground" width={campus.width} height={campus.height} rx="18" />
      <rect className="cm-grass" x="6" y="6" width={campus.width - 12} height={campus.height - 12} rx="14" fill="url(#cm-grass)" />
      <rect className="cm-wall" x="6" y="6" width={campus.width - 12} height={campus.height - 12} rx="14" />

      {trees.map(([x, y, r], i) => (
        <circle key={i} className="cm-tree" cx={x} cy={y} r={r} />
      ))}

      {campus.edges.map((e) => {
        const a = at.get(e.a);
        const b = at.get(e.b);
        return a && b ? <line key={`c${e.a}-${e.b}`} className="cm-road-edge" x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
      })}
      {campus.edges.map((e) => {
        const a = at.get(e.a);
        const b = at.get(e.b);
        return a && b ? <line key={`${e.a}-${e.b}`} className={e.stairs ? "cm-road stairs" : "cm-road"} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
      })}

      {campus.buildings.map((b) => {
        const picked = [from, to].includes(`building:${b.code}`);
        const choose = () => onPick?.(`building:${b.code}`);
        return (
          <g key={b.code} className={`${KIND[b.kind] ?? KIND.other}${picked ? " picked" : ""}`} onClick={choose} tabIndex={0} role="button" aria-label={b.name} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && choose()}>
            <title>{b.name}</title>
            <rect className="cm-roof" x={b.x} y={b.y} width={b.w} height={b.h} rx="9" filter="url(#cm-shadow)" />
            <rect className="cm-roof-inner" x={b.x + 7} y={b.y + 7} width={b.w - 14} height={b.h - 14} rx="6" />
            <text className="cm-code" x={b.x + b.w / 2} y={b.y + b.h / 2 - (b.h > 80 ? 6 : 0)} textAnchor="middle" dominantBaseline="middle">{b.code}</text>
            {b.h > 80 && <text className="cm-name" x={b.x + b.w / 2} y={b.y + b.h / 2 + 16} textAnchor="middle">{b.floors} floors</text>}
            {b.hasLift && (
              <g transform={`translate(${b.x + b.w - 20} ${b.y + 8})`}>
                <rect className="cm-lift-badge" width="14" height="14" rx="4" />
                <text x="7" y="7.5" textAnchor="middle" dominantBaseline="middle">↕</text>
              </g>
            )}
            {b.entrances.map((en) => {
              const n = at.get(en.node);
              return n ? <circle key={en.node} className={/steps/i.test(en.label) ? "cm-door steps" : "cm-door"} cx={n.x} cy={n.y} r="5" /> : null;
            })}
          </g>
        );
      })}

      {campus.buildings.filter((b) => b.h <= 80).map((b) => (
        <text key={`n${b.code}`} className="cm-label" x={b.x + b.w / 2} y={b.y - 8} textAnchor="middle">{b.name}</text>
      ))}

      {other?.ok && <path className="cm-route other" d={d(other.points)} />}
      {path && (
        <>
          <path className="cm-route casing" d={d(path)} />
          <path className="cm-route" d={d(path)} />
          <path className="cm-route done" d={d(path.slice(0, done + 1))} style={{ opacity: progress > 0 ? 1 : 0 }} />
        </>
      )}

      {campus.gates.map((g) => {
        const usable = !studentGatesOnly || g.studentGate;
        const picked = [from, to].includes(`gate:${g.code}`);
        const choose = () => usable && onPick?.(`gate:${g.code}`);
        return (
          <g key={g.code} className={`cm-gate${usable ? "" : " off"}${picked ? " picked" : ""}`} onClick={choose} tabIndex={usable ? 0 : -1} role="button" aria-label={g.name} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && choose()}>
            <title>{g.name}{g.note ? ` · ${g.note}` : ""}</title>
            <circle className="cm-gate-halo" cx={g.x} cy={g.y} r="19" />
            <circle className="cm-gate-dot" cx={g.x} cy={g.y} r="14" />
            <text x={g.x} y={g.y} textAnchor="middle" dominantBaseline="central">{g.code}</text>
          </g>
        );
      })}

      {marker && (
        <g className={`cm-marker ${mode}`} transform={`translate(${marker.x} ${marker.y})`}>
          <circle className="cm-pulse" r="18" />
          <circle r="12" />
          <text textAnchor="middle" dominantBaseline="central">{mode === "stepfree" ? "♿" : "🚶"}</text>
        </g>
      )}

      <g className="cm-compass" transform={`translate(${campus.width - 46} ${campus.height - 56})`}>
        <circle r="20" />
        <path d="M0,-14 L5,3 L0,0 L-5,3 Z" />
        <text y="-22" textAnchor="middle">N</text>
      </g>
      <g className="cm-scale" transform={`translate(${campus.width - 180} ${campus.height - 24})`}>
        <line x2={50 / campus.metersPerUnit} />
        <text x={25 / campus.metersPerUnit} y="-6" textAnchor="middle">50 m</text>
      </g>
    </svg>
  );
}

// Plays progress 0 -> 1 over a time that follows the real trip length, kept between 3 and 9 seconds
export function usePlayback(seconds, restartKey) {
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [progress, setProgress] = useState(reduce ? 1 : 0);
  const [playing, setPlaying] = useState(!reduce);
  const frame = useRef(0);
  const duration = Math.min(9000, Math.max(3000, (seconds || 60) * 25));

  useEffect(() => {
    setProgress(reduce ? 1 : 0);
    setPlaying(!reduce);
  }, [restartKey, reduce]);

  useEffect(() => {
    if (!playing) return undefined;
    let start = null;
    const base = progress >= 1 ? 0 : progress;
    const tick = (now) => {
      if (start === null) start = now;
      const p = Math.min(1, base + (now - start) / duration);
      setProgress(p);
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, duration]);

  return { progress, playing, setPlaying, setProgress, replay: () => { setProgress(0); setPlaying(true); } };
}
