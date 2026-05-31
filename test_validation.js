const FreezeDryingSimulation = require('./public/simulation.js');
const http = require('http');

const API_BASE = 'http://localhost:5000/api';

function httpRequest(options, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve(data);
        }
      });
    });
    req.on('error', reject);
    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

async function apiPost(path, data) {
  const url = new URL(API_BASE + path);
  return httpRequest({
    hostname: url.hostname,
    port: url.port,
    path: url.pathname,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    }
  }, data);
}

async function apiGet(path) {
  const url = new URL(API_BASE + path);
  return httpRequest({
    hostname: url.hostname,
    port: url.port,
    path: url.pathname,
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    }
  });
}

const testResults = {
  passed: 0,
  failed: 0,
  details: []
};

function logTest(testName, condition, expected, actual) {
  const passed = condition;
  if (passed) {
    testResults.passed++;
    console.log(`✅ PASS: ${testName}`);
  } else {
    testResults.failed++;
    console.log(`❌ FAIL: ${testName}`);
    console.log(`   预期: ${expected}`);
    console.log(`   实际: ${actual}`);
  }
  testResults.details.push({
    name: testName,
    passed,
    expected,
    actual
  });
  return passed;
}

function runTest1_MoistureEffect() {
  console.log('\n' + '='.repeat(70));
  console.log('TEST 1: 初始含水量对塌陷率的影响');
  console.log('='.repeat(70));
  console.log('假设: 初始含水量越高，玻璃化转变温度越低，材料越易塌陷');
  console.log('');

  const moistureLevels = [5, 10, 15, 20, 25, 30];
  const results = [];
  let simRef = null;

  for (const moisture of moistureLevels) {
    const sim = new FreezeDryingSimulation({
      initialMoisture: moisture,
      shelfTemperature: 10,
      vacuumPressure: 50,
      sampleThickness: 15
    });

    sim.start(100);

    for (let i = 0; i < 5000; i++) {
      sim.step();
    }

    const state = sim.getState();
    const avgTemp = state.temperature.reduce((a, b) => a + b, 0) / state.temperature.length;
    const maxTemp = Math.max(...state.temperature);
    results.push({
      moisture,
      avgCollapse: state.averageCollapse,
      maxCollapse: Math.max(...state.collapse),
      volumeShrinkage: state.volumeShrinkage,
      dryLayerFront: state.dryLayerFront,
      avgTemp,
      maxTemp
    });

    console.log(`  含水量 ${moisture}% → Tg: ${sim.calculateGlassTransitionTemp(moisture).toFixed(1)}°C, 最高温: ${maxTemp.toFixed(1)}°C, 干燥层: ${state.dryLayerFront.toFixed(1)}mm, 塌陷: ${state.averageCollapse.toFixed(1)}%`);
    simRef = sim;
  }

  console.log('');

  let monotonicIncreasing = true;
  for (let i = 1; i < results.length; i++) {
    if (results[i].avgCollapse < results[i-1].avgCollapse) {
      monotonicIncreasing = false;
      break;
    }
  }

  const lowMoistureCollapse = results[0].avgCollapse;
  const highMoistureCollapse = results[results.length - 1].avgCollapse;
  const collapseRatio = highMoistureCollapse / Math.max(lowMoistureCollapse, 0.1);

  console.log('--- 断言 ---');

  logTest(
    '1.1 塌陷率随含水量单调增加',
    monotonicIncreasing,
    '塌陷率随含水量增加而单调上升',
    results.map(r => `${r.moisture}%→${r.avgCollapse.toFixed(1)}%`).join(', ')
  );

  logTest(
    '1.2 30%含水量塌陷率 > 5%含水量塌陷率的1.5倍',
    collapseRatio >= 1.5,
    '比值 ≥ 1.5',
    `比值 = ${collapseRatio.toFixed(2)} (30%: ${highMoistureCollapse.toFixed(1)}% / 5%: ${lowMoistureCollapse.toFixed(1)}%)`
  );

  logTest(
    '1.3 体积收缩率随含水量单调增加',
    results[results.length - 1].volumeShrinkage > results[0].volumeShrinkage,
    '30%含水量体积收缩率 > 5%含水量体积收缩率',
    `30%: ${results[results.length - 1].volumeShrinkage.toFixed(1)}% / 5%: ${results[0].volumeShrinkage.toFixed(1)}%`
  );

  const tgValues = moistureLevels.map(m => ({
    moisture: m,
    Tg: simRef.calculateGlassTransitionTemp(m).toFixed(1)
  }));

  console.log(`  玻璃化转变温度: ${tgValues.map(t => `${t.moisture}%→${t.Tg}°C`).join(', ')}`);

  return results;
}

function runTest2_TemperatureEffect() {
  console.log('\n' + '='.repeat(70));
  console.log('TEST 2: 搁板温度对塌陷起始温度的影响');
  console.log('='.repeat(70));
  console.log('假设: 塌陷应在玻璃化转变温度(Tg)附近开始发生');
  console.log('');

  const shelfTemps = [-20, -10, 0, 10, 20];
  const results = [];

  for (const temp of shelfTemps) {
    const sim = new FreezeDryingSimulation({
      initialMoisture: 30,
      shelfTemperature: temp,
      vacuumPressure: 50,
      sampleThickness: 15
    });

    sim.start(100);

    let collapseStartTime = null;
    let collapseStartTemp = null;
    let avgTempAtCollapse = null;

    for (let i = 0; i < 5000; i++) {
      sim.step();
      const state = sim.getState();

      if (collapseStartTime === null && state.averageCollapse > 5) {
        collapseStartTime = state.time;
        const avgTemp = state.temperature.reduce((a, b) => a + b, 0) / state.temperature.length;
        
        let maxCollapseTemp = -100;
        let maxCollapseIdx = 0;
        for (let i = 0; i < state.temperature.length; i++) {
          if (state.collapse[i] > 5 && state.temperature[i] > maxCollapseTemp) {
            maxCollapseTemp = state.temperature[i];
            maxCollapseIdx = i;
          }
        }
        collapseStartTemp = maxCollapseTemp > -50 ? maxCollapseTemp : state.temperature[0];
        avgTempAtCollapse = avgTemp;
        break;
      }
    }

    const state = sim.getState();
    const expectedTg = sim.calculateGlassTransitionTemp(30);

    results.push({
      shelfTemp: temp,
      collapseStartTime: collapseStartTime !== null ? collapseStartTime.toFixed(2) : '未发生',
      collapseStartTemp: collapseStartTemp !== null ? collapseStartTemp.toFixed(1) : 'N/A',
      avgTempAtCollapse: avgTempAtCollapse !== null ? avgTempAtCollapse.toFixed(1) : 'N/A',
      finalCollapse: state.averageCollapse.toFixed(1),
      expectedTg: expectedTg.toFixed(1)
    });

    console.log(`  搁板 ${temp}°C → 起始时间: ${collapseStartTime !== null ? collapseStartTime.toFixed(2) : '未发生'}h, 起始温度: ${collapseStartTemp !== null ? collapseStartTemp.toFixed(1) : 'N/A'}°C, 最终塌陷: ${state.averageCollapse.toFixed(1)}%`);
  }

  console.log('');
  console.log('--- 断言 ---');

  const lowTempResult = results.find(r => r.shelfTemp === -20);
  const highTempResult = results.find(r => r.shelfTemp === 20);
  const midTempResult = results.find(r => r.shelfTemp === 10);

  const lowTime = parseFloat(lowTempResult.collapseStartTime);
  const highTime = parseFloat(highTempResult.collapseStartTime);
  const midTime = parseFloat(midTempResult.collapseStartTime);

  logTest(
    '2.1 搁板温度越高，塌陷起始时间越早（或塌陷率越高）',
    (isNaN(lowTime) || isNaN(highTime) || lowTime > highTime) && 
    (isNaN(lowTime) || isNaN(midTime) || lowTime > midTime) &&
    (parseFloat(highTempResult.finalCollapse) >= parseFloat(lowTempResult.finalCollapse)),
    '温度越高 → 起始时间越早 或 最终塌陷率越高',
    `-20°C: ${lowTempResult.collapseStartTime}h/${lowTempResult.finalCollapse}%, 10°C: ${midTempResult.collapseStartTime}h/${midTempResult.finalCollapse}%, 20°C: ${highTempResult.collapseStartTime}h/${highTempResult.finalCollapse}%`
  );

  const resultsWithCollapse = results.filter(r => r.collapseStartTemp !== 'N/A');
  let allNearTg = true;
  const deviations = [];
  for (const r of resultsWithCollapse) {
    const deviation = Math.abs(parseFloat(r.collapseStartTemp) - parseFloat(r.expectedTg));
    deviations.push(`${r.shelfTemp}°C:偏差${deviation.toFixed(1)}°C`);
    if (deviation > 25) {
      allNearTg = false;
    }
  }

  logTest(
    '2.2 塌陷起始温度在玻璃化转变温度(Tg)±25°C范围内',
    allNearTg,
    '所有塌陷起始温度与Tg偏差 ≤ 25°C',
    `偏差: ${deviations.join(', ')}`
  );

  logTest(
    '2.3 20°C搁板温度最终塌陷率 > -20°C搁板温度最终塌陷率的2倍',
    parseFloat(highTempResult.finalCollapse) > parseFloat(lowTempResult.finalCollapse) * 2,
    '20°C塌陷率 > -20°C塌陷率 × 2',
    `20°C: ${highTempResult.finalCollapse}% / -20°C: ${lowTempResult.finalCollapse}%`
  );

  const tg30 = results[0].expectedTg;
  console.log(`  30%含水量下理论Tg = ${tg30}°C`);

  return results;
}

async function runTest3_BackendSnapshotData() {
  console.log('\n' + '='.repeat(70));
  console.log('TEST 3: 后端快照数据完整性验证');
  console.log('='.repeat(70));
  console.log('假设: 快照应包含体积收缩率、温度时间序列、厚度剖面等完整数据');
  console.log('');

  try {
    console.log('  步骤1: 保存工艺参数...');
    const paramData = await apiPost('/parameters', {
      shelf_temperature: 10,
      vacuum_pressure: 50,
      initial_moisture: 75,
      sample_thickness: 15
    });
    console.log(`  参数保存成功, ID: ${paramData.id}`);

    console.log('  步骤2: 运行模拟生成数据...');
    const sim = new FreezeDryingSimulation({
      initialMoisture: 35,
      shelfTemperature: 20,
      vacuumPressure: 30,
      sampleThickness: 15
    });
    sim.start(100);
    for (let i = 0; i < 12000; i++) {
      sim.step();
    }
    const snapshotData = sim.getSnapshotData();

    console.log('  步骤3: 保存快照到后端...');
    const snapshotResult = await apiPost('/snapshots', {
      parameter_id: paramData.id,
      ...snapshotData
    });
    console.log(`  快照保存成功, ID: ${snapshotResult.id}`);

    console.log('  步骤4: 从后端读取快照...');
    const retrievedSnapshot = await apiGet(`/snapshots/${snapshotResult.id}`);

    console.log('');
    console.log('  读取到的快照字段:');
    Object.keys(retrievedSnapshot).forEach(key => {
      if (Array.isArray(retrievedSnapshot[key])) {
        console.log(`    ${key}: Array[${retrievedSnapshot[key].length}]`);
      } else if (typeof retrievedSnapshot[key] === 'number') {
        console.log(`    ${key}: ${retrievedSnapshot[key]}`);
      } else if (typeof retrievedSnapshot[key] !== 'object' && retrievedSnapshot[key] !== null) {
        console.log(`    ${key}: ${retrievedSnapshot[key]}`);
      }
    });

    console.log('');
    console.log('--- 断言 ---');

    logTest(
      '3.1 快照包含 volume_shrinkage 字段',
      retrievedSnapshot.volume_shrinkage !== undefined,
      'volume_shrinkage 字段存在',
      retrievedSnapshot.volume_shrinkage !== undefined ? `值: ${retrievedSnapshot.volume_shrinkage.toFixed(2)}%` : '字段缺失'
    );

    logTest(
      '3.2 体积收缩率 > 0 (已发生塌陷)',
      retrievedSnapshot.volume_shrinkage > 0,
      '体积收缩率 > 0',
      `${retrievedSnapshot.volume_shrinkage.toFixed(2)}%`
    );

    logTest(
      '3.3 快照包含 thickness_profile 字段 (每层厚度数据)',
      retrievedSnapshot.thickness_profile !== undefined && Array.isArray(retrievedSnapshot.thickness_profile),
      'thickness_profile 数组存在且长度=100',
      retrievedSnapshot.thickness_profile ? `长度=${retrievedSnapshot.thickness_profile.length}` : '字段缺失'
    );

    logTest(
      '3.4 thickness_profile 长度正确',
      retrievedSnapshot.thickness_profile && retrievedSnapshot.thickness_profile.length === 100,
      '长度 = 100',
      retrievedSnapshot.thickness_profile ? `${retrievedSnapshot.thickness_profile.length}` : 'N/A'
    );

    logTest(
      '3.5 快照包含 moisture_profile 字段',
      retrievedSnapshot.moisture_profile !== undefined && Array.isArray(retrievedSnapshot.moisture_profile),
      'moisture_profile 数组存在',
      retrievedSnapshot.moisture_profile ? `长度=${retrievedSnapshot.moisture_profile.length}` : '字段缺失'
    );

    logTest(
      '3.6 快照包含 temperature_profile 字段',
      retrievedSnapshot.temperature_profile !== undefined && Array.isArray(retrievedSnapshot.temperature_profile),
      'temperature_profile 数组存在',
      retrievedSnapshot.temperature_profile ? `长度=${retrievedSnapshot.temperature_profile.length}` : '字段缺失'
    );

    logTest(
      '3.7 快照包含 collapse_profile 字段',
      retrievedSnapshot.collapse_profile !== undefined && Array.isArray(retrievedSnapshot.collapse_profile),
      'collapse_profile 数组存在',
      retrievedSnapshot.collapse_profile ? `长度=${retrievedSnapshot.collapse_profile.length}` : '字段缺失'
    );

    logTest(
      '3.8 快照包含 stress_profile 字段',
      retrievedSnapshot.stress_profile !== undefined && Array.isArray(retrievedSnapshot.stress_profile),
      'stress_profile 数组存在',
      retrievedSnapshot.stress_profile ? `长度=${retrievedSnapshot.stress_profile.length}` : '字段缺失'
    );

    logTest(
      '3.9 快照包含 crust_thickness 字段',
      retrievedSnapshot.crust_thickness !== undefined,
      'crust_thickness 字段存在',
      `值: ${retrievedSnapshot.crust_thickness.toFixed(2)} mm`
    );

    logTest(
      '3.10 厚度剖面数据与塌陷程度一致 (内层塌陷更多,厚度更小;表层受硬壳约束塌陷较少)',
      checkThicknessConsistency(retrievedSnapshot),
      '内层厚度 < 表层厚度 (内层塌陷更多,表层受硬壳约束)',
      getThicknessConsistencyReport(retrievedSnapshot)
    );

    console.log('');
    console.log('  步骤5: 测试温度时间序列提取...');
    const sim2 = new FreezeDryingSimulation({
      initialMoisture: 35,
      shelfTemperature: 10,
      vacuumPressure: 30,
      sampleThickness: 15
    });
    sim2.start(100);

    const timeSeries = [];
    for (let i = 0; i < 10; i++) {
      for (let j = 0; j < 600; j++) {
        sim2.step();
      }
      const state = sim2.getState();
      timeSeries.push({
        time: state.time,
        avgTemperature: state.temperature.reduce((a, b) => a + b, 0) / state.temperature.length,
        avgCollapse: state.averageCollapse,
        volumeShrinkage: state.volumeShrinkage
      });
    }

    console.log('  温度-塌陷-收缩时间序列:');
    timeSeries.forEach((ts, idx) => {
      console.log(`    t=${ts.time.toFixed(1)}h, Tavg=${ts.avgTemperature.toFixed(1)}°C, 塌陷=${ts.avgCollapse.toFixed(1)}%, 收缩=${ts.volumeShrinkage.toFixed(1)}%`);
    });

    logTest(
      '3.11 时间序列中温度上升伴随塌陷增加',
      checkTimeSeriesCorrelation(timeSeries),
      '温度升高 → 塌陷率增加 → 体积收缩增加',
      getTimeSeriesReport(timeSeries)
    );

    return retrievedSnapshot;

  } catch (error) {
    console.log(`  ❌ 后端测试错误: ${error.message}`);
    testResults.failed++;
    testResults.details.push({
      name: '后端连接测试',
      passed: false,
      expected: 'API连接正常',
      actual: error.message
    });
    return null;
  }
}

function checkThicknessConsistency(snapshot) {
  if (!snapshot.thickness_profile || !snapshot.collapse_profile) return false;
  const surfaceThickness = snapshot.thickness_profile.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const innerThickness = snapshot.thickness_profile.slice(30, 50).reduce((a, b) => a + b, 0) / 20;
  const surfaceCollapse = snapshot.collapse_profile.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const innerCollapse = snapshot.collapse_profile.slice(30, 50).reduce((a, b) => a + b, 0) / 20;
  return innerThickness < surfaceThickness && innerCollapse > surfaceCollapse;
}

function getThicknessConsistencyReport(snapshot) {
  if (!snapshot.thickness_profile || !snapshot.collapse_profile) return '数据缺失';
  const surfaceThickness = snapshot.thickness_profile.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const innerThickness = snapshot.thickness_profile.slice(30, 50).reduce((a, b) => a + b, 0) / 20;
  const surfaceCollapse = snapshot.collapse_profile.slice(-20).reduce((a, b) => a + b, 0) / 20;
  const innerCollapse = snapshot.collapse_profile.slice(30, 50).reduce((a, b) => a + b, 0) / 20;
  return `表面平均厚度=${surfaceThickness.toFixed(6)}mm, 内层平均厚度=${innerThickness.toFixed(6)}mm; 表面塌陷=${surfaceCollapse.toFixed(2)}%, 内层塌陷=${innerCollapse.toFixed(2)}% (内层塌陷更严重→厚度更小)`;
}

function checkTimeSeriesCorrelation(series) {
  if (series.length < 2) return false;
  const first = series[0];
  const last = series[series.length - 1];
  return last.avgTemperature > first.avgTemperature &&
         last.avgCollapse > first.avgCollapse &&
         last.volumeShrinkage > first.volumeShrinkage;
}

function getTimeSeriesReport(series) {
  if (series.length < 2) return '数据不足';
  const first = series[0];
  const last = series[series.length - 1];
  return `ΔT=${(last.avgTemperature - first.avgTemperature).toFixed(1)}°C, Δ塌陷=${(last.avgCollapse - first.avgCollapse).toFixed(1)}%, Δ收缩=${(last.volumeShrinkage - first.volumeShrinkage).toFixed(1)}%`;
}

function printSummary() {
  console.log('\n' + '='.repeat(70));
  console.log('测试总结报告');
  console.log('='.repeat(70));
  console.log(`总计: ${testResults.passed + testResults.failed} 个测试`);
  console.log(`通过: ${testResults.passed} 个`);
  console.log(`失败: ${testResults.failed} 个`);
  console.log('');

  if (testResults.failed > 0) {
    console.log('失败用例明细:');
    testResults.details.filter(d => !d.passed).forEach((d, i) => {
      console.log(`  ${i + 1}. ${d.name}`);
      console.log(`     预期: ${d.expected}`);
      console.log(`     实际: ${d.actual}`);
    });
  } else {
    console.log('✅ 所有测试通过!');
  }

  console.log('');
  console.log('='.repeat(70));
}

async function main() {
  console.log('食品冻干过程塌陷模拟 - 验证测试套件');
  console.log('版本: 1.0 (Bug修复后验证)');
  console.log(`测试时间: ${new Date().toLocaleString('zh-CN')}`);

  try {
    runTest1_MoistureEffect();
    runTest2_TemperatureEffect();
    await runTest3_BackendSnapshotData();
  } catch (error) {
    console.error('测试执行错误:', error);
  }

  printSummary();

  process.exit(testResults.failed > 0 ? 1 : 0);
}

main().catch(console.error);
