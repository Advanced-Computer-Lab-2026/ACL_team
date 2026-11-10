import { test } from "node:test";
import assert from "node:assert/strict";

import {
  canSubmitReversal,
  reversalActionLabel,
  reversalActorLabel,
  reversalConfirmation,
  reversalEligibilityPath,
  reversalErrorMessage,
  reversalPath,
  reversalRefusal,
  reversalRequest,
  shouldLoadReversalEligibility,
} from "./financialRecordReversal.js";

const paid = {
  id: "record-1",
  origin: "payment",
  status: "paid",
  amount: 1600,
  student: { fullName: "Nour Adel", studentId: "02-00001" },
};

const refundEligibility = {
  allowed: true,
  operation: "refund",
  amount: 1600,
  removableCourses: [{ courseId: "course-1", courseCode: "CSEN 901" }],
  preservedCourses: [{ courseId: "course-2", courseCode: "MATH 101" }],
};

test("refund and cancellation labels follow the backend operation", () => {
  assert.equal(reversalActionLabel(refundEligibility), "Refund to student wallet");
  assert.equal(
    reversalActionLabel({ ...refundEligibility, operation: "cancel" }),
    "Cancel deferred charge"
  );
  assert.equal(reversalActionLabel({ ...refundEligibility, allowed: false }), null);
  assert.equal(reversalActionLabel({ allowed: true, operation: "other" }), null);
});

test("confirmation states the amount, wallet effect, and academic consequences", () => {
  const refund = reversalConfirmation({ record: paid, eligibility: refundEligibility });
  assert.equal(refund.title, "Refund to student wallet");
  assert.equal(refund.confirmLabel, "Refund to student wallet");
  assert.equal(refund.tone, "danger");
  assert.match(refund.message, /financial record record-1/);
  assert.match(refund.message, /Nour Adel/);
  assert.match(refund.message, /approved amount is 1,600 EGP/);
  assert.match(refund.message, /wallet will be credited 1,600 EGP/);
  assert.match(refund.message, /CSEN 901/);
  assert.match(refund.message, /MATH 101/);
  assert.match(refund.message, /another active request covers them/);
  assert.match(refund.message, /revokes the associated extra-hours allowance/);

  const cancellation = reversalConfirmation({
    record: { ...paid, status: "deferred" },
    eligibility: {
      ...refundEligibility,
      operation: "cancel",
      removableCourses: [],
      preservedCourses: [],
    },
  });
  assert.equal(cancellation.title, "Cancel deferred charge");
  assert.match(cancellation.message, /wallet will not be credited/);
  assert.match(cancellation.message, /No course additions will be removed/);
  assert.match(cancellation.message, /No course will be kept because of another active request/);
});

test("a denied or busy reversal cannot be submitted again", () => {
  assert.equal(canSubmitReversal({ busy: false, eligibility: refundEligibility }), true);
  assert.equal(canSubmitReversal({ busy: true, eligibility: refundEligibility }), false);
  assert.equal(
    canSubmitReversal({ busy: false, eligibility: { ...refundEligibility, allowed: false } }),
    false
  );
  assert.equal(shouldLoadReversalEligibility(paid), true);
  assert.equal(shouldLoadReversalEligibility({ ...paid, origin: "demo" }), false);
  assert.equal(shouldLoadReversalEligibility({ ...paid, status: "failed" }), false);
});

test("the reversal request posts to the record path with no body", () => {
  const request = reversalRequest("record/1");
  assert.equal(request.method, "POST");
  assert.equal(request.data, undefined);
  assert.equal(request.url, reversalPath("record/1"));
  assert.equal(request.url.includes("amount"), false);
  assert.equal(request.url.includes("reversedBy"), false);
  assert.equal(
    reversalEligibilityPath("abc 123"),
    "/extra-hours/financial-records/abc%20123/reversal-eligibility"
  );
});

test("reversal errors stay safe and a refusal refreshes eligibility", () => {
  assert.equal(
    reversalErrorMessage({}),
    "The reversal could not be completed. Check your connection and try again."
  );
  assert.equal(
    reversalErrorMessage({ response: { status: 403, data: { error: { message: "You do not have access to this page." } } } }),
    "You do not have access to this page."
  );
  assert.equal(reversalErrorMessage({ response: { status: 401, data: {} } }), "You need to log in first.");
  assert.equal(
    reversalErrorMessage({ response: { status: 404, data: {} } }),
    "That extra-hours financial record was not found."
  );
  assert.equal(
    reversalErrorMessage({ response: { status: 409, data: { error: { message: "The schedule changed before the reversal could finish." } } } }),
    "The schedule changed before the reversal could finish."
  );
  assert.equal(
    reversalErrorMessage({ response: { status: 503, data: {} } }),
    "Reversal needs a database transaction and was not started."
  );
  assert.equal(
    reversalErrorMessage({ response: { status: 500, data: { error: { message: "That extra-hours charge could not be reversed." } } } }),
    "That extra-hours charge could not be reversed."
  );
  assert.equal(reversalRefusal({ response: { status: 409, data: {} } }).refresh, true);
  assert.equal(reversalRefusal({}).refresh, false);
  assert.equal(reversalActorLabel({ fullName: "Hana Coordinator", role: "coordinator" }), "Hana Coordinator (coordinator)");
  assert.equal(reversalActorLabel(null), "Not recorded");
});
