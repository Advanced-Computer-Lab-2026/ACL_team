import { test } from "node:test";
import assert from "node:assert/strict";

import {
  appliedQueryString,
  applyFilterChange,
  buildListParams,
  createRequestGate,
  dateRangeError,
  filtersAreActive,
  filtersFromSearchParams,
  financialRecordDetailsPath,
  financialRecordListPath,
  hiddenFilterCount,
  initialFilterState,
  paramsFromFilters,
  resultMessage,
  shownCountLabel,
  submitSearch,
  summaryCaption,
  exportCaption,
  exportIsDisabled,
  exportParamsFromFilters,
  planExportDownload,
  searchTextIsUnsubmitted,
} from "./financialRecordFilters.js";

test("a filter change keeps typed search text out of the request", () => {
  const typed = {
    ...initialFilterState(),
    searchInput: "64-12345",
    submittedQuery: "DEMO-TXN",
    from: "2026-10-01",
  };
  const next = applyFilterChange(typed, { status: "paid" });

  assert.equal(next.searchInput, "64-12345");
  assert.equal(next.submittedQuery, "DEMO-TXN");
  assert.equal(next.status, "paid");
  assert.deepEqual(paramsFromFilters(next), {
    q: "DEMO-TXN",
    from: "2026-10-01",
    status: "paid",
  });
});

test("search submits the current text together with the selected filters", () => {
  const next = submitSearch({
    ...initialFilterState(),
    searchInput: "  64-12345  ",
    from: "2026-09-01",
    to: "2026-10-01",
    settlementOption: "wallet",
    status: "paid",
  });

  assert.equal(next.searchInput, "64-12345");
  assert.equal(next.submittedQuery, "64-12345");
  assert.deepEqual(paramsFromFilters(next), {
    q: "64-12345",
    from: "2026-09-01",
    to: "2026-10-01",
    settlementOption: "wallet",
    status: "paid",
  });
});

test("the status chip and the status dropdown write the same field", () => {
  const fromChip = applyFilterChange(initialFilterState(), { status: "deferred" });
  const fromDropdown = applyFilterChange(initialFilterState(), { status: "deferred" });

  assert.deepEqual(fromChip, fromDropdown);
  assert.equal(paramsFromFilters(fromChip).status, "deferred");
});

test("clear all resets both search states and every filter", () => {
  const cleared = initialFilterState();

  assert.deepEqual(cleared, {
    searchInput: "",
    submittedQuery: "",
    from: "",
    to: "",
    settlementOption: "",
    status: "all",
  });
  assert.deepEqual(paramsFromFilters(cleared), {});
  assert.equal(filtersAreActive(cleared), false);
});

test("the same From and To date is a valid one-day range", () => {
  assert.equal(dateRangeError("2026-10-01", "2026-10-01"), "");
  assert.equal(dateRangeError("2026-10-01", ""), "");
  assert.equal(dateRangeError("", "2026-10-01"), "");
});

test("a reversed or impossible date range is rejected before a request", () => {
  assert.equal(
    dateRangeError("2026-10-02", "2026-10-01"),
    "From must be on or before To."
  );
  assert.match(dateRangeError("2026-02-31", ""), /real calendar date/);
  assert.match(dateRangeError("2026-10-1", ""), /YYYY-MM-DD/);
  assert.equal(dateRangeError("2024-02-29", "2024-02-29"), "");
});

test("an older response is ignored after a newer request starts", () => {
  const gate = createRequestGate();
  const first = gate.start();
  const second = gate.start();

  assert.equal(gate.isCurrent(first), false);
  assert.equal(gate.isCurrent(second), true);

  gate.invalidate();
  assert.equal(gate.isCurrent(second), false);
});

test("captions distinguish all records, shown records and previous results", () => {
  const all = initialFilterState();
  const filtered = { ...all, status: "paid" };

  assert.equal(summaryCaption("ready", all), "Totals for all records.");
  assert.equal(shownCountLabel("ready", all), "All records");
  assert.equal(summaryCaption("ready", filtered), "Totals for the records shown.");
  assert.equal(shownCountLabel("ready", filtered), "Shown");
  assert.equal(
    summaryCaption("refreshing", filtered),
    "These totals are from the previous results."
  );
  assert.equal(
    resultMessage("refreshing", 5, filtered),
    "Updating the list. The 5 records below are the previous results."
  );
  assert.equal(
    resultMessage("refreshing", 1, filtered),
    "Updating the list. The record below is the previous result."
  );
  assert.match(resultMessage("ready", 0, filtered), /Showing 0 records/);
  assert.match(resultMessage("ready", 0, all), /No extra-hours financial records yet/);
  assert.equal(resultMessage("error", 5, filtered), "");
});

test("url helpers round-trip applied filters and leave unsubmitted search text behind", () => {
  const typed = {
    searchInput: "still typing 64-99999",
    submittedQuery: "64-12345",
    from: "2026-09-01",
    to: "2026-10-12",
    settlementOption: "deferred",
    status: "deferred",
  };
  const query = appliedQueryString(typed);

  assert.equal(query.includes("still typing"), false);
  assert.equal(query.includes("64-99999"), false);

  const restored = filtersFromSearchParams(new URLSearchParams(query));

  assert.equal(restored.searchInput, "64-12345");
  assert.equal(restored.submittedQuery, "64-12345");
  assert.equal(restored.from, "2026-09-01");
  assert.equal(restored.to, "2026-10-12");
  assert.equal(restored.settlementOption, "deferred");
  assert.equal(restored.status, "deferred");
  assert.deepEqual(paramsFromFilters(restored), {
    q: "64-12345",
    from: "2026-09-01",
    to: "2026-10-12",
    settlementOption: "deferred",
    status: "deferred",
  });
  assert.equal(
    financialRecordDetailsPath("abc123", typed),
    `/financial-records/abc123?${query}`
  );
  assert.equal(
    financialRecordListPath(new URLSearchParams(query)),
    `/financial-records?${query}`
  );
});

test("an empty applied search is omitted and status all is not restored as a filter", () => {
  assert.equal(appliedQueryString(initialFilterState()), "");
  assert.equal(financialRecordListPath(new URLSearchParams()), "/financial-records");
  assert.equal(
    financialRecordDetailsPath("abc123", initialFilterState()),
    "/financial-records/abc123"
  );

  const restored = filtersFromSearchParams(new URLSearchParams("status=all&q=%20%20"));

  assert.equal(restored.searchInput, "");
  assert.equal(restored.submittedQuery, "");
  assert.equal(restored.status, "all");
  assert.deepEqual(paramsFromFilters(restored), {});
});

test("export parameters come from the applied URL and ignore unsubmitted search text", () => {
  const applied = filtersFromSearchParams(
    new URLSearchParams("q=DEMO-TXN&from=2026-09-01&to=2026-10-12&settlementOption=wallet&status=paid")
  );
  const draft = {
    ...applied,
    searchInput: "64-99999 still typing",
  };

  assert.equal(searchTextIsUnsubmitted(draft), true);
  assert.deepEqual(exportParamsFromFilters(draft), {
    q: "DEMO-TXN",
    from: "2026-09-01",
    to: "2026-10-12",
    settlementOption: "wallet",
    status: "paid",
  });
  assert.equal(JSON.stringify(exportParamsFromFilters(draft)).includes("99999"), false);
  assert.equal(searchTextIsUnsubmitted(applied), false);
  assert.deepEqual(exportParamsFromFilters(initialFilterState()), {});
});

test("export stays disabled while the list is unsafe or empty", () => {
  const ready = { phase: "ready", count: 3, rangeError: "", exporting: false };

  assert.equal(exportIsDisabled(ready), false);
  assert.equal(exportIsDisabled({ ...ready, phase: "loading" }), true);
  assert.equal(exportIsDisabled({ ...ready, phase: "refreshing" }), true);
  assert.equal(exportIsDisabled({ ...ready, phase: "error" }), true);
  assert.equal(exportIsDisabled({ ...ready, rangeError: "From must be on or before To." }), true);
  assert.equal(exportIsDisabled({ ...ready, count: 0 }), true);
  assert.equal(exportIsDisabled({ ...ready, exporting: true }), true);
});

test("a stale or aborted export is not downloaded", () => {
  assert.deepEqual(
    planExportDownload({
      startedKey: "q=DEMO-TXN",
      currentKey: "q=DEMO-TXN",
      aborted: false,
    }),
    { download: true, notice: "" }
  );

  const changed = planExportDownload({
    startedKey: "q=DEMO-TXN",
    currentKey: "status=paid",
    aborted: false,
  });
  const aborted = planExportDownload({
    startedKey: "q=DEMO-TXN",
    currentKey: "q=DEMO-TXN",
    aborted: true,
  });
  const refreshed = planExportDownload({
    startedKey: "status=paid",
    currentKey: "status=paid",
    aborted: false,
    startedGeneration: 2,
    currentGeneration: 4,
  });

  assert.equal(changed.download, false);
  assert.match(changed.notice, /filters changed/);
  assert.equal(aborted.download, false);
  assert.equal(refreshed.download, false);
  assert.match(refreshed.notice, /results were refreshed/);
  assert.equal(
    planExportDownload({
      startedKey: "status=paid",
      currentKey: "status=paid",
      aborted: false,
      startedGeneration: 4,
      currentGeneration: 4,
    }).download,
    true
  );
});

test("a new list request makes an export stale without changing the filters", () => {
  const gate = createRequestGate();
  const shown = gate.start();

  assert.equal(gate.generation(), shown);

  const refreshed = gate.start();
  const outcome = planExportDownload({
    startedKey: "status=paid",
    currentKey: "status=paid",
    aborted: false,
    startedGeneration: shown,
    currentGeneration: refreshed,
  });

  assert.equal(gate.isCurrent(shown), false);
  assert.equal(gate.isCurrent(refreshed), true);
  assert.equal(outcome.download, false);
  assert.match(outcome.notice, /results were refreshed/);
});

test("the export caption names the current count and the applied filters", () => {
  const all = initialFilterState();
  const filtered = {
    ...all,
    submittedQuery: "64-12345",
    from: "2026-09-01",
    settlementOption: "wallet",
    status: "paid",
  };

  assert.match(
    exportCaption({ phase: "loading", count: 0, applied: all }),
    /after the records finish loading/
  );
  assert.match(
    exportCaption({ phase: "refreshing", count: 4, applied: filtered }),
    /updated results/
  );
  assert.match(
    exportCaption({ phase: "error", count: 0, applied: filtered }),
    /could not be loaded/
  );
  assert.match(
    exportCaption({
      phase: "ready",
      count: 2,
      applied: filtered,
      rangeError: "From must be on or before To.",
    }),
    /date range/
  );
  assert.match(
    exportCaption({ phase: "ready", count: 0, applied: filtered }),
    /nothing to export/
  );
  assert.match(
    exportCaption({ phase: "ready", count: 0, applied: all }),
    /no extra-hours financial records to export/i
  );

  const shown = exportCaption({ phase: "ready", count: 2, applied: filtered });
  assert.match(shown, /2 records currently shown/);
  assert.match(shown, /64-12345/);
  assert.match(shown, /2026-09-01/);
  assert.match(shown, /Wallet/);
  assert.match(shown, /Paid/);
  assert.match(shown, /sample data/);

  const pending = exportCaption({
    phase: "ready",
    count: 5,
    applied: all,
    searchPending: true,
  });
  assert.match(pending, /all 5 records currently shown/);
  assert.match(pending, /not included until you press Search/);
});

test("the More filters count includes dates and settlement only", () => {
  assert.equal(
    hiddenFilterCount({
      ...initialFilterState(),
      from: "2026-10-01",
      settlementOption: "wallet",
      status: "paid",
    }),
    2
  );
});
