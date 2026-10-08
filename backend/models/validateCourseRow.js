/**
 * validateCourseRow
 * Checks ONE CSV row against the shape your real Course model uses
 * (inferred from seed.js's toCourseDocument()): lecture/tutorial/lab
 * hours instead of one flat "creditHours" number, and a `curriculum`
 * array of {major, semester} pairs instead of one flat major+semester
 * (because a course can sit in a different semester per major — e.g.
 * DMET 502 is semester 5 for DMET but semester 7 for CS).
 *
 * IMPORTANT: this assumes your actual models/Course.js schema matches
 * what seed.js writes. If your Course.js uses different field names,
 * tell me and I'll line this up exactly.
 *
 * @param {object} row - one parsed CSV row, e.g.
 *   { code: 'DMET 502', name: 'Computer Graphics', lectureHours: '2',
 *     tutorialHours: '2', labHours: '2', courseType: 'core',
 *     curriculum: 'DMET:5;CS:7', offeringSeason: 'Winter;Spring',
 *     prerequisites: 'CSEN 202;CSEN 301' }
 * @param {string[]} knownCodes - every course code that will exist
 *   after this import (existing DB codes + every code in this CSV).
 * @returns {string[]} list of error messages; empty = row is valid
 */
export default function validateCourseRow(row, knownCodes = []) {
  const errors = [];

  const REQUIRED_COLUMNS = ['code', 'name', 'creditHours', 'curriculum', 'offeringSeason'];

  // 1. Every required column must be present and non-empty.
  // (courseType and prerequisites are optional — courseType defaults
  // to "core", prerequisites defaults to none.)
  REQUIRED_COLUMNS.forEach((col) => {
    if (!row[col] || String(row[col]).trim() === '') {
      errors.push(`Missing value for "${col}"`);
    }
  });

  if (errors.length > 0) return errors;

  // 2. Code format: non-empty after trimming. Your real codes contain
  // spaces on purpose ("CSEN 102"), so — unlike an earlier draft of
  // this validator — spaces are allowed here.
  if (row.code.trim().length === 0) {
    errors.push('Course code cannot be empty');
  }

  // 3. Credit hours must be a non-negative number.
  const creditHours = Number(row.creditHours);
  if (Number.isNaN(creditHours) || creditHours < 0) {
    errors.push(`"creditHours" must be a non-negative number, got "${row.creditHours}"`);
  }

  // Optional lecture/tutorial/lab hours: when filled in, each must be a
  // non-negative whole number. Empty or missing means 0.
  ['lectureHours', 'tutorialHours', 'labHours'].forEach((field) => {
    const raw = row[field];
    if (raw === undefined || String(raw).trim() === '') return;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0) {
      errors.push(`"${field}" must be a non-negative whole number, got "${raw}"`);
    }
  });

  // 4. Course type, if given, must be one of the three allowed values.
  const validTypes = ['core', 'elective', 'huma'];
  const courseType = (row.courseType || 'core').trim().toLowerCase();
  if (!validTypes.includes(courseType)) {
    errors.push(`"courseType" must be one of ${validTypes.join(', ')}, got "${row.courseType}"`);
  }

  // 5. Curriculum: semicolon-separated "major:semester" pairs, e.g.
  //    "both:5" or "DMET:5;CS:7". "both" means the same semester
  //    applies to both CS and DMET (expanded later, same as seed.js).
  const validMajors = ['CS', 'DMET', 'both'];
  const entries = row.curriculum.split(';').map((e) => e.trim()).filter(Boolean);

  if (entries.length === 0) {
    errors.push('"curriculum" must list at least one major:semester pair');
  }

  entries.forEach((entry) => {
    const parts = entry.split(':');
    if (parts.length !== 2) {
      errors.push(`"curriculum" entry "${entry}" must be in the form major:semester (e.g. "both:5")`);
      return;
    }
    const [major, semesterStr] = parts.map((p) => p.trim());
    if (!validMajors.includes(major)) {
      errors.push(`"curriculum" entry "${entry}" has invalid major "${major}" (allowed: ${validMajors.join(', ')})`);
    }
    const semester = Number(semesterStr);
    if (!Number.isInteger(semester) || semester < 1 || semester > 10) {
      errors.push(`"curriculum" entry "${entry}" must have a semester 1-10, got "${semesterStr}"`);
    }
  });

  // 6. Offering season: semicolon-separated list, each must be valid.
  const validSeasons = ['Winter', 'Spring', 'Summer'];
  const seasons = row.offeringSeason.split(';').map((s) => s.trim()).filter(Boolean);
  if (seasons.length === 0) {
    errors.push('"offeringSeason" must list at least one season');
  }
  seasons.forEach((s) => {
    if (!validSeasons.includes(s)) {
      errors.push(`"offeringSeason" contains invalid value "${s}" (allowed: ${validSeasons.join(', ')})`);
    }
  });

  // 7. Prerequisites (optional): if present, every code listed must
  // resolve to a real course — either already in the DB, or another
  // row inside this same CSV file.
  if (row.prerequisites && row.prerequisites.trim() !== '') {
    const prereqs = row.prerequisites.split(';').map((p) => p.trim()).filter(Boolean);
    prereqs.forEach((p) => {
      if (!knownCodes.includes(p)) {
        errors.push(`Prerequisite "${p}" does not match any existing or imported course code`);
      }
    });
  }

  return errors;
}
