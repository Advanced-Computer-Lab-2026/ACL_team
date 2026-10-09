import mongoose from 'mongoose';
import ScheduleTemplate from './models/ScheduleTemplate.js';
import CourseOffering from './models/CourseOffering.js';
import Slot from './models/Slot.js';
import User from './models/User.js';

async function run() {
  try {
    await mongoose.connect('mongodb://127.0.0.1:27017/scheduleDB'); 
    
    console.log("Successfully connected to scheduleDB\n");

    const template = await ScheduleTemplate.findOne().sort({ createdAt: -1 });
    if (!template) {
      console.log("No schedule templates found.");
      process.exit(0);
    }

    console.log("--- Latest Schedule Template ---");
    console.log(`ID: ${template._id}`);
    console.log(`Major: ${template.major}`);
    console.log(`Semester: ${template.semester}`);
    console.log(`Group: ${template.groupNumber}`);
    console.log(`Published: ${template.published}`);

    const slots = await Slot.find({ _id: { $in: template.slots } });
    const offeringIds = slots.map(s => s.offering);
    const offerings = await CourseOffering.find({ _id: { $in: offeringIds } });
    
    console.log("\n--- Associated Offerings ---");
    offerings.forEach(off => {
      console.log(`Offering ${off._id}: Published = ${off.published}`);
    });

    console.log("\n--- Checking Semester 1 Students ---");
    const s1Students = await User.find({ 
      role: "student", 
      currentSemester: 1,
      studentType: "normal" 
    }).select("fullName major currentSemester studentType").limit(5);
    
    console.log(`Found ${s1Students.length} normal Semester 1 students (showing first 5):`);
    s1Students.forEach(s => {
      console.log(`- ${s.fullName}: Major=${s.major}, Sem=${s.currentSemester}, Type=${s.studentType}`);
    });

    await mongoose.disconnect();
  } catch (e) {
    console.error(e);
  }
}
run();
