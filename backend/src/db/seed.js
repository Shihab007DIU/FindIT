/**
 * seed.js
 * -------
 * Optional: run with `npm run seed` to insert a demo admin account
 * and a couple of sample items, so you have something to click
 * around immediately after setup.
 */
require("dotenv").config();
const bcrypt = require("bcryptjs");
const pool = require("../config/db");
const { generateItemId } = require("../utils/idGenerator");

async function seed() {
  // 1. Demo admin account
  const adminEmail = "admin@findit.test";
  const [existingAdmin] = await pool.query("SELECT id FROM users WHERE email = ?", [adminEmail]);

  let adminId;
  if (existingAdmin.length) {
    adminId = existingAdmin[0].id;
    console.log("Admin already exists, reusing it.");
  } else {
    const passwordHash = await bcrypt.hash("admin1234", 10);
    const [result] = await pool.query(
      "INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)",
      [adminEmail, passwordHash, "Demo Admin", "admin"]
    );
    adminId = result.insertId;
    console.log("Created demo admin:", adminEmail, "/ password: admin1234");
  }

  // 2. A couple of demo items, only if the table is empty
  const [[{ count }]] = await pool.query("SELECT COUNT(*) as count FROM items");
  if (count > 0) {
    console.log("Items already exist — skipping demo items.");
  } else {
    const foundId = await generateItemId();
    await pool.query(
      `INSERT INTO items (id, type, title, category, date, location, description, contact, held_at, status, reporter_id)
       VALUES (?, 'found', 'Black wireless earbuds', 'Electronics', CURDATE(), 'Cafeteria, table 4',
               'Found near the cafeteria tables, in a small black case.', 'admin@findit.test', 'Security Office, Gate 2', 'active', ?)`,
      [foundId, adminId]
    );

    const lostId = await generateItemId();
    await pool.query(
      `INSERT INTO items (id, type, title, category, date, location, description, contact, status, reporter_id)
       VALUES (?, 'lost', 'Navy blue backpack', 'Bags', CURDATE(), 'Library, 3rd floor',
               'Navy blue backpack with a laptop sleeve and a keychain on the zipper.', 'admin@findit.test', 'active', ?)`,
      [lostId, adminId]
    );
    console.log("Created 2 demo items:", foundId, lostId);
  }

  console.log("✅ Seed complete.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("❌ Seed failed:", err);
  process.exit(1);
});
