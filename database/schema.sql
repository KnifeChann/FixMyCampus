PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, roll_number TEXT UNIQUE COLLATE NOCASE,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE, department TEXT, academic_year TEXT,
 password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','student')),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS complaints (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 reference_id TEXT GENERATED ALWAYS AS (printf('FMC-%04d',id)) STORED NOT NULL UNIQUE,
 user_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, category TEXT NOT NULL,
 building TEXT NOT NULL, floor TEXT, room TEXT, description TEXT NOT NULL,
 priority TEXT NOT NULL CHECK(priority IN ('Low','Medium','High')), image_path TEXT,
 status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','In Progress','Resolved','Rejected')),
 assigned_department TEXT NOT NULL DEFAULT 'Unassigned', admin_remarks TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, resolved_at TEXT,
 seed_key TEXT UNIQUE, revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS complaint_history (
 id INTEGER PRIMARY KEY, complaint_id INTEGER NOT NULL REFERENCES complaints(id),
 updated_by INTEGER REFERENCES users(id), action_type TEXT NOT NULL, previous_status TEXT,
 new_status TEXT, remarks TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS admin_requests (
 id INTEGER PRIMARY KEY, full_name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Pending'
 CHECK(status IN ('Pending','Approved','Rejected')),
 reviewed_by INTEGER REFERENCES users(id), reviewed_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS complaint_owner ON complaints(user_id);
CREATE INDEX IF NOT EXISTS complaint_status ON complaints(status);
CREATE INDEX IF NOT EXISTS complaint_category ON complaints(category);
CREATE INDEX IF NOT EXISTS complaint_date ON complaints(created_at);
CREATE INDEX IF NOT EXISTS history_parent ON complaint_history(complaint_id,id);

CREATE TABLE IF NOT EXISTS web_sessions (
 sid TEXT PRIMARY KEY, data TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON web_sessions(expires);
CREATE TABLE IF NOT EXISTS login_attempts (
 ip TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL
);
