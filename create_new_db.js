const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'database.sqlite');

// Backup database lama
if (fs.existsSync(dbPath)) {
    fs.copyFileSync(dbPath, dbPath + '.backup_' + Date.now());
    fs.unlinkSync(dbPath);
}

const db = new sqlite3.Database(dbPath);

db.serialize(() => {

    // ================= USERS =================
    db.run(`CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // ================= PATIENTS =================
    db.run(`CREATE TABLE patients (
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

    // ================= CENTROIDS =================
    db.run(`CREATE TABLE centroids (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cluster_id INTEGER NOT NULL,
        centroid_norm TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    // ================= NORMALIZATION PARAMS =================
    db.run(`CREATE TABLE norm_params (
        feature TEXT PRIMARY KEY,
        min_val REAL NOT NULL,
        max_val REAL NOT NULL
    )`);

    // ================= DEFAULT USERS =================
    const stmtUsers = db.prepare(`INSERT INTO users (username, password, role) VALUES (?, ?, ?)`);
    stmtUsers.run('bidan', 'bidan123', 'bidan');
    stmtUsers.run('admin', 'admin123', 'admin');
    stmtUsers.finalize();

    // ================= NORMALIZATION VALUES =================
    const stmtNorm = db.prepare(`INSERT INTO norm_params (feature, min_val, max_val) VALUES (?, ?, ?)`);

    stmtNorm.run('age', 20, 45);
    stmtNorm.run('bmi', 18, 40);
    stmtNorm.run('fasting_glucose', 70, 125);
    stmtNorm.run('glucose_1h', 100, 180); // ✅ DITAMBAHKAN
    stmtNorm.run('family_history', 0, 1);

    stmtNorm.finalize();

    // ================= INITIAL CENTROIDS =================
    const stmtCent = db.prepare(`INSERT INTO centroids (cluster_id, centroid_norm) VALUES (?, ?)`);

    stmtCent.run(1, JSON.stringify({
        age: 0.2,
        bmi: 0.2,
        fasting_glucose: 0.2,
        glucose_1h: 0.2,
        family_history: 0
    }));

    stmtCent.run(2, JSON.stringify({
        age: 0.5,
        bmi: 0.5,
        fasting_glucose: 0.5,
        glucose_1h: 0.5,
        family_history: 0.5
    }));

    stmtCent.run(3, JSON.stringify({
        age: 0.8,
        bmi: 0.8,
        fasting_glucose: 0.8,
        glucose_1h: 0.8,
        family_history: 1
    }));

    stmtCent.finalize();

    console.log('✅ Database baru berhasil dibuat (SUDAH SESUAI DATASET)');
});

db.close();