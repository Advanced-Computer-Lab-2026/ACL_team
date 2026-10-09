import mongoose from 'mongoose';
import ScheduleTemplate from './backend/models/ScheduleTemplate.js';
import CourseOffering from './backend/models/CourseOffering.js';

async function run() {
  try {
    await mongoose.connect('mongodb://localhost:27017/acl_database'); // Adjust DB name if different
    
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

    const slots = await mongoose.model('Slot').find({ _id: { $in: template.slots } });
    const offeringIds = slots.map(s => s.offering);
    const offerings = await CourseOffering.find({ _id: { $in: offeringIds } });
    
    console.log("\n--- Associated Offerings ---");
    offerings.forEach(off => {
      console.log(`Offering ${off._id}: Published = ${off.published}`);
    });

    await mongoose.disconnect();
  } catch (e) {
    console.error(e);
  }
}
run();
