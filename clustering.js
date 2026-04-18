const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));

// ================= PARAMETER NORMALISASI =================
function getNormParams() {
  return new Promise((resolve, reject) => {
    db.all("SELECT feature, min_val, max_val FROM norm_params", (err, rows) => {
      if (err) reject(err);
      const params = {};
      rows.forEach(row => {
        params[row.feature] = { min: row.min_val, max: row.max_val };
      });
      resolve(params);
    });
  });
}

function normalize(features, params) {
  return {
    age: (features.age - params.age.min) / (params.age.max - params.age.min),
    bmi: (features.bmi - params.bmi.min) / (params.bmi.max - params.bmi.min),
    fasting_glucose: (features.fasting_glucose - params.fasting_glucose.min) / (params.fasting_glucose.max - params.fasting_glucose.min),
    family_history: features.family_history
  };
}

function denormalize(centroidNorm, params) {
  return {
    age: centroidNorm.age * (params.age.max - params.age.min) + params.age.min,
    bmi: centroidNorm.bmi * (params.bmi.max - params.bmi.min) + params.bmi.min,
    fasting_glucose: centroidNorm.fasting_glucose * (params.fasting_glucose.max - params.fasting_glucose.min) + params.fasting_glucose.min,
    family_history: centroidNorm.family_history
  };
}

// ================= UTILITY =================
function euclideanDistance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

// ================= K-MEANS =================
async function kMeans(data, k = 3, maxIter = 100) {
  const features = data.map(d => [d.age, d.bmi, d.fasting_glucose, d.family_history]);
  const n = features.length;
  if (n === 0) return { centroids: [], labels: [] };

  // Inisialisasi centroid secara acak
  let centroids = [];
  const used = new Set();
  while (centroids.length < k && used.size < n) {
    const idx = Math.floor(Math.random() * n);
    if (!used.has(idx)) {
      used.add(idx);
      centroids.push([...features[idx]]);
    }
  }

  let labels = new Array(n).fill(0);
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = false;
    // Assign
    for (let i = 0; i < n; i++) {
      let minDist = Infinity, newLabel = 0;
      for (let j = 0; j < k; j++) {
        const dist = euclideanDistance(features[i], centroids[j]);
        if (dist < minDist) { minDist = dist; newLabel = j; }
      }
      if (labels[i] !== newLabel) { labels[i] = newLabel; changed = true; }
    }
    if (!changed) break;

    // Update centroid
    const newCentroids = Array(k).fill().map(() => [0, 0, 0, 0]);
    const counts = Array(k).fill(0);
    for (let i = 0; i < n; i++) {
      const c = labels[i];
      for (let f = 0; f < 4; f++) newCentroids[c][f] += features[i][f];
      counts[c]++;
    }
    for (let j = 0; j < k; j++) {
      if (counts[j] > 0) {
        for (let f = 0; f < 4; f++) newCentroids[j][f] /= counts[j];
      } else {
        const rand = Math.floor(Math.random() * n);
        newCentroids[j] = [...features[rand]];
      }
    }
    centroids = newCentroids;
  }

  const centroidObjects = centroids.map(c => ({
    age: c[0], bmi: c[1], fasting_glucose: c[2], family_history: c[3]
  }));
  return { centroids: centroidObjects, labels };
}

// ================= SAVE CENTROIDS =================
async function saveCentroids(centroidsNorm) {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      db.run("DELETE FROM centroids");
      const stmt = db.prepare("INSERT INTO centroids (cluster_id, centroid_norm) VALUES (?, ?)");
      centroidsNorm.forEach((c, idx) => {
        stmt.run(idx + 1, JSON.stringify(c));
      });
      stmt.finalize(err => {
        if (err) reject(err);
        else resolve();
      });
    });
  });
}

// ================= UPDATE NORM PARAMS =================
async function updateNormParams() {
  return new Promise((resolve, reject) => {
    db.get("SELECT COUNT(*) as count FROM patients", (err, row) => {
      if (err) return reject(err);
      if (row.count === 0) {
        // Default
        const defaults = [
          { feature: 'age', min_val: 20, max_val: 45 },
          { feature: 'bmi', min_val: 18, max_val: 40 },
          { feature: 'fasting_glucose', min_val: 70, max_val: 125 },
          { feature: 'family_history', min_val: 0, max_val: 1 }
        ];
        db.serialize(() => {
          db.run("DELETE FROM norm_params");
          const stmt = db.prepare("INSERT INTO norm_params (feature, min_val, max_val) VALUES (?, ?, ?)");
          defaults.forEach(p => stmt.run(p.feature, p.min_val, p.max_val));
          stmt.finalize(err => err ? reject(err) : resolve());
        });
      } else {
        const features = ['age', 'bmi', 'fasting_glucose', 'family_history'];
        Promise.all(features.map(f => {
          return new Promise((res, rej) => {
            db.get(`SELECT MIN(${f}) as min_val, MAX(${f}) as max_val FROM patients`, (err, row) => {
              if (err) rej(err);
              else res({ feature: f, min_val: row.min_val, max_val: row.max_val });
            });
          });
        })).then(results => {
          db.serialize(() => {
            db.run("DELETE FROM norm_params");
            const stmt = db.prepare("INSERT INTO norm_params (feature, min_val, max_val) VALUES (?, ?, ?)");
            results.forEach(p => stmt.run(p.feature, p.min_val, p.max_val));
            stmt.finalize(err => err ? reject(err) : resolve());
          });
        }).catch(reject);
      }
    });
  });
}

// ================= RETRAIN CLUSTERS =================
async function retrainClusters() {
  const patients = await new Promise((resolve, reject) => {
    db.all("SELECT id, age, bmi, fasting_glucose, family_history FROM patients", (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
  if (patients.length === 0) throw new Error("Tidak ada data pasien");

  await updateNormParams();
  const normParams = await getNormParams();

  const normalized = patients.map(p => ({
    age: (p.age - normParams.age.min) / (normParams.age.max - normParams.age.min),
    bmi: (p.bmi - normParams.bmi.min) / (normParams.bmi.max - normParams.bmi.min),
    fasting_glucose: (p.fasting_glucose - normParams.fasting_glucose.min) / (normParams.fasting_glucose.max - normParams.fasting_glucose.min),
    family_history: p.family_history
  }));

  const { centroids, labels } = await kMeans(normalized, 3);
  await saveCentroids(centroids);

  // Update cluster untuk setiap pasien
  for (let i = 0; i < patients.length; i++) {
    await new Promise((resolve, reject) => {
      db.run("UPDATE patients SET cluster = ? WHERE id = ?", [labels[i] + 1, patients[i].id], err => err ? reject(err) : resolve());
    });
  }
  return { centroids, labels };
}

// ================= ASSIGN CLUSTER UNTUK DATA BARU =================
async function assignCluster(features) {
  // Cek apakah ada data centroid di database
  const centroidsExist = await new Promise((resolve) => {
    db.get("SELECT COUNT(*) as count FROM centroids", (err, row) => {
      resolve(!err && row && row.count > 0);
    });
  });

  if (!centroidsExist) {
    // Jika belum ada centroid, lakukan retrain terlebih dahulu
    try {
      await retrainClusters();
    } catch (err) {
      console.warn("Belum ada data pasien, gunakan fallback cluster berdasarkan gula puasa");
      // Fallback: kriteria gula darah puasa dari jurnal
      if (features.fasting_glucose < 92) return 1;
      if (features.fasting_glucose >= 92 && features.fasting_glucose < 125) return 2;
      return 3;
    }
  }

  const normParams = await getNormParams();
  const norm = normalize(features, normParams);

  const centroids = await new Promise((resolve, reject) => {
    db.all("SELECT cluster_id, centroid_norm FROM centroids", (err, rows) => {
      if (err) reject(err);
      else {
        const map = {};
        rows.forEach(r => map[r.cluster_id] = JSON.parse(r.centroid_norm));
        resolve(map);
      }
    });
  });

  let minDist = Infinity, best = 1;
  for (let cid in centroids) {
    const cent = centroids[cid];
    const dist = euclideanDistance(
      [norm.age, norm.bmi, norm.fasting_glucose, norm.family_history],
      [cent.age, cent.bmi, cent.fasting_glucose, cent.family_history]
    );
    if (dist < minDist) {
      minDist = dist;
      best = parseInt(cid);
    }
  }
  return best;
}

module.exports = {
  retrainClusters,
  assignCluster,
  getNormParams,
  updateNormParams,
  normalize,
  denormalize
};