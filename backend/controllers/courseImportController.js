import { parse } from 'csv-parse/sync';
import Course from '../models/Course.js';
import validateCourseRow from '../models/validateCourseRow.js';

/**
 * expandCurriculum
 * Turns "both:5" into [{major:'CS',semester:5},{major:'DMET',semester:5}],
 * and "DMET:5;CS:7" into [{major:'DMET',semester:5},{major:'CS',semester:7}].
 * Mirrors the expansion logic in seed.js's toCourseDocument().
 */
function expandCurriculum(curriculumField) {
  return curriculumField
    .split(';')
    .map((e) => e.trim())
    .filter(Boolean)
    .flatMap((entry) => {
      const [major, semesterStr] = entry.split(':').map((p) => p.trim());
      const semester = Number(semesterStr);
      return major === 'both'
        ? [{ major: 'CS', semester }, { major: 'DMET', semester }]
        : [{ major, semester }];
    });
}

/**
 * toCourseUpdate
 * Converts one validated CSV row into the exact fields your Course
 * model stores — same derivation seed.js's toCourseDocument() does:
 * major is "both" only if the curriculum spans both CS and DMET,
 * recommendedSemester is the earliest semester across the curriculum,
 * and creditHours/totalHours are the sum of lecture+tutorial+lab.
 */
function toCourseUpdate(row) {
  const curriculum = expandCurriculum(row.curriculum);
  const majors = new Set(curriculum.map((entry) => entry.major));

  const offeringSeason = row.offeringSeason.split(';').map((s) => s.trim()).filter(Boolean);
  const prerequisites = (row.prerequisites || '').split(';').map((p) => p.trim()).filter(Boolean);

  // Optional columns; empty or missing means the course has none of that component
  const hoursFrom = (value) =>
    value === undefined || String(value).trim() === '' ? 0 : Number(value);
  const lectureHours = hoursFrom(row.lectureHours);
  const tutorialHours = hoursFrom(row.tutorialHours);
  const labHours = hoursFrom(row.labHours);

  return {
    code: row.code.trim(),
    name: row.name.trim(),
    creditHours: Number(row.creditHours),
    lectureHours,
    tutorialHours,
    labHours,
    totalHours: lectureHours + tutorialHours + labHours,
    courseType: (row.courseType || 'core').trim().toLowerCase(),
    faculty: 'MET',
    major: majors.size === 2 ? 'both' : [...majors][0],
    recommendedSemester: Math.min(...curriculum.map((entry) => entry.semester)),
    curriculum,
    offeringSeason,
    prerequisites,
    active: true,
  };
}

/**
 * importCourses  (Requirement 128 — CSV import)
 * POST /api/courses/import
 * multipart/form-data, file field name "file" (see courseRoutes.js's
 * multer setup).
 *
 * Expected CSV columns:
 *   required: code, name, creditHours, curriculum, offeringSeason
 *   optional: courseType, prerequisites, lectureHours, tutorialHours, labHours
 *
 * courseType defaults to "core" if left blank. prerequisites is
 * optional. lectureHours/tutorialHours/labHours default to 0. curriculum uses "major:semester" pairs separated by ";",
 * where major is "CS", "DMET", or "both" (same semester for both),
 * e.g. "both:5" or "DMET:5;CS:7" for a course taken in different
 * semesters depending on major.
 *
 * Two-phase, same as before: validate everything first (nothing
 * written to MongoDB), then only write if every row passed.
 */
async function importCourses(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ error:{message: 'No CSV file was uploaded (expected field name "file")'}  });
    }

    let rows;
    try {
      rows = parse(req.file.buffer, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } catch (parseErr) {
      return res.status(400).json({error: {message: `Could not parse CSV: ${parseErr.message}`}  });
    }

    if (rows.length === 0) {
      return res.status(400).json({error: {message: 'The CSV file has no data rows'}  });
    }

   const REQUIRED_COLUMNS = ['code', 'name', 'creditHours', 'curriculum', 'offeringSeason'];
    const actualColumns = Object.keys(rows[0]);
    const missingColumns = REQUIRED_COLUMNS.filter((c) => !actualColumns.includes(c));
    if (missingColumns.length > 0) {
      return res.status(400).json({ error: {message: `CSV is missing required column(s): ${missingColumns.join(', ')}`}
        ,
      });
    }

    // Known codes = every code already in the DB + every code in this CSV,
    // so prerequisites can reference a course imported in the same file.
    const existingCourses = await Course.find().select('code');
    const existingCodes = existingCourses.map((c) => c.code);
    const csvCodes = rows.map((r) => (r.code || '').trim());
    const knownCodes = [...new Set([...existingCodes, ...csvCodes])];

    const rowErrors = [];
    const seenCodesInFile = new Set();

    rows.forEach((row, index) => {
      const rowNumber = index + 2; // +1 for header, +1 for 0-based index
      const errors = validateCourseRow(row, knownCodes);

      const normalizedCode = (row.code || '').trim();
      if (normalizedCode && seenCodesInFile.has(normalizedCode)) {
        errors.push(`Duplicate course code "${normalizedCode}" also appears earlier in this file`);
      }
      seenCodesInFile.add(normalizedCode);

      if (errors.length > 0) {
        rowErrors.push({ row: rowNumber, code: row.code || '(missing)', errors });
      }
    });

    if (rowErrors.length > 0) {
      return res.status(400).json({ error:{message: `Import rejected: ${rowErrors.length} row(s) have errors. No courses were imported.`}
        ,
        rowErrors,
      });
    }

    // Every row is valid — build one bulk upsert.
    const operations = rows.map((row) => ({
      updateOne: {
        filter: { code: row.code.trim() },
        update: { $set: toCourseUpdate(row) },
        upsert: true,
      },
    }));

    const result = await Course.bulkWrite(operations);

    return res.status(200).json({ 
      message: 'Import successful',
      created: result.upsertedCount,
      updated: result.modifiedCount,
      totalRows: rows.length,
    });
  } catch (err) {
    return res.status(500).json({ error: {message: `Import failed: ${err.message}`} });
  }
}

export default importCourses;
