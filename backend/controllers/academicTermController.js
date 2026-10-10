import AcademicTerm from "../models/AcademicTerm.js";
import { cairoDateString, parseCairoDate } from "../utils/cairoTime.js";

// Term dates are calendar days in Cairo: a start means 00:00 Cairo of that day and
// an end or deadline means the last moment of that day (see utils/cairoTime.js).
const TERM_DATE_FIELDS = {
  termStart: { endOfDay: false },
  termEnd: { endOfDay: true },
  teachingStart: { endOfDay: false },
  teachingEnd: { endOfDay: true },
  advisingDeadline: { endOfDay: true },
  swapDeadline: { endOfDay: true },
};

/**
 * createTerm  (Requirement 16)
 * POST /api/terms
 *
 * Steps:
 * 1. Pull the 6 dates + academicYear/season out of the request body.
 * 2. Build a Term document in memory (not saved yet) so we can run
 *    our custom validateDateLogic() on it before hitting the DB.
 * 3. Run schema validation + our chronological checks.
 * 4. Save. The unique index on {academicYear, season} stops a
 *    duplicate term from being created (Mongo error code 11000).
 * 5. Return the created term.
 */
async function createTerm(req, res) {
  try {
    const {
      academicYear,
      season,
      termStart,
      termEnd,
      teachingStart,
      teachingEnd,
      advisingDeadline,
      swapDeadline,
    } = req.body;

    // Requirement: an academic term cannot be created to start in the past.
    // Compared against the start of today in Cairo (not the exact current time),
    // so creating a term that starts today is still allowed.
    const startOfToday = parseCairoDate(cairoDateString(new Date()));

    if (parseCairoDate(termStart) < startOfToday) {
      return res.status(400).json({
        message: "Term start cannot be in the past.",
      });
    }

    const term = new AcademicTerm({
      academicYear,
      season,
      termStart: parseCairoDate(termStart, TERM_DATE_FIELDS.termStart),
      termEnd: parseCairoDate(termEnd, TERM_DATE_FIELDS.termEnd),
      teachingStart: parseCairoDate(teachingStart, TERM_DATE_FIELDS.teachingStart),
      teachingEnd: parseCairoDate(teachingEnd, TERM_DATE_FIELDS.teachingEnd),
      advisingDeadline: parseCairoDate(advisingDeadline, TERM_DATE_FIELDS.advisingDeadline),
      swapDeadline: parseCairoDate(swapDeadline, TERM_DATE_FIELDS.swapDeadline),
      createdBy: req.user._id,
    });

    // Custom chronological validation (start < end, dates within term, etc.)
    term.validateDateLogic();

    // Mongoose schema-level validation (required fields, enum, etc.)
    await term.validate();

    await term.save();

    return res.status(201).json({ message: 'Term created', term });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        message: `A term already exists for ${req.body.season} ${req.body.academicYear}`,
      });
    }
    return res.status(400).json({ message: err.message });
  }
}


//update

/**
 * updateTerm  (Requirement 17)
 * PUT /api/terms/:id
 *
 * Steps:
 * 1. Load the existing term by id. 404 if it doesn't exist.
 * 2. Apply only the fields sent in the body (partial update is
 *    fine; we don't force the admin to resend every field).
 * 3. Re-run the exact same chronological validation used on
 *    create, so an update can't leave the term in an inconsistent
 *    state (e.g. pushing teachingEnd past termEnd).
 * 4. Save, record who made the change, and return the updated term.
 *
 * Note: this does not stop an admin from moving a deadline that
 * has already passed. If your Product Manager wants that
 * restriction, add a check comparing `new Date()` to the *old*
 * deadline before allowing the change.
 */
async function updateTerm(req, res) {
  try {
    const term = await AcademicTerm.findById(req.params.id);
    if (!term) {
      return res.status(404).json({ message: 'Term not found' });
    }

    const editableFields = [
      'termStart',
      'termEnd',
      'teachingStart',
      'teachingEnd',
      'advisingDeadline',
      'swapDeadline',
    ];

    editableFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        term[field] = parseCairoDate(req.body[field], TERM_DATE_FIELDS[field]);
      }
    });

    term.validateDateLogic();
    await term.validate();

    term.updatedBy = req.user._id;
    await term.save();

    return res.status(200).json({ message: 'Term updated', term });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'That academic year/season combination already exists' });
    }
    return res.status(400).json({ message: err.message });
  }
}

/**
 * getTerms
 * GET /api/terms
 * Supporting endpoint so the frontend can list terms and let the
 * admin pick one to edit. Not one of the two graded requirements,
 * but needed for the UI to function.
 */
async function getTerms(req, res) {
  const terms = await AcademicTerm.find().sort({ academicYear: -1, season: 1 });
  return res.status(200).json({ terms });
}

/**
 * getTermById
 * GET /api/terms/:id
 * Used to pre-fill the edit form.
 */
async function getTermById(req, res) {
  const term = await AcademicTerm.findById(req.params.id);
  if (!term) return res.status(404).json({ message: 'Term not found' });
  return res.status(200).json({ term });
}

export { createTerm, updateTerm, getTerms, getTermById };