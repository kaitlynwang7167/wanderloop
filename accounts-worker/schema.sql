CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,pass_hash TEXT,salt TEXT,created_at INTEGER);
CREATE TABLE IF NOT EXISTS trips(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,name TEXT,route_json TEXT NOT NULL,updated_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_trips_user ON trips(user_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS gallery(id TEXT PRIMARY KEY,user_id TEXT,title TEXT,caption TEXT,share_link TEXT,route_json TEXT,status TEXT DEFAULT 'pending',created_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_gallery_status ON gallery(status, created_at DESC);
CREATE TABLE IF NOT EXISTS magic_tokens(token_hash TEXT PRIMARY KEY,email TEXT,expires_at INTEGER);
CREATE TABLE IF NOT EXISTS rate_limits(bucket TEXT PRIMARY KEY,count INTEGER,window_start INTEGER);
