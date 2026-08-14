/**
 * initDb.js
 * ---------
 * Run this ONCE (npm run init-db) to create the database and every
 * table it needs, using schema.sql. Safe to run again later — every
 * statement uses "IF NOT EXISTS" so it will never wipe existing data.
 */
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

async function run() {
  const sql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");

  // Connect WITHOUT selecting a database first, because schema.sql
  // itself creates the database with "CREATE DATABASE IF NOT EXISTS".
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    multipleStatements: true, // needed because schema.sql has many statements
  });

  console.log("Connecting to MySQL and applying schema.sql ...");
  await connection.query(sql);
  console.log("✅ Database and tables are ready.");
  await connection.end();
}

run().catch((err) => {
  console.error("❌ Failed to initialize database:", err.message);
  process.exit(1);
});
