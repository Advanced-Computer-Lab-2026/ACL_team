import "dotenv/config";
import dns from "node:dns";
import mongoose from "mongoose";
import { seedNotificationFixtures } from "./seed/sprint1/seedSprint1.js";

dns.setServers(["8.8.8.8", "8.8.4.4"]);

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
