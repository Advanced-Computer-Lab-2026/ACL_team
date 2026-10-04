import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";
import StudentSchedule from "../models/StudentSchedule.js";
export const createCourseOffering = async (req, res) => {
  try {
    const {
      course,
      term,
      instructors = [],
      eligibleGroups = [],
      slots = [],
    } = req.body;

    // 1. Check required fields
    if (!course || !term) {
      return res.status(400).json({
        message: "course and term are required",
      });
    }

    // 2. Check that the course exists
    const existingCourse = await Course.findById(course);

    if (!existingCourse) {
      return res.status(404).json({
        message: "Course not found",
      });
    }

    // 3. Check that the academic term exists
    const existingTerm = await AcademicTerm.findById(term);

    if (!existingTerm) {
      return res.status(404).json({
        message: "Academic term not found",
      });
    }

    // 4. Check if this course is already offered in this term
    const existingOffering = await CourseOffering.findOne({
      course,
      term,
    });

    if (existingOffering) {
      return res.status(409).json({
        message: "This course already has an offering in this term",
      });
    }

    // 5. Validate slots
    for (const slot of slots) {
      if (
        !slot.type ||
        !slot.groupNumber ||
        !slot.day ||
        !slot.startTime ||
        !slot.endTime ||
        !slot.room ||
        !slot.maxCapacity
      ) {
        return res.status(400).json({
          message: "All slot fields are required",
        });
      }

      if (!["Lecture", "Tutorial", "Lab"].includes(slot.type)) {
        return res.status(400).json({
          message: "Invalid slot type",
        });
      }

      if (slot.startTime >= slot.endTime) {
        return res.status(400).json({
          message: "Slot start time must be before end time",
        });
      }

      if (slot.maxCapacity < 1) {
        return res.status(400).json({
          message: "Slot max capacity must be at least 1",
        });
      }
    }

    // 6. Create the course offering
    const offering = await CourseOffering.create({
      course,
      term,
      instructors,
      eligibleGroups,
      published: false,
    });

    // 7. Create the slots
    const createdSlots = [];

    for (const slot of slots) {
      const newSlot = await Slot.create({
        offering: offering._id,
        course,
        term,
        type: slot.type,
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
        maxCapacity: slot.maxCapacity,
        assignedCount: 0,
      });

      createdSlots.push(newSlot);
    }

    // 8. Return the created offering and slots
    return res.status(201).json({
      message: "Course offering created successfully",
      offering,
      slots: createdSlots,
    });
  } catch (error) {
    console.error("Create course offering error:", error);

    return res.status(500).json({
      message: "Failed to create course offering",
      error: error.message,
    });
  }
};
export const getCourseOfferingsByTerm = async (req, res) => {
  try {
    const { term } = req.query;

    // Check that an academic term was provided
    if (!term) {
      return res.status(400).json({
        message: "term is required",
      });
    }

    // Find all course offerings belonging to this academic term
    const offerings = await CourseOffering.find({ term })
      .populate("course")
      .populate("term");

    // Get the slots belonging to every offering
    const offeringsWithSlots = await Promise.all(
      offerings.map(async (offering) => {
        const slots = await Slot.find({
          offering: offering._id,
        }).sort({
          type: 1,
          groupNumber: 1,
          day: 1,
          startTime: 1,
        });

        // Convert Mongoose document to normal JavaScript object
        const offeringObject = offering.toObject();



        // Add remaining capacity to every slot
        const slotsWithRemainingCapacity = slots.map((slot) => {
          const slotObject = slot.toObject();

          slotObject.remainingCapacity =
            slotObject.maxCapacity - slotObject.assignedCount;

          return slotObject;
        });

        return {
          ...offeringObject,
          slots: slotsWithRemainingCapacity,
        };
      })
    );

    return res.status(200).json({
      term,
      count: offeringsWithSlots.length,
      offerings: offeringsWithSlots,
    });
  } catch (error) {
    console.error("Get course offerings by term error:", error);

    return res.status(500).json({
      message: "Failed to retrieve course offerings",
      error: error.message,
    });
  }
};
export const getCourseOfferingById = async (req, res) => {
  try {
    const { id } = req.params;

    const offering = await CourseOffering.findById(id)
      .populate("course")
      .populate("term");

    if (!offering) {
      return res.status(404).json({
        message: "Course offering not found",
      });
    }

    const slots = await Slot.find({
      offering: offering._id,
    }).sort({
      type: 1,
      groupNumber: 1,
      day: 1,
      startTime: 1,
    });

    return res.status(200).json({
      offering,
      slots,
    });
  } catch (error) {
    console.error("Get course offering error:", error);

    return res.status(500).json({
      message: "Failed to retrieve course offering",
      error: error.message,
    });
  }
};
export const getCourseOfferingsByAcademicTerm = async (req, res) => {
  try {
    const { season, academicYear } = req.body;

    // Check that both fields were provided
    if (!season || !academicYear) {
      return res.status(400).json({
        message: "season and academicYear are required",
      });
    }

    // Find the academic term using the values from the body
    const academicTerm = await AcademicTerm.findOne({
      season,
      academicYear,
    });

    if (!academicTerm) {
      return res.status(404).json({
        message: "Academic term not found",
      });
    }

    // Find all course offerings belonging to this academic term
    const offerings = await CourseOffering.find({
      term: academicTerm._id,
    })
      .populate("course")
      .populate("term");

    // Get slots for every offering
    const offeringsWithSlots = await Promise.all(
      offerings.map(async (offering) => {
        const slots = await Slot.find({
          offering: offering._id,
        }).sort({
          type: 1,
          groupNumber: 1,
          day: 1,
          startTime: 1,
        });

        const offeringObject = offering.toObject();

        const slotsWithRemainingCapacity = slots.map((slot) => {
          const slotObject = slot.toObject();

          slotObject.remainingCapacity =
            slotObject.maxCapacity - slotObject.assignedCount;

          return slotObject;
        });

        return {
          ...offeringObject,
          slots: slotsWithRemainingCapacity,
        };
      })
    );

    return res.status(200).json({
      term: academicTerm,
      count: offeringsWithSlots.length,
      offerings: offeringsWithSlots,
    });
  } catch (error) {
    console.error("Get course offerings by academic term error:", error);

    return res.status(500).json({
      message: "Failed to retrieve course offerings",
      error: error.message,
    });
  }
};
export const updateCourseOffering = async (req, res) => {
  try {
    const { id } = req.params;

    const {
      instructors,
      eligibleGroups,
    } = req.body;

    const offering = await CourseOffering.findById(id);

    if (!offering) {
      return res.status(404).json({
        message: "Course offering not found",
      });
    }

    // Update instructors if provided
    if (instructors !== undefined) {
      if (!Array.isArray(instructors)) {
        return res.status(400).json({
          message: "instructors must be an array",
        });
      }

      offering.instructors = instructors;
    }

    // Update eligible major/semester groups if provided
    if (eligibleGroups !== undefined) {
      if (!Array.isArray(eligibleGroups)) {
        return res.status(400).json({
          message: "eligibleGroups must be an array",
        });
      }

      offering.eligibleGroups = eligibleGroups;
    }

    await offering.save();

    const updatedOffering = await CourseOffering.findById(id)
      .populate("course")
      .populate("term");

    return res.status(200).json({
      message: "Course offering updated successfully",
      offering: updatedOffering,
    });

  } catch (error) {
    console.error("Update course offering error:", error);

    return res.status(500).json({
      message: "Failed to update course offering",
      error: error.message,
    });
  }
};
export const updateCourseOfferingSlot = async (req, res) => {
  try {
    const { offeringId, slotId } = req.params;

    const {
      type,
      groupNumber,
      day,
      startTime,
      endTime,
      room,
      maxCapacity,
    } = req.body;

    // Check that the course offering exists
    const offering = await CourseOffering.findById(offeringId);

    if (!offering) {
      return res.status(404).json({
        message: "Course offering not found",
      });
    }

    // Check that the slot belongs to this offering
    const slot = await Slot.findOne({
      _id: slotId,
      offering: offeringId,
    });

    if (!slot) {
      return res.status(404).json({
        message: "Slot not found for this course offering",
      });
    }

    // Validate slot type
    if (
      type !== undefined &&
      !["Lecture", "Tutorial", "Lab"].includes(type)
    ) {
      return res.status(400).json({
        message: "Invalid slot type",
      });
    }

    // Use the old value if it wasn't provided in the request
    const newStartTime =
      startTime !== undefined ? startTime : slot.startTime;

    const newEndTime =
      endTime !== undefined ? endTime : slot.endTime;

    // Start time must be before end time
    if (newStartTime >= newEndTime) {
      return res.status(400).json({
        message: "Slot start time must be before end time",
      });
    }

    // Capacity cannot be lower than currently assigned students
    if (
      maxCapacity !== undefined &&
      maxCapacity < slot.assignedCount
    ) {
      return res.status(400).json({
        message:
          "Maximum capacity cannot be less than the assigned student count",
      });
    }

    // Capacity must be at least 1
    if (
      maxCapacity !== undefined &&
      maxCapacity < 1
    ) {
      return res.status(400).json({
        message: "Maximum capacity must be at least 1",
      });
    }

    // Update only the fields that were provided
    if (type !== undefined) {
      slot.type = type;
    }

    if (groupNumber !== undefined) {
      slot.groupNumber = groupNumber;
    }

    if (day !== undefined) {
      slot.day = day;
    }

    if (startTime !== undefined) {
      slot.startTime = startTime;
    }

    if (endTime !== undefined) {
      slot.endTime = endTime;
    }

    if (room !== undefined) {
      slot.room = room;
    }

    if (maxCapacity !== undefined) {
      slot.maxCapacity = maxCapacity;
    }

    await slot.save();

    return res.status(200).json({
      message: "Course offering slot updated successfully",
      slot: {
        ...slot.toObject(),
        remainingCapacity:
          slot.maxCapacity - slot.assignedCount,
      },
    });

  } catch (error) {
    console.error("Update course offering slot error:", error);

    return res.status(500).json({
      message: "Failed to update course offering slot",
      error: error.message,
    });
  }
};
export const deleteCourseOffering = async (req, res) => {
  try {
    const { id } = req.params;

    // Check that the course offering exists
    const offering = await CourseOffering.findById(id);

    if (!offering) {
      return res.status(404).json({
        message: "Course offering not found",
      });
    }

    // Delete all slots belonging to this offering
    await Slot.deleteMany({
      offering: id,
    });

    // Delete the course offering
    await CourseOffering.findByIdAndDelete(id);

    return res.status(200).json({
      message: "Course offering and its slots deleted successfully",
    });

  } catch (error) {
    console.error("Delete course offering error:", error);

    return res.status(500).json({
      message: "Failed to delete course offering",
      error: error.message,
    });
  }
};
export const updateCourseOfferingPublication = async (req, res) => {
  try {
    const { id } = req.params;
    const { published } = req.body;

    // Validate published value
    if (typeof published !== "boolean") {
      return res.status(400).json({
        message: "published must be true or false",
      });
    }

    // Find the course offering
    const offering = await CourseOffering.findById(id);

    if (!offering) {
      return res.status(404).json({
        message: "Course offering not found",
      });
    }

    // Only perform the schedule check when UNPUBLISHING
    if (published === false && offering.published === true) {
      
      // Find all slots belonging to this course offering
      const offeringSlots = await Slot.find({
        offering: id,
      }).select("_id");

      const slotIds = offeringSlots.map((slot) => slot._id);

      // Check whether any active or processed student schedule
      // currently uses one of these slots
      const affectedSchedules = await StudentSchedule.find({
        slots: { $in: slotIds },
        status: {
          $in: [
            "Schedule Assigned",
            "Swap Request Open",
            "Swap Completed",
            "Processed",
          ],
        },
      });

      // If the offering is being used, block unpublishing
      if (affectedSchedules.length > 0) {
        return res.status(409).json({
          message:
            "Cannot unpublish this course offering because it is used by an active or processed schedule.",
        });
      }
    }

    // Publish / unpublish the offering
    offering.published = published;

    await offering.save();

    // Return updated offering
    const updatedOffering = await CourseOffering.findById(id)
      .populate("course")
      .populate("term");

    return res.status(200).json({
      message: published
        ? "Course offering published successfully"
        : "Course offering unpublished successfully",
      offering: updatedOffering,
    });
  } catch (error) {
    console.error("Update course offering publication error:", error);

    return res.status(500).json({
      message: "Failed to update course offering publication",
      error: error.message,
    });
  }
};