const FreezeDryingSimulation = require('./public/simulation.js');

const sim = new FreezeDryingSimulation({
    initialMoisture: 30,
    shelfTemperature: 20,
    vacuumPressure: 50,
    sampleThickness: 15
});

console.log('初始温度:', sim.temperature.slice(0, 5).map(t => t.toFixed(2)), '...');
console.log('初始水分:', sim.moisture.slice(0, 5).map(m => m.toFixed(1)), '...');
console.log('dz:', sim.dz);
console.log('');

sim.start(50);
console.log('speedMultiplier:', sim.speedMultiplier);
console.log('dt:', sim.dt);
console.log('actualDt:', sim.dt * sim.speedMultiplier);
console.log('');

for (let step = 0; step < 50; step++) {
    console.log(`步骤 ${step + 1}:`);
    
    const beforeTemp = [...sim.temperature];
    const beforeMoisture = [...sim.moisture];
    
    sim.step();
    
    const hasNaN = sim.temperature.some(t => isNaN(t));
    const avgTemp = sim.temperature.reduce((a, b) => a + b, 0) / sim.temperature.length;
    const maxTemp = Math.max(...sim.temperature);
    const minTemp = Math.min(...sim.temperature);
    
    console.log(`  温度范围: ${minTemp.toFixed(2)}°C ~ ${maxTemp.toFixed(2)}°C, 平均: ${avgTemp.toFixed(2)}°C`);
    console.log(`  NaN存在: ${hasNaN}`);
    console.log(`  温度前5: ${sim.temperature.slice(0, 5).map(t => t.toFixed(2)).join(', ')}`);
    console.log(`  温度后5: ${sim.temperature.slice(-5).map(t => t.toFixed(2)).join(', ')}`);
    console.log(`  水分后5: ${sim.moisture.slice(-5).map(m => m.toFixed(1)).join(', ')}`);
    console.log(`  塌陷后5: ${sim.collapse.slice(-5).map(c => c.toFixed(1)).join(', ')}`);
    console.log(`  干燥层前沿: ${sim.dryLayerFront.toFixed(2)} mm, 平均塌陷: ${sim.averageCollapse.toFixed(2)}%`);
    console.log(`  硬壳厚度: ${sim.crustThickness.toFixed(2)} mm`);
    console.log(`  时间: ${sim.time.toFixed(4)} h`);
    
    if (hasNaN) {
        console.log('  ❌ 发现NaN! 中断测试');
        for (let i = 0; i < sim.temperature.length; i++) {
            if (isNaN(sim.temperature[i])) {
                console.log(`    i=${i}: 温度=${sim.temperature[i]}, 前一步温度=${beforeTemp[i]}, 水分=${beforeMoisture[i]}`);
                if (i > 0) console.log(`      i-1温度=${beforeTemp[i-1]}`);
                if (i < sim.temperature.length - 1) console.log(`      i+1温度=${beforeTemp[i+1]}`);
                break;
            }
        }
        break;
    }
    
    console.log('');
}
