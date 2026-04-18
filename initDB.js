const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const clustering = require('./clustering');

const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

db.serialize(() => {
  // Tabel patients dengan kolom lengkap
  db.run(`CREATE TABLE IF NOT EXISTS patients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    age INTEGER,
    bmi REAL,
    gestational_weeks INTEGER,
    family_history INTEGER,
    fasting_glucose REAL,
    glucose_1h REAL,
    cluster INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Tabel users
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    role TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Tabel centroids
  db.run(`CREATE TABLE IF NOT EXISTS centroids (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cluster_id INTEGER,
    centroid_norm TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Tabel norm_params
  db.run(`CREATE TABLE IF NOT EXISTS norm_params (
    feature TEXT PRIMARY KEY,
    min_val REAL,
    max_val REAL
  )`);

  // Insert default users jika kosong
  db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
    if (row.count === 0) {
      db.run("INSERT INTO users (username, password, role) VALUES ('bidan', 'bidan123', 'bidan')");
      db.run("INSERT INTO users (username, password, role) VALUES ('admin', 'admin123', 'admin')");
    }
  });

  // Insert default norm_params
  db.get("SELECT COUNT(*) as count FROM norm_params", (err, row) => {
    if (row.count === 0) {
      const defaults = [
        ['age', 20, 45],
        ['bmi', 18, 40],
        ['fasting_glucose', 70, 125],
        ['family_history', 0, 1]
      ];
      defaults.forEach(([f, min, max]) => {
        db.run("INSERT INTO norm_params (feature, min_val, max_val) VALUES (?, ?, ?)", [f, min, max]);
      });
    }
  });

  // Insert default centroids
  db.get("SELECT COUNT(*) as count FROM centroids", (err, row) => {
    if (row.count === 0) {
      const centroids = [
        [1, '{"age":0.2,"bmi":0.2,"fasting_glucose":0.2,"family_history":0}'],
        [2, '{"age":0.5,"bmi":0.5,"fasting_glucose":0.5,"family_history":0.5}'],
        [3, '{"age":0.8,"bmi":0.8,"fasting_glucose":0.8,"family_history":1}']
      ];
      centroids.forEach(([id, norm]) => {
        db.run("INSERT INTO centroids (cluster_id, centroid_norm) VALUES (?, ?)", [id, norm]);
      });
    }
  });

  console.log('Database initialized with all tables and default data.');
  db.close();
});