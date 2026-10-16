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
