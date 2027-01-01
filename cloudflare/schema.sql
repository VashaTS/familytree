-- Column names match the JSON the API sends, so rows need no renaming.
-- Times are ISO 8601 in UTC ("2027-01-01T12:00:00.000Z").
CREATE TABLE people (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  firstName TEXT,                       -- NULL when unknown
  lastName TEXT,                        -- family (birth) surname, NULL when unknown
  surnameOverride TEXT,                 -- shown instead of the automatic surname
  birthYear INTEGER,
  deathYear INTEGER,
  sex TEXT NOT NULL CHECK (sex IN ('male', 'female')),
  generation INTEGER NOT NULL DEFAULT 0,
  fatherId INTEGER REFERENCES people(id) ON DELETE SET NULL,
  motherId INTEGER REFERENCES people(id) ON DELETE SET NULL,
  godfatherId INTEGER REFERENCES people(id) ON DELETE SET NULL,
  godmotherId INTEGER REFERENCES people(id) ON DELETE SET NULL,
  address TEXT,
  notes TEXT,
  isVisible INTEGER NOT NULL DEFAULT 1, -- 0: only for users with viewHidden
  lastEditedBy TEXT,
  updatedAt TEXT
);
-- Deleting a person looks these up for the foreign keys.
CREATE INDEX people_father ON people(fatherId);
CREATE INDEX people_mother ON people(motherId);
CREATE INDEX people_godfather ON people(godfatherId);
CREATE INDEX people_godmother ON people(godmotherId);

CREATE TABLE marriages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  husbandId INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  wifeId INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 1,  -- 1 for the husband's first marriage, 2 for the second
  note TEXT,                            -- free text such as the wedding date
  UNIQUE (husbandId, wifeId)
);
CREATE INDEX marriages_wife ON marriages(wifeId);

CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fileName TEXT NOT NULL,               -- R2 keys are full/<fileName>, large/<fileName>, thumb/<fileName>
  kind TEXT NOT NULL CHECK (kind IN ('portrait', 'group')),
  category TEXT CHECK (category IN ('weddings', 'anniversaries', 'communions')),
  year INTEGER,
  description TEXT,
  isWedding INTEGER NOT NULL DEFAULT 0,
  isCommunion INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  uploadedBy TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX photos_year ON photos(year);

CREATE TABLE photoTags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  photoId INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  personId INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  polygon TEXT,                         -- outline in image pixels "x1,y1,x2,y2,...", NULL for portraits
  UNIQUE (photoId, personId)
);
CREATE INDEX photoTags_person ON photoTags(personId);

-- Google accounts that have signed in. Without the "view" permission they wait for approval.
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  googleId TEXT NOT NULL UNIQUE,        -- Google's stable "sub"; emails can change, this cannot
  email TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  permissions TEXT NOT NULL DEFAULT '', -- comma-separated
  description TEXT,
  createdAt TEXT NOT NULL,
  lastLoginAt TEXT
);

CREATE TABLE sessions (
  tokenHash TEXT PRIMARY KEY,           -- SHA-256 of the cookie value; the value itself is not stored
  userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expiresAt TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions(userId);
CREATE INDEX sessions_expires ON sessions(expiresAt);

CREATE TABLE auditLog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  time TEXT NOT NULL,
  username TEXT NOT NULL,
  action TEXT NOT NULL
);
CREATE INDEX auditLog_time ON auditLog(time);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  time TEXT NOT NULL,
  name TEXT,
  email TEXT,
  message TEXT NOT NULL,
  isRead INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  siteName TEXT NOT NULL DEFAULT 'Drzewo genealogiczne',
  headline TEXT NOT NULL DEFAULT '',
  aboutHtml TEXT NOT NULL DEFAULT '',   -- sanitised in the browser before display
  adminEmail TEXT
);
INSERT INTO settings (id) VALUES (1);

-- "version" changes whenever people, marriages or photos change, so servers know to reload the family.
CREATE TABLE meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT NOT NULL
);
INSERT INTO meta (id, version) VALUES (1, lower(hex(randomblob(8))));

CREATE TABLE rateLimits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  resetAt INTEGER NOT NULL
) WITHOUT ROWID;
