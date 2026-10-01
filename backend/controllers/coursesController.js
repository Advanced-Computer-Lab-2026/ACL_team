import Course from "../models/Course.js";

/**
 * createCourse  (Requirement 18)
 * POST /api/courses
 *
 * Steps:
 * 1. Pull the course fields from the request body.
 * 2. If prerequisites were given, verify every one of them
 *    already exists in the catalogue (a course can't require a
 *    prerequisite that doesn't exist).
 * 3. Build + save the Course. The unique index on `code` blocks
 *    duplicate course codes.
 */
async function createCourse(req, res) {
  try {
    const {
      code,
      name,
      creditHours,
      courseType,
      facultyMajor,
      recommendedSemester,
      offeringSeason,
      prerequisites = [],
    } = req.body;

    if (prerequisites.length > 0) {
      const found = await Course.find({ code: { $in: prerequisites } }).select('code');
      const foundCodes = found.map((c) => c.code);
      const missing = prerequisites.filter(
        (p) => !foundCodes.includes(p.toUpperCase().trim())
      );
      if (missing.length > 0) {
        return res.status(400).json({
          message: `Unknown prerequisite course code(s): ${missing.join(', ')}`,
        });
      }
    }

    const course = new Course({
      code,
      name,
      creditHours,
      courseType,
      facultyMajor,
      recommendedSemester,
      offeringSeason,
      prerequisites,
      createdBy: req.user._id,
    });

    await course.save();
    return res.status(201).json({ message: 'Course created', course });
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: `Course code ${req.body.code} already exists` });
    }
    return res.status(400).json({ message: err.message });
  }
}

/**
 * getCourses  (part of Requirement 19 — view the catalogue)
 * GET /api/courses
 *
 * Supports optional query filters so the frontend can search/filter
 * the catalogue, e.g. GET /api/courses?courseType=elective&major=DMET
 */
async function getCourses(req, res) {
  const { courseType, facultyMajor, recommendedSemester, search } = req.query;
  const filter = {};

  if (courseType) filter.courseType = courseType;
  if (facultyMajor) filter.facultyMajor = facultyMajor;
  if (recommendedSemester) filter.recommendedSemester = Number(recommendedSemester);
  if (search) {
    // match on code OR name, case-insensitive
    filter.$or = [
      { code: { $regex: search, $options: 'i' } },
      { name: { $regex: search, $options: 'i' } },
    ];
  }

  const courses = await Course.find(filter).sort({ recommendedSemester: 1, code: 1 });
  return res.status(200).json({ courses });
}

/**
 * getCourseById  (Requirement 19 — view the details of each course)
 * GET /api/courses/:id
 */
async function getCourseById(req, res) {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ message: 'Course not found' });
  return res.status(200).json({ course });
}

/**
 * updateCourse  (Requirement 20)
 * PUT /api/courses/:id
 *
 * Same idea as updateTerm: load the existing document, apply
 * only the fields sent, re-check prerequisite codes if they were
 * changed, then save.
 */
async function updateCourse(req, res) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return res.status(404).json({ message: 'Course not found' });

    const editableFields = [
      'name',
      'creditHours',
      'courseType',
      'facultyMajor',
      'recommendedSemester',
      'offeringSeason',
      'prerequisites',
    ];
    // Note: `code` is intentionally NOT editable here — changing a
    // course's identity after offerings/schedules may reference it
    // by code is risky. If you need to allow it, cascade the change.

    editableFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        course[field] = req.body[field];
      }
    });

    if (req.body.prerequisites) {
      const found = await Course.find({ code: { $in: req.body.prerequisites } }).select('code');
      const foundCodes = found.map((c) => c.code);
      const missing = req.body.prerequisites.filter(
        (p) => !foundCodes.includes(p.toUpperCase().trim())
      );
      if (missing.length > 0) {
        return res.status(400).json({
          message: `Unknown prerequisite course code(s): ${missing.join(', ')}`,
        });
      }
    }

    course.updatedBy = req.user._id;
    await course.save();
    return res.status(200).json({ message: 'Course updated', course });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

/*
Only run this check if prerequisites were part of the update at all. If the client isn't touching that field, skip it.
Ask MongoDB: "of the codes the client sent, which ones match a real course?" → found
Compare: take the codes they sent, and keep only the ones that weren't in that "real" list → missing.
If anything ended up in missing, reject the whole update with a 400 and name the bad codes, instead of silently saving a broken prerequisite chain.
*/

/**
 * deleteCourse  (Requirement 21)
 * DELETE /api/courses/:id
 *
 * Guard: don't delete a course that another course lists as a
 * prerequisite — that would silently break the curriculum chain.
 * (A stronger guard — blocking deletion if a published offering
 * exists for this course — belongs here too once offerings, from
 * requirements 22-27, are built.)
 */
async function deleteCourse(req, res) {
  const course = await Course.findById(req.params.id);
  if (!course) return res.status(404).json({ message: 'Course not found' });

  const dependents = await Course.find({ prerequisites: course.code }).select('code');
  if (dependents.length > 0) {
    return res.status(409).json({
      message: `Cannot delete: ${dependents.map((c) => c.code).join(', ')} list this course as a prerequisite`,
    });
  }

  await course.deleteOne();
  return res.status(200).json({ message: 'Course deleted' });
}

export {
  createCourse,
  getCourses,
  getCourseById,
  updateCourse,
  deleteCourse,
};