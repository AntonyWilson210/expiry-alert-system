/****
 * seedProducts.js (dynamic) —
 * This script fetches real India-based product data from OpenFoodFacts
 * (pages of https://world.openfoodfacts.org/country/india) until it
 * collects ~200 valid products and uploads them to Firestore.
 *
 * USAGE:
 * 1) Install dependencies: `npm install node-fetch@2 firebase@9`
 * 2) Run: `node seedProducts.js`
 *
 * NOTES:
 * - The script uses the client Firestore SDK and the firebaseConfig object below.
 * - If you prefer to use firebase-admin (recommended for server-side uploads),
 *   replace the Firestore initialization with your admin credentials and use admin SDK.
 * - Estimated price & expiryDays are heuristics based on categories. Edit them later if needed.
 */

import fetch from 'node-fetch';
import { initializeApp } from 'firebase/app';
import { getFirestore, doc, setDoc } from 'firebase/firestore';
import fs from 'fs';

// --- Firebase client config (keep your existing config) ---
const firebaseConfig = {
  apiKey: 'AIzaSyAZ4Tfqt7G1wtnG-g2OvIfRvDQS-e8-zB4',
  authDomain: 'fresh-alert-290f4.firebaseapp.com',
  projectId: 'fresh-alert-290f4',
  storageBucket: 'fresh-alert-290f4.appspot.com',
  messagingSenderId: '363988929303',
  appId: '1:363988929303:web:637a9889d3383d60854552'
};

// Initialize Firebase + Firestore
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// Category -> shelf life (days) & price heuristic
const CATEGORY_SHELF_LIFE = {
  dairy: 7,
  milk: 3,
  beverages: 180,
  biscuits: 240,
  chocolates: 365,
  snacks: 90,
  'instant-foods': 270,
  'cooking-oils': 365,
  bread: 5,
  bakery: 120,
  spices: 365,
  rice: 720,
  lentils: 720,
  default: 180
};

const PRICE_BY_CATEGORY = {
  milk: 30,
  dairy: 50,
  chocolates: 120,
  biscuits: 35,
  'instant-foods': 20,
  snacks: 25,
  beverages: 40,
  'cooking-oils': 180,
  spices: 60,
  bread: 35,
  bakery: 50,
  default: 45
};

function estimateShelfLife(category) {
  const k = category?.toLowerCase() || '';
  for (const key of Object.keys(CATEGORY_SHELF_LIFE)) {
    if (k.includes(key)) return CATEGORY_SHELF_LIFE[key];
  }
  return CATEGORY_SHELF_LIFE.default;
}

function estimatePrice(category) {
  const k = category?.toLowerCase() || '';
  for (const key of Object.keys(PRICE_BY_CATEGORY)) {
    if (k.includes(key)) return PRICE_BY_CATEGORY[key];
  }
  return PRICE_BY_CATEGORY.default;
}

async function fetchProductsPage(page) {
  const url = `https://world.openfoodfacts.org/country/india/${page}.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${res.statusText}`);
  const json = await res.json();
  return json.products || [];
}

async function collectProducts(targetCount = 200) {
  const collected = [];
  let page = 1;
  while (collected.length < targetCount && page <= 100) {
    console.log(`Fetching page ${page} ...`);
    let products = [];
    try {
      products = await fetchProductsPage(page);
    } catch (e) {
      console.error('Error fetching page', page, e.message);
      break;
    }

    for (const p of products) {
      const code = p.code || '';
      const name = (p.product_name || '').trim();
      const brand = (p.brands || '').split(',')[0].trim();
      const categoryTag = (p.categories_tags && p.categories_tags[0]) ? p.categories_tags[0].replace('en:', '') : (p.categories || '').split(',')[0] || '';

      if (!/^[0-9]{8,14}$/.test(code)) continue; // ensure code looks like a barcode
      if (!name) continue;

      // Avoid duplicates
      if (collected.find(item => item.barcode === code)) continue;

      const category = categoryTag || 'misc';
      const entry = {
        barcode: code,
        name: name,
        brand: brand || 'Unknown',
        category: category,
        price: estimatePrice(category),
        expiryDays: estimateShelfLife(category),
        mfg_date: ''
      };

      collected.push(entry);
      if (collected.length >= targetCount) break;
    }

    // polite pause to avoid rate limiting
    await new Promise(r => setTimeout(r, 800));
    page += 1;
  }

  // Fallback: fetch global products if India results are less than target
  if (collected.length < targetCount) {
    console.log(`Only ${collected.length} India products found. Fetching global products...`);
    let globalPage = 1;
    while (collected.length < targetCount && globalPage <= 200) {
      console.log(`Fetching global page ${globalPage} ...`);
      let globalProducts = [];
      try {
        const urlGlobal = `https://world.openfoodfacts.org/${globalPage}.json`;
        const resGlobal = await fetch(urlGlobal);
        if (!resGlobal.ok) throw new Error(`Global fetch failed: ${resGlobal.status}`);
        const jsonGlobal = await resGlobal.json();
        globalProducts = jsonGlobal.products || [];
      } catch (e) {
        console.error('Error fetching global page', globalPage, e.message);
        break;
      }

      for (const p of globalProducts) {
        const code = p.code || '';
        const name = (p.product_name || '').trim();
        const brand = (p.brands || '').split(',')[0].trim();
        const categoryTag = (p.categories_tags && p.categories_tags[0])
          ? p.categories_tags[0].replace('en:', '')
          : (p.categories || '').split(',')[0] || '';

        if (!/^[0-9]{8,14}$/.test(code)) continue;
        if (!name) continue;

        if (collected.find(item => item.barcode === code)) continue;

        const category = categoryTag || 'misc';
        const entry = {
          barcode: code,
          name: name,
          brand: brand || 'Unknown',
          category: category,
          price: estimatePrice(category),
          expiryDays: estimateShelfLife(category),
          mfg_date: ''
        };

        collected.push(entry);
        if (collected.length >= targetCount) break;
      }

      await new Promise(r => setTimeout(r, 800));
      globalPage += 1;
    }
  }

  return collected;
}

async function uploadProductsToFirestore(products) {
  console.log(`Uploading ${products.length} products to Firestore...`);
  let count = 0;
  for (const p of products) {
    try {
      await setDoc(doc(db, 'products', p.barcode), p);
      count += 1;
      if (count % 20 === 0) console.log(`Uploaded ${count}/${products.length}`);
    } catch (e) {
      console.error('Upload failed for', p.barcode, e.message);
    }
  }
  console.log(`Upload complete: ${count}/${products.length} uploaded.`);
}

(async function main(){
  try {
    const products = await collectProducts(200);
    // Save locally for review
    fs.writeFileSync('products_fetched.json', JSON.stringify(products, null, 2));
    console.log('Saved products_fetched.json');

    // Upload to Firestore
    await uploadProductsToFirestore(products);
    console.log('All done.');
  } catch (e) {
    console.error('Fatal error', e.message);
  }
})();