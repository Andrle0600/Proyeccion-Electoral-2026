// Constantes de estilo
const COLORS = {
    SOL: '#FFD700',
    R: '#06B6D4',
    JP: '#4ADE80'
};

// Variables Globales
let records = [];
let charts = {}; // Para destruir gráficos antes de renderizar nuevos

// Elementos del DOM
const form = document.getElementById('dataForm');
const errorMsg = document.getElementById('error-message');
const tableBody = document.querySelector('#historyTable tbody');
const countRecords = document.getElementById('countRecords');
const btnClearAll = document.getElementById('btnClearAll');

const inputPorcentaje = document.getElementById('porcentaje');

// Auto-fecha al cargar
document.getElementById('fechaHora').value = new Date().toISOString().slice(0, 16);

// Inicializar persistencia
function init() {
    const saved = localStorage.getItem('electoral_records');
    if (saved) {
        records = JSON.parse(saved);
        // Asegurarnos de que las fechas sean objetos Date al usar (para ordenamiento)
        records.forEach(r => {
           r.fecha = new Date(r.fechaObj);
        });
        sortRecords();
        updateUI();
    }
}

// Guardar
function saveRecords() {
    // prepararlo para JSON
    const toSave = records.map(r => ({
        ...r,
        fechaObj: r.fecha.toISOString()
    }));
    localStorage.setItem('electoral_records', JSON.stringify(toSave));
}

// Ordenar por avance de porcentaje (o fecha como proxy si son similares)
function sortRecords() {
    records.sort((a, b) => a.porcentaje - b.porcentaje);
}

// Manejador del form
form.addEventListener('submit', (e) => {
    e.preventDefault();
    
    // Obtener valores
    const vSol = parseInt(document.getElementById('votosSol').value);
    const vR = parseInt(document.getElementById('votosR').value);
    const vJp = parseInt(document.getElementById('votosJp').value);
    const perc = parseFloat(inputPorcentaje.value);
    const fecha = new Date(document.getElementById('fechaHora').value);
    
    // Validar % mayor al máximo actual
    if (records.length > 0) {
        const maxPerc = Math.max(...records.map(r => r.porcentaje));
        if (perc < maxPerc) {
            errorMsg.textContent = `El porcentaje debe ser mayor o igual a ${maxPerc}%.`;
            errorMsg.className = 'error-visible';
            return;
        }
    }
    
    errorMsg.className = 'error-hidden';
    
    const newRecord = {
        id: Date.now(),
        fecha: fecha,
        porcentaje: perc,
        sol: vSol,
        r: vR,
        jp: vJp
    };
    
    records.push(newRecord);
    sortRecords();
    saveRecords();
    
    updateUI();
    
    // pequeño feedback visual de éxito reseteando valores pero subiendo %
    document.getElementById('porcentaje').value = '';
});

// Borrar individual
function deleteRecord(id) {
    records = records.filter(r => r.id !== id);
    saveRecords();
    updateUI();
    if(records.length === 0) errorMsg.className = 'error-hidden';
}

// Borrar todo
btnClearAll.addEventListener('click', () => {
    if (confirm('¿Estás seguro de borrar todos los datos históricos?')) {
        records = [];
        localStorage.removeItem('electoral_records');
        updateUI();
        errorMsg.className = 'error-hidden';
    }
});

function updateUI() {
    renderTable();
    calculateAndRender();
}

function renderTable() {
    countRecords.textContent = records.length;
    tableBody.innerHTML = '';
    
    records.forEach(r => {
        const tr = document.createElement('tr');
        
        const fStr = r.fecha.toLocaleString('es-PE', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit'});
        
        tr.innerHTML = `
            <td>${fStr}</td>
            <td>${r.porcentaje.toFixed(3)}%</td>
            <td class="color-sol">${r.sol.toLocaleString()}</td>
            <td class="color-r">${r.r.toLocaleString()}</td>
            <td class="color-jp">${r.jp.toLocaleString()}</td>
            <td><button class="btn-delete-row" onclick="deleteRecord(${r.id})">Borrar</button></td>
        `;
        tableBody.appendChild(tr);
    });
}

// ---- MATEMÁTICA PRINCIPAL ----

// Regresión Lineal Simple
// Devuelve { slope, intercept, predict(x), rmse }
function linearRegression(data, xKey, yKey) {
    const n = data.length;
    if (n === 0) return null;
    if (n === 1) {
        // con un solo punto no hay pendiente real, hacemos trampa asumiendo que partió de 0,0
        const slope = data[0][yKey] / data[0][xKey];
        return { slope: slope, intercept: 0, predict: (x) => slope * x, rmse: 0 };
    }

    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    data.forEach(p => {
        sumX += p[xKey];
        sumY += p[yKey];
        sumXY += p[xKey] * p[yKey];
        sumXX += p[xKey] * p[xKey];
    });

    const slope = (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;
    
    const predict = (x) => slope * x + intercept;
    
    // Calcular RMSE
    let sumErrSq = 0;
    data.forEach(p => {
        const err = p[yKey] - predict(p[xKey]);
        sumErrSq += err * err;
    });
    const rmse = Math.sqrt(sumErrSq / n);

    return { slope, intercept, predict, rmse };
}

function calculateAndRender() {
    if (records.length === 0) {
        resetDashboards();
        destroyCharts();
        return;
    }

    // Modelos para 100%
    const modelSol = linearRegression(records, 'porcentaje', 'sol');
    const modelR = linearRegression(records, 'porcentaje', 'r');
    const modelJp = linearRegression(records, 'porcentaje', 'jp');

    const proj100Sol = modelSol.predict(100);
    const proj100R = modelR.predict(100);
    const proj100Jp = modelJp.predict(100);

    // RMSE Scenarios
    // POSITIVO SOL: Sol sube +RMSE. R y JP bajan -RMSE.
    const posSol = proj100Sol + modelSol.rmse;
    const posRSolEnviroment = proj100R - modelR.rmse;
    const posJpSolEnviroment = proj100Jp - modelJp.rmse;

    // NEGATIVO SOL: Sol baja -RMSE. R y JP suben +RMSE.
    const negSol = proj100Sol - modelSol.rmse;
    const negRSolEnviroment = proj100R + modelR.rmse;
    const negJpSolEnviroment = proj100Jp + modelJp.rmse;

    // Determinar ganadores simulados
    renderCardWinner('card-tendencia', [
        {name: 'SOL', votes: proj100Sol, col: COLORS.SOL}, 
        {name: 'R', votes: proj100R, col: COLORS.R}, 
        {name: 'JP', votes: proj100Jp, col: COLORS.JP}
    ]);

    renderCardWinner('card-positivo', [
        {name: 'SOL', votes: posSol, col: COLORS.SOL}, 
        {name: 'R', votes: posRSolEnviroment, col: COLORS.R}, 
        {name: 'JP', votes: posJpSolEnviroment, col: COLORS.JP}
    ]);

    renderCardWinner('card-negativo', [
        {name: 'SOL', votes: negSol, col: COLORS.SOL}, 
        {name: 'R', votes: negRSolEnviroment, col: COLORS.R}, 
        {name: 'JP', votes: negJpSolEnviroment, col: COLORS.JP}
    ]);

    // Calcular mayor crecimiento reciente
    calculateRecentMomentum();

    // Dibujar gráficas
    renderMainChart(modelSol, modelR, modelJp);
    renderDiffCharts();
}

function renderCardWinner(cardId, results) {
    // Ordenar descendente
    results.sort((a,b) => b.votes - a.votes);
    // El primero es el ganador y de facto pasa a segunda vuelta, el segundo también.
    // Solo mostramos el 1er lugar como emblema.
    const winner = results[0];
    const second = results[1];
    
    const elem = document.querySelector(`#${cardId} .kpi-winner`);
    elem.style.color = winner.col;
    elem.innerHTML = `${winner.name} & ${second.name}`;
    
    // tooltip o desc con los votos
    document.querySelector(`#${cardId} .kpi-desc`).textContent = 
        `Pase: ${winner.name} (${Math.round(winner.votes).toLocaleString()}) y ${second.name} (${Math.round(second.votes).toLocaleString()})`;
}

function calculateRecentMomentum() {
    const cardRes = document.querySelector('#card-reciente .kpi-winner');
    const cardDesc = document.querySelector('#card-reciente .kpi-desc');

    if (records.length < 2) {
        cardRes.textContent = "---";
        cardRes.style.color = "var(--text-muted)";
        cardDesc.textContent = "Se requieren al menos 2 mediciones";
        return;
    }

    const last = records[records.length - 1];
    const prev = records[records.length - 2];

    const diffSol = last.sol - prev.sol;
    const diffR = last.r - prev.r;
    const diffJp = last.jp - prev.jp;

    const arr = [
        { name: 'SOL', diff: diffSol, col: COLORS.SOL },
        { name: 'R', diff: diffR, col: COLORS.R },
        { name: 'JP', diff: diffJp, col: COLORS.JP }
    ];

    arr.sort((a,b) => b.diff - a.diff);
    const champion = arr[0];

    cardRes.textContent = `+ ${champion.name}`;
    cardRes.style.color = champion.col;
    cardDesc.textContent = `Ganó ${champion.diff.toLocaleString()} votos en el último registro.`;
}

function resetDashboards() {
    document.querySelectorAll('.kpi-winner').forEach(el => {
        el.textContent = '---';
        el.style.color = 'var(--text-main)';
    });
    document.querySelectorAll('.kpi-desc').forEach(el => {
        el.textContent = 'Añade datos para estimar';
    });
}

function destroyCharts() {
    Object.values(charts).forEach(c => c.destroy());
    charts = {};
}

function renderMainChart(modelSol, modelR, modelJp) {
    if(charts['main']) charts['main'].destroy();
    
    const ctx = document.getElementById('chartEstimacion').getContext('2d');
    
    // Dataset Real
    const dataSol = records.map(r => ({x: r.porcentaje, y: r.sol}));
    const dataR = records.map(r => ({x: r.porcentaje, y: r.r}));
    const dataJp = records.map(r => ({x: r.porcentaje, y: r.jp}));
    
    // Dataset Proyectado (Desde el ultimo punto hasta el 100%)
    const lastX = records.length > 0 ? records[records.length - 1].porcentaje : 0;
    
    const projSol = [
        {x: lastX, y: modelSol.predict(lastX)},
        {x: 100, y: modelSol.predict(100)}
    ];
    
    const projR = [
        {x: lastX, y: modelR.predict(lastX)},
        {x: 100, y: modelR.predict(100)}
    ];
    
    const projJp = [
        {x: lastX, y: modelJp.predict(lastX)},
        {x: 100, y: modelJp.predict(100)}
    ];

    charts['main'] = new Chart(ctx, {
        type: 'scatter',
        data: {
            datasets: [
                {
                    label: 'SOL Real',
                    data: dataSol,
                    borderColor: COLORS.SOL,
                    backgroundColor: COLORS.SOL,
                    showLine: true
                },
                {
                    label: 'SOL Pred.',
                    data: projSol,
                    borderColor: COLORS.SOL,
                    showLine: true,
                    borderDash: [5, 5],
                    pointRadius: 0
                },
                {
                    label: 'R Real',
                    data: dataR,
                    borderColor: COLORS.R,
                    backgroundColor: COLORS.R,
                    showLine: true
                },
                {
                    label: 'R Pred.',
                    data: projR,
                    borderColor: COLORS.R,
                    showLine: true,
                    borderDash: [5, 5],
                    pointRadius: 0
                },
                {
                    label: 'JP Real',
                    data: dataJp,
                    borderColor: COLORS.JP,
                    backgroundColor: COLORS.JP,
                    showLine: true
                },
                {
                    label: 'JP Pred.',
                    data: projJp,
                    borderColor: COLORS.JP,
                    showLine: true,
                    borderDash: [5, 5],
                    pointRadius: 0
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            color: '#F8FAFC',
            scales: {
                x: {
                    type: 'linear',
                    title: { display: true, text: '% Escrutado', color: '#94A3B8' },
                    grid: { color: '#334155' },
                    ticks: { color: '#F8FAFC' },
                    min: records.length > 0 ? Math.floor(records[0].porcentaje) : 0,
                    max: 100
                },
                y: {
                    title: { display: true, text: 'Votos', color: '#94A3B8' },
                    grid: { color: '#334155' },
                    ticks: { color: '#F8FAFC' }
                }
            },
            plugins: {
                legend: {
                    labels: { color: '#F8FAFC' }
                }
            }
        }
    });
}

// Calcula el min/max del eje Y para los gráficos de diferencia con un margen de padding
// para que recortes pequeños (~10k-20k) sean visualmente notorios.
function getDiffAxisRange(data) {
    if (data.length === 0) return { min: -10000, max: 10000 };
    const min = Math.min(...data);
    const max = Math.max(...data);
    const spread = Math.abs(max - min) || 10000; // spread mínimo de seguridad si todos son iguales
    const padding = spread * 0.30; // 30% de margen para que las barras no lleguen al borde
    return {
        min: Math.floor(min - padding),
        max: Math.ceil(max + padding)
    };
}

function renderDiffCharts() {
    if(charts['diffR']) charts['diffR'].destroy();
    if(charts['diffJp']) charts['diffJp'].destroy();
    
    // Sort cronológico para eje de tiempo real
    const timeSorted = [...records].sort((a,b) => a.fecha - b.fecha);
    
    const labels = timeSorted.map(r => r.fecha.getHours() + ":" + String(r.fecha.getMinutes()).padStart(2, '0'));
    
    // Diferencia = Otro - SOL
    // Positivo: el rival supera a SOL. Negativo: SOL supera al rival.
    const diffR_Data  = timeSorted.map(r => r.r  - r.sol);
    const diffJp_Data = timeSorted.map(r => r.jp - r.sol);

    // Rangos dinámicos por dataset: el eje Y se recorta al rango real de los datos
    const rangeR  = getDiffAxisRange(diffR_Data);
    const rangeJp = getDiffAxisRange(diffJp_Data);

    const buildOpts = (range) => ({
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: { display: false }
        },
        scales: {
            x: {
                grid: { display: false },
                ticks: { color: '#F8FAFC' }
            },
            y: {
                min: range.min,
                max: range.max,
                grid: { color: '#334155' },
                ticks: { color: '#F8FAFC' }
            }
        }
    });

    // Chart R
    const ctxR = document.getElementById('chartDiffR').getContext('2d');
    charts['diffR'] = new Chart(ctxR, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Diferencia (R - SOL)',
                data: diffR_Data,
                backgroundColor: diffR_Data.map(v => v > 0 ? COLORS.R : COLORS.SOL)
            }]
        },
        options: buildOpts(rangeR)
    });

    // Chart JP
    const ctxJp = document.getElementById('chartDiffJp').getContext('2d');
    charts['diffJp'] = new Chart(ctxJp, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'Diferencia (JP - SOL)',
                data: diffJp_Data,
                backgroundColor: diffJp_Data.map(v => v > 0 ? COLORS.JP : COLORS.SOL)
            }]
        },
        options: buildOpts(rangeJp)
    });
}

// Inicializar app
init();
