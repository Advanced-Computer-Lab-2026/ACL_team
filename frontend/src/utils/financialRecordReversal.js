const ELIGIBILITY_STATUSES = new Set(["paid", "deferred", "refunded", "cancelled"]);

const STATUS_MESSAGES = {
  401: "You need to log in first.",
  403: "You do not have access to this page.",
  404: "That extra-hours financial record was not found.",
  409: "This charge can no longer be reversed.",
  503: "Reversal needs a database transaction and was not started.",
};

function encodeId(recordId) {
  return encodeURIComponent(String(recordId ?? ""));
}

export function reversalEligibilityPath(recordId) {
  return `/extra-hours/financial-records/${encodeId(recordId)}/reversal-eligibility`;
}

export function reversalPath(recordId) {
  return `/extra-hours/financial-records/${encodeId(recordId)}/reversal`;
}

export function reversalRequest(recordId) {
  return {
    method: "POST",
    url: reversalPath(recordId),
    data: undefined,
  };
}

export function shouldLoadReversalEligibility(record) {
  return record?.origin === "payment" && ELIGIBILITY_STATUSES.has(record.status);
}

export function reversalActionLabel(eligibility) {
  if (eligibility?.allowed !== true) return null;
  if (eligibility.operation === "refund") return "Refund to student wallet";
  if (eligibility.operation === "cancel") return "Cancel deferred charge";
  return null;
}

export function canSubmitReversal({ busy, eligibility }) {
  return busy !== true && reversalActionLabel(eligibility) != null;
}

function formatEgp(amount) {
  const number = Number(amount);
  if (!Number.isFinite(number)) return "the approved amount";

  const formatted = number.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${formatted} EGP`;
}

function courseNames(courses) {
  return (courses ?? [])
    .map((course) => course?.courseCode || course?.courseId)
    .filter(Boolean);
}

export function reversalConfirmation({ record, eligibility }) {
  const label = reversalActionLabel(eligibility);
  const removed = courseNames(eligibility?.removableCourses);
  const preserved = courseNames(eligibility?.preservedCourses);
  const wallet = eligibility?.operation === "refund"
    ? `The student wallet will be credited ${formatEgp(eligibility.amount)}.`
    : "The student wallet will not be credited.";
  const student = record?.student?.fullName || "the student";

  return {
    title: label ?? "Reverse this charge?",
    confirmLabel: label ?? "Reverse charge",
    tone: "danger",
    message: [
      `This affects financial record ${record?.id ?? ""} for ${student}.`,
      `The approved amount is ${formatEgp(eligibility?.amount)}.`,
      wallet,
      removed.length
        ? `These course additions will be removed: ${removed.join(", ")}.`
        : "No course additions will be removed.",
      preserved.length
        ? `These courses will remain because another active request covers them: ${preserved.join(", ")}.`
        : "No course will be kept because of another active request.",
      "This changes the financial record and revokes the associated extra-hours allowance.",
    ].join(" "),
  };
}

export function reversalErrorMessage(error) {
  if (!error?.response) {
    return "The reversal could not be completed. Check your connection and try again.";
  }

  return (
    error.response.data?.error?.message ||
    STATUS_MESSAGES[error.response.status] ||
    "That extra-hours charge could not be reversed."
  );
}

export function reversalRefusal(error) {
  const status = error?.response?.status;

  return {
    message: reversalErrorMessage(error),
    refresh: status === 409 || status === 404,
  };
}

export function reversalActorLabel(actor) {
  if (!actor) return "Not recorded";

  const name = actor.fullName || "Staff member";
  return actor.role ? `${name} (${actor.role})` : name;
}
