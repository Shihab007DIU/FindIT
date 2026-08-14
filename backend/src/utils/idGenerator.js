/**
 * idGenerator.js
 * --------------
 * Generates the short, human-friendly IDs the frontend already
 * expects instead of plain auto-increment numbers:
 *   items                 -> "LF-1234"
 *   claims                -> "CL-1234"
 *   lost_item_responses    -> "FR-1234"
 *
 * How it works: pick 4 random digits, check the table to make sure
 * that ID isn't already used, and retry if it is. Collisions are rare
 * (1 in 10,000) so this loop almost always succeeds on the first try.
 */
const pool = require("../config/db");

function randomDigits(length) {
  let out = "";
  for (let i = 0; i < length; i++) out += Math.floor(Math.random() * 10);
  return out;
}

async function generateUniqueId(prefix, table) {
  while (true) {
    const candidate = `${prefix}-${randomDigits(4)}`;
    const [rows] = await pool.query(`SELECT id FROM ${table} WHERE id = ? LIMIT 1`, [candidate]);
    if (rows.length === 0) return candidate;
  }
}

const generateItemId = () => generateUniqueId("LF", "items");
const generateClaimId = () => generateUniqueId("CL", "claims");
const generateResponseId = () => generateUniqueId("FR", "lost_item_responses");

module.exports = { generateItemId, generateClaimId, generateResponseId };
