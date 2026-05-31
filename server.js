const express = require('express');
const cors = require('cors');
const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'freeze_drying.db');

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let db;

async function initDatabase() {
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
    console.log('已加载现有数据库');
  } else {
    db = new SQL.Database();
    console.log('创建新数据库');
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS parameters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shelf_temperature REAL NOT NULL,
      vacuum_pressure REAL NOT NULL,
      initial_moisture REAL NOT NULL,
      sample_thickness REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parameter_id INTEGER,
      simulation_time REAL NOT NULL,
      temperature_profile TEXT NOT NULL,
      moisture_profile TEXT,
      collapse_profile TEXT NOT NULL,
      thickness_profile TEXT,
      stress_profile TEXT,
      dry_layer_thickness REAL NOT NULL,
      crust_thickness REAL DEFAULT 0,
      average_collapse REAL NOT NULL,
      volume_shrinkage REAL DEFAULT 0,
      rehydration_capacity REAL NOT NULL,
      sample_thickness REAL,
      grid_points INTEGER,
      dz REAL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (parameter_id) REFERENCES parameters(id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS timeseries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parameter_id INTEGER,
      simulation_time REAL NOT NULL,
      avg_temperature REAL NOT NULL,
      avg_moisture REAL NOT NULL,
      avg_collapse REAL NOT NULL,
      volume_shrinkage REAL NOT NULL,
      dry_layer_thickness REAL NOT NULL,
      crust_thickness REAL DEFAULT 0,
      rehydration_capacity REAL NOT NULL,
      max_collapse_temp REAL DEFAULT 0,
      collapse_start_temp REAL DEFAULT 0,
      temperature_profile_snapshot TEXT,
      collapse_profile_snapshot TEXT,
      volume_shrinkage_history TEXT,
      collapse_temperature_timeseries TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (parameter_id) REFERENCES parameters(id)
    )
  `);

  saveDatabase();
}

function saveDatabase() {
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

app.post('/api/parameters', (req, res) => {
  try {
    const { shelf_temperature, vacuum_pressure, initial_moisture, sample_thickness } = req.body;

    db.run(
      'INSERT INTO parameters (shelf_temperature, vacuum_pressure, initial_moisture, sample_thickness) VALUES (?, ?, ?, ?)',
      [shelf_temperature, vacuum_pressure, initial_moisture, sample_thickness]
    );

    const result = db.exec('SELECT last_insert_rowid() as id');
    const id = result[0].values[0][0];
    saveDatabase();

    res.json({ id, success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/parameters', (req, res) => {
  try {
    const result = db.exec('SELECT * FROM parameters ORDER BY created_at DESC LIMIT 50');
    const rows = result.length > 0 ? result[0].values.map(row => {
      const columns = result[0].columns;
      const obj = {};
      columns.forEach((col, i) => obj[col] = row[i]);
      return obj;
    }) : [];
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/parameters/:id', (req, res) => {
  try {
    const result = db.exec('SELECT * FROM parameters WHERE id = ?', [req.params.id]);
    if (result.length === 0) {
      return res.status(404).json({ error: '参数记录不存在' });
    }
    const columns = result[0].columns;
    const row = result[0].values[0];
    const obj = {};
    columns.forEach((col, i) => obj[col] = row[i]);
    res.json(obj);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/snapshots', (req, res) => {
  try {
    const {
      parameter_id,
      simulation_time,
      temperature_profile,
      moisture_profile,
      collapse_profile,
      thickness_profile,
      stress_profile,
      dry_layer_thickness,
      crust_thickness,
      average_collapse,
      volume_shrinkage,
      rehydration_capacity,
      sample_thickness,
      grid_points,
      dz
    } = req.body;

    db.run(`
      INSERT INTO snapshots 
      (parameter_id, simulation_time, temperature_profile, moisture_profile,
       collapse_profile, thickness_profile, stress_profile,
       dry_layer_thickness, crust_thickness, average_collapse, 
       volume_shrinkage, rehydration_capacity, sample_thickness, 
       grid_points, dz)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      parameter_id,
      simulation_time,
      JSON.stringify(temperature_profile),
      JSON.stringify(moisture_profile || []),
      JSON.stringify(collapse_profile),
      JSON.stringify(thickness_profile || []),
      JSON.stringify(stress_profile || []),
      dry_layer_thickness,
      crust_thickness || 0,
      average_collapse,
      volume_shrinkage || 0,
      rehydration_capacity,
      sample_thickness || null,
      grid_points || null,
      dz || null
    ]);

    const result = db.exec('SELECT last_insert_rowid() as id');
    const id = result[0].values[0][0];
    saveDatabase();

    res.json({ id, success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snapshots', (req, res) => {
  try {
    const paramId = req.query.parameter_id;
    let query = 'SELECT * FROM snapshots';
    let params = [];

    if (paramId) {
      query += ' WHERE parameter_id = ?';
      params.push(paramId);
    }
    query += ' ORDER BY created_at DESC LIMIT 100';

    const jsonFields = ['temperature_profile', 'moisture_profile', 'collapse_profile',
                        'thickness_profile', 'stress_profile'];

    const result = db.exec(query, params);
    const rows = result.length > 0 ? result[0].values.map(row => {
      const columns = result[0].columns;
      const obj = {};
      columns.forEach((col, i) => {
        if (jsonFields.includes(col) && row[i]) {
          obj[col] = JSON.parse(row[i]);
        } else {
          obj[col] = row[i];
        }
      });
      return obj;
    }) : [];
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snapshots/:id', (req, res) => {
  try {
    const result = db.exec('SELECT * FROM snapshots WHERE id = ?', [req.params.id]);
    if (result.length === 0) {
      return res.status(404).json({ error: '快照不存在' });
    }
    const jsonFields = ['temperature_profile', 'moisture_profile', 'collapse_profile',
                        'thickness_profile', 'stress_profile'];
    const columns = result[0].columns;
    const row = result[0].values[0];
    const obj = {};
    columns.forEach((col, i) => {
      if (jsonFields.includes(col) && row[i]) {
        obj[col] = JSON.parse(row[i]);
      } else {
        obj[col] = row[i];
      }
    });
    res.json(obj);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/snapshots/:id', (req, res) => {
  try {
    db.run('DELETE FROM snapshots WHERE id = ?', [req.params.id]);
    saveDatabase();
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/timeseries', (req, res) => {
  try {
    const {
      parameter_id,
      simulation_time,
      avg_temperature,
      avg_moisture,
      avg_collapse,
      volume_shrinkage,
      dry_layer_thickness,
      crust_thickness,
      rehydration_capacity,
      max_collapse_temp,
      collapse_start_temp,
      temperature_profile_snapshot,
      collapse_profile_snapshot,
      volume_shrinkage_history,
      collapse_temperature_timeseries
    } = req.body;

    db.run(`
      INSERT INTO timeseries
      (parameter_id, simulation_time, avg_temperature, avg_moisture,
       avg_collapse, volume_shrinkage, dry_layer_thickness, crust_thickness,
       rehydration_capacity, max_collapse_temp, collapse_start_temp,
       temperature_profile_snapshot, collapse_profile_snapshot,
       volume_shrinkage_history, collapse_temperature_timeseries)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      parameter_id,
      simulation_time,
      avg_temperature,
      avg_moisture,
      avg_collapse,
      volume_shrinkage,
      dry_layer_thickness,
      crust_thickness || 0,
      rehydration_capacity,
      max_collapse_temp || 0,
      collapse_start_temp || 0,
      JSON.stringify(temperature_profile_snapshot || []),
      JSON.stringify(collapse_profile_snapshot || []),
      JSON.stringify(volume_shrinkage_history || []),
      JSON.stringify(collapse_temperature_timeseries || [])
    ]);

    const result = db.exec('SELECT last_insert_rowid() as id');
    const id = result[0].values[0][0];
    saveDatabase();

    res.json({ id, success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/timeseries', (req, res) => {
  try {
    const paramId = req.query.parameter_id;
    let query = 'SELECT * FROM timeseries';
    let params = [];

    if (paramId) {
      query += ' WHERE parameter_id = ?';
      params.push(paramId);
    }
    query += ' ORDER BY simulation_time ASC';

    const jsonFields = [
      'temperature_profile_snapshot',
      'collapse_profile_snapshot',
      'volume_shrinkage_history',
      'collapse_temperature_timeseries'
    ];

    const result = db.exec(query, params);
    const rows = result.length > 0 ? result[0].values.map(row => {
      const columns = result[0].columns;
      const obj = {};
      columns.forEach((col, i) => {
        if (jsonFields.includes(col) && row[i]) {
          obj[col] = JSON.parse(row[i]);
        } else {
          obj[col] = row[i];
        }
      });
      return obj;
    }) : [];
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/timeseries/:id', (req, res) => {
  try {
    const result = db.exec('SELECT * FROM timeseries WHERE id = ?', [req.params.id]);
    if (result.length === 0) {
      return res.status(404).json({ error: '时间序列记录不存在' });
    }
    const jsonFields = [
      'temperature_profile_snapshot',
      'collapse_profile_snapshot',
      'volume_shrinkage_history',
      'collapse_temperature_timeseries'
    ];
    const columns = result[0].columns;
    const row = result[0].values[0];
    const obj = {};
    columns.forEach((col, i) => {
      if (jsonFields.includes(col) && row[i]) {
        obj[col] = JSON.parse(row[i]);
      } else {
        obj[col] = row[i];
      }
    });
    res.json(obj);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/timeseries/parameter/:parameter_id', (req, res) => {
  try {
    const paramId = req.params.parameter_id;
    const result = db.exec(
      'SELECT * FROM timeseries WHERE parameter_id = ? ORDER BY simulation_time ASC',
      [paramId]
    );
    const jsonFields = [
      'temperature_profile_snapshot',
      'collapse_profile_snapshot',
      'volume_shrinkage_history',
      'collapse_temperature_timeseries'
    ];
    const rows = result.length > 0 ? result[0].values.map(row => {
      const columns = result[0].columns;
      const obj = {};
      columns.forEach((col, i) => {
        if (jsonFields.includes(col) && row[i]) {
          obj[col] = JSON.parse(row[i]);
        } else {
          obj[col] = row[i];
        }
      });
      return obj;
    }) : [];
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/collapse-temperature', (req, res) => {
  try {
    const paramId = req.query.parameter_id;
    let query = 'SELECT simulation_time, avg_temperature, avg_collapse, volume_shrinkage, collapse_start_temp, max_collapse_temp FROM timeseries';
    let params = [];

    if (paramId) {
      query += ' WHERE parameter_id = ?';
      params.push(paramId);
    }
    query += ' ORDER BY simulation_time ASC';

    const result = db.exec(query, params);
    const rows = result.length > 0 ? result[0].values.map(row => {
      const columns = result[0].columns;
      const obj = {};
      columns.forEach((col, i) => obj[col] = row[i]);
      return obj;
    }) : [];
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/analysis/volume-shrinkage', (req, res) => {
  try {
    const paramId = req.query.parameter_id;
    let query = 'SELECT simulation_time, volume_shrinkage, avg_collapse, avg_moisture, dry_layer_thickness FROM timeseries';
    let params = [];

    if (paramId) {
      query += ' WHERE parameter_id = ?';
      params.push(paramId);
    }
    query += ' ORDER BY simulation_time ASC';

    const result = db.exec(query, params);
    const rows = result.length > 0 ? result[0].values.map(row => {
      const columns = result[0].columns;
      const obj = {};
      columns.forEach((col, i) => obj[col] = row[i]);
      return obj;
    }) : [];
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`冻干模拟服务器运行在 http://localhost:${PORT}`);
  });
}).catch(err => {
  console.error('数据库初始化失败:', err);
  process.exit(1);
});
