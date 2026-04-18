const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const session = require('express-session');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const clustering = require('./clustering');

const app = express();
const port = 3000;

app.use(session({
  secret: 'klinik_secret_key_2025',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, maxAge: 3600000 }
}));

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

// --- Inisialisasi database: pastikan semua kolom yang diperlukan ada dan default value ---
db.serialize(() => {
  // Tambahkan kolom jika belum ada
  const columnsToAdd = [
    { name: 'bmi', type: 'REAL' },
    { name: 'family_history', type: 'INTEGER' },
    { name: 'fasting_glucose', type: 'REAL' },
    { name: 'glucose_1h', type: 'REAL' }
  ];
  columnsToAdd.forEach(col => {
    db.run(`ALTER TABLE patients ADD COLUMN ${col.name} ${col.type}`, (err) => {
      if (err && !err.message.includes('duplicate column')) {
        console.log(`Kolom ${col.name} sudah ada atau error: ${err.message}`);
      }
    });
  });

});

// Middleware
function requireLogin(req, res, next) {
  if (req.session && req.session.user) return next();
  const accept = req.headers.accept || '';
  if (req.xhr || accept.includes('json')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  res.redirect('/login.html');
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.user && req.session.user.role === 'admin') return next();
  res.status(403).json({ error: 'Forbidden' });
}

app.use(/^\/(?!login\.html$|api\/login|api\/logout).*/, (req, res, next) => {
  if (req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico)$/)) return next();
  requireLogin(req, res, next);
});

// Endpoint login/logout (sama seperti sebelumnya, tidak perlu diubah)
app.post('/api/login', (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password || !role) {
    return res.status(400).json({ success: false, message: 'Semua field harus diisi' });
  }
  db.get("SELECT * FROM users WHERE username = ? AND password = ? AND role = ?", [username, password, role], (err, user) => {
    if (err) return res.status(500).json({ success: false, message: 'Database error' });
    if (user) {
      req.session.user = { id: user.id, username: user.username, role: user.role };
      res.json({ success: true, role: user.role });
    } else {
      res.status(401).json({ success: false, message: 'Username/password salah atau peran tidak sesuai' });
    }
  });
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) return res.status(500).json({ error: 'Logout gagal' });
    res.json({ success: true });
  });
});

app.get('/api/check-session', (req, res) => {
  if (req.session && req.session.user) {
    res.json({ loggedIn: true, user: req.session.user });
  } else {
    res.json({ loggedIn: false });
  }
});

// GET all patients
app.get('/api/patients', (req, res) => {
  db.all("SELECT * FROM patients ORDER BY created_at DESC", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// POST new patient
app.post('/api/patients', async (req, res) => {
  const { name, age, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h } = req.body;
  if (!name || isNaN(age) || isNaN(bmi) || isNaN(fasting_glucose)) {
  return res.status(400).json({ error: "Data tidak valid" });
  }
  try {
    const features = { age, bmi, fasting_glucose, family_history };
    let cluster;
    try {
      cluster = await clustering.assignCluster(features);
    } catch (err) {
      console.error('assignCluster error:', err);
      // Fallback berdasarkan kriteria gula darah puasa
      if (fasting_glucose < 92) cluster = 1;
      else if (fasting_glucose >= 92 && fasting_glucose < 125) cluster = 2;
      else cluster = 3;
    }
    // INSERT dengan nilai default untuk blood_sugar dan insulin (kolom lama)
    db.run(
      `INSERT INTO patients (name, age, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h, cluster, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
      [name, age, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h, cluster],
      function(err) {
        if (err) {
          console.error('Database insert error:', err.message);
          return res.status(500).json({ error: err.message });
        }
        res.json({ id: this.lastID, cluster });
      }
    );
  } catch (error) {
    console.error('POST error:', error);
    res.status(500).json({ error: error.message });
  }
});

// PUT update patient
app.put('/api/patients/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const { name, age, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h } = req.body;
  db.run(
    `UPDATE patients SET name=?, age=?, bmi=?, gestational_weeks=?, family_history=?, fasting_glucose=?, glucose_1h=?
     WHERE id=?`,
    [name, age, bmi, gestational_weeks, family_history, fasting_glucose, glucose_1h, id],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ updated: this.changes });
    }
  );
});

// DELETE patient
app.delete('/api/patients/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  db.run("DELETE FROM patients WHERE id = ?", id, function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ deleted: this.changes });
  });
});

// Retrain
app.post('/api/retrain', async (req, res) => {
  try {
    const result = await clustering.retrainClusters();
    res.json({ message: "Retraining berhasil", centroids: result.centroids });
  } catch (error) {
    console.error('Retrain error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get centroids
app.get('/api/centroids', async (req, res) => {
  db.all("SELECT cluster_id, centroid_norm FROM centroids", async (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    try {
      const normParams = await clustering.getNormParams();
      const centroids = rows.map(row => {
        const norm = JSON.parse(row.centroid_norm);
        const denorm = clustering.denormalize(norm, normParams);
        return { cluster_id: row.cluster_id, centroid_norm: norm, centroid_denorm: denorm };
      });
      res.json(centroids);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });
});

// User management (admin only)
app.get('/api/users', requireAdmin, (req, res) => {
  db.all("SELECT id, username, password, role, created_at FROM users", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

app.post('/api/users', requireAdmin, (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password || !role) {
    return res.status(400).json({ error: 'Semua field harus diisi' });
  }
  db.run("INSERT INTO users (username, password, role) VALUES (?, ?, ?)", [username, password, role], function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ id: this.lastID });
  });
});

app.delete('/api/users/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  db.run("DELETE FROM users WHERE id = ?", id, function(err) {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

app.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
});