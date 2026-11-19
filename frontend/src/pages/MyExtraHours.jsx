import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  chooseExtraHoursSettlement,
  confirmExtraHoursInstallment,
  getExtraHoursInstallmentPreview,
  getExtraHoursPaymentPreview,
  getExtraHoursPaymentStatus,
  getMyExtraHoursRequests,
  linkExtraHoursSchedule,
  payExtraHoursWithGateway,
  payExtraHoursWithWallet,
} from "../services/advisingService";
import { getMyWallet } from "../services/walletService.js";
import { useConfirm, useToast } from "../components/feedbackContext.js";
import ExtraHoursHistory, { ExtraHoursStatus } from "../components/ExtraHoursHistory.jsx";

/*
 * Requirements 88 and 95: view extra-hours requests and decision/status history.
 * Requirement 90: save pay-now or next-installment. Saving the choice does
 * not charge a wallet, open a gateway, or create a deferred charge.
 * Requirement 91: link a pay-now request to a draft, preview activation,
 * pay from the wallet, or continue to Paymob hosted checkout.
 * Requirement 92: link a next-installment request to a draft, preview the
 * outstanding charge, and confirm it. Confirmation does not debit the wallet.
 * Requirement 93: retry a failed card payment only when the server says the
 * request is eligible. The retry uses the existing Paymob checkout.
 */

const DECISION_LABELS = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};


const CONFIRMED_MESSAGE =
  "Your choice is confirmed. Payment or installment processing is still pending.";

function money(value) {
  return `EGP ${Number(value || 0).toLocaleString()}`;
}

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

function courseLine(course) {
  return `${course.courseCode} (${course.creditHours} credit hours)`;
}

function courseKey(course) {
  return course.courseId || course.course || course.courseCode;
}

function PaidDetails({ request }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await getExtraHoursPaymentPreview(request._id);
        if (!cancelled) setPreview(data);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Could not refresh the wallet balance."));
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [request._id]);

  const applied = preview?.applied || request.activation;

  return (
    <div className="settlement-choice">
      <p role="status">
        <strong>Paid</strong> with {request.paymentMethod === "gateway" ? "card" : "wallet"}
        {request.paidAt ? ` on ${new Date(request.paidAt).toLocaleDateString()}` : ""}.
      </p>
      {preview && (
        <p>
          <strong>Wallet balance:</strong> {money(preview.walletBalance)}
        </p>
      )}
      {error && <p className="error-message" role="alert">{error}</p>}
      {applied?.extraHoursApplied != null && (
        <p>
          <strong>Extra hours applied:</strong> {applied.extraHoursApplied}
        </p>
      )}
      {applied?.addedCourses?.length > 0 && (
        <>
          <p>Courses added to the schedule:</p>
          <ul>
            {applied.addedCourses.map((course) => (
              <li key={course.courseId || course.courseCode}>{courseLine(course)}</li>
            ))}
          </ul>
        </>
      )}
      {applied?.alreadyPresent?.length > 0 && (
        <>
          <p>Already on the schedule:</p>
          <ul>
            {applied.alreadyPresent.map((course) => (
              <li key={course.courseId || course.courseCode}>{courseLine(course)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function PaymentSetup({ requestId, amount, onPaid }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [linking, setLinking] = useState(false);
  const [paying, setPaying] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getExtraHoursPaymentPreview(requestId);
        if (cancelled) return;
        setPreview(data);
        setSelectedId(data.linkedSchedule?.id ?? "");
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Could not check this request."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [requestId, reloadKey]);

  async function handleLink() {
    const schedule = preview?.linkableSchedules?.find((item) => item.id === selectedId);
    if (!schedule) return;

    const confirmed = await confirm({
      title: "Use this schedule?",
      message: `Link this request to ${schedule.termLabel}. The approved amount stays ${money(preview.amount)}. This does not charge your wallet or change the schedule.`,
      confirmLabel: "Link schedule",
    });
    if (!confirmed) return;

    try {
      setLinking(true);
      setError("");
      await linkExtraHoursSchedule(requestId, schedule.id);
      toast.success("Schedule linked.");
      setReloadKey((value) => value + 1);
    } catch (err) {
      setError(errorMessage(err, "Could not link that schedule."));
    } finally {
      setLinking(false);
    }
  }

  async function handlePay() {
    const confirmed = await confirm({
      title: "Pay with wallet?",
      message: `Pay ${money(preview.amount)} from your wallet for ${preview.linkedSchedule.termLabel}. This applies the approved hours and adds any missing courses to that draft.`,
      confirmLabel: "Pay with wallet",
    });
    if (!confirmed) return;

    try {
      setPaying(true);
      setError("");
      const result = await payExtraHoursWithWallet(requestId);
      toast.success("Paid from your wallet.");
      onPaid(result);
    } catch (err) {
      setError(errorMessage(err, "The wallet payment did not complete."));
      setReloadKey((value) => value + 1);
    } finally {
      setPaying(false);
    }
  }

  async function handlePayCard() {
    const confirmed = await confirm({
      title: "Pay with card?",
      message: `Continue to Paymob to pay ${money(preview.amount)} for ${preview.linkedSchedule.termLabel}. You will leave this page. Coming back does not by itself mean the payment succeeded.`,
      confirmLabel: "Continue to Paymob",
    });
    if (!confirmed) return;

    try {
      setRedirecting(true);
      setError("");
      const result = await payExtraHoursWithGateway(requestId);
      if (!result?.checkoutUrl) {
        setError("Paymob did not return a checkout page.");
        setRedirecting(false);
        return;
      }
      window.location.assign(result.checkoutUrl);
    } catch (err) {
      setError(errorMessage(err, "The card payment did not start."));
      setRedirecting(false);
      setReloadKey((value) => value + 1);
    }
  }

  const activation = preview?.activation;
  const linkedId = preview?.linkedSchedule?.id ?? "";
  const sameLink = Boolean(selectedId) && selectedId === linkedId;
  const enoughBalance = preview != null && Number(preview.walletBalance) >= Number(preview.amount);
  const payable = Boolean(preview?.linkedSchedule) && Boolean(activation?.eligible) && enoughBalance;
  const cardPayable =
    Boolean(preview?.linkedSchedule) && Boolean(activation?.eligible) && Boolean(preview?.gatewayAvailable);
  const busy = paying || linking || redirecting;

  return (
    <div className="settlement-choice">
      <p>
        <strong>Saved choice:</strong> Pay now
      </p>
      <p>
        <strong>Approved amount:</strong> {money(preview?.amount ?? amount)}
      </p>

      {loading && <p role="status">Checking schedules...</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {preview && (
        <>
          <p>
            <strong>Wallet balance:</strong> {money(preview.walletBalance)}
          </p>

          <fieldset className="schedule-link-options">
            <legend>Choose the draft this request applies to.</legend>
            {preview.linkableSchedules.length === 0 && (
              <p>There is no draft schedule to link. An advisor needs to create or reopen a draft first.</p>
            )}
            {preview.linkableSchedules.map((schedule) => (
              <label key={schedule.id} className="schedule-link-option">
                <input
                  type="radio"
                  name={`schedule-${requestId}`}
                  value={schedule.id}
                  checked={selectedId === schedule.id}
                  onChange={() => setSelectedId(schedule.id)}
                />
                <span>
                  <strong>{schedule.termLabel}</strong>
                  <small>{schedule.status}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="settlement-choice-actions">
            <button
              type="button"
              className="button primary"
              disabled={!selectedId || sameLink || linking || loading || paying || redirecting}
              onClick={handleLink}
            >
              {linking ? "Linking..." : "Link schedule"}
            </button>
          </div>

          {preview.linkedSchedule && (
            <p role="status">
              Linked to {preview.linkedSchedule.termLabel} ({preview.linkedSchedule.status}).
            </p>
          )}

          {activation && (
            <div className="activation-preview">
              <p>
                <strong>Allowed hours:</strong> {activation.allowedHours ?? "—"}
                {" · "}
                <strong>Selected hours:</strong> {activation.selectedHours ?? "—"}
                {" · "}
                <strong>Projected hours:</strong> {activation.projectedHours ?? "—"}
              </p>
              <p>
                <strong>Extra-hour allowance:</strong> {activation.extraHours ?? "—"}
                {activation.extraCap != null ? ` (cap ${activation.extraCap})` : ""}
              </p>
              {activation.alreadyPresent?.length > 0 && (
                <>
                  <p>Already on the schedule:</p>
                  <ul>
                    {activation.alreadyPresent.map((course) => (
                      <li key={course.courseId}>
                        {course.courseCode} ({course.creditHours} credit hours)
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {activation.missingCourses?.length > 0 && (
                <>
                  <p>Courses that would be added:</p>
                  <ul>
                    {activation.missingCourses.map((course) => (
                      <li key={course.courseId}>
                        {course.courseCode} ({course.creditHours} credit hours)
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {!activation.eligible && (
                <p className="error-message" role="alert">
                  Payment is unavailable. {activation.message}
                </p>
              )}
              {activation.eligible && preview.linkedSchedule && !enoughBalance && (
                <p className="error-message" role="alert">
                  Your wallet balance of {money(preview.walletBalance)} is not enough to pay {money(preview.amount)}.
                </p>
              )}
            </div>
          )}

          {(payable || cardPayable) && !loading && (
            <div className="settlement-choice-actions">
              {payable && (
                <button
                  type="button"
                  className="button primary"
                  disabled={busy}
                  onClick={handlePay}
                >
                  {paying ? "Paying..." : "Pay with Wallet"}
                </button>
              )}
              {cardPayable && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={handlePayCard}
                >
                  {redirecting ? "Redirecting..." : "Pay with Card"}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {preview && !preview.gatewayAvailable && (
        <p className="payment-note" role="status">Card payment is not configured on this server.</p>
      )}
    </div>
  );
}

function InstallmentSetup({ requestId, amount, onConfirmed }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [linking, setLinking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getExtraHoursInstallmentPreview(requestId);
        if (cancelled) return;
        setPreview(data);
        setSelectedId(data.linkedSchedule?.id ?? "");
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Could not check this installment."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [requestId, reloadKey]);

  async function handleLink() {
    const schedule = preview?.linkableSchedules?.find((item) => item.id === selectedId);
    if (!schedule) return;

    const confirmed = await confirm({
      title: "Use this schedule?",
      message: `Link this request to ${schedule.termLabel}. The approved amount stays ${money(preview.amount)} on ${preview.installmentLabel}. This does not charge your wallet or change the schedule.`,
      confirmLabel: "Link schedule",
    });
    if (!confirmed) return;

    try {
      setLinking(true);
      setError("");
      await linkExtraHoursSchedule(requestId, schedule.id);
      toast.success("Schedule linked.");
      setReloadKey((value) => value + 1);
    } catch (err) {
      setError(errorMessage(err, "Could not link that schedule."));
    } finally {
      setLinking(false);
    }
  }

  async function handleConfirm() {
    if (!preview?.linkedSchedule || !preview.eligibility?.eligible || confirmingRef.current || linking) return;

    confirmingRef.current = true;
    setConfirming(true);
    const confirmed = await confirm({
      title: "Confirm next installment?",
      message: `Add ${money(preview.amount)} to ${preview.installmentLabel}. This charge stays outstanding. Your wallet is not charged. The approved hours and courses are applied now to ${preview.linkedSchedule.termLabel}.`,
      confirmLabel: "Confirm next installment",
    });
    if (!confirmed) {
      confirmingRef.current = false;
      setConfirming(false);
      return;
    }

    try {
      setError("");
      const result = await confirmExtraHoursInstallment(requestId);
      toast.success("Added to your next installment. The charge is outstanding, and the hours are applied.");
      onConfirmed(result);
    } catch (err) {
      setError(errorMessage(err, "The installment could not be confirmed."));
      setReloadKey((value) => value + 1);
    } finally {
      confirmingRef.current = false;
      setConfirming(false);
    }
  }

  const eligibility = preview?.eligibility;
  const linkedId = preview?.linkedSchedule?.id ?? "";
  const sameLink = Boolean(selectedId) && selectedId === linkedId;
  const canConfirm = Boolean(preview?.linkedSchedule) && Boolean(eligibility?.eligible);
  const busy = linking || confirming;
  const installmentLabel = preview?.installmentLabel || "Next university installment";

  return (
    <div className="settlement-choice">
      <p>
        <strong>Saved choice:</strong> Add to next installment
      </p>
      <p>
        <strong>Approved amount:</strong> {money(preview?.amount ?? amount)}
      </p>
      <p>
        <strong>Installment:</strong> {installmentLabel}
      </p>
      <p>
        This amount will be an outstanding charge on {installmentLabel}. Your wallet will not be
        debited. When you confirm, the approved courses and hours are activated immediately.
      </p>

      {loading && <p role="status">Checking schedules...</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {preview && (
        <>
          <p>
            <strong>Wallet balance:</strong> {money(preview.walletBalance)}
          </p>

          <fieldset className="schedule-link-options">
            <legend>Choose the draft this request applies to.</legend>
            {preview.linkableSchedules.length === 0 && (
              <p>There is no draft schedule to link. An advisor needs to create or reopen a draft first.</p>
            )}
            {preview.linkableSchedules.map((schedule) => (
              <label key={schedule.id} className="schedule-link-option">
                <input
                  type="radio"
                  name={`installment-schedule-${requestId}`}
                  value={schedule.id}
                  checked={selectedId === schedule.id}
                  onChange={() => setSelectedId(schedule.id)}
                />
                <span>
                  <strong>{schedule.termLabel}</strong>
                  <small>{schedule.status}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="settlement-choice-actions">
            <button
              type="button"
              className="button secondary"
              disabled={!selectedId || sameLink || busy || loading}
              onClick={handleLink}
            >
              {linking ? "Linking..." : "Link schedule"}
            </button>
          </div>

          {preview.linkedSchedule && (
            <p role="status">
              Linked to {preview.linkedSchedule.termLabel} ({preview.linkedSchedule.status}).
            </p>
          )}

          {eligibility && (
            <div className="activation-preview">
              <p>
                <strong>Projected extra hours:</strong> {eligibility.extraHours ?? "—"}
                {eligibility.priorExtraHours > 0
                  ? ` (${eligibility.priorExtraHours} already authorized on this schedule)`
                  : ""}
              </p>
              <p>
                <strong>Projected schedule hours:</strong> {eligibility.projectedHours ?? "—"}
              </p>
              {eligibility.alreadyPresent?.length > 0 && (
                <>
                  <p>Already on the schedule:</p>
                  <ul>
                    {eligibility.alreadyPresent.map((course) => (
                      <li key={courseKey(course)}>{courseLine(course)}</li>
                    ))}
                  </ul>
                </>
              )}
              {eligibility.missingCourses?.length > 0 && (
                <>
                  <p>Eligible courses to add:</p>
                  <ul>
                    {eligibility.missingCourses.map((course) => (
                      <li key={courseKey(course)}>{courseLine(course)}</li>
                    ))}
                  </ul>
                </>
              )}
              {!eligibility.eligible && (
                <p className="error-message" role="alert">
                  Confirmation is unavailable. {eligibility.message}
                </p>
              )}
            </div>
          )}

          <div className="settlement-choice-actions">
            <button
              type="button"
              className="button primary"
              disabled={!canConfirm || busy || loading}
              onClick={handleConfirm}
            >
              {confirming ? "Confirming..." : "Confirm next installment"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function DeferredDetails({ request }) {
  const [walletBalance, setWalletBalance] = useState(null);
  const confirmation = request.deferredConfirmation;
  const applied = request.activation;
  const added = applied?.addedCourses ?? [];
  const already = applied?.alreadyPresent ?? [];

  useEffect(() => {
    let cancelled = false;

    getMyWallet()
      .then((wallet) => {
        if (!cancelled) setWalletBalance(wallet?.balance);
      })
      .catch(() => {
        if (!cancelled) setWalletBalance(null);
      });

    return () => {
      cancelled = true;
    };
  }, [request._id]);

  return (
    <div className="settlement-choice">
      <p role="status">
        <strong>Deferred to Next Installment.</strong> This charge is outstanding and has not been paid.
      </p>
      {confirmation?.installmentLabel && (
        <p>
          <strong>Installment:</strong> {confirmation.installmentLabel}
        </p>
      )}
      {confirmation?.deferredChargeReference && (
        <p>
          <strong>Deferred charge reference:</strong> {confirmation.deferredChargeReference}
        </p>
      )}
      {confirmation?.confirmedAt && (
        <p>
          <strong>Confirmation date:</strong> {new Date(confirmation.confirmedAt).toLocaleDateString()}
        </p>
      )}
      {applied?.extraHoursApplied != null && (
        <p>
          <strong>Extra hours applied:</strong> {applied.extraHoursApplied}
        </p>
      )}
      {walletBalance != null && (
        <p>
          <strong>Wallet balance:</strong> {money(walletBalance)}
        </p>
      )}
      {added.length > 0 && (
        <>
          <p>Courses added to the schedule:</p>
          <ul>
            {added.map((course) => (
              <li key={courseKey(course)}>{courseLine(course)}</li>
            ))}
          </ul>
        </>
      )}
      {already.length > 0 && (
        <>
          <p>Already on the schedule:</p>
          <ul>
            {already.map((course) => (
              <li key={courseKey(course)}>{courseLine(course)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function MyExtraHours() {
  const confirm = useConfirm();
  const toast = useToast();
  const [requests, setRequests] = useState([]);
  // Req 88: only a Coordinator-approved request is shown, with its courses, hours, prices and total
  const approvedRequests = requests.filter((r) => r.decision === "approved");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const [choiceErrors, setChoiceErrors] = useState({});

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        setLoading(true);
        setError("");
        const data = await getMyExtraHoursRequests();
        if (!cancelled) setRequests(data.requests || []);
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Failed to load your extra-hours requests."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshRequest(result, fallback) {
    const settled = result?.request;
    if (settled?._id) {
      setRequests((prev) => prev.map((item) => (item._id === settled._id ? { ...item, ...settled } : item)));
    }

    try {
      const data = await getMyExtraHoursRequests();
      setRequests(data.requests || []);
    } catch (err) {
      setError(errorMessage(err, fallback));
    }
  }

  function handlePaid(result) {
    return refreshRequest(result, "Paid, but the request list could not be refreshed.");
  }

  function handleConfirmed(result) {
    return refreshRequest(result, "Confirmed, but the request list could not be refreshed.");
  }

  async function handleChoice(request, option) {
    const total = money(request.totalCost);
    const payingNow = option === "payNow";

    const confirmed = await confirm({
      title: payingNow ? "Save pay now?" : "Save next installment?",
      message: payingNow
        ? `This only saves your choice to pay ${total} now. Wallet or gateway payment happens later and does not start here. Your wallet is not charged, and your courses and hours are not activated.`
        : `This only saves your choice to add ${total} to your next installment. The deferred charge is created later and is not created here. Your wallet is not charged, and your courses and hours are not activated.`,
      confirmLabel: payingNow ? "Save pay now" : "Save installment choice",
    });
    if (!confirmed) return;

    try {
      setSavingId(request._id);
      setChoiceErrors((prev) => ({ ...prev, [request._id]: "" }));
      const data = await chooseExtraHoursSettlement(request._id, option);
      setRequests((prev) =>
        prev.map((item) => (item._id === request._id ? { ...item, ...data.request } : item))
      );
      toast.success(CONFIRMED_MESSAGE);
    } catch (err) {
      setChoiceErrors((prev) => ({
        ...prev,
        [request._id]: errorMessage(err, "Could not save your choice."),
      }));
    } finally {
      setSavingId("");
    }
  }

  return (
    <div className="page-container">
      <Link className="back-link" to="/dashboard">
        ← Back to dashboard
      </Link>

      <div className="page-header">
        <h1>My Extra Hours</h1>
        <p>Your approved extra credit-hour requests with their price and settlement, and the status and decision history of every request.</p>
      </div>

      {loading && <p className="acad-empty acad-card">Loading your requests...</p>}
      {error && <p className="error-message" role="alert">{error}</p>}

      {!loading && !error && approvedRequests.length === 0 && (
        <p className="acad-empty acad-card">You have no Coordinator-approved extra-hours request.</p>
      )}

      {!loading &&
        !error &&
        approvedRequests.map((r) => {
          const waiting =
            r.settlementStatus === "awaitingPaymentChoice" && !r.settlementOption;
          const payingNow =
            r.settlementStatus === "choiceConfirmed" && r.settlementOption === "payNow";
          const paidNow = r.settlementStatus === "paid" && r.settlementOption === "payNow";
          const cardPending = r.settlementStatus === "gatewayPending" && r.settlementOption === "payNow";
          const cardActivationPending =
            r.settlementStatus === "gatewayPaidPendingActivation" && r.settlementOption === "payNow";
          const cardFailed = r.settlementStatus === "failed" && r.settlementOption === "payNow";
          const installment =
            r.settlementStatus === "choiceConfirmed" && r.settlementOption === "nextInstallment";
          const deferred = r.settlementStatus === "deferredToNextInstallment";
          const saving = savingId === r._id;

          return (
            <section key={r._id} className="acad-card" style={{ marginBottom: "20px" }}>
              <h2>
                Submitted {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"}
              </h2>
              <p>
                <strong>Coordinator decision:</strong>{" "}
                {DECISION_LABELS[r.decision] || r.decision || "Pending"}
              </p>
              <p>
                <strong>Status:</strong> <ExtraHoursStatus request={r} />
              </p>
              {r.decidedAt && (
                <p>
                  <strong>Decision date:</strong> {new Date(r.decidedAt).toLocaleString()}
                </p>
              )}
              {r.withdrawnAt && (
                <p>
                  <strong>Withdrawn:</strong> {new Date(r.withdrawnAt).toLocaleString()}
                </p>
              )}
              {/* Req 88: the approved request with its courses, hours, price per hour, subtotals and total */}
              <p>
                <strong>Approved total:</strong> {money(r.totalCost)}
              </p>

              <div className="acad-table">
                <table>
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Type</th>
                      <th>Credit hours</th>
                      <th>Price per hour</th>
                      <th>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.items.map((i) => (
                      <tr key={i.courseCode}>
                        <td>{i.courseCode} – {i.courseName}</td>
                        <td>{i.repeated ? "Repeated course" : "New course"}</td>
                        <td>{i.hours}</td>
                        <td>{money(i.pricePerHour)}</td>
                        <td>{money(i.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan="2"><strong>Total</strong></td>
                      <td><strong>{r.requestedHours}</strong></td>
                      <td></td>
                      <td><strong>{money(r.totalCost)}</strong></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {r.decisionNote && (
                <p style={{ marginTop: "12px" }}>
                  <strong>Coordinator note:</strong> {r.decisionNote}
                </p>
              )}

              {waiting && (
                <div className="settlement-choice">
                  <p>Choose how to settle this approved amount.</p>
                  {choiceErrors[r._id] && (
                    <p className="error-message" role="alert">{choiceErrors[r._id]}</p>
                  )}
                  <div className="settlement-choice-actions">
                    <button
                      type="button"
                      className="button primary"
                      disabled={Boolean(savingId)}
                      onClick={() => handleChoice(r, "payNow")}
                    >
                      {saving ? "Saving..." : "Pay now"}
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={Boolean(savingId)}
                      onClick={() => handleChoice(r, "nextInstallment")}
                    >
                      {saving ? "Saving..." : "Add to next installment"}
                    </button>
                  </div>
                </div>
              )}

              {payingNow && (
                <PaymentSetup requestId={r._id} amount={r.totalCost} onPaid={handlePaid} />
              )}

              {paidNow && <PaidDetails request={r} />}

              {cardPending && (
                <p className="payment-note" role="status">
                  Confirming payment. Paymob has not confirmed this card payment yet, so nothing has been activated.
                </p>
              )}

              {cardActivationPending && (
                <p className="payment-note" role="status">
                  Paymob accepted {money(r.totalCost)}. The courses are not applied yet, and the card will not be charged again.
                </p>
              )}

              {cardFailed && (
                <div className="settlement-choice">
                  <p className="error-message" role="alert">
                    The card payment was declined. Nothing was activated.
                  </p>
                  {r.retryEligible === true && (
                    <CardRetry requestId={r._id} amount={r.totalCost} />
                  )}
                </div>
              )}

              {installment && (
                <InstallmentSetup
                  requestId={r._id}
                  amount={r.totalCost}
                  onConfirmed={handleConfirmed}
                />
              )}

              {deferred && <DeferredDetails request={r} />}
            </section>
          );
        })}

      {/* Req 95: the status and decision history of every request, approved or not */}
      {!loading && !error && requests.length > 0 && (
        <section className="acad-card" style={{ marginBottom: "20px" }}>
          <h2>Status and decision history</h2>
          {requests.map((r) => (
            <div key={r._id} style={{ marginBottom: "18px" }}>
              <p>
                <strong>Submitted {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"}</strong>
                {" · "}
                {r.items.map((i) => `${i.courseCode} (${i.hours}h)`).join(", ")} · {r.requestedHours} hour
                {r.requestedHours === 1 ? "" : "s"} · <ExtraHoursStatus request={r} />
              </p>
              <ExtraHoursHistory request={r} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function CardRetry({ requestId, amount }) {
  const confirm = useConfirm();
  const redirectingRef = useRef(false);
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState("");

  async function handleRetry() {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    setPhase("confirming");
    setError("");

    const confirmed = await confirm({
      title: "Try card payment again?",
      message: `This opens a new Paymob checkout for the approved amount of ${money(amount)}. You will leave this page. Coming back does not by itself mean the payment succeeded.`,
      confirmLabel: "Continue to Paymob",
    });
    if (!confirmed) {
      redirectingRef.current = false;
      setPhase("idle");
      return;
    }

    setPhase("opening");
    try {
      const result = await payExtraHoursWithGateway(requestId);
      if (!result?.checkoutUrl) {
        redirectingRef.current = false;
        setPhase("idle");
        setError("Paymob did not return a checkout page.");
        return;
      }
      window.location.assign(result.checkoutUrl);
    } catch (err) {
      redirectingRef.current = false;
      setPhase("idle");
      setError(errorMessage(err, "The card payment did not start."));
    }
  }

  return (
    <>
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="settlement-choice-actions">
        <button
          type="button"
          className="button primary"
          disabled={phase !== "idle"}
          onClick={handleRetry}
        >
          {phase === "opening" ? "Opening checkout..." : "Try card payment again"}
        </button>
      </div>
    </>
  );
}

function returnMessage(status) {
  if (!status) return "Confirming payment.";
  if (status.settlementStatus === "paid" && status.activationApplied) {
    return "Paid with card. The approved hours and courses are applied.";
  }
  if (status.settlementStatus === "failed") {
    return "The card payment was declined. Nothing was activated.";
  }
  if (status.settlementStatus === "gatewayPaidPendingActivation") {
    return "Paymob accepted the payment. The courses are not applied yet, and the card will not be charged again.";
  }
  if (status.settlementStatus === "gatewayPending") {
    return "Confirming payment. Paymob has not confirmed the result yet.";
  }
  return "Confirming payment. This page does not treat the browser return as success.";
}

export function ExtraHoursPaymentReturn() {
  const { requestId } = useParams();
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let timer;
    let attempts = 0;

    async function tick() {
      try {
        const next = await getExtraHoursPaymentStatus(requestId);
        if (cancelled) return;
        setStatus(next);
        setError("");
        const waiting =
          next.settlementStatus === "gatewayPending" ||
          next.settlementStatus === "gatewayPaidPendingActivation";
        attempts += 1;
        if (waiting && attempts < 15) {
          timer = setTimeout(tick, 2000);
        }
      } catch (err) {
        if (cancelled) return;
        setError(errorMessage(err, "The payment could not be confirmed."));
      }
    }

    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [requestId]);

  const settled = status?.settlementStatus === "paid" || status?.settlementStatus === "failed";
  const alert = status?.settlementStatus === "failed" || Boolean(error);

  return (
    <div className="page-container">
      <Link className="back-link" to="/my/extra-hours">
        ← Back to My Extra Hours
      </Link>
      <div className="page-header">
        <h1>Card payment</h1>
      </div>
      <section className="acad-card">
        <p className={alert ? "error-message" : "payment-note"} role={alert ? "alert" : "status"}>
          {error || (status ? returnMessage(status) : "Confirming payment.")}
        </p>
        {status?.amount != null && (
          <p>
            <strong>Approved amount:</strong> {money(status.amount)}
          </p>
        )}
        {status?.retryEligible === true && (
          <CardRetry requestId={requestId} amount={status.amount} />
        )}
        {!settled && !error && <p role="status">Confirming payment.</p>}
      </section>
    </div>
  );
}

export default MyExtraHours;
