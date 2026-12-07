import { useEffect, useMemo, useRef, useState } from "react";

import "../styles/campus-map.css";

/*
| The clickable campus map (accessibility feature). Gates and buildings can be clicked; a route is drawn on top and a
| marker walks along it. `route` is the route to animate, `other` is the second one drawn faintly for comparison.
*/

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
  const path = route?.ok ? route.points : null;
  const { parts, total } = useMemo(() => (path ? lengths(path) : { parts: [], total: 0 }), [path]);
  const marker = path && total ? pointAt(path, parts, total, progress) : null;
  const d = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");
  const done = path && total ? Math.max(1, Math.round(path.length * progress)) : 0;

  return (
    <svg className="cm-svg" viewBox={`0 0 ${campus.width} ${campus.height}`} role="img" aria-label="Campus map. Click a gate or a building to choose it.">
      <rect className="cm-ground" width={campus.width} height={campus.height} rx="18" />

      {campus.edges.map((e) => {
        const a = campus.nodes.find((n) => n.key === e.a);
        const b = campus.nodes.find((n) => n.key === e.b);
        return a && b ? <line key={`${e.a}-${e.b}`} className={e.stairs ? "cm-path stairs" : "cm-path"} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
      })}

      {campus.buildings.map((b) => {
        const picked = [from, to].includes(`building:${b.code}`);
        return (
          <g key={b.code} className={`${KIND[b.kind] ?? KIND.other}${picked ? " picked" : ""}`} onClick={() => onPick?.(`building:${b.code}`)} tabIndex={0} role="button" aria-label={b.name} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onPick?.(`building:${b.code}`)}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx="10" />
            <text x={b.x + b.w / 2} y={b.y + b.h / 2} textAnchor="middle" dominantBaseline="middle">{b.code}</text>
            {b.hasLift && <text className="cm-lift" x={b.x + b.w - 8} y={b.y + 14} textAnchor="end">♿</text>}
          </g>
        );
      })}

      {other?.ok && <path className="cm-route other" d={d(other.points)} />}
      {path && (
        <>
          <path className="cm-route" d={d(path)} />
          <path className="cm-route done" d={d(path.slice(0, done + 1))} style={{ opacity: progress > 0 ? 1 : 0 }} />
        </>
      )}

      {campus.gates.map((g) => {
        const usable = !studentGatesOnly || g.studentGate;
        const picked = [from, to].includes(`gate:${g.code}`);
        return (
          <g key={g.code} className={`cm-gate${usable ? "" : " off"}${picked ? " picked" : ""}`} onClick={() => usable && onPick?.(`gate:${g.code}`)} tabIndex={usable ? 0 : -1} role="button" aria-label={g.name} onKeyDown={(e) => usable && (e.key === "Enter" || e.key === " ") && onPick?.(`gate:${g.code}`)}>
            <circle cx={g.x} cy={g.y} r="15" />
            <text x={g.x} y={g.y} textAnchor="middle" dominantBaseline="central">{g.code}</text>
          </g>
        );
      })}

      {marker && (
        <g className={`cm-marker ${mode}`} transform={`translate(${marker.x} ${marker.y})`}>
          <circle r="11" />
          <text textAnchor="middle" dominantBaseline="central">{mode === "wheelchair" ? "♿" : "🚶"}</text>
        </g>
      )}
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
