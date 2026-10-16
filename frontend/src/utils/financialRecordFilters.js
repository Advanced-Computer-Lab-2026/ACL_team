const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function initialFilterState() {
  return {
    searchInput: "",
    submittedQuery: "",
    from: "",
    to: "",
    settlementOption: "",
    status: "all",
  };
}

export function filtersAreActive(state) {
  return Boolean(
    state.submittedQuery ||
      state.from ||
      state.to ||
      state.settlementOption ||
      (state.status && state.status !== "all")
  );
}

function calendarDateError(value, label) {
  if (!value) {
    return "";
  }

  const match = CALENDAR_DATE.exec(value);

  if (!match) {
    return `${label} must be a date in YYYY-MM-DD form.`;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return `${label} must be a real calendar date.`;
  }

  return "";
}

// Equal dates are one calendar day. An empty side leaves that end open.
export function dateRangeError(from, to) {
  const fromError = calendarDateError(from, "From");

  if (fromError) {
    return fromError;
  }

  const toError = calendarDateError(to, "To");

  if (toError) {
    return toError;
  }

  if (from && to && from > to) {
    return "From must be on or before To.";
  }

  return "";
}

export function buildListParams({
  q = "",
  from = "",
  to = "",
  settlementOption = "",
  status = "all",
} = {}) {
  const params = {};

  if (q) {
    params.q = q;
  }

  if (from) {
    params.from = from;
  }

  if (to) {
    params.to = to;
  }

  if (settlementOption) {
    params.settlementOption = settlementOption;
  }

  if (status && status !== "all") {
    params.status = status;
  }

  return params;
}

export function submitSearch(state) {
  const submittedQuery = state.searchInput.trim();

  return {
    ...state,
    searchInput: submittedQuery,
    submittedQuery,
  };
}

export function paramsFromFilters(state) {
  return buildListParams({
    q: state.submittedQuery,
    from: state.from,
    to: state.to,
    settlementOption: state.settlementOption,
    status: state.status,
  });
}

function readParam(searchParams, key) {
  const value = searchParams.get(key);
  return typeof value === "string" ? value.trim() : "";
}

// The URL stores the search that was submitted and the filters that were
// applied. Typed search text that was never submitted is not a parameter.
export function filtersFromSearchParams(searchParams) {
  const q = readParam(searchParams, "q");
  const status = readParam(searchParams, "status") || "all";

  return {
    searchInput: q,
    submittedQuery: q,
    from: readParam(searchParams, "from"),
    to: readParam(searchParams, "to"),
    settlementOption: readParam(searchParams, "settlementOption"),
    status,
  };
}

export function appliedQueryString(state) {
  return new URLSearchParams(paramsFromFilters(state)).toString();
}

export function financialRecordDetailsPath(recordId, appliedState) {
  const query = appliedQueryString(appliedState);
  return query
    ? `/financial-records/${recordId}?${query}`
    : `/financial-records/${recordId}`;
}

export function financialRecordListPath(searchParams) {
  const query = appliedQueryString(filtersFromSearchParams(searchParams));
  return query ? `/financial-records?${query}` : "/financial-records";
}

// Dates, settlement and status use the last submitted search, not text
// that is still being typed.
export function applyFilterChange(state, patch) {
  return { ...state, ...patch };
}

export function summaryCaption(phase, applied) {
  if (phase === "refreshing") {
    return "These totals are from the previous results.";
  }

  if (filtersAreActive(applied)) {
    return "Totals for the records shown.";
  }

  return "Totals for all records.";
}

export function shownCountLabel(phase, applied) {
  if (phase === "refreshing") {
    return "Previous results";
  }

  if (filtersAreActive(applied)) {
    return "Shown";
  }

  return "All records";
}

export function resultMessage(phase, count, applied) {
  if (phase === "loading") {
    return "Loading financial records...";
  }

  if (phase === "refreshing") {
    if (count === 1) {
      return "Updating the list. The record below is the previous result.";
    }

    return `Updating the list. The ${count} records below are the previous results.`;
  }

  if (phase === "error") {
    return "";
  }

  const records = count === 1 ? "record" : "records";

  if (count === 0) {
    return filtersAreActive(applied)
      ? "Showing 0 records. No extra-hours financial records match the current search and filters."
      : "Showing 0 records. No extra-hours financial records yet.";
  }

  return `Showing ${count} ${records}.`;
}

export function hiddenFilterCount(state) {
  return [state.from, state.to, state.settlementOption].filter(Boolean).length;
}

export function createRequestGate() {
  let current = 0;

  return {
    start() {
      current += 1;
      return current;
    },
    isCurrent(id) {
      return id === current;
    },
    invalidate() {
      current += 1;
    },
  };
}
