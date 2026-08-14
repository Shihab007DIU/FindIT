/**
 * db.js
 * -----
 * One shared connection "pool" for the whole app. Instead of opening
 * a brand-new MySQL connection for every request (slow), Node keeps
 * a small pool of open connections and reuses them.
 *
 * Every other file in this project imports THIS pool and calls
 * pool.query(...) or pool.getConnection() — nobody talks to MySQL
 * directly, so there is exactly one place that knows the connection
 * details.
 */
require("dotenv").config();
const mysql = require("mysql2/promise");

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "findit_db",
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true, // return DATE/DATETIME columns as plain strings, not JS Date objects
});

module.exports = pool;
