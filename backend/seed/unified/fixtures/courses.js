/*
 * Course catalogue for the unified evaluation database.
 *
 * Workbook rows come from the MET and DMET Curriculum sheet. Credit hours are
 * lecture + tutorial + lab hours. The workbook has no offering-season column;
 * official courses take Winter when every curriculum semester is odd and
 * Spring when every curriculum semester is even, which is the rule the
 * offering controller enforces. Elective names and their Winter+Spring
 * seasons are synthetic evaluation data.
 */

export const WORKBOOK_EXCEPTIONS = Object.freeze([
  {
    code: "AS 102",
    workbook: "The sheet spells the name \"English for Academic Pruposes\".",
    fixture: "The catalogue uses the corrected name \"English for Academic Purposes\".",
  },
  {
    code: "DMET 502",
    workbook: "The sheet lists Computer Graphics twice. The semester-5 row totals 0 hours while its components sum to 6. The semester-7 row totals 6.",
    fixture: "One course. DMET semester 5 and CS semester 7. Components 2/2/2 and 6 credit hours, matching the semester-7 row.",
  },
  {
    code: "DMET 703",
    workbook: "The prerequisite is written \"DMET603\".",
    fixture: "The reference is the existing course code DMET 603.",
  },
  {
    code: "offering season",
    workbook: "The sheet does not assign Winter, Spring, or Summer.",
    fixture: "Official courses use the application's odd-Winter and even-Spring rule. No official course is given a Summer season.",
  },
]);

const WORKBOOK = [
  ["CSEN 102", "Introduction to Computer Science", "both", 1, 2, 2, 2, []],
  ["MATH 103", "Maths", "both", 1, 4, 4, 0, []],
  ["CHEMp 102", "Chemistry", "both", 1, 0, 0, 2, []],
  ["CHEMt 102", "Chemistry", "both", 1, 2, 2, 0, []],
  ["PHYS 101", "Physics", "both", 1, 3, 2, 0, []],
  ["EDPT 201", "Production Technology", "both", 1, 1, 2, 0, []],
  ["AS 102", "English for Academic Purposes", "both", 1, 0, 2, 0, []],
  ["DE 101", "German 1", "both", 1, 0, 4, 0, [], "huma"],
  ["MATH 203", "Mathematics I", "both", 2, 4, 4, 0, ["MATH 103"]],
  ["PHYS 202", "Physics II", "both", 2, 3, 2, 0, ["PHYS 101"]],
  ["CSEN 202", "Introduction to Computer Programming", "both", 2, 2, 2, 2, ["CSEN 102"]],
  ["ENGD 301", "Engineering Drawing & Design", "both", 2, 1, 2, 0, []],
  ["ELCT 201", "Digital Logic Design", "both", 2, 2, 2, 0, []],
  ["SM 101", "Scientific Methods", "both", 2, 0, 2, 0, []],
  ["DE 202", "German 2", "both", 2, 0, 4, 0, [], "huma"],
  ["MATH 301", "Mathematics III", "both", 3, 4, 4, 0, ["MATH 103", "MATH 203"]],
  ["PHYSp 301", "Physics III (p)", "both", 3, 0, 0, 2, []],
  ["PHYSt 301", "Physics III (t)", "both", 3, 3, 2, 0, ["PHYS 101", "PHYS 202"]],
  ["ELCT 301", "Electric Circuits I", "both", 3, 2, 2, 2, []],
  ["CSEN 301", "Data Structures and Algorithms", "both", 3, 2, 2, 2, ["CSEN 102", "CSEN 202"]],
  ["CPS 402", "Communication and Presentation Skills", "both", 3, 0, 2, 0, []],
  ["DE 303", "German 3", "both", 3, 0, 4, 0, [], "huma"],
  ["MATH 401", "Mathematics IV Probability and Statistics", "both", 4, 2, 2, 0, ["MATH 103", "MATH 203", "MATH 301"]],
  ["CSEN 403", "Concepts of Programming Languages", "both", 4, 2, 2, 0, ["CSEN 202"]],
  ["CSIS 402", "Computer Organization and System Programming", "both", 4, 2, 2, 0, ["ELCT 201"]],
  ["CSEN 401", "Computer Programming Lab", "both", 4, 2, 0, 2, ["CSEN 202", "CSEN 301"]],
  ["ELCT 401", "Electric Circuits II", "both", 4, 2, 2, 2, ["ELCT 301"]],
  ["COMM 401", "Signal and System Theory", "both", 4, 2, 2, 2, ["MATH 103"]],
  ["RPW 401", "Research Paper Writing", "both", 4, 0, 2, 0, []],
  ["DE 404", "German 4", "both", 4, 0, 4, 0, [], "huma"],
  ["MATH 501", "Mathematics V (Discrete Math)", "both", 5, 2, 2, 0, []],
  ["DMET 501", "Introduction to Media Engineering", "both", 5, 2, 2, 0, ["CSEN 202"]],
  ["CSEN 501", "Data Base I", "both", 5, 2, 2, 2, []],
  ["CSEN 503", "Introduction to Communication Networks", "both", 5, 2, 2, 0, ["CSEN 301"]],
  ["CSEN 605", "Digital System Design", "both", 5, 2, 2, 0, []],
  ["CSEN 502", "Theory of Computation", "CS", 5, 4, 2, 0, ["CSEN 202"]],
  ["DMET 502", "Computer Graphics", [["DMET", 5], ["CS", 7]], null, 2, 2, 2, ["CSEN 202", "CSEN 301"]],
  ["CSEN 601", "Computer System Architecture", "both", 6, 2, 2, 2, ["ELCT 201", "CSIS 402"]],
  ["CSEN 602", "Operating Systems", "both", 6, 2, 2, 0, ["CSEN 301"]],
  ["MNGT 601", "Introduction to Management", "both", 6, 2, 0, 0, [], "huma"],
  ["DMET 602", "Network and Media lab", "both", 6, 2, 0, 2, ["CSEN 503"]],
  ["CSEN 603", "Software Engineering", "CS", 6, 2, 0, 2, []],
  ["CSEN 604", "Data Bases II", "CS", 6, 2, 0, 2, ["CSEN 501"]],
  ["DMET 601", "Web Technologies and Usability", "DMET", 6, 2, 0, 2, ["CSEN 202"]],
  ["DMET 603", "Digital Signal Processing", "DMET", 6, 2, 2, 0, ["COMM 401"]],
  ["CSEN 701", "Embedded System Architecture", "both", 7, 3, 2, 0, []],
  ["CSEN 703", "Analysis and Design of Algorithms", "CS", 7, 2, 2, 0, []],
  ["CSEN 702", "Microprocessors", "CS", 7, 3, 2, 0, ["CSEN 601"]],
  ["CSEN 704", "Advanced Computer Lab", "CS", 7, 0, 0, 4, []],
  ["DMET 702", "Visualization and Animation", "DMET", 7, 3, 2, 2, ["CSEN 202", "CSEN 301", "DMET 502"]],
  ["DMET 703", "Video and Audio Technology", "DMET", 7, 2, 2, 0, ["DMET 603"]],
  ["DMET 704", "Multimedia & Networking", "DMET", 7, 2, 2, 0, ["CSEN 503"]],
  ["DMET 706", "Advanced Media Lab", "DMET", 7, 0, 0, 4, []],
  ["DMET 901", "Computer Vision", "both", 9, 2, 2, 0, ["DMET 502"]],
  ["CSEN 901", "Artificial Intelligence", "CS", 9, 2, 2, 0, ["CSEN 301"]],
  ["CSEN 903", "Advanced Computer Lab", "CS", 9, 0, 0, 4, []],
  ["DMET 902", "Advanced Video Processing", "DMET", 9, 2, 2, 0, ["DMET 603", "DMET 703"]],
  ["DMET 904", "Advanced Media Lab", "DMET", 9, 0, 0, 4, []],
  ["HUMA 1001", "Project Management", "both", 10, 2, 2, 0, [], "huma"],
  ["CSEN 1001", "Computer and Network Security", "CS", 10, 2, 2, 0, []],
  ["CSEN 1002", "Advanced Computer Lab", "CS", 10, 0, 0, 4, []],
  ["CSEN 1003", "Compiler", "CS", 10, 2, 2, 0, ["CSEN 502"]],
  ["DMET 1001", "Image Processing", "DMET", 10, 2, 2, 0, ["DMET 603"]],
  ["DMET 1002", "Advanced Media Lab", "DMET", 10, 0, 0, 4, []],
  ["DMET 1003", "Audio and Acoustics", "DMET", 10, 2, 2, 0, ["DMET 603", "COMM 401"]],
];

const ELECTIVES = [
  ["ELEC 001", "Web Application Development"],
  ["ELEC 002", "Mobile Application Development"],
  ["ELEC 003", "Machine Learning"],
  ["ELEC 004", "Cloud Computing"],
  ["ELEC 005", "Game Development"],
  ["ELEC 006", "Computer Graphics Applications"],
  ["ELEC 007", "Digital Media Production"],
  ["ELEC 008", "Network Security"],
  ["ELEC 009", "Data Mining"],
  ["ELEC 010", "Human Computer Interaction"],
];

function curriculumFrom(placement, semester) {
  if (Array.isArray(placement)) {
    return placement.map(([major, value]) => ({ major, semester: value }));
  }

  if (placement === "both") {
    return [
      { major: "CS", semester },
      { major: "DMET", semester },
    ];
  }

  return [{ major: placement, semester }];
}

function paritySeasons(curriculum) {
  const seasons = new Set(
    curriculum.map((entry) => (entry.semester % 2 === 1 ? "Winter" : "Spring"))
  );

  return ["Winter", "Spring", "Summer"].filter((season) => seasons.has(season));
}

function toCourse(row, origin) {
  const [code, name, placement, semester, lectureHours, tutorialHours, labHours, prerequisites, courseType = "core"] = row;
  const curriculum = curriculumFrom(placement, semester);
  const majors = [...new Set(curriculum.map((entry) => entry.major))];
  const creditHours = lectureHours + tutorialHours + labHours;

  return {
    code,
    name,
    creditHours,
    totalHours: creditHours,
    lectureHours,
    tutorialHours,
    labHours,
    courseType,
    faculty: "MET",
    major: majors.length === 2 ? "both" : majors[0],
    recommendedSemester: Math.min(...curriculum.map((entry) => entry.semester)),
    curriculum,
    offeringSeason: origin === "synthetic" ? ["Winter", "Spring"] : paritySeasons(curriculum),
    prerequisites: [...prerequisites],
    active: true,
    origin,
    seasonBasis: origin === "synthetic" ? "synthetic-both-seasons" : "application-parity",
  };
}

export function buildCatalogue() {
  const workbook = WORKBOOK.map((row) => toCourse(row, "workbook"));
  const electives = ELECTIVES.map(([code, name]) =>
    toCourse([code, name, "both", 9, 2, 2, 0, [], "elective"], "synthetic")
  );

  return [...workbook, ...electives];
}

export function coursesFor(catalogue, major, semester) {
  return catalogue.filter((course) =>
    course.curriculum.some((entry) => entry.major === major && entry.semester === semester)
  );
}
