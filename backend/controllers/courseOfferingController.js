import Course from "../models/Course.js";
import AcademicTerm from "../models/AcademicTerm.js";
import CourseOffering from "../models/CourseOffering.js";
import Slot from "../models/Slot.js";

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

    if (!term) {
      return res.status(400).json({
        message: "term is required",
      });
    }

    const offerings = await CourseOffering.find({ term })
      .populate("course")
      .populate("term");

    return res.status(200).json({
      term,
      count: offerings.length,
      offerings,
    });
  } catch (error) {
    console.error("Get course offerings error:", error);

    return res.status(500).json({
      message: "Failed to retrieve course offerings",
      error: error.message,
    });
  }};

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
