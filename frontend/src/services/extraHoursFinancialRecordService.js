import api from "./api.js";

export function listFinancialRecords(query = "") {
  const params = {};

  if (query) {
    params.q = query;
  }

  return api
    .get("/extra-hours/financial-records", { params })
    .then((response) => response.data);
}

export function listMyFinancialRecords() {
  return api
    .get("/me/extra-hours/financial-records")
    .then((response) => response.data);
}
