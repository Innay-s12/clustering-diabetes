const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./database.sqlite');

db.serialize(() => {
  console.log('\n=== Data Pasien ===');
  db.each("SELECT * FROM patients", (err, row) => {
    if (err) throw err;
    console.log(row);
  });

  console.log('\n=== Centroid ===');
  db.each("SELECT * FROM centroids", (err, row) => {
    if (err) throw err;
    console.log(row);
  });

  console.log('\n=== Norm Params ===');
  db.each("SELECT * FROM norm_params", (err, row) => {
    if (err) throw err;
    console.log(row);
  });
});

db.close();