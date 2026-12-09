import { useEffect, useState } from "react";

const ready = (scenarios) => {
  const names = scenarios.map((s) => s.name.trim().toLowerCase());
  return scenarios.length >= 2
    && new Set(names).size === names.length
    && scenarios.every((s) => s.name.trim().length >= 2 && s.termLabel.trim().length >= 2 && s.courses.length > 0);
};

/** Debounced, server-calculated preview so the UI never duplicates GPA policy rules. */
export default function useScenarioPreview(simulate, scenarios, enabled = true) {
  const [state, setState] = useState({ result: null, loading: false, error: "" });
  const key = JSON.stringify(scenarios);

  useEffect(() => {
    if (!enabled || !ready(scenarios)) return undefined;
    let cancelled = false;
    setState((s) => ({ ...s, loading: true }));
    const timer = setTimeout(() => {
      simulate({ scenarios })
        .then((result) => !cancelled && setState({ result, loading: false, error: "" }))
        .catch((err) => !cancelled && setState((s) => ({
          ...s,
          loading: false,
          error: err?.response?.data?.error?.message || "Preview unavailable.",
        })));
    }, 450);
    return () => { cancelled = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  return state;
}
