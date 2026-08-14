# FindIt — Lost & Found Campus System

A full-stack lost-and-found app. This version replaces the original
**Django + SQLite** backend with a **Node.js (Express) + MySQL** backend.
The frontend (plain HTML/CSS/JS) is untouched — it talks to whichever
backend is running on `http://127.0.0.1:8000`, and it can't tell the
difference.

```
findit-node/
├── backend/     ← Node.js + Express + MySQL API  (this is the new part)
└── frontend/    ← same static HTML/CSS/JS as before, unchanged
```

---

## 1. The big picture (read this first)

There are only **5 things** in the whole database:

| Table                  | What it is                                              |
|-------------------------|----------------------------------------------------------|
| `users`                 | People who can log in (student or admin)                 |
| `tokens`                | A login "key" — one random string per logged-in user     |
| `items`                 | A lost OR found report someone posted                    |
| `claims`                | "This **found** item is mine" — Workflow A                |
| `lost_item_responses`   | "I found your **lost** item" — Workflow B                 |
| `notifications`         | The little bell-icon messages                             |

**Two independent recovery workflows.** This is the one idea that
explains almost the whole app:

- **Workflow A — Claims** (someone reports finding an item, someone
  else claims it):
  `pending → approved (by admin) → claimant accepts handover →
  claimant confirms receipt → item becomes "returned"`

- **Workflow B — Finder Responses** (someone reports *losing* an
  item, a stranger says "I have it"):
  `pending → verified (by admin) → owner accepts handover →
  owner confirms receipt → item becomes "returned"`

They never touch each other's database rows — they only ever update
the shared `items.status` column at the very end. If you can explain
these two flows, you can explain the entire backend.

---

## 2. How a request flows through the code

```
routes/  →  (optional) middleware  →  controllers/  →  serializers/
 "which        "is this user           "the actual        "shape the
  URL?"         logged in? admin?"      business logic"    JSON reply"
```

- **`routes/*.js`** — one file per feature. Just maps a URL + HTTP verb
  to a controller function. Nothing clever happens here.
- **`middleware/auth.js`** — reads the `Authorization: Token <key>`
  header the frontend sends, looks it up in the `tokens` table, and
  attaches the matching user to `req.user`.
- **`controllers/*.js`** — where the actual rules live ("only the
  claimant can accept a handover", "an item can only be claimed once",
  etc). Every non-trivial state change runs inside a MySQL
  **transaction** with `SELECT ... FOR UPDATE`, so two people can't
  race each other into an inconsistent state (e.g. two admins
  approving the same claim at the same time).
- **`serializers/*.js`** — turns a raw database row into the JSON
  object the frontend expects, and decides who's allowed to see which
  fields (see the privacy section below).

There is **no ORM** — every query is plain, readable SQL using the
`mysql2` library. This is deliberate: for a project you need to be
able to explain, "here is the exact SQL that runs" is much easier to
walk someone through than an abstraction layer.

---

## 3. The one thing worth explaining carefully: privacy masking

Some fields are secret until the right person "earns" access to them.
This is handled entirely in the `serializers/` folder, not scattered
across controllers, so it's easy to point to ONE place and explain it:

- **`claimSerializer.js`** — the *handover location & contact* (where
  to physically pick up the item) is always visible to the finder and
  admins, but only released to the claimant once their claim is
  **approved**. Before that, showing it would let anyone claim
  anything and go straight to the pickup point.
- **`lostItemResponseSerializer.js`** — the finder's phone/address/
  location are hidden from the item's owner until an **admin verifies**
  the finder isn't lying. This stops a stranger from harvesting a
  victim's contact details by pretending to have found their item.

---

## 4. Setup

### Prerequisites
- Node.js 18+
- A running MySQL Server (locally installed, or Docker, or a hosted one)

### Steps

```bash
cd backend
npm install

# 1. Configure your database connection
cp .env.example .env
# then edit .env and set DB_USER / DB_PASSWORD to your MySQL login

# 2. Create the database + tables
npm run init-db

# 3. (optional) add a demo admin account + 2 sample items
npm run seed

# 4. start the API
npm start
# -> ✅ FindIt API listening on http://127.0.0.1:8000
```

Then just open `frontend/index.html` in a browser (or serve it with
any static file server, e.g. `python3 -m http.server 5500` from the
`frontend/` folder). It already points at `http://127.0.0.1:8000/api`,
so no configuration is needed there.

If you ran `npm run seed`, you can log in immediately as:
- **email:** `admin@findit.test`
- **password:** `admin1234`

### Everyday development
```bash
npm run dev     # auto-restarts the server on file changes (nodemon)
```

---

## 5. API endpoints (identical shape to the old Django API)

```
POST   /api/auth/register/
POST   /api/auth/login/
POST   /api/auth/logout/
GET    /api/auth/me/

GET    /api/items/                  (filters: type, status, category, location, keyword, sort, include_returned)
POST   /api/items/                  (multipart form; optional "image" file)
GET    /api/items/:id/
PATCH  /api/items/:id/
DELETE /api/items/:id/
GET    /api/items/stats/
GET    /api/items/categories/
GET    /api/items/mine/
GET    /api/items/:id/matches/

GET    /api/claims/
POST   /api/claims/
GET    /api/claims/:id/
PATCH  /api/claims/:id/             (admin only — {"status": "approved" | "rejected"})
DELETE /api/claims/:id/
GET    /api/claims/pending/         (admin only)
GET    /api/claims/on-my-items/
PATCH  /api/claims/:id/reporter-feedback/
POST   /api/claims/:id/accept-handover/
POST   /api/claims/:id/decline-handover/
POST   /api/claims/:id/confirm-receipt/
POST   /api/claims/:id/mark-returned/   (admin only)

GET    /api/lost-item-responses/
POST   /api/lost-item-responses/    (multipart form; optional "proof" file)
GET    /api/lost-item-responses/:id/
GET    /api/lost-item-responses/mine/
GET    /api/lost-item-responses/on-my-lost-items/
GET    /api/lost-item-responses/pending/   (admin only)
POST   /api/lost-item-responses/:id/verify/    (admin only)
POST   /api/lost-item-responses/:id/reject/    (admin only)
POST   /api/lost-item-responses/:id/accept-handover/
POST   /api/lost-item-responses/:id/decline-handover/
POST   /api/lost-item-responses/:id/confirm-receipt/

GET    /api/notifications/
GET    /api/notifications/unread_count/
PATCH  /api/notifications/:id/       ({"is_read": true})
POST   /api/notifications/mark-all-read/
```

Authentication: every request that needs a logged-in user must send
`Authorization: Token <the token from login/register>`.

---

## 6. Project structure

```
backend/
├── package.json
├── .env.example
├── uploads/                    ← uploaded photos land here on disk
│   ├── items/
│   └── finder_responses/
└── src/
    ├── server.js               ← starts the HTTP server
    ├── app.js                  ← wires up Express: middleware, routes, errors
    ├── config/db.js            ← the one shared MySQL connection pool
    ├── db/
    │   ├── schema.sql          ← every CREATE TABLE statement, commented
    │   ├── initDb.js           ← run once to create the database
    │   └── seed.js             ← optional demo data
    ├── middleware/
    │   ├── auth.js             ← reads the login token, attaches req.user
    │   ├── upload.js           ← handles uploaded photo files (multer)
    │   └── errorHandler.js     ← turns thrown errors into JSON responses
    ├── utils/
    │   ├── idGenerator.js      ← makes IDs like "LF-1234", "CL-1234", "FR-1234"
    │   ├── notify.js           ← creates a bell-icon notification
    │   ├── ApiError.js         ← a small Error + HTTP status code
    │   └── asyncHandler.js     ← lets controllers use async/await safely
    ├── controllers/
    │   ├── authController.js
    │   ├── itemController.js
    │   ├── claimController.js               ← Workflow A
    │   ├── lostItemResponseController.js     ← Workflow B
    │   └── notificationController.js
    ├── routes/
    │   ├── index.js             ← mounts every router under /api
    │   ├── authRoutes.js
    │   ├── itemRoutes.js
    │   ├── claimRoutes.js
    │   ├── lostItemResponseRoutes.js
    │   └── notificationRoutes.js
    └── serializers/
        ├── userSerializer.js
        ├── itemSerializer.js
        ├── claimSerializer.js               ← handover-info & admin-note masking
        ├── lostItemResponseSerializer.js     ← finder-privacy masking
        └── notificationSerializer.js
```

---

## 7. What changed vs. the original Django version, in one sentence each

- **Database:** SQLite → MySQL, with a plain `schema.sql` you can read top-to-bottom.
- **ORM:** Django ORM → no ORM, plain parameterized SQL via `mysql2` (easier to point at and explain exactly what runs).
- **Auth:** Django REST Framework `TokenAuthentication` → same idea, hand-rolled: a `tokens` table + a small middleware.
- **Framework:** Django + DRF viewsets/serializers/permissions → Express routes + controllers + serializer *functions* (same three responsibilities, just plain functions instead of framework classes).
- **Frontend:** unchanged. It only ever talked to a JSON API on `127.0.0.1:8000/api`, and that contract is identical.
