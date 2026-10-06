import "dotenv/config";
import mongoose from "mongoose";
import { seedNotificationFixtures } from "./seed.js";

async function seedNotifications() {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI is missing from your .env file");
    }

    await mongoose.connect(process.env.MONGO_URI);
    const { total, inserted, existing } = await seedNotificationFixtures();

    console.log(
      `Notification fixtures processed: ${total} (${inserted} inserted, ${existing} already present)`
    );
  } catch (error) {
    console.error("Notification seed failed");
    console.error(error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

seedNotifications();
