import ScheduleTemplate from "../models/ScheduleTemplate.js";
import Course from "../models/Course.js";
import Slot from "../models/Slot.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import mongoose from "mongoose";
import StudentSchedule from "../models/StudentSchedule.js";
import { courseLabel } from "./courseOfferingController.js";

function isSpecialCourse(course) {
  const code = courseLabel(course);
  const specialPrefixes = ["DE", "AS", "SM", "CPS", "RPW"];
  return specialPrefixes.some((prefix) => code.startsWith(prefix));
}

// =====================================================
// Shared slot checks for create and update
// =====================================================

// =====================================================
// Readiness: is every course of this major and semester covered?
// =====================================================

// 2 hours = 1 lecture, tutorial or lab per week
const meetingsFor = (hours) => Math.ceil(Number(hours || 0) / 2);

/*
 * For a term, major and semester: every catalogue course taught in that
 * semester, whether it has a published offering for it, and how many of the
 * lecture / tutorial / lab slots it needs the given slots cover.
 */
export async function computeReadiness({ term, major, semester, slotIds = [] }) {
  const courses = await Course.find({
    active: { $ne: false },
    curriculum: { $elemMatch: { major, semester: Number(semester) } },
  })
    .select("code name lectureHours tutorialHours labHours")
    .sort({ code: 1 })
    .lean();

  const everyOffering = await CourseOffering.find({
    term,
    course: { $in: courses.map((c) => c._id) },
  })
    .select("course published eligibleGroups")
    .lean();

  const eligible = (o) =>
    (o.eligibleGroups || []).some((g) => g.major === major && Number(g.semester) === Number(semester));

  // Usable = published AND eligible for this major and semester
  const offered = new Set(
    everyOffering.filter((o) => o.published && eligible(o)).map((o) => String(o.course))
  );

  // Why a course has no usable offering, so the message says what to fix
  const offeringProblem = (courseId) => {
    const own = everyOffering.filter((o) => String(o.course) === String(courseId));

    if (own.some((o) => o.published && !eligible(o))) {
      return `its published offering is not eligible for ${major} semester ${semester} (add that group to its eligible groups)`;
    }

    if (own.length > 0) return "its offering for this term is not published yet";

    return "no published offering for this term";
  };

  const slots = slotIds.length
    ? await Slot.find({ _id: { $in: slotIds } }).select("course type").lean()
    : [];

  const rows = courses.map((course) => {
    const required = {
      Lecture: meetingsFor(course.lectureHours),
      Tutorial: meetingsFor(course.tutorialHours),
      Lab: meetingsFor(course.labHours),
    };
    const have = { Lecture: 0, Tutorial: 0, Lab: 0 };

    for (const slot of slots) {
      if (String(slot.course) === String(course._id)) have[slot.type] += 1;
    }

    const hasOffering = offered.has(String(course._id));
    const missing = [];

    if (!hasOffering) {
      missing.push(offeringProblem(course._id));
    } else {
      for (const type of ["Lecture", "Tutorial", "Lab"]) {
        if (have[type] < required[type]) {
          missing.push(`${type.toLowerCase()} ${have[type]}/${required[type]}`);
        }
      }
    }

    return {
      courseId: String(course._id),
      code: course.code,
      name: course.name,
      hasOffering,
      required,
      have,
      complete: missing.length === 0,
      missing,
    };
  });

  return { courses: rows, complete: rows.every((row) => row.complete) };
}

// A message listing what is missing, or null when the template is complete
async function incompleteMessage({ term, major, semester, slotIds }) {
  const readiness = await computeReadiness({ term, major, semester, slotIds });
  const gaps = readiness.courses.filter((row) => !row.complete);

  if (gaps.length === 0) return null;

  const list = gaps
    .slice(0, 6)
    .map((row) => `${row.code} (${row.missing.join(", ")})`)
    .join("; ");

  return `This template is not complete, so it cannot be published yet. Missing: ${list}${
    gaps.length > 6 ? ` and ${gaps.length - 6} more course(s)` : ""
  }. Save it as a draft and ask the administrator for any missing offering.`;
}

// GET /api/schedule-templates/readiness?term=&major=&semester=&slots=id,id
export const getTemplateReadiness = async (req, res) => {
  try {
    const { term, major, semester, slots } = req.query;

    if (!term || !["CS", "DMET"].includes(major) || !Number.isInteger(Number(semester))) {
      return res.status(400).json({ message: "term, major and semester are required" });
    }

    const slotIds = String(slots || "")
      .split(",")
      .filter((id) => mongoose.isValidObjectId(id));

    return res.status(200).json(await computeReadiness({ term, major, semester, slotIds }));
  } catch (error) {
    console.error("Template readiness error:", error);

    return res.status(500).json({ message: "Failed to check the template", error: error.message });
  }
};

// =====================================================
// Shared slot checks for create and update
// =====================================================

// Full slots cannot be newly added, and one course component (lecture,
// tutorial or lab) must come from a single group number.
function checkTemplateSlots(foundSlots, alreadyInTemplate = [], groupNumber) {
  const existing = new Set(alreadyInTemplate.map(String));

  // A tutorial or lab belongs to a lecture group. Within one course the
  // lecture, tutorial and lab of a template must all come from the same
  // lecture group (older slots with no lecture group are allowed).
  // EXCEPTION: Special courses do not require a lecture group for tutorials/labs.
  const lectureGroupByCourse = new Map();

  for (const slot of foundSlots) {
    const course = String(slot.course);
    const isSpecial = isSpecialCourse(slot.course);

    const group =
      slot.type === "Lecture"
        ? Number(slot.groupNumber)
        : slot.lectureGroup == null
        ? null
        : Number(slot.lectureGroup);

    if (group == null || isSpecial) continue;

    if (lectureGroupByCourse.has(course) && lectureGroupByCourse.get(course) !== group) {
      return `A template cannot mix lecture groups of the same course (found lecture groups ${lectureGroupByCourse.get(course)} and ${group}).`;
    }

    lectureGroupByCourse.set(course, group);
  }

  const full = foundSlots.find(
    (slot) =>
      !existing.has(String(slot._id)) &&
      Number(slot.assignedCount || 0) >= Number(slot.maxCapacity)
  );

  if (full) {
    return `${full.type} group ${full.groupNumber} has reached its maximum capacity. Choose another group.`;
  }

  const groupByComponent = new Map();

  for (const slot of foundSlots) {
    // Tutorials and labs share ONE number across every course of the
    // template (tutorial 2 goes with lab 2); a course's lectures only have to
    // agree with each other.
    const key = slot.type === "Lecture" ? `${slot.course}|Lecture` : "section";
    const seen = groupByComponent.get(key);

    if (seen && seen.number !== Number(slot.groupNumber)) {
      if (slot.type === "Lecture") {
        return `Only one lecture group per course can be in a template (found groups ${seen.number} and ${slot.groupNumber}).`;
      }

      return seen.type === slot.type
        ? `Only one ${slot.type.toLowerCase()} number can be in a template (found ${slot.type.toLowerCase()} ${seen.number} and ${slot.groupNumber}).`
        : `${seen.type} ${seen.number} and ${slot.type} ${slot.groupNumber} do not match. A template uses the same number for its tutorials and labs (tutorial 2 goes with lab 2).`;
    }

    if (!seen) groupByComponent.set(key, { number: Number(slot.groupNumber), type: slot.type });
  }

  return null;
}

// The one number all tutorials and labs of a template share (undefined when it has none)
function tutorialNumberOf(foundSlots) {
  const numbers = [
    ...new Set(foundSlots.filter((slot) => slot.type !== "Lecture").map((slot) => Number(slot.groupNumber))),
  ];

  return numbers.length === 1 ? numbers[0] : undefined;
}

// =====================================================
// Req 28: Create standard schedule template
// =====================================================

export const createScheduleTemplate = async (req, res) => {
  try {
    const {
      term,
      major,
      semester,
      groupNumber,
      slots,
      published = false,
    } = req.body;

    // -------------------------------------------------
    // 1. Required fields
    // -------------------------------------------------

    if (
      !term ||
      !major ||
      semester === undefined ||
      groupNumber === undefined
    ) {
      return res.status(400).json({
        message:
          "term, major, semester and groupNumber are required",
      });
    }

    // -------------------------------------------------
    // 2. Validate major
    // -------------------------------------------------

    if (!["CS", "DMET", "Both"].includes(major)) {
      return res.status(400).json({
        message: "major must be CS, DMET or Both",
      });
    }

    // -------------------------------------------------
    // 3. Validate semester
    // -------------------------------------------------

    if (
      !Number.isInteger(Number(semester)) ||
      Number(semester) < 1 ||
      Number(semester) > 10
    ) {
      return res.status(400).json({
        message: "semester must be an integer between 1 and 10",
      });
    }

    // -------------------------------------------------
    // 4. Validate group number
    // -------------------------------------------------

    if (
      !Number.isInteger(Number(groupNumber)) ||
      Number(groupNumber) < 1
    ) {
      return res.status(400).json({
        message: "groupNumber must be an integer greater than 0",
      });
    }

    // -------------------------------------------------
    // 5. Check academic term
    // -------------------------------------------------

    const academicTerm = await AcademicTerm.findById(term);

    if (!academicTerm) {
      return res.status(404).json({
        message: "Academic term not found",
      });
    }

    // -------------------------------------------------
    // 6. Check for duplicate template
    // -------------------------------------------------

    // A lecture group can have several templates, one per tutorial number, so the
    // duplicate check happens once the chosen slots (and their tutorial number)
    // are known, further down.

    // -------------------------------------------------
    // 7. Validate slots
    // -------------------------------------------------

    if (!Array.isArray(slots) || slots.length === 0) {
      return res.status(400).json({
        message: "slots must be a non-empty array",
      });
    }

    // -------------------------------------------------
    // 8. Prevent duplicate slot IDs
    // -------------------------------------------------

    const uniqueSlotIds = [...new Set(slots.map(String))];

    if (uniqueSlotIds.length !== slots.length) {
      return res.status(400).json({
        message: "Duplicate slot IDs are not allowed",
      });
    }

    // -------------------------------------------------
    // 9. Find selected slots
    // -------------------------------------------------

    const foundSlots = await Slot.find({
      _id: { $in: uniqueSlotIds },
    });

    if (foundSlots.length !== uniqueSlotIds.length) {
      return res.status(400).json({
        message: "One or more slot IDs are invalid",
      });
    }

    // -------------------------------------------------
    // 10. Check all slots belong to selected term
    // -------------------------------------------------

    const invalidTermSlot = foundSlots.some(
      (slot) => slot.term.toString() !== term.toString()
    );

    if (invalidTermSlot) {
      return res.status(400).json({
        message:
          "All selected slots must belong to the selected academic term",
      });
    }

    // -------------------------------------------------
    // 11. Get course offerings behind the slots
    // -------------------------------------------------

    const offeringIds = [
      ...new Set(
        foundSlots.map((slot) => slot.offering.toString())
      ),
    ];

    // -------------------------------------------------
    // 12. All offerings must be published
    // -------------------------------------------------

    const publishedOfferings = await CourseOffering.find({
      _id: { $in: offeringIds },
      published: true,
    }).select("_id");

    if (publishedOfferings.length !== offeringIds.length) {
      return res.status(400).json({
        message:
          "All selected slots must belong to published course offerings",
      });
    }

    // -------------------------------------------------
    // 13. Check major + semester eligibility
    // -------------------------------------------------

    const eligibleOfferings = await CourseOffering.find({
      _id: { $in: offeringIds },
      $or: [
        {
          eligibleGroups: {
            $elemMatch: {
              major,
              semester: Number(semester),
            },
          },
        },
        {
          $and: [
            {
              eligibleGroups: {
                $elemMatch: {
                  major: "CS",
                  semester: Number(semester),
                },
              },
            },
            {
              eligibleGroups: {
                $elemMatch: {
                  major: "DMET",
                  semester: Number(semester),
                },
              },
            },
          ],
        },
      ],
    }).select("_id");

    if (eligibleOfferings.length !== offeringIds.length) {
      return res.status(400).json({
        message:
          "One or more selected offerings are not eligible for this major and semester",
      });
    }

    // -------------------------------------------------
    // 14. Check timetable conflicts
    // -------------------------------------------------

    for (let i = 0; i < foundSlots.length; i++) {
      for (let j = i + 1; j < foundSlots.length; j++) {
        const slotA = foundSlots[i];
        const slotB = foundSlots[j];

        if (slotA.day !== slotB.day) {
          continue;
        }

        const overlaps =
          slotA.startTime < slotB.endTime &&
          slotB.startTime < slotA.endTime;

        if (overlaps) {
          return res.status(400).json({
            message:
              `Schedule conflict between ${slotA.type} group ${slotA.groupNumber} ` +
              `and ${slotB.type} group ${slotB.groupNumber} on ${slotA.day}`,
          });
        }
      }
    }

    const slotProblem = checkTemplateSlots(foundSlots, [], groupNumber);

    if (slotProblem) {
      return res.status(400).json({ message: slotProblem });
    }

    // One template per lecture group and tutorial number
    const tutorialNumber = tutorialNumberOf(foundSlots);

    const existingTemplate = await ScheduleTemplate.findOne({
      term,
      major,
      semester: Number(semester),
      groupNumber: Number(groupNumber),
      tutorialNumber: tutorialNumber ?? null,
    });

    if (existingTemplate) {
      return res.status(409).json({
        message:
          tutorialNumber === undefined
            ? "A schedule template already exists for this term, major, semester and lecture group"
            : `A schedule template for tutorial ${tutorialNumber} already exists for this term, major, semester and lecture group`,
      });
    }

    // -------------------------------------------------
    // 15. Validate published
    // -------------------------------------------------

    if (typeof published !== "boolean") {
      return res.status(400).json({
        message: "published must be a boolean",
      });
    }

    // A draft may be incomplete; publishing needs every course covered
    if (published) {
      const incomplete = await incompleteMessage({
        term,
        major,
        semester: Number(semester),
        slotIds: uniqueSlotIds,
      });

      if (incomplete) {
        return res.status(400).json({ message: incomplete });
      }
    }

    // -------------------------------------------------
    // 16. Create template
    // -------------------------------------------------

    const template = await ScheduleTemplate.create({
      term,
      major,
      semester: Number(semester),
      groupNumber: Number(groupNumber),
      tutorialNumber,
      slots: uniqueSlotIds,
      published,
    });

    // -------------------------------------------------
    // 17. Return created template
    // -------------------------------------------------

    const createdTemplate = await ScheduleTemplate.findById(
      template._id
    )
      .populate("term")
      .populate({
        path: "slots",
        populate: [
          {
            path: "course",
          },
          {
            path: "offering",
          },
        ],
      });

    return res.status(201).json({
      message: "Standard schedule template created successfully",
      template: createdTemplate,
    });
  } catch (error) {
    console.error("Create schedule template error:", error);

    return res.status(500).json({
      message: "Failed to create schedule template",
      error: error.message,
    });
  }
};


// =====================================================
// Req 29: Update standard schedule template
// =====================================================

export const updateScheduleTemplate = async (req, res) => {
  try {
    const {
      term,
      major,
      semester,
      groupNumber,
      slots,
      published,
    } = req.body;

    // -------------------------------------------------
    // 1. Required fields used to identify template
    // -------------------------------------------------

    if (
      !term ||
      !major ||
      semester === undefined ||
      groupNumber === undefined
    ) {
      return res.status(400).json({
        message:
          "term, major, semester and groupNumber are required",
      });
    }

    // -------------------------------------------------
    // 2. Validate major
    // -------------------------------------------------

    if (!["CS", "DMET", "Both"].includes(major)) {
      return res.status(400).json({
        message: "major must be CS, DMET or Both",
      });
    }

    // -------------------------------------------------
    // 3. Validate semester
    // -------------------------------------------------

    if (
      !Number.isInteger(Number(semester)) ||
      Number(semester) < 1 ||
      Number(semester) > 10
    ) {
      return res.status(400).json({
        message: "semester must be an integer between 1 and 10",
      });
    }

    // -------------------------------------------------
    // 4. Validate group number
    // -------------------------------------------------

    if (
      !Number.isInteger(Number(groupNumber)) ||
      Number(groupNumber) < 1
    ) {
      return res.status(400).json({
        message: "groupNumber must be an integer greater than 0",
      });
    }

    // -------------------------------------------------
    // 5. Find template
    // -------------------------------------------------

    // A lecture group can have several templates (one per tutorial number)
    const candidates = await ScheduleTemplate.find({
      term,
      major,
      semester: Number(semester),
      groupNumber: Number(groupNumber),
    });

    let template;

    if ("tutorialNumber" in req.body) {
      const wanted = req.body.tutorialNumber ?? null;
      template = candidates.find((t) => (t.tutorialNumber ?? null) === wanted);
    } else if (candidates.length === 1) {
      template = candidates[0];
    } else if (candidates.length > 1) {
      return res.status(400).json({
        message: "This lecture group has more than one template. Send tutorialNumber to say which one.",
      });
    }

    if (!template) {
      return res.status(404).json({
        message: "Standard schedule template not found",
      });
    }

    // -------------------------------------------------
    // 6. Update slots if provided
    // -------------------------------------------------

    if (slots !== undefined) {
      if (!Array.isArray(slots) || slots.length === 0) {
        return res.status(400).json({
          message: "slots must be a non-empty array",
        });
      }

      // Prevent duplicate slots
      const uniqueSlotIds = [...new Set(slots.map(String))];

      if (uniqueSlotIds.length !== slots.length) {
        return res.status(400).json({
          message: "Duplicate slot IDs are not allowed",
        });
      }

      // Find slots
      const foundSlots = await Slot.find({
        _id: { $in: uniqueSlotIds },
      });

      if (foundSlots.length !== uniqueSlotIds.length) {
        return res.status(400).json({
          message: "One or more slot IDs are invalid",
        });
      }

      // All slots must belong to same term
      const invalidTermSlot = foundSlots.some(
        (slot) => slot.term.toString() !== term.toString()
      );

      if (invalidTermSlot) {
        return res.status(400).json({
          message:
            "All selected slots must belong to the selected academic term",
        });
      }

      // Get offerings behind slots
      const offeringIds = [
        ...new Set(
          foundSlots.map((slot) => slot.offering.toString())
        ),
      ];

      // All offerings must be published
      const publishedOfferings = await CourseOffering.find({
        _id: { $in: offeringIds },
        published: true,
      }).select("_id");

      if (publishedOfferings.length !== offeringIds.length) {
        return res.status(400).json({
          message:
            "All selected slots must belong to published course offerings",
        });
      }

      // Check eligibility
      const eligibleOfferings = await CourseOffering.find({
        _id: { $in: offeringIds },
        $or: [
          {
            eligibleGroups: {
              $elemMatch: {
                major,
                semester: Number(semester),
              },
            },
          },
          {
            $and: [
              {
                eligibleGroups: {
                  $elemMatch: {
                    major: "CS",
                    semester: Number(semester),
                  },
                },
              },
              {
                eligibleGroups: {
                  $elemMatch: {
                    major: "DMET",
                    semester: Number(semester),
                  },
                },
              },
            ],
          },
        ],
      }).select("_id");

      if (eligibleOfferings.length !== offeringIds.length) {
        return res.status(400).json({
          message:
            "One or more selected offerings are not eligible for this major and semester",
        });
      }

      // Check timetable conflicts
      for (let i = 0; i < foundSlots.length; i++) {
        for (let j = i + 1; j < foundSlots.length; j++) {
          const slotA = foundSlots[i];
          const slotB = foundSlots[j];

          if (slotA.day !== slotB.day) {
            continue;
          }

          const overlaps =
            slotA.startTime < slotB.endTime &&
            slotB.startTime < slotA.endTime;

          if (overlaps) {
            return res.status(400).json({
              message:
                `Schedule conflict between ${slotA.type} group ${slotA.groupNumber} ` +
                `and ${slotB.type} group ${slotB.groupNumber} on ${slotA.day}`,
            });
          }
        }
      }

      // Save new slots
      const slotProblem = checkTemplateSlots(foundSlots, template.slots, groupNumber);

      if (slotProblem) {
        return res.status(400).json({ message: slotProblem });
      }

      // Changed slots can change the tutorial number: it must stay unique within the lecture group
      const newTutorialNumber = tutorialNumberOf(foundSlots);

      if ((newTutorialNumber ?? null) !== (template.tutorialNumber ?? null)) {
        const taken = await ScheduleTemplate.findOne({
          _id: { $ne: template._id },
          term,
          major,
          semester: Number(semester),
          groupNumber: Number(groupNumber),
          tutorialNumber: newTutorialNumber ?? null,
        });

        if (taken) {
          return res.status(409).json({
            message: `A schedule template for tutorial ${newTutorialNumber} already exists for this lecture group`,
          });
        }

        template.tutorialNumber = newTutorialNumber;
      }

      template.slots = uniqueSlotIds;
    }

    // -------------------------------------------------
    // 7. Update published status if provided
    // -------------------------------------------------

    if (published !== undefined) {
      if (typeof published !== "boolean") {
        return res.status(400).json({
          message: "published must be a boolean",
        });
      }

      // Only the step from draft to published needs a complete template, so
      // already published templates can still be edited
      if (published && !template.published) {
        const incomplete = await incompleteMessage({
          term,
          major,
          semester: Number(semester),
          slotIds: template.slots.map(String),
        });

        if (incomplete) {
          return res.status(400).json({ message: incomplete });
        }
      }

      template.published = published;
    }

    // -------------------------------------------------
    // 8. Save
    // -------------------------------------------------

    await template.save();

    // -------------------------------------------------
    // 9. Return updated template
    // -------------------------------------------------

    const updatedTemplate = await ScheduleTemplate.findById(
      template._id
    )
      .populate("term")
      .populate({
        path: "slots",
        populate: [
          {
            path: "course",
          },
          {
            path: "offering",
          },
        ],
      });

    return res.status(200).json({
      message: "Standard schedule template updated successfully",
      template: updatedTemplate,
    });
  } catch (error) {
    console.error("Update schedule template error:", error);

    return res.status(500).json({
      message: "Failed to update schedule template",
      error: error.message,
    });
  }
};


// =====================================================
// Get schedule templates
// Used by frontend to display existing templates
// =====================================================

export const getScheduleTemplates = async (req, res) => {
  try {
    const {
      term,
      major,
      semester,
      groupNumber,
    } = req.query;

    const filter = {};

    if (term) {
      filter.term = term;
    }

    if (major) {
      if (!["CS", "DMET"].includes(major)) {
        return res.status(400).json({
          message: "major must be CS or DMET",
        });
      }

      filter.major = major;
    }

    if (semester !== undefined) {
      if (
        !Number.isInteger(Number(semester)) ||
        Number(semester) < 1 ||
        Number(semester) > 10
      ) {
        return res.status(400).json({
          message:
            "semester must be an integer between 1 and 10",
        });
      }

      filter.semester = Number(semester);
    }

    if (groupNumber !== undefined) {
      if (
        !Number.isInteger(Number(groupNumber)) ||
        Number(groupNumber) < 1
      ) {
        return res.status(400).json({
          message:
            "groupNumber must be an integer greater than 0",
        });
      }

      filter.groupNumber = Number(groupNumber);
    }

    const templates = await ScheduleTemplate.find(filter)
      .populate("term")
      .populate({
        path: "slots",
        populate: [
          {
            path: "course",
            select: "code name title",
          },
          {
            path: "offering",
            select: "published instructors",
          },
        ],
      })
      .sort({
        major: 1,
        semester: 1,
        groupNumber: 1,
      });

    return res.status(200).json({
      count: templates.length,
      templates,
    });
  } catch (error) {
    console.error("Get schedule templates error:", error);

    return res.status(500).json({
      message: "Failed to fetch schedule templates",
      error: error.message,
    });
  }
};
// =====================================================
// Delete a standard schedule template (Coordinator)
// Only the template is removed: its slots belong to the course
// offerings and stay. A template that students are assigned to
// cannot be deleted until they are moved to another group.
// =====================================================

export const deleteScheduleTemplate = async (req, res) => {
  try {
    const { id } = req.params;

    // -------------------------------------------------
    // 1. Validate the template ID
    // -------------------------------------------------

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid schedule template ID",
      });
    }

    // -------------------------------------------------
    // 2. Find template
    // -------------------------------------------------

    const template = await ScheduleTemplate.findById(id);

    if (!template) {
      return res.status(404).json({
        message: "Standard schedule template not found",
      });
    }

    // -------------------------------------------------
    // 3. Block deletion while students are assigned to it
    // -------------------------------------------------

    const assignedStudents = await StudentSchedule.countDocuments({
      template: template._id,
    });

    if (assignedStudents > 0) {
      return res.status(409).json({
        message:
          `${assignedStudents} student(s) are assigned to ${template.major} semester ` +
          `${template.semester} group ${template.groupNumber}. ` +
          "Move them to another group before deleting this template.",
        assignedStudents,
      });
    }

    // -------------------------------------------------
    // 4. Delete the template only (slots and offerings stay)
    // -------------------------------------------------

    await template.deleteOne();

    return res.status(200).json({
      message: "Standard schedule template deleted successfully",
      deletedId: String(template._id),
    });
  } catch (error) {
    console.error("Delete schedule template error:", error);

    return res.status(500).json({
      message: "Failed to delete schedule template",
      error: error.message,
    });
  }
};