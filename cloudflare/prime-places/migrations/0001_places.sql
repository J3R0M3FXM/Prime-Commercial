CREATE TABLE IF NOT EXISTS datasets (
 id TEXT PRIMARY KEY, source TEXT NOT NULL, source_url TEXT NOT NULL,
 license TEXT NOT NULL, imported_at TEXT NOT NULL, scope TEXT NOT NULL,
 record_count INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS places (
 id TEXT PRIMARY KEY, dataset_id TEXT NOT NULL, name TEXT NOT NULL,
 address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', province TEXT NOT NULL DEFAULT '', region TEXT NOT NULL,
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90), lon REAL NOT NULL CHECK(lon BETWEEN -180 AND 180),
 kind TEXT NOT NULL CHECK(kind IN ('business','address','locality','street')),
 category TEXT NOT NULL DEFAULT '', aliases TEXT NOT NULL DEFAULT '',
 source_url TEXT NOT NULL, license TEXT NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS places_fts USING fts5(name,address,city,province,region,aliases,content='places',content_rowid='rowid',tokenize='unicode61 remove_diacritics 2',prefix='3 4');
