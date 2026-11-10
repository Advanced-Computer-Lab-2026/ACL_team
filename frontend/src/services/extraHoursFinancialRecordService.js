import api from "./api.js";
import { buildListParams } from "../utils/financialRecordFilters.js";
import { reversalEligibilityPath, reversalPath } from "../utils/financialRecordReversal.js";

export function listFinancialRecords(params = {}) {
  const filters = typeof params === "string" ? { q: params } : params;

  return api
    .get("/extra-hours/financial-records", { params: buildListParams(filters) })
    .then((response) => response.data);
}

export function exportFinancialRecords(params = {}, config = {}) {
  const filters = typeof params === "string" ? { q: params } : params;

  return api.get("/extra-hours/financial-records/export", {
    ...config,
    params: buildListParams(filters),
    responseType: "blob",
  });
}

export function getFinancialRecord(id) {
  return api
    .get(`/extra-hours/financial-records/${id}`)
    .then((response) => response.data);
}

export function getReversalEligibility(id) {
  return api
    .get(reversalEligibilityPath(id))
    .then((response) => response.data);
}

export function reverseFinancialRecord(id) {
  return api
    .post(reversalPath(id))
    .then((response) => response.data);
}

export function listMyFinancialRecords() {
  return api
    .get("/me/extra-hours/financial-records")
    .then((response) => response.data);
}

export function getMyPaymentDocument(id) {
  return api
    .get(`/me/extra-hours/financial-records/${encodeURIComponent(id)}`)
    .then((response) => response.data);
}
