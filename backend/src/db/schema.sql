-- =============================================================
-- FindIt — MySQL schema
--
-- This file is the "single source of truth" for the database
-- structure. Every table here maps to one thing in the app:
--
--   users                -> people who can log in
--   tokens                -> one login "key" per logged-in user
--   items                 -> lost/found item reports
--   claims                -> "this found item is mine" requests
--   lost_item_responses    -> "I found your lost item" reports
--   notifications          -> the little bell-icon messages
--
-- Two independent recovery workflows live in this schema:
--   Workflow A (claims):               someone claims a FOUND item
--   Workflow B (lost_item_responses):  someone reports having a LOST item
-- They never touch each other's rows, they only ever update the
-- shared `items` row's `status` column at the very end.
-- =============================================================

CREATE DATABASE IF NOT EXISTS findit_db
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

USE findit_db;

-- -------------------------------------------------------------
-- users — every account, student/staff or admin
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  name          VARCHAR(150) NOT NULL DEFAULT '',
  role          ENUM('student', 'admin') NOT NULL DEFAULT 'student',
  date_joined   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- -------------------------------------------------------------
-- tokens — a simple login "key". When a user logs in we hand them
-- a random 40-character string; every future request must send it
-- back as "Authorization: Token <string>" so we know who they are.
-- One row per logged-in user (logging in again replaces the old one).
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tokens (
  token      CHAR(40) PRIMARY KEY,
  user_id    INT NOT NULL UNIQUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- -------------------------------------------------------------
-- items — a single lost OR found report.
-- id looks like "LF-1234" (generated in code, not auto-increment)
-- so the frontend's existing tag-number look keeps working.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS items (
  id                     VARCHAR(16) PRIMARY KEY,
  type                   ENUM('lost', 'found') NOT NULL,
  title                  VARCHAR(200) NOT NULL,
  category               VARCHAR(50) NOT NULL,
  date                   DATE NOT NULL,
  location               VARCHAR(200) NOT NULL,
  description            TEXT NOT NULL,
  image                  VARCHAR(255) NULL,
  contact                VARCHAR(200) NOT NULL,
  private_details        TEXT NULL,
  verification_question  VARCHAR(300) NOT NULL DEFAULT '',
  verification_answer    VARCHAR(300) NOT NULL DEFAULT '',
  held_at                VARCHAR(200) NULL,
  status                 ENUM('active', 'claimed', 'returned') NOT NULL DEFAULT 'active',
  reporter_id            INT NOT NULL,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_items_type_status (type, status),
  INDEX idx_items_category (category)
) ENGINE=InnoDB;

-- -------------------------------------------------------------
-- claims — Workflow A: "this FOUND item belongs to me".
-- id looks like "CL-1234".
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS claims (
  id                     VARCHAR(16) PRIMARY KEY,
  item_id                VARCHAR(16) NOT NULL,
  claimant_id            INT NOT NULL,
  proof                  TEXT NOT NULL,
  claim_reason           TEXT NULL,
  identifying_information TEXT NULL,
  contact                VARCHAR(200) NOT NULL,
  status                 ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  date                   DATE NOT NULL DEFAULT (CURRENT_DATE),
  reporter_response      ENUM('', 'confirms', 'disputes') NOT NULL DEFAULT '',
  reporter_note          TEXT NULL,
  admin_note             TEXT NULL,
  approved_at            DATETIME NULL,
  approved_by            INT NULL,
  handover_status        ENUM('waiting', 'accepted', 'declined', 'completed') NOT NULL DEFAULT 'waiting',
  handover_accepted_at   DATETIME NULL,
  handover_declined_at   DATETIME NULL,
  returned_at            DATETIME NULL,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
  FOREIGN KEY (claimant_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (approved_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_claims_item (item_id),
  INDEX idx_claims_claimant (claimant_id),
  INDEX idx_claims_status (status)
) ENGINE=InnoDB;

-- NOTE on "one active claim per user per item": MySQL can't express a
-- *conditional* unique index (only rows where status IN ('pending','approved'))
-- the way Postgres/SQLite can, so that rule is enforced in application code
-- (see claimController.create) inside a transaction, right before the INSERT.

-- -------------------------------------------------------------
-- lost_item_responses — Workflow B: "I found your LOST item".
-- id looks like "FR-1234".
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lost_item_responses (
  id                     VARCHAR(16) PRIMARY KEY,
  lost_item_id           VARCHAR(16) NOT NULL,
  finder_id              INT NOT NULL,

  how_found              TEXT NOT NULL,
  item_description       TEXT NOT NULL,
  additional_information TEXT NULL,
  proof                  VARCHAR(255) NULL,

  finder_location        TEXT NOT NULL,
  finder_address         TEXT NOT NULL,
  finder_phone           VARCHAR(50) NOT NULL,

  admin_status           ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
  admin_note             TEXT NULL,
  verified_at            DATETIME NULL,
  verified_by            INT NULL,

  owner_status           ENUM('waiting', 'accepted', 'declined') NOT NULL DEFAULT 'waiting',
  owner_accepted_at      DATETIME NULL,
  owner_declined_at      DATETIME NULL,

  handover_status        ENUM('not_started', 'pending', 'completed') NOT NULL DEFAULT 'not_started',
  returned_at            DATETIME NULL,

  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

  FOREIGN KEY (lost_item_id) REFERENCES items(id) ON DELETE CASCADE,
  FOREIGN KEY (finder_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (verified_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_lir_lost_item (lost_item_id),
  INDEX idx_lir_finder (finder_id),
  INDEX idx_lir_admin_status (admin_status)
) ENGINE=InnoDB;

-- -------------------------------------------------------------
-- notifications — the bell-icon feed. Always tied to one recipient.
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
  id                 INT AUTO_INCREMENT PRIMARY KEY,
  recipient_id       INT NOT NULL,
  kind               VARCHAR(40) NOT NULL,
  message            VARCHAR(300) NOT NULL,
  item_id            VARCHAR(16) NULL,
  claim_id           VARCHAR(16) NULL,
  finder_response_id VARCHAR(16) NULL,
  is_read            BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
  FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE,
  FOREIGN KEY (finder_response_id) REFERENCES lost_item_responses(id) ON DELETE CASCADE,
  INDEX idx_notifications_recipient (recipient_id, is_read)
) ENGINE=InnoDB;
