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

const EXPORT_SETTLEMENT_LABELS = {
  wallet: "Wallet",
  gateway: "Payment gateway",
  deferred: "Next installment",
};

const EXPORT_STATUS_LABELS = {
  paid: "Paid",
  deferred: "Deferred",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

// Export uses the search that was submitted and the filters in the URL.
export function exportParamsFromFilters(state) {
  return paramsFromFilters(state);
}

export function searchTextIsUnsubmitted(state) {
  return state.searchInput.trim() !== state.submittedQuery;
}

export function exportIsDisabled({ phase, count, rangeError, exporting }) {
  return (
    exporting === true ||
    phase === "loading" ||
    phase === "refreshing" ||
    phase === "error" ||
    Boolean(rangeError) ||
    count === 0
  );
}

export function describeAppliedFilters(applied) {
  const parts = [];

  if (applied.submittedQuery) {
    parts.push(`search “${applied.submittedQuery}”`);
  }

  if (applied.from) {
    parts.push(`from ${applied.from}`);
  }

  if (applied.to) {
    parts.push(`to ${applied.to}`);
  }

  if (applied.settlementOption) {
    parts.push(
      `settlement ${
        EXPORT_SETTLEMENT_LABELS[applied.settlementOption] ||
        applied.settlementOption
      }`
    );
  }

  if (applied.status && applied.status !== "all") {
    parts.push(
      `status ${EXPORT_STATUS_LABELS[applied.status] || applied.status}`
    );
  }

  return parts;
}

export function exportCaption({
  phase,
  count,
  applied,
  rangeError = "",
  exporting = false,
  searchPending = false,
}) {
  const pendingNote = searchPending
    ? " Text in the search box is not included until you press Search."
    : "";

  if (phase === "loading") {
    return "Export is available after the records finish loading.";
  }

  if (phase === "refreshing") {
    return "Export waits until the updated results are shown.";
  }

  if (phase === "error") {
    return "Export is unavailable because the records could not be loaded.";
  }

  if (rangeError) {
    return "Fix the date range before exporting.";
  }

  if (exporting) {
    const records = count === 1 ? "record" : "records";
    return `Preparing the CSV for the ${count} ${records} shown when export started.${pendingNote}`;
  }

  if (count === 0) {
    return filtersAreActive(applied)
      ? "No records match the current search and filters, so there is nothing to export."
      : "There are no extra-hours financial records to export.";
  }

  const records = count === 1 ? "record" : "records";
  const scope = filtersAreActive(applied)
    ? `the ${count} ${records} currently shown (${describeAppliedFilters(applied).join(", ")})`
    : `all ${count} ${records} currently shown`;

  return `Exports ${scope}. Demo rows are marked as sample data.${pendingNote}`;
}

// A finished export may be saved only when it still belongs to the list
// request on screen. A new list request discards it even when the filters
// are the same, because the rows may have changed.
export function planExportDownload({
  startedKey,
  currentKey,
  aborted,
  startedGeneration,
  currentGeneration,
}) {
  const filtersChanged = startedKey !== currentKey;
  const resultsRefreshed =
    startedGeneration !== undefined &&
    currentGeneration !== undefined &&
    startedGeneration !== currentGeneration;

  if (aborted === true || filtersChanged || resultsRefreshed) {
    const notice = !filtersChanged && resultsRefreshed
      ? "The export was discarded because the results were refreshed."
      : "The export was discarded because the filters changed.";

    return { download: false, notice };
  }

  return { download: true, notice: "" };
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
    generation() {
      return current;
    },
    invalidate() {
      current += 1;
    },
  };
}
