import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT || 587) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export async function sendAdvisorSystemEmail({
  advisorEmail,
  advisorName,
  action,
}) {
  if (!advisorEmail) {
    throw new Error("Advisor email is required.");
  }

  const isAdded = action === "added";

  const subject = isAdded
    ? "You Have Been Added to the Advising System"
    : "You Have Been Removed from the Advising System";

  const text = isAdded
    ? `Dear ${advisorName},

You have been added to the University Advising System as an advisor.

You can now be assigned to advising students through the system.

Regards,
University Schedule Management System`
    : `Dear ${advisorName},

You have been removed from the University Advising System.

Your advisor account has not been deleted. Your previous advising activity and assignment history remain preserved in the system.

Regards,
University Schedule Management System`;

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || process.env.SMTP_USER,

    // IMPORTANT:
    // This is the advisor's GUC email.
    to: advisorEmail,

    subject,
    text,
  });
}