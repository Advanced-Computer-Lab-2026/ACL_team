import Course from '../models/Course.js';

function sendError(res, status, message) {
  return res.status(status).json({ error: { message } });
}

// Reads creditHours and the optional lecture/tutorial/lab hours from a
// request body. Missing component hours default to 0.
// Returns { values } or { error }.
// Reads creditHours and the optional lecture/tutorial/lab hours from a
// request body. Missing component hours default to 0.
// Returns { values } or { error }.
function readHours(body) {
  const creditHours = Number(body.creditHours);

  if (
    body.creditHours === undefined ||
    body.creditHours === '' ||
    !Number.isFinite(creditHours) ||
    creditHours < 0
  ) {
    return { error: 'creditHours must be a non-negative number' };
  }

  const values = { creditHours };

  for (const field of ['lectureHours', 'tutorialHours', 'labHours']) {
    const raw = body[field];
    const value = raw === undefined || raw === '' || raw === null ? 0 : Number(raw);

    if (!Number.isInteger(value) || value < 0) {
      return { error: `${field} must be a non-negative whole number` };
    }

    values[field] = value;
  }

  values.totalHours = values.lectureHours + values.tutorialHours + values.labHours;

  // Lecture + tutorial + lab hours must add up to exactly the credit hours
  if (values.totalHours !== creditHours) {
    return {
      error: `lectureHours + tutorialHours + labHours (${values.totalHours}) must equal creditHours (${creditHours})`,
    };
  }

  return { values };
}


// GET /api/courses
async function getCourses(req, res) {
  try {
    const courses = await Course.find().sort({ code: 1 });
    return res.status(200).json({ courses });
  } catch (err) {
    return sendError(res, 500, `Could not fetch courses: ${err.message}`);
  }
}

// GET /api/courses/:id
async function getCourseById(req, res) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return sendError(res, 404, 'Course not found');
    return res.status(200).json({ course });
  } catch (err) {
    return sendError(res, 500, `Could not fetch course: ${err.message}`);
  }
}

// POST /api/courses  (Req 18)
async function createCourse(req, res) {
  try {
    const {
      code, name, courseType, curriculum, offeringSeason, prerequisites,
    } = req.body;

    if (!code || !name || !curriculum?.length || !offeringSeason?.length) {
      return sendError(res, 400, 'code, name, creditHours, curriculum and offeringSeason are required');
    }

    const hours = readHours(req.body);
    if (hours.error) return sendError(res, 400, hours.error);

    const existing = await Course.findOne({ code: code.trim() });
    if (existing) {
      return sendError(res, 409, `A course with code "${code}" already exists`);
    }

    if (prerequisites?.length > 0) {
      const prereqCount = await Course.countDocuments({ code: { $in: prerequisites } });
      if (prereqCount !== prerequisites.length) {
        return sendError(res, 400, 'One or more prerequisite codes do not exist');
      }
    }

    const majors = new Set(curriculum.map((entry) => entry.major));

    const course = await Course.create({
      code: code.trim(),
      name: name.trim(),
      ...hours.values,
      courseType: courseType || 'core',
      faculty: 'MET',
      major: majors.size === 2 ? 'both' : [...majors][0],
      recommendedSemester: Math.min(...curriculum.map((e) => e.semester)),
      curriculum,
      offeringSeason,
      prerequisites: prerequisites || [],
      active: true,
    });

    return res.status(201).json({ course });
  } catch (err) {
    return sendError(res, 500, `Could not create course: ${err.message}`);
  }
}

// PUT /api/courses/:id  (Req 19)
async function updateCourse(req, res) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return sendError(res, 404, 'Course not found');

    const {
      code, name, courseType, curriculum, offeringSeason, prerequisites, active,
    } = req.body;

    if (!code || !name || !curriculum?.length || !offeringSeason?.length) {
      return sendError(res, 400, 'code, name, creditHours, curriculum and offeringSeason are required');
    }

    const hours = readHours(req.body);
    if (hours.error) return sendError(res, 400, hours.error);
    Object.assign(course, hours.values);

    if (prerequisites) {
      const prereqCount = await Course.countDocuments({ code: { $in: prerequisites } });
      if (prereqCount !== prerequisites.length) {
        return sendError(res, 400, 'One or more prerequisite codes do not exist');
      }
      course.prerequisites = prerequisites;
    }

    if (name) course.name = name.trim();
    if (courseType) course.courseType = courseType;
    if (offeringSeason) course.offeringSeason = offeringSeason;
    if (typeof active === 'boolean') course.active = active;

    if (curriculum) {
      course.curriculum = curriculum;
      const majors = new Set(curriculum.map((e) => e.major));
      course.major = majors.size === 2 ? 'both' : [...majors][0];
      course.recommendedSemester = Math.min(...curriculum.map((e) => e.semester));
    }

    await course.save();
    return res.status(200).json({ course });
  } catch (err) {
    return sendError(res, 500, `Could not update course: ${err.message}`);
  }
}

// DELETE /api/courses/:id  (Req 20)
async function deleteCourse(req, res) {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) return sendError(res, 404, 'Course not found');

    const dependentCount = await Course.countDocuments({ prerequisites: course.code });
    if (dependentCount > 0) {
      return sendError(
        res, 409,
        `Cannot delete "${course.code}": it is a prerequisite for ${dependentCount} other course(s)`
      );
    }

    await course.deleteOne();
    return res.status(200).json({ message: `Course "${course.code}" was deleted` });
  } catch (err) {
    return sendError(res, 500, `Could not delete course: ${err.message}`);
  }
}

export { getCourses, getCourseById, createCourse, updateCourse, deleteCourse };