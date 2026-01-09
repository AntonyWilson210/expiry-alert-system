// seedProducts_full.js
// CommonJS seeding script — compatible with package.json type: "commonjs"
// Usage:
//   1) npm install firebase-admin
//   2) place your Firebase service account JSON at ./serviceAccountKey.json
//   3) node seedProducts_full.js

const fs = require('fs');
const path = require('path');
const admin = require('firebase-admin');

// load service account (ensure file exists)
const serviceAccountPath = path.join(__dirname, 'serviceAccountKey.json');
if (!fs.existsSync(serviceAccountPath)) {
  console.error('ERROR: serviceAccountKey.json not found at', serviceAccountPath);
  console.error('Place your Firebase service account JSON file there and re-run the script.');
  process.exit(1);
}
const serviceAccount = require(serviceAccountPath);

// initialize admin
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

// load products.json
const productsPath = path.join(__dirname, 'products.json');
if (!fs.existsSync(productsPath)) {
  console.error('ERROR: products.json not found at', productsPath);
  process.exit(1);
}

let raw = fs.readFileSync(productsPath, 'utf8');
let products;
try {
  products = JSON.parse(raw);
} catch (err) {
  console.error('ERROR: Failed to parse products.json:', err.message);
  process.exit(1);
}

if (!Array.isArray(products)) {
  console.error('ERROR: products.json must be a top-level JSON array of product objects.');
  process.exit(1);
}

async function seed() {
  console.log('Seeding', products.length, 'products to Firestore...');

  // Firestore batch limit is 500 writes per batch
  const BATCH_SIZE = 400;
  let batch = db.batch();
  let count = 0;
  let batchesCommitted = 0;

  for (let i = 0; i < products.length; i++) {
    const p = products[i];

    // Validate basic fields
    if (!p || !p.barcode) {
      console.warn(`Skipping item at index ${i} (missing barcode)`);
      continue;
    }

    // Sanitize / coerce fields we expect
    const docId = String(p.barcode).trim();
    const docRef = db.collection('products').doc(docId);

    const docData = {
      barcode: docId,
      name: p.name || 'Unknown Product',
      expiryDays: typeof p.expiryDays === 'number' ? p.expiryDays : (p.expiryDays ? Number(p.expiryDays) : null),
      category: p.category || null,
      brand: p.brand || null,
      price: typeof p.price === 'number' ? p.price : (p.price ? Number(p.price) : null),
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    };

    batch.set(docRef, docData, { merge: true });
    count++;

    if (count % BATCH_SIZE === 0) {
      await batch.commit();
      batchesCommitted++;
      console.log(`Committed batch ${batchesCommitted} (items ${count - BATCH_SIZE + 1}..${count})`);
      batch = db.batch();
    }
  }

  // commit remaining
  try {
    await batch.commit();
    if (count % BATCH_SIZE !== 0) batchesCommitted++;
    console.log(`Committed final batch. Total batches: ${batchesCommitted}. Total documents written (approx): ${count}`);
  } catch (err) {
    console.error('Error committing final batch:', err);
  }

  console.log('Seeding completed. Check your Firestore console in the project of the service account.');
  process.exit(0);
}

seed().catch(err => {
  console.error('Seeding failed:', err);
  process.exit(1);
});