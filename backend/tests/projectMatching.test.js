import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { allocate, gpa4, scoreTopic } from "../services/projectMatchingService.js";

const grades = (pairs) => new Map(Object.entries(pairs));
const topic = (extra = {}) => ({ programs: ["CS"], minGpa: 2, requiredCourses: [["CSEN 901", "B"]].map(([courseCode, minGrade]) => ({ courseCode, minGrade })), ...extra });
const student = (extra = {}) => ({ major: "CS", gpa: 1.5, ...extra });

describe("recommendations from grades", () => {
  test("the GUC GPA is turned into the 4.0 scale", () => {
    assert.equal(Math.round(gpa4(0.7) * 10) / 10, 4);
    assert.equal(gpa4(5), 0);
  });

  test("a strong grade in the related course scores higher than a weak one", () => {
    const strong = scoreTopic(student(), topic(), grades({ "CSEN 901": "A" }));
    const weak = scoreTopic(student(), topic(), grades({ "CSEN 901": "B" }));
    assert.ok(strong.fit > weak.fit);
    assert.equal(strong.eligible, true);
    assert.deepEqual(strong.reasons, ["A in CSEN 901"]);
  });

  test("a course that is not passed, or passed below the needed grade, blocks the topic and says why", () => {
    assert.match(scoreTopic(student(), topic(), grades({})).blockers[0], /not been passed/);
    const low = scoreTopic(student(), topic(), grades({ "CSEN 901": "C" }));
    assert.equal(low.eligible, false);
    assert.match(low.blockers[0], /needs at least B, you have C/);
  });

  test("the programme and the minimum GPA are checked", () => {
    assert.equal(scoreTopic(student({ major: "DMET" }), topic(), grades({ "CSEN 901": "A" })).eligible, false);
    assert.equal(scoreTopic(student({ gpa: 4 }), topic(), grades({ "CSEN 901": "A" })).eligible, false);
  });
});

describe("allocation: preferences first, then GPA", () => {
  const topics = [{ id: "ai", capacity: 1 }, { id: "iot", capacity: 1 }];
  const when = "2026-01-01";

  test("when two students want the same single seat, the higher GPA gets it", () => {
    const result = allocate({
      maxChoices: 2,
      topics,
      students: [
        { id: "low", gpa: 2.5, submittedAt: when, choices: ["ai", "iot"] },
        { id: "high", gpa: 1.0, submittedAt: when, choices: ["ai", "iot"] },
      ],
    });
    assert.equal(result.find((r) => r.studentId === "high").topicId, "ai");
    assert.equal(result.find((r) => r.studentId === "low").topicId, "iot");
  });

  test("a student is not pushed to a worse choice when everyone can get what they asked for", () => {
    const result = allocate({
      maxChoices: 2,
      topics,
      students: [
        { id: "a", gpa: 1.0, submittedAt: when, choices: ["ai", "iot"] },
        { id: "b", gpa: 2.5, submittedAt: when, choices: ["iot", "ai"] },
      ],
    });
    assert.equal(result.find((r) => r.studentId === "a").topicId, "ai");
    assert.equal(result.find((r) => r.studentId === "b").topicId, "iot");
  });

  test("capacity is never exceeded and a student with no free choice stays unassigned", () => {
    const result = allocate({
      maxChoices: 1,
      topics: [{ id: "ai", capacity: 1 }],
      students: [
        { id: "a", gpa: 1.0, submittedAt: when, choices: ["ai"] },
        { id: "b", gpa: 2.0, submittedAt: when, choices: ["ai"] },
      ],
    });
    assert.equal(result.filter((r) => r.topicId === "ai").length, 1);
    assert.equal(result.find((r) => r.studentId === "b").topicId, null);
  });

  test("the same input always gives the same answer, ties go to the earlier submission", () => {
    const input = {
      maxChoices: 1,
      topics: [{ id: "ai", capacity: 1 }],
      students: [
        { id: "late", gpa: 1.5, submittedAt: "2026-01-02", choices: ["ai"] },
        { id: "early", gpa: 1.5, submittedAt: "2026-01-01", choices: ["ai"] },
      ],
    };
    assert.equal(allocate(input).find((r) => r.topicId === "ai").studentId, "early");
    assert.deepEqual(allocate(input), allocate(input));
  });
});
