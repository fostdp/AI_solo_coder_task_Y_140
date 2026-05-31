const API_BASE = 'http://localhost:5000/api';

let simulation;
let animationId;
let currentParameterId = null;
let collapseStartTemp = null;
let volumeShrinkageHistory = [];
let collapseTemperatureTimeseries = [];

const canvas = document.getElementById('simulationCanvas');
const ctx = canvas.getContext('2d');
const tempChartCanvas = document.getElementById('tempChart');
const tempChartCtx = tempChartCanvas.getContext('2d');
const collapseChartCanvas = document.getElementById('collapseChart');
const collapseChartCtx = collapseChartCanvas.getContext('2d');

const elements = {
    shelfTemp: document.getElementById('shelfTemp'),
    shelfTempValue: document.getElementById('shelfTempValue'),
    vacuum: document.getElementById('vacuum'),
    vacuumValue: document.getElementById('vacuumValue'),
    initialMoisture: document.getElementById('initialMoisture'),
    initialMoistureValue: document.getElementById('initialMoistureValue'),
    sampleThickness: document.getElementById('sampleThickness'),
    sampleThicknessValue: document.getElementById('sampleThicknessValue'),
    simSpeed: document.getElementById('simSpeed'),
    simSpeedValue: document.getElementById('simSpeedValue'),
    startBtn: document.getElementById('startBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    resetBtn: document.getElementById('resetBtn'),
    snapshotBtn: document.getElementById('snapshotBtn'),
    refreshSnapshotsBtn: document.getElementById('refreshSnapshotsBtn'),
    simTime: document.getElementById('simTime'),
    dryThickness: document.getElementById('dryThickness'),
    avgCollapse: document.getElementById('avgCollapse'),
    volumeShrinkage: document.getElementById('volumeShrinkage'),
    rehydration: document.getElementById('rehydration'),
    statusBadge: document.getElementById('statusBadge'),
    snapshotList: document.getElementById('snapshotList')
};

function initSimulation() {
    const params = getCurrentParams();
    simulation = new FreezeDryingSimulation(params);
    collapseStartTemp = null;
    volumeShrinkageHistory = [];
    collapseTemperatureTimeseries = [];
    updateSliderDisplays();
    updateStatusDisplay();
    render();
    loadSnapshots();
}

function getCurrentParams() {
    return {
        shelfTemperature: parseFloat(elements.shelfTemp.value),
        vacuumPressure: parseFloat(elements.vacuum.value),
        initialMoisture: parseFloat(elements.initialMoisture.value),
        sampleThickness: parseFloat(elements.sampleThickness.value)
    };
}

function updateSliderDisplays() {
    elements.shelfTempValue.textContent = `${elements.shelfTemp.value}°C`;
    elements.vacuumValue.textContent = `${elements.vacuum.value} Pa`;
    elements.initialMoistureValue.textContent = `${elements.initialMoisture.value}%`;
    elements.sampleThicknessValue.textContent = `${elements.sampleThickness.value} mm`;
    elements.simSpeedValue.textContent = `${elements.simSpeed.value}x`;
}

function updateStatusDisplay() {
    const state = simulation.getState();
    elements.simTime.textContent = state.time.toFixed(1) + ' h';
    elements.dryThickness.textContent = state.dryLayerFront.toFixed(1) + ' mm';
    elements.avgCollapse.textContent = state.averageCollapse.toFixed(1) + '%';
    elements.rehydration.textContent = state.rehydrationCapacity.toFixed(1) + '%';
    if (elements.volumeShrinkage) {
        elements.volumeShrinkage.textContent = state.volumeShrinkage.toFixed(1) + '%';
    }
}

function setStatusBadge(status) {
    elements.statusBadge.className = 'value status-badge ' + status;
    const labels = {
        ready: '就绪',
        running: '运行中',
        paused: '已暂停',
        completed: '已完成'
    };
    elements.statusBadge.textContent = labels[status] || status;
}

function temperatureToColor(temp) {
    const minTemp = -50;
    const maxTemp = 30;
    const normalized = Math.max(0, Math.min(1, (temp - minTemp) / (maxTemp - minTemp)));

    const colors = [
        { pos: 0, r: 44, g: 123, b: 182 },
        { pos: 0.25, r: 116, g: 173, b: 209 },
        { pos: 0.5, r: 171, g: 217, b: 233 },
        { pos: 0.75, r: 253, g: 174, b: 97 },
        { pos: 1, r: 215, g: 48, b: 39 }
    ];

    for (let i = 0; i < colors.length - 1; i++) {
        if (normalized >= colors[i].pos && normalized <= colors[i+1].pos) {
            const t = (normalized - colors[i].pos) / (colors[i+1].pos - colors[i].pos);
            const r = Math.round(colors[i].r + t * (colors[i+1].r - colors[i].r));
            const g = Math.round(colors[i].g + t * (colors[i+1].g - colors[i].g));
            const b = Math.round(colors[i].b + t * (colors[i+1].b - colors[i].b));
            return `rgb(${r}, ${g}, ${b})`;
        }
    }
    return 'rgb(171, 217, 233)';
}

function collapseToColor(collapse) {
    const normalized = Math.max(0, Math.min(1, collapse / 60));
    const r = Math.round(200 + normalized * 55);
    const g = Math.round(230 - normalized * 180);
    const b = Math.round(230 - normalized * 180);
    return `rgb(${r}, ${g}, ${b})`;
}

function render() {
    const state = simulation.getState();
    const width = canvas.width;
    const height = canvas.height;

    ctx.clearRect(0, 0, width, height);

    const padding = 60;
    const sampleWidth = width - padding * 2;
    const sampleHeight = height - padding * 2;
    const sampleX = padding;
    const sampleY = padding;

    drawBackground(ctx, width, height);
    drawSampleContainer(ctx, sampleX, sampleY, sampleWidth, sampleHeight);

    const gridPoints = state.gridPoints;
    const segmentHeight = sampleHeight / gridPoints;

    for (let i = 0; i < gridPoints; i++) {
        const temp = state.temperature[i];
        const collapse = state.collapse[i];
        const moisture = state.moisture[i];

        const y = sampleY + i * segmentHeight;
        const collapseOffset = (collapse / 100) * 25;
        const segmentWidth = sampleWidth - collapseOffset * 2;
        const segmentX = sampleX + collapseOffset;

        const gradient = ctx.createLinearGradient(segmentX, 0, segmentX + segmentWidth, 0);
        gradient.addColorStop(0, temperatureToColor(temp - 2));
        gradient.addColorStop(0.5, temperatureToColor(temp));
        gradient.addColorStop(1, temperatureToColor(temp + 2));

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.roundRect(segmentX, y, segmentWidth, segmentHeight + 1, 2);
        ctx.fill();

        if (collapse > 2 && i % 5 === 0) {
            const shrinkGradient = ctx.createLinearGradient(0, y, 0, y + segmentHeight);
            shrinkGradient.addColorStop(0, 'rgba(244, 67, 54, 0.0)');
            shrinkGradient.addColorStop(0.5, `rgba(244, 67, 54, ${collapse / 200})`);
            shrinkGradient.addColorStop(1, 'rgba(244, 67, 54, 0.0)');
            ctx.fillStyle = shrinkGradient;
            ctx.fillRect(segmentX, y, segmentWidth, segmentHeight + 1);
        }

        if (moisture < 30 && i % 10 === 0) {
            drawPoreStructure(ctx, segmentX, y, segmentWidth, segmentHeight, collapse);
        }
    }

    drawCollapseDeformation(ctx, state, sampleX, sampleY, sampleWidth, sampleHeight);
    drawDryLayerBoundary(ctx, state.dryLayerFront, state.sampleThickness,
                         sampleX, sampleY, sampleWidth, sampleHeight);
    drawTemperatureGradient(ctx, state.temperature, sampleX, sampleY, sampleWidth, sampleHeight);
    drawCollapseOverlay(ctx, state, sampleX, sampleY, sampleWidth, sampleHeight);
    drawAxes(ctx, sampleX, sampleY, sampleWidth, sampleHeight, state.sampleThickness);
    drawShelf(ctx, sampleX, sampleY, sampleWidth, state.shelfTemperature);

    updateStatusDisplay();
    drawCharts(state);
}

function drawCollapseDeformation(ctx, state, x, y, w, h) {
    const gridPoints = state.gridPoints;
    const segmentHeight = h / gridPoints;
    const baseX = x + w;

    ctx.strokeStyle = 'rgba(244, 67, 54, 0.6)';
    ctx.lineWidth = 3;
    ctx.beginPath();

    for (let i = 0; i < gridPoints; i++) {
        const collapse = state.collapse[i];
        const offset = (collapse / 100) * 25;
        const px = baseX - offset;
        const py = y + i * segmentHeight + segmentHeight / 2;

        if (i === 0) {
            ctx.moveTo(px, py);
        } else {
            ctx.lineTo(px, py);
        }
    }
    ctx.stroke();

    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = 'rgba(244, 67, 54, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(baseX, y);
    ctx.lineTo(baseX, y + h);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#f44336';
    ctx.font = 'bold 11px Segoe UI';
    ctx.textAlign = 'left';
    ctx.fillText('← 塌陷变形轮廓', baseX + 5, y + 15);
}

function drawCollapseOverlay(ctx, state, x, y, w, h) {
    const gridPoints = state.gridPoints;
    const segmentHeight = h / gridPoints;
    const colThreshold = 10;

    let hasCollapseRegion = false;
    for (let i = 0; i < gridPoints; i++) {
        if (state.collapse[i] > colThreshold) {
            hasCollapseRegion = true;
            break;
        }
    }

    if (!hasCollapseRegion) return;

    for (let i = 0; i < gridPoints; i++) {
        const collapse = state.collapse[i];
        if (collapse > colThreshold) {
            const py = y + i * segmentHeight;
            const collapseOffset = (collapse / 100) * 25;
            const segW = w - collapseOffset * 2;
            const segX = x + collapseOffset;

            const alpha = Math.min(0.4, (collapse - colThreshold) / 150);
            const colGradient = ctx.createLinearGradient(segX, 0, segX + segW, 0);
            colGradient.addColorStop(0, `rgba(255, 87, 34, 0)`);
            colGradient.addColorStop(0.5, `rgba(255, 87, 34, ${alpha})`);
            colGradient.addColorStop(1, `rgba(255, 87, 34, 0)`);

            ctx.fillStyle = colGradient;
            ctx.fillRect(segX, py, segW, segmentHeight + 1);
        }
    }

    const maxCollapse = Math.max(...state.collapse);
    if (maxCollapse > colThreshold) {
        let maxIdx = 0;
        for (let i = 0; i < gridPoints; i++) {
            if (state.collapse[i] === maxCollapse) { maxIdx = i; break; }
        }

        const labelY = y + maxIdx * segmentHeight + segmentHeight / 2;
        const offset = (maxCollapse / 100) * 25;
        const labelX = x + w - offset - 60;

        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.roundRect(labelX - 5, labelY - 12, 70, 22, 4);
        ctx.fill();

        ctx.fillStyle = '#d84315';
        ctx.font = 'bold 10px Segoe UI';
        ctx.textAlign = 'center';
        ctx.fillText(`最大塌陷 ${maxCollapse.toFixed(0)}%`, labelX + 30, labelY + 3);
    }
}

function drawBackground(ctx, width, height) {
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, '#e8f4f8');
    gradient.addColorStop(1, '#f0f5fa');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
}

function drawSampleContainer(ctx, x, y, w, h) {
    ctx.strokeStyle = '#8ba5c4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 5, w + 10, h + 10, 8);
    ctx.stroke();

    ctx.fillStyle = 'rgba(139, 165, 196, 0.1)';
    ctx.fill();
}

function drawPoreStructure(ctx, x, y, w, h, collapse) {
    const poreSize = Math.max(2, 8 * (1 - collapse / 100));
    ctx.fillStyle = `rgba(255, 255, 255, ${0.3 - collapse / 300})`;

    for (let j = 0; j < 3; j++) {
        const px = x + Math.random() * w;
        const py = y + Math.random() * h;
        ctx.beginPath();
        ctx.arc(px, py, poreSize * Math.random(), 0, Math.PI * 2);
        ctx.fill();
    }
}

function drawDryLayerBoundary(ctx, dryFront, totalThickness, x, y, w, h) {
    const dryFraction = dryFront / totalThickness;
    const boundaryY = y + dryFraction * h;

    ctx.strokeStyle = '#ff9800';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(x, boundaryY);
    ctx.lineTo(x + w, boundaryY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#ff9800';
    ctx.font = 'bold 12px Segoe UI';
    ctx.textAlign = 'right';
    ctx.fillText('升华界面', x - 10, boundaryY + 4);
}

function drawTemperatureGradient(ctx, temperatures, x, y, w, h) {
    const numIsotherms = 5;
    const tempRange = [-40, -20, 0, 10, 25];

    for (const targetTemp of tempRange) {
        for (let i = 0; i < temperatures.length - 1; i++) {
            const t1 = temperatures[i];
            const t2 = temperatures[i + 1];

            if ((t1 - targetTemp) * (t2 - targetTemp) < 0) {
                const fraction = (targetTemp - t1) / (t2 - t1);
                const isoY = y + ((i + fraction) / temperatures.length) * h;

                ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
                ctx.lineWidth = 1.5;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.moveTo(x, isoY);
                ctx.lineTo(x + w, isoY);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = temperatureToColor(targetTemp);
                ctx.beginPath();
                ctx.arc(x + w + 8, isoY, 5, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = 'rgba(255,255,255,0.8)';
                ctx.lineWidth = 1;
                ctx.stroke();

                ctx.fillStyle = '#555';
                ctx.font = '10px Segoe UI';
                ctx.textAlign = 'left';
                ctx.fillText(`${targetTemp}°C`, x + w + 18, isoY + 3);
                break;
            }
        }
    }
}

function drawAxes(ctx, x, y, w, h, thickness) {
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(x - 30, y);
    ctx.lineTo(x - 30, y + h);
    ctx.stroke();

    ctx.fillStyle = '#555';
    ctx.font = '11px Segoe UI';
    ctx.textAlign = 'center';
    ctx.fillText('0 mm', x - 40, y + 5);
    ctx.fillText(`${thickness} mm`, x - 40, y + h - 5);

    for (let i = 1; i < 5; i++) {
        const markY = y + (i / 5) * h;
        ctx.beginPath();
        ctx.moveTo(x - 35, markY);
        ctx.lineTo(x - 25, markY);
        ctx.stroke();
        ctx.fillText(`${(thickness * i / 5).toFixed(0)}`, x - 40, markY + 3);
    }

    ctx.save();
    ctx.translate(x - 50, y + h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.fillText('深度 (mm)', 0, 0);
    ctx.restore();

    ctx.font = 'bold 14px Segoe UI';
    ctx.fillStyle = '#333';
    ctx.textAlign = 'center';
    ctx.fillText('食品冻干样品截面 (温度梯度 + 塌陷变形)', x + w / 2, y - 20);
}

function drawShelf(ctx, x, y, w, temp) {
    const gradient = ctx.createLinearGradient(x, y - 40, x, y - 10);
    gradient.addColorStop(0, temperatureToColor(temp));
    gradient.addColorStop(1, temperatureToColor(temp - 5));

    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 35, w + 10, 25, 4);
    ctx.fill();

    ctx.strokeStyle = '#666';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = 'white';
    ctx.font = 'bold 11px Segoe UI';
    ctx.textAlign = 'center';
    ctx.fillText(`搁板 ${temp}°C`, x + w / 2, y - 18);
}

function drawCharts(state) {
    drawTemperatureChart(tempChartCtx, tempChartCanvas, state);
    drawCollapseChart(collapseChartCtx, collapseChartCanvas, state);
}

function drawTemperatureChart(chartCtx, chartCanvas, state) {
    const width = chartCanvas.width;
    const height = chartCanvas.height;

    chartCtx.clearRect(0, 0, width, height);

    const padding = { top: 10, right: 10, bottom: 25, left: 40 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    chartCtx.strokeStyle = '#e0e0e0';
    chartCtx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
        const y = padding.top + (i / 4) * chartH;
        chartCtx.beginPath();
        chartCtx.moveTo(padding.left, y);
        chartCtx.lineTo(width - padding.right, y);
        chartCtx.stroke();
    }

    const temps = state.temperature;
    const minTemp = -50;
    const maxTemp = 30;

    chartCtx.beginPath();
    chartCtx.strokeStyle = '#667eea';
    chartCtx.lineWidth = 2;

    for (let i = 0; i < temps.length; i++) {
        const x = padding.left + (i / temps.length) * chartW;
        const y = padding.top + chartH - ((temps[i] - minTemp) / (maxTemp - minTemp)) * chartH;

        if (i === 0) {
            chartCtx.moveTo(x, y);
        } else {
            chartCtx.lineTo(x, y);
        }
    }
    chartCtx.stroke();

    chartCtx.fillStyle = 'rgba(102, 126, 234, 0.1)';
    chartCtx.lineTo(padding.left + chartW, padding.top + chartH);
    chartCtx.lineTo(padding.left, padding.top + chartH);
    chartCtx.closePath();
    chartCtx.fill();

    chartCtx.fillStyle = '#666';
    chartCtx.font = '10px Segoe UI';
    chartCtx.textAlign = 'right';

    for (let i = 0; i <= 4; i++) {
        const temp = minTemp + (maxTemp - minTemp) * (1 - i / 4);
        const y = padding.top + (i / 4) * chartH;
        chartCtx.fillText(`${temp.toFixed(0)}°`, padding.left - 5, y + 3);
    }

    chartCtx.textAlign = 'center';
    chartCtx.fillText('深度 →', width / 2, height - 5);
}

function drawCollapseChart(chartCtx, chartCanvas, state) {
    const width = chartCanvas.width;
    const height = chartCanvas.height;

    chartCtx.clearRect(0, 0, width, height);

    const padding = { top: 10, right: 10, bottom: 25, left: 40 };
    const chartW = width - padding.left - padding.right;
    const chartH = height - padding.top - padding.bottom;

    chartCtx.strokeStyle = '#e0e0e0';
    chartCtx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
        const y = padding.top + (i / 4) * chartH;
        chartCtx.beginPath();
        chartCtx.moveTo(padding.left, y);
        chartCtx.lineTo(width - padding.right, y);
        chartCtx.stroke();
    }

    const collapses = state.collapse;

    chartCtx.beginPath();
    chartCtx.strokeStyle = '#f44336';
    chartCtx.lineWidth = 2;

    for (let i = 0; i < collapses.length; i++) {
        const x = padding.left + (i / collapses.length) * chartW;
        const y = padding.top + chartH - (collapses[i] / 100) * chartH;

        if (i === 0) {
            chartCtx.moveTo(x, y);
        } else {
            chartCtx.lineTo(x, y);
        }
    }
    chartCtx.stroke();

    chartCtx.fillStyle = 'rgba(244, 67, 54, 0.15)';
    chartCtx.lineTo(padding.left + chartW, padding.top + chartH);
    chartCtx.lineTo(padding.left, padding.top + chartH);
    chartCtx.closePath();
    chartCtx.fill();

    chartCtx.fillStyle = '#666';
    chartCtx.font = '10px Segoe UI';
    chartCtx.textAlign = 'right';

    for (let i = 0; i <= 4; i++) {
        const collapse = 100 * (1 - i / 4);
        const y = padding.top + (i / 4) * chartH;
        chartCtx.fillText(`${collapse.toFixed(0)}%`, padding.left - 5, y + 3);
    }

    chartCtx.textAlign = 'center';
    chartCtx.fillText('深度 →', width / 2, height - 5);
}

function trackTimeseries() {
    if (!simulation.isRunning) return;

    const state = simulation.getState();
    const avgTemp = state.temperature.reduce((a, b) => a + b, 0) / state.temperature.length;
    const avgMoisture = state.moisture.reduce((a, b) => a + b, 0) / state.moisture.length;

    if (collapseStartTemp === null && state.averageCollapse > 2) {
        collapseStartTemp = avgTemp;
    }

    const maxCollapseTemp = Math.max(...state.temperature.filter((_, i) => state.collapse[i] > 5));

    volumeShrinkageHistory.push({
        time: state.time,
        volume_shrinkage: state.volumeShrinkage,
        avg_collapse: state.averageCollapse
    });

    collapseTemperatureTimeseries.push({
        time: state.time,
        avg_temperature: avgTemp,
        avg_collapse: state.averageCollapse,
        max_collapse_temp: isFinite(maxCollapseTemp) ? maxCollapseTemp : 0,
        collapse_start_temp: collapseStartTemp || 0
    });

    if (volumeShrinkageHistory.length > 200) {
        volumeShrinkageHistory.shift();
        collapseTemperatureTimeseries.shift();
    }
}

function animate() {
    if (simulation.isRunning) {
        for (let i = 0; i < 5; i++) {
            simulation.step();
        }

        trackTimeseries();

        if (simulation.isComplete()) {
            simulation.pause();
            setStatusBadge('completed');
            elements.startBtn.disabled = true;
            elements.pauseBtn.disabled = true;
            saveSnapshot();
            saveTimeseries();
        }
    }

    render();
    animationId = requestAnimationFrame(animate);
}

async function saveParameters() {
    const params = getCurrentParams();
    try {
        const response = await fetch(`${API_BASE}/parameters`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(params)
        });
        const data = await response.json();
        if (data.success) {
            currentParameterId = data.id;
        }
    } catch (error) {
        console.error('保存参数失败:', error);
    }
}

async function saveSnapshot() {
    if (!currentParameterId) {
        await saveParameters();
    }

    const snapshotData = simulation.getSnapshotData();
    const snapshot = {
        parameter_id: currentParameterId,
        ...snapshotData
    };

    try {
        const response = await fetch(`${API_BASE}/snapshots`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(snapshot)
        });
        const data = await response.json();
        if (data.success) {
            loadSnapshots();
            showToast('快照保存成功！');
        }
    } catch (error) {
        console.error('保存快照失败:', error);
        showToast('保存失败，请检查服务器连接', true);
    }
}

async function saveTimeseries() {
    if (!currentParameterId) return;

    const state = simulation.getState();
    const avgTemp = state.temperature.reduce((a, b) => a + b, 0) / state.temperature.length;
    const avgMoisture = state.moisture.reduce((a, b) => a + b, 0) / state.moisture.length;

    const maxCollapseTemp = Math.max(
        ...state.temperature.map((t, i) => state.collapse[i] > 5 ? t : -100)
    );

    const tsData = {
        parameter_id: currentParameterId,
        simulation_time: state.time,
        avg_temperature: avgTemp,
        avg_moisture: avgMoisture,
        avg_collapse: state.averageCollapse,
        volume_shrinkage: state.volumeShrinkage,
        dry_layer_thickness: state.dryLayerFront,
        crust_thickness: state.crustThickness,
        rehydration_capacity: state.rehydrationCapacity,
        max_collapse_temp: isFinite(maxCollapseTemp) && maxCollapseTemp > -50 ? maxCollapseTemp : 0,
        collapse_start_temp: collapseStartTemp || 0,
        temperature_profile_snapshot: [...state.temperature],
        collapse_profile_snapshot: [...state.collapse],
        volume_shrinkage_history: volumeShrinkageHistory,
        collapse_temperature_timeseries: collapseTemperatureTimeseries
    };

    try {
        const response = await fetch(`${API_BASE}/timeseries`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(tsData)
        });
        const data = await response.json();
        if (data.success) {
            console.log('时间序列保存成功, ID:', data.id);
        }
    } catch (error) {
        console.error('保存时间序列失败:', error);
    }
}

async function loadSnapshots() {
    try {
        const response = await fetch(`${API_BASE}/snapshots`);
        const snapshots = await response.json();

        if (snapshots.length === 0) {
            elements.snapshotList.innerHTML = '<p class="empty-text">暂无快照记录</p>';
            return;
        }

        elements.snapshotList.innerHTML = snapshots.map(snap => `
            <div class="snapshot-item" data-id="${snap.id}">
                <div class="snapshot-info">
                    <div class="snapshot-time">${new Date(snap.created_at).toLocaleString('zh-CN')}</div>
                    <div class="snapshot-meta">
                        ${snap.simulation_time.toFixed(1)}h | 塌陷: ${snap.average_collapse.toFixed(1)}% | 收缩: ${(snap.volume_shrinkage || 0).toFixed(1)}% | 复水: ${snap.rehydration_capacity.toFixed(1)}%
                    </div>
                </div>
                <button class="snapshot-delete" data-id="${snap.id}">删除</button>
            </div>
        `).join('');

        document.querySelectorAll('.snapshot-item').forEach(item => {
            item.addEventListener('click', (e) => {
                if (!e.target.classList.contains('snapshot-delete')) {
                    loadSnapshot(parseInt(item.dataset.id));
                }
            });
        });

        document.querySelectorAll('.snapshot-delete').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteSnapshot(parseInt(btn.dataset.id));
            });
        });
    } catch (error) {
        console.error('加载快照失败:', error);
    }
}

async function loadSnapshot(id) {
    try {
        const response = await fetch(`${API_BASE}/snapshots/${id}`);
        const snapshot = await response.json();

        simulation.loadSnapshot(snapshot);
        setStatusBadge('paused');
        elements.startBtn.disabled = false;
        elements.pauseBtn.disabled = true;
        render();
        showToast('快照已加载');
    } catch (error) {
        console.error('加载快照失败:', error);
    }
}

async function deleteSnapshot(id) {
    try {
        await fetch(`${API_BASE}/snapshots/${id}`, { method: 'DELETE' });
        loadSnapshots();
        showToast('快照已删除');
    } catch (error) {
        console.error('删除快照失败:', error);
    }
}

function showToast(message, isError = false) {
    const toast = document.createElement('div');
    toast.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 15px 25px;
        background: ${isError ? '#f44336' : '#4caf50'};
        color: white;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.2);
        z-index: 10000;
        font-weight: 500;
        animation: slideIn 0.3s ease;
    `;
    toast.textContent = message;

    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideIn {
            from { transform: translateX(100%); opacity: 0; }
            to { transform: translateX(0); opacity: 1; }
        }
        @keyframes slideOut {
            from { transform: translateX(0); opacity: 1; }
            to { transform: translateX(100%); opacity: 0; }
        }
    `;
    document.head.appendChild(style);

    document.body.appendChild(toast);

    setTimeout(() => {
        toast.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 2500);
}

elements.shelfTemp.addEventListener('input', () => {
    updateSliderDisplays();
    simulation.updateParameters({ shelfTemperature: parseFloat(elements.shelfTemp.value) });
    if (!simulation.isRunning) render();
});

elements.vacuum.addEventListener('input', () => {
    updateSliderDisplays();
    simulation.updateParameters({ vacuumPressure: parseFloat(elements.vacuum.value) });
    if (!simulation.isRunning) render();
});

elements.initialMoisture.addEventListener('input', () => {
    updateSliderDisplays();
    if (!simulation.isRunning) {
        simulation.updateParameters({ initialMoisture: parseFloat(elements.initialMoisture.value) });
        simulation.reset();
        render();
    }
});

elements.sampleThickness.addEventListener('input', () => {
    updateSliderDisplays();
    if (!simulation.isRunning) {
        simulation.updateParameters({ sampleThickness: parseFloat(elements.sampleThickness.value) });
        simulation.reset();
        render();
    }
});

elements.simSpeed.addEventListener('input', updateSliderDisplays);

elements.startBtn.addEventListener('click', async () => {
    await saveParameters();
    simulation.start(parseFloat(elements.simSpeed.value));
    setStatusBadge('running');
    elements.startBtn.disabled = true;
    elements.pauseBtn.disabled = false;
    elements.initialMoisture.disabled = true;
    elements.sampleThickness.disabled = true;
});

elements.pauseBtn.addEventListener('click', () => {
    simulation.pause();
    setStatusBadge('paused');
    elements.startBtn.disabled = false;
    elements.pauseBtn.disabled = true;
});

elements.resetBtn.addEventListener('click', () => {
    simulation.reset();
    setStatusBadge('ready');
    elements.startBtn.disabled = false;
    elements.pauseBtn.disabled = true;
    elements.initialMoisture.disabled = false;
    elements.sampleThickness.disabled = false;
    currentParameterId = null;
    collapseStartTemp = null;
    volumeShrinkageHistory = [];
    collapseTemperatureTimeseries = [];
    render();
});

elements.snapshotBtn.addEventListener('click', saveSnapshot);
elements.refreshSnapshotsBtn.addEventListener('click', loadSnapshots);

if (!ctx.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function(x, y, w, h, r) {
        if (w < 2 * r) r = w / 2;
        if (h < 2 * r) r = h / 2;
        this.beginPath();
        this.moveTo(x + r, y);
        this.arcTo(x + w, y, x + w, y + h, r);
        this.arcTo(x + w, y + h, x, y + h, r);
        this.arcTo(x, y + h, x, y, r);
        this.arcTo(x, y, x + w, y, r);
        this.closePath();
        return this;
    };
}

initSimulation();
animate();
