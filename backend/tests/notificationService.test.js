import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { notifyStudent } from "../services/notificationService.js";

describe("student notification targeting", { concurrency: false }, () => {
  let mongo;
  let normalStudent;
  let advisingStudent;

  before(async () => {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  });

  after(async () => {
    await mongoose.disconnect();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await mongoose.connection.db.dropDatabase();
    [normalStudent, advisingStudent] = await User.create([
      {
        fullName: "Normal Student",
        email: "normal@student.guc.edu.eg",
        password: "unused",
        role: "student",
        studentType: "normal",
      },
      {
        fullName: "Advising Student",
        email: "advising@student.guc.edu.eg",
        password: "unused",
        role: "student",
        studentType: "advising",
      },
    ]);
  });

  test("student-type events only reach students of that type", async () => {
    const notification = {
      title: "Decision made",
      message: "Your request was decided.",
      type: "requestDecision",
    };

    assert.equal(await notifyStudent(normalStudent._id, "advising", notification), null);
    await notifyStudent(advisingStudent._id, "advising", notification);

    const saved = await Notification.find().lean();
    assert.equal(saved.length, 1);
    assert.equal(String(saved[0].recipient), String(advisingStudent._id));
  });
});
