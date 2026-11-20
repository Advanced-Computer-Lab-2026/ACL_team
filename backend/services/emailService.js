import nodemailer from "nodemailer";

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT || 587) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  // Give up after 15 seconds instead of nodemailer's default 2 minutes, so a
  // blocked port shows an error instead of an endless "Sending..."
  connectionTimeout: 15000,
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

// Requirement 2: sends the one-time password for resetting a password
export async function sendPasswordResetEmail({ to, fullName, code, expiresInMinutes }) {
  const info = await transporter.sendMail({
    from: process.env.EMAIL_FROM || process.env.SMTP_USER,
    to,
    subject: "Your password reset code",
    text: `Dear ${fullName},

Your one-time password for resetting your password is: ${code}

It expires in ${expiresInMinutes} minutes. If you did not ask to reset your password, you can ignore this email.

Regards,
University Schedule Management System`,
  });

  // With an Ethereal test inbox, print a link to view the email in the browser
  const previewUrl = nodemailer.getTestMessageUrl(info);
  if (previewUrl) {
    console.log("Password reset email preview:", previewUrl);
  }
}

// Generic email used by the probation warning (Req 118).
// Returns true when sent and false when it failed, so callers can decide
// whether to record that the email went out. It never throws.
export async function sendEmail(to, subject, text) {
  if (!to) return false;
  try {
    const info = await transporter.sendMail({
      from: process.env.EMAIL_FROM || process.env.SMTP_USER,
      to,
      subject,
      text,
    });
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) console.log(`Email "${subject}" preview:`, previewUrl);
    return true;
  } catch (error) {
    console.error(`Could not send email "${subject}" to ${to}:`, error.message);
    return false;
  }
}
