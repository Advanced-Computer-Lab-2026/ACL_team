import api from "./api.js";

export function listFinancialRecords() {
  return api
    .get("/extra-hours/financial-records")
    .then((response) => response.data);
}
