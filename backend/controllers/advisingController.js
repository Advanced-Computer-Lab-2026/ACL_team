import {
  AdvisingError,
  addAdvisorByEmail,
  removeAdvisorByEmail,
  assignAdvisorToStudent,
  getMyAdvisor,
  listAdvisingAdvisors,
  listAdvisingStudents,
  searchAndFilterAdvisingStudents,
  getStudentAcademicHistory,
  getStudentTranscriptByYear,
  getAdvisingOverview,
  createMandatoryRemovalRequest,
  listMandatoryRemovalRequestsForCoordinator,
  decideMandatoryRemovalRequest,
  createExtraHoursRequest,
  listStudentExtraHoursRequests,
  listExtraHoursRequestsForCoordinator,
  decideExtraHoursRequest,
  listMyExtraHoursRequests,
  withdrawExtraHoursRequest,
  updateExtraHoursRequest,
  chooseExtraHoursSettlement,
} from "../services/advisingService.js";
import {
  getExtraHoursInstallmentPreview,
  getExtraHoursPaymentPreview,
  linkExtraHoursSchedule,
} from "../services/extraHoursScheduleLinkService.js";
import { confirmExtraHoursInstallment } from "../services/extraHoursInstallmentConfirmationService.js";
import { payExtraHoursWithWallet } from "../services/extraHoursWalletPaymentService.js";
import {
  getExtraHoursGatewayStatus,
  startExtraHoursGatewayPayment,
} from "../services/extraHoursGatewayPaymentService.js";

function handleError(res, error) {
  if (error instanceof AdvisingError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
      },
    });
  }

  console.error("Advising error:", error);

  return res.status(500).json({
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

/*
 * Requirement 11
 */
export async function addAdvisor(req, res) {
  try {
const { email } = req.body || {};
    const result = await addAdvisorByEmail(email);

    return res.status(200).json({
      message: "Advisor added to the advising system successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 12
 */
export async function removeAdvisor(req, res) {
  try {
    const { email } = req.body || {};

    const result = await removeAdvisorByEmail(email);

    return res.status(200).json({
      message: "Advisor removed from the advising system successfully.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 14
 */
export async function assignAdvisor(req, res) {
  try {
    const { studentId } = req.params;
    const { advisorEmail } = req.body || {};

    const assignedBy = req.user?._id || req.user?.id;

    const result = await assignAdvisorToStudent({
      studentId,
      advisorEmail,
      assignedBy,
    });

    return res.status(200).json({
      message: result.reassigned
        ? "Advisor assigned successfully."
        : result.message,

      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 15
 */
export async function getCurrentAdvisor(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;

    const result = await getMyAdvisor(userId);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Coordinator: get available advisors.
 */
export async function getAdvisors(req, res) {
  try {
    const advisors = await listAdvisingAdvisors();

    return res.status(200).json({
      advisors,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Coordinator: get advising students.
 */
export async function getAdvisingStudents(req, res) {
  try {
    const students = await listAdvisingStudents();

    return res.status(200).json({
      students,
    });
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirement 50, 51, 52
 * Advisor's Student List with Search and Filters.
 */
export async function getAdvisorStudents(req, res) {
  try {
    const { query, ...filters } = req.query;
    const currentAdvisorId = req.user?._id || req.user?.id;

    const students = await searchAndFilterAdvisingStudents({
      query,
      filters,
      currentAdvisorId,
    });

    return res.status(200).json({
      students,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 54, 61
 * Student Academic History.
 */
export async function getAcademicHistory(req, res) {
  try {
    const studentId = req.user?.role === "student"
      ? req.user._id
      : req.params.studentId;

    const result = await getStudentAcademicHistory(studentId);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 55
 * Student Transcript by Year.
 */
export async function getTranscript(req, res) {
  try {
    const studentId = req.user?.role === "student"
      ? req.user._id
      : req.params.studentId;

    const { year } = req.params;
    const result = await getStudentTranscriptByYear(studentId, year);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 59
 * Advising reason, credit-hour allowance, schedule status and
 * bachelor-project eligibility.
 */
export async function getStudentAdvisingOverview(req, res) {
  try {
    const result = await getAdvisingOverview(req.params.studentId);

    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function requestMandatoryRemoval(req, res) {
  try {
    const { studentId, courseCode } = req.params;
    const { reasonType, reason } = req.body || {};
    const advisorId = req.user?._id || req.user?.id;

    const result = await createMandatoryRemovalRequest({
      studentId, courseCode, reasonType, reason, advisorId,
    });

    return res.status(201).json({ message: "Removal request submitted.", ...result });
  } catch (error) {
    return handleError(res, error);
  }
}
export async function requestExtraHours(req, res) {
  try {
    const { studentId } = req.params;
    const { items, note } = req.body || {};
    const advisorId = req.user?._id || req.user?.id;

    const result = await createExtraHoursRequest({ studentId, items, note, advisorId });
    return res.status(201).json({ message: "Extra-hours request submitted.", ...result });
  } catch (error) {
    return handleError(res, error);
  }
}

// The requesting advisor edits a pending extra-hours request
export async function editExtraHours(req, res) {
  try {
    const { items, note } = req.body || {};
    const result = await updateExtraHoursRequest({
      requestId: req.params.requestId,
      advisorId: req.user?._id || req.user?.id,
      items,
      note,
    });
    return res.status(200).json({ message: "Extra-hours request updated.", ...result });
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getExtraHoursRequests(req, res) {
  try {
    const result = await listStudentExtraHoursRequests(req.params.studentId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 65, 66, 67, 68
 * Coordinator: all mandatory-course removal requests with search and filters.
 */
export async function getAllMandatoryRemovalRequests(req, res) {
  try {
    const { query, ...filters } = req.query;
    const result = await listMandatoryRemovalRequestsForCoordinator({ query, filters });
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirements 84, 85, 86
 * Coordinator: all extra-hours requests with search and filters.
 */
export async function getAllExtraHoursRequests(req, res) {
  try {
    const { query, ...filters } = req.query;
    const result = await listExtraHoursRequestsForCoordinator({ query, filters });
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirement 87
 * Coordinator: approve or reject an extra-hours request.
 */
export async function decideExtraHours(req, res) {
  try {
    const { requestId } = req.params;
    const { decision, note } = req.body || {};
    const coordinatorId = req.user?._id || req.user?.id;

    const result = await decideExtraHoursRequest({ requestId, decision, note, coordinatorId });

    return res.status(200).json({
      message: decision === "approved" ? "Request approved. Eligibility checks confirmed." : "Request rejected.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}
/*
 * Requirements 88 and 95
 * Advising student: my extra-hours requests and their status history.
 */
export async function getMyExtraHours(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const result = await listMyExtraHoursRequests(userId);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
export async function withdrawExtraHours(req, res) {
  try {
    const result = await withdrawExtraHoursRequest({
      requestId: req.params.requestId,
      advisorId: req.user?.id || req.user?._id,
    });
    return res.json(result);
  } catch (error) {
    return handleError(res, error);
  }
}


/*
 * Requirement 69
 * Coordinator: approve or reject a mandatory-course removal request.
 */
export async function decideMandatoryRemoval(req, res) {
  try {
    const { requestId } = req.params;
    const { decision, note } = req.body || {};
    const coordinatorId = req.user?._id || req.user?.id;

    const result = await decideMandatoryRemovalRequest({ requestId, decision, note, coordinatorId });

    return res.status(200).json({
      message: decision === "approved" ? "Removal approved." : "Removal request rejected.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 90
 * Advising student: save pay-now or next-installment for an approved request.
 */
export async function chooseMyExtraHoursSettlement(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const result = await chooseExtraHoursSettlement({
      userId,
      requestId: req.params.requestId,
      option: body.option,
      amountSupplied: Object.prototype.hasOwnProperty.call(body, "amount"),
    });

    return res.status(200).json({
      message: "Your choice is confirmed. Payment or installment processing is still pending.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 91: link a pay-now request to a draft the student selects.
 * Requirement 92: a confirmed next-installment request uses the same link.
 * Does not charge a wallet, create a deferred charge, or change the schedule.
 */
export async function linkMyExtraHoursSchedule(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    if (Object.prototype.hasOwnProperty.call(body, "amount")) {
      throw new AdvisingError(400, "AMOUNT_NOT_ACCEPTED", "The approved amount is fixed. Do not send an amount.");
    }

    const result = await linkExtraHoursSchedule({
      userId,
      requestId: req.params.requestId,
      scheduleId: body.scheduleId,
    });

    return res.status(200).json({
      message: "This request is linked to the selected schedule.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 91: read the approved amount, wallet balance, and activation check.
 */
export async function getMyExtraHoursPaymentPreview(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const preview = await getExtraHoursPaymentPreview({
      userId,
      requestId: req.params.requestId,
    });
    return res.status(200).json(preview);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 92, checkpoint 1.
 * Read the approved amount, wallet balance, installment label, linked draft,
 * and academic eligibility. This does not create a charge or activate courses.
 */
export async function getMyExtraHoursInstallmentPreview(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const preview = await getExtraHoursInstallmentPreview({
      userId,
      requestId: req.params.requestId,
    });
    return res.status(200).json(preview);
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 92, checkpoint 2.
 * Confirm the next installment, store one deferred charge, and apply the
 * approved hours and courses. The approved amount is never taken from the body.
 */
export async function confirmMyExtraHoursInstallment(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const result = await confirmExtraHoursInstallment({
      userId,
      requestId: req.params.requestId,
      body,
    });

    return res.status(200).json({
      message: "The approved amount was added to your next installment. The hours and courses are now applied.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 91: pay an approved pay-now request from the wallet or Paymob.
 * The approved amount is never taken from the request body.
 */
export async function payMyExtraHoursRequest(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
    const amountSupplied = Object.prototype.hasOwnProperty.call(body, "amount");

    if (body.method === "gateway") {
      const result = await startExtraHoursGatewayPayment({
        userId,
        requestId: req.params.requestId,
        amountSupplied,
        body,
      });
      return res.status(200).json({
        message: "Continue on the Paymob checkout page. Returning here does not confirm payment.",
        checkoutUrl: result.checkoutUrl,
        request: result.request,
      });
    }

    const result = await payExtraHoursWithWallet({
      userId,
      requestId: req.params.requestId,
      method: body.method,
      amountSupplied,
    });

    return res.status(200).json({
      message: "Paid from your wallet. The approved hours and courses are now applied.",
      ...result,
    });
  } catch (error) {
    return handleError(res, error);
  }
}

/*
 * Requirement 91: server payment state for the browser return page.
 * This does not trust Paymob's redirect query.
 */
export async function getMyExtraHoursGatewayStatus(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    const status = await getExtraHoursGatewayStatus({
      userId,
      requestId: req.params.requestId,
    });
    return res.status(200).json(status);
  } catch (error) {
    return handleError(res, error);
  }
}
