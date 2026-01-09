// functions/index.js
import * as functions from "firebase-functions";
import admin from "firebase-admin";
import sgMail from "@sendgrid/mail";
import dotenv from "dotenv";

dotenv.config(); // loads .env on emulator only

admin.initializeApp();

// Load SendGrid Key
const SENDGRID_KEY =
  process.env.SENDGRID_KEY ||
  (functions.config()?.sendgrid?.key ?? "");

if (!SENDGRID_KEY) {
  console.warn("NO SENDGRID KEY FOUND!");
} else {
  sgMail.setApiKey(SENDGRID_KEY);
}

// --------------------------
// SEND EXPIRY EMAIL (HTTPS)
// --------------------------
export const sendExpiryAlert = functions.https.onRequest(async (req, res) => {
  try {
    const { email, items } = req.body;

    if (!email || !Array.isArray(items)) {
      return res.status(400).send("Invalid request data");
    }

    const msg = {
      to: email,
      from: functions.config().gmail.user,
      subject: "FreshAlert - Items Near Expiry",
      text: items
        .map(
          (i) =>
            `${i.name} — ${i.daysLeft === "N/A" ? "N/A" : i.daysLeft + " days left"}`
        )
        .join("\n"),
    };

    await sgMail.send(msg);
    return res.status(200).send("Email sent");
  } catch (err) {
    console.error(err);
    res.status(500).send("SendGrid error");
  }
});

// --------------------------
// DAILY REMINDER
// --------------------------
export const dailyExpiryReminder = functions.pubsub
  .schedule("0 8 * * *")
  .timeZone("Asia/Kolkata")
  .onRun(async () => {
    if (!SENDGRID_KEY) return null;

    const db = admin.firestore();
    const users = await db.collection("users").get();

    for (const user of users.docs) {
      const customers = await db
        .collection("users")
        .doc(user.id)
        .collection("customers")
        .get();

      for (const cust of customers.docs) {
        const email = cust.id;
        const itemsSnap = await db
          .collection("users")
          .doc(user.id)
          .collection("customers")
          .doc(email)
          .collection("purchasedItems")
          .get();

        const items = [];

        itemsSnap.forEach((d) => {
          const data = d.data();
          if (!data.expiry) return;

          const expiry =
            data.expiry.toDate ? data.expiry.toDate() : new Date(data.expiry);
          const days = Math.ceil((expiry - new Date()) / 86400000);

          if (days > 0 && days <= 3) {
            items.push({ name: data.name, daysLeft: days });
          }
        });

        if (items.length) {
          await sgMail.send({
            to: email,
            from: functions.config().gmail.user,
            subject: "FreshAlert Reminder",
            text: items
              .map(
                (i) => `${i.name} expires in ${i.daysLeft} day(s)`
              )
              .join("\n"),
          });
        }
      }
    }

    return null;
  });