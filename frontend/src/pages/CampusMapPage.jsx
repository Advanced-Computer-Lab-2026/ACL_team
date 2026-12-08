import { useEffect, useMemo, useState } from "react";
import { Accessibility, Footprints, Pause, Play, RotateCcw } from "lucide-react";

import CampusMap, { usePlayback } from "../components/CampusMap.jsx";
import { getCampus, getRoutes } from "../services/campusService.js";
import "../styles/campus-map.css";

/*
| The campus map page (accessibility feature, step 1): pick where you start and where you are going, and see the
| walking route and the step-free route side by side, with the trip animated on the map.
*/

const message = (err, fallback) => err?.response?.data?.error?.message || fallback;
const MODES = [["walk", "Usual route", Footprints], ["stepfree", "Step-free route", Accessibility]];

export default function CampusMapPage() {
  const [campus, setCampus] = useState(null);
  const [error, setError] = useState("");
  const [from, setFrom] = useState("gate:1");
  const [to, setTo] = useState("");
  const [picking, setPicking] = useState("to");
  const [routes, setRoutes] = useState(null);
  const [mode, setMode] = useState("walk");

  useEffect(() => {
    getCampus().then(setCampus).catch((err) => setError(message(err, "The map could not be loaded.")));
  }, []);

  useEffect(() => {
    if (!from || !to) return undefined;
    let alive = true;
    getRoutes(from, to)
      .then((r) => alive && (setRoutes(r), setError("")))
      .catch((err) => alive && setError(message(err, "The route could not be worked out.")));
    return () => {
      alive = false;
    };
  }, [from, to]);

  const route = routes?.[mode];
  const other = routes?.[mode === "walk" ? "stepfree" : "walk"];
  const playback = usePlayback(route?.seconds, `${from}|${to}|${mode}`);

  const places = useMemo(() => {
    if (!campus) return [];
    return [
      ...campus.gates.map((g) => [`gate:${g.code}`, g.name, "Gates"]),
      ...campus.buildings.map((b) => [`building:${b.code}`, b.name, "Buildings"]),
      ...campus.rooms.map((r) => [`room:${r.code}`, `${r.code} · ${r.kind}${r.accessible ? "" : " · no lift"}`, "Rooms"]),
    ];
  }, [campus]);

  function pick(ref) {
    if (picking === "from") {
      setFrom(ref);
      setPicking("to");
    } else setTo(ref);
  }

  const select = (value, onChange, label) => (
    <label className="cm-field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>
        {["Gates", "Buildings", "Rooms"].map((group) => (
          <optgroup key={group} label={group}>
            {places.filter((p) => p[2] === group).map((p) => <option key={p[0]} value={p[0]}>{p[1]}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );

  return (
    <div className="cp-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CAMPUS · ACCESSIBILITY</p>
          <h1>Campus map</h1>
          <p className="page-description">Choose where you start and where you are going. You get the usual route and a step-free route for anyone who cannot use stairs: wheelchair, crutches, walking aids or any other physical difficulty.</p>
        </div>
      </div>

      {error && <p className="error-message" role="alert">{error}</p>}

      {!campus ? (
        !error && <p className="dc-help">Loading the map…</p>
      ) : (
        <div className="cm-layout">
          <section className="cm-panel">
            <div className="cm-pick">
              {select(from, setFrom, "From")}
              {select(to, setTo, "To")}
            </div>
            <div className="dc-chips" role="group" aria-label="What the next click on the map chooses">
              {[["from", "Click sets the start"], ["to", "Click sets the destination"]].map(([id, label]) => (
                <button key={id} type="button" className={`dc-chip${picking === id ? " on" : ""}`} onClick={() => setPicking(id)}>{label}</button>
              ))}
            </div>
            <CampusMap campus={campus} from={from} to={to} route={route} other={other} mode={mode} progress={playback.progress} onPick={pick} />
            <p className="cm-legend"><span><i className="walk" />Route shown</span><span><i className="other" />The other route</span><span><i className="door" />Step-free door</span><span><i className="door steps" />Door with steps</span><span><i className="lift" />Building has a lift</span></p>
          </section>

          <aside className="cm-side">
            {!to ? (
              <p className="dc-help">Pick a destination in the list or click a gate or building on the map.</p>
            ) : !routes ? (
              <p className="dc-help">Working out the route…</p>
            ) : (
              <>
                <div className="cm-modes" role="tablist">
                  {MODES.map(([id, label, Icon]) => {
                    const r = routes[id];
                    return (
                      <button key={id} type="button" role="tab" aria-selected={mode === id} className={`cm-mode${mode === id ? " on" : ""}${r.ok ? "" : " bad"}`} onClick={() => setMode(id)}>
                        <Icon size={18} aria-hidden="true" />
                        <b>{label}</b>
                        <span>{r.ok ? `${r.minutes} min · ${r.meters} m` : "Not possible"}</span>
                      </button>
                    );
                  })}
                </div>

                {route?.ok ? (
                  <>
                    <ol className="cm-steps">{route.steps.map((s, i) => <li key={i}>{s.text}</li>)}</ol>
                    <div className="cm-player">
                      <button type="button" className="button secondary" onClick={() => (playback.progress >= 1 ? playback.replay() : playback.setPlaying(!playback.playing))} aria-label={playback.playing ? "Pause" : playback.progress >= 1 ? "Replay" : "Play"}>
                        {playback.playing ? <Pause size={16} /> : playback.progress >= 1 ? <RotateCcw size={16} /> : <Play size={16} />}
                      </button>
                      <input type="range" min="0" max="100" value={Math.round(playback.progress * 100)} onChange={(e) => { playback.setPlaying(false); playback.setProgress(e.target.value / 100); }} aria-label="Position along the route" />
                    </div>
                  </>
                ) : (
                  <p className="error-message" role="alert">{route?.reason}</p>
                )}

                {routes.walk.ok && routes.stepfree.ok && routes.stepfree.meters > routes.walk.meters && (
                  <p className="cm-note">Step-free is {routes.stepfree.meters - routes.walk.meters} m longer and about {Math.max(1, routes.stepfree.minutes - routes.walk.minutes)} min slower than the usual route, because it avoids steps.</p>
                )}
              </>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
