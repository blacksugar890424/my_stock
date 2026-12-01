// 儲存於 localStorage 的鍵值
const STORAGE_KEY = 'my_stock_assets_v1';

// 狀態資料
let assets = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];

// DOM 元素參考
const elSymbol = document.getElementById('stockSymbol');
const elName = document.getElementById('stockName');
const elPrice = document.getElementById('stockPrice');
const elShares = document.getElementById('stockShares');
const elStatus = document.getElementById('statusMsg');

const btnSearch = document.getElementById('btnSearch');
const btnAddAsset = document.getElementById('btnAddAsset');
const btnRefreshAll = document.getElementById('btnRefreshAll');
const btnCalculate = document.getElementById('btnCalculate');

const elTotalValue = document.getElementById('totalAssetValue');
const elTotalCount = document.getElementById('totalAssetCount');
const elAssetTableBody = document.getElementById('assetTableBody');

const elInitialPrincipal = document.getElementById('initialPrincipal');
const elMonthlyContribution = document.getElementById('monthlyContribution');
const elAnnualRate = document.getElementById('annualRate');
const elProjectionTableBody = document.getElementById('projectionTableBody');

// 格式化數字為千分位
function formatCurrency(num) {
    return Number(num).toLocaleString('zh-TW', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
    });
}

// 顯示狀態提示
function setStatus(msg, isError = false) {
    elStatus.textContent = msg;
    elStatus.style.color = isError ? '#ef4444' : '#2563eb';
}

// 取得過去 N 天的 YYYY-MM-DD 日期字串
function getPastDateString(daysAgo) {
    const date = new Date();
    date.setDate(date.getDate() - daysAgo);
    return date.toISOString().split('T')[0];
}

// 查詢台股（使用 FinMind 開放資料 API，支援原生 CORS、免代理、穩定快速）
async function fetchTaiwanStock(code) {
    const cleanCode = code.replace(/\.TWO?$/i, '');
    const startDate = getPastDateString(10); // 抓取近10天資料，避開週末與連假

    // 1. 並行查詢「股票中文名稱」與「最新收盤價」
    const infoUrl = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo&data_id=${cleanCode}`;
    const priceUrl = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=${cleanCode}&start_date=${startDate}`;

    const [infoRes, priceRes] = await Promise.all([
        fetch(infoUrl),
        fetch(priceUrl)
    ]);

    if (!infoRes.ok || !priceRes.ok) {
        throw new Error('台股資料庫連線失敗');
    }

    const infoJson = await infoRes.json();
    const priceJson = await priceRes.json();

    if (!priceJson.data || priceJson.data.length === 0) {
        throw new Error(`找不到台股代碼 ${cleanCode}`);
    }

    // 取得最新一筆交易日的收盤價
    const latestRecord = priceJson.data[priceJson.data.length - 1];
    const stockName = (infoJson.data && infoJson.data.length > 0) 
        ? infoJson.data[0].stock_name 
        : cleanCode;

    return {
        symbol: cleanCode,
        name: stockName,
        price: latestRecord.close,
        date: latestRecord.date
    };
}

// 查詢美股（使用 Finnhub 免費公開沙盒/展示金鑰，支援原生 CORS）
async function fetchUSStock(symbol) {
    const cleanSymbol = symbol.trim().toUpperCase();
    // 使用公開測試 Token 查詢即時報價
    const token = 'sandbox_c8k2v2aad3ift3b8c0g0'; 
    const quoteUrl = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(cleanSymbol)}&token=${token}`;

    const res = await fetch(quoteUrl);
    if (!res.ok) {
        throw new Error(`無法查詢美股 ${cleanSymbol}`);
    }

    const data = await res.json();
    // Finnhub 的 c 代表 Current price (現價)，pc 代表 Previous close (昨收)
    const price = data.c || data.pc;

    if (!price || price <= 0) {
        throw new Error(`找不到美股代碼 ${cleanSymbol}`);
    }

    return {
        symbol: cleanSymbol,
        name: cleanSymbol,
        price: price
    };
}

// 統一查詢入口（自動判斷台股或美股）
async function fetchStockQuote(rawSymbol) {
    const clean = rawSymbol.trim().toUpperCase();
    if (/^\d{4,6}[A-Z]?(\.TWO?)?$/.test(clean)) {
        return await fetchTaiwanStock(clean);
    } else {
        return await fetchUSStock(clean);
    }
}

// 1. 查詢按鈕事件
btnSearch.addEventListener('click', async () => {
    const symbol = elSymbol.value.trim();
    if (!symbol) {
        setStatus('請先輸入股票代碼！', true);
        return;
    }

    btnSearch.disabled = true;
    setStatus('正在查詢股價...');

    try {
        const quote = await fetchStockQuote(symbol);
        elSymbol.value = quote.symbol;
        elName.value = quote.name;
        elPrice.value = quote.price;
        const dateNote = quote.date ? `（報價日期：${quote.date}）` : '';
        setStatus(`查詢成功：${quote.name} - ${quote.price} ${dateNote}`);
    } catch (err) {
        setStatus(`${err.message}（您仍可手動輸入名稱與價格）`, true);
    } finally {
        btnSearch.disabled = false;
    }
});

// 2. 新增資產按鈕事件
btnAddAsset.addEventListener('click', () => {
    const symbol = elSymbol.value.trim().toUpperCase();
    const name = elName.value.trim() || symbol;
    const price = parseFloat(elPrice.value);
    const shares = parseFloat(elShares.value);

    if (!symbol || isNaN(price) || price <= 0 || isNaN(shares) || shares <= 0) {
        setStatus('請完整填寫有效的代碼、單價與股數！', true);
        return;
    }

    const existingIndex = assets.findIndex(item => item.symbol === symbol);
    if (existingIndex > -1) {
        assets[existingIndex].shares += shares;
        assets[existingIndex].price = price;
        assets[existingIndex].name = name;
    } else {
        assets.push({ symbol, name, price, shares });
    }

    saveAndRender();
    setStatus(`已將 ${name} (${shares} 股) 加入資產！`);

    elSymbol.value = '';
    elName.value = '';
    elPrice.value = '';
    elShares.value = '';
});

// 刪除單筆資產
window.deleteAsset = function(index) {
    if (confirm(`確定要刪除 ${assets[index].name} 嗎？`)) {
        assets.splice(index, 1);
        saveAndRender();
    }
};

// 3. 更新全部股價
btnRefreshAll.addEventListener('click', async () => {
    if (assets.length === 0) return;
    btnRefreshAll.disabled = true;
    btnRefreshAll.textContent = '更新中...';

    for (let i = 0; i < assets.length; i++) {
        try {
            const quote = await fetchStockQuote(assets[i].symbol);
            assets[i].price = quote.price;
            assets[i].name = quote.name;
        } catch (e) {
            console.warn(`更新 ${assets[i].symbol} 失敗`, e);
        }
    }

    saveAndRender();
    btnRefreshAll.disabled = false;
    btnRefreshAll.textContent = '🔄 更新全部股價';
});

// 儲存資料並重新渲染畫面
function saveAndRender() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(assets));
    renderAssets();
}

// 渲染資產總覽表格
function renderAssets() {
    elAssetTableBody.innerHTML = '';
    let totalValue = 0;

    assets.forEach(item => {
        totalValue += item.price * item.shares;
    });

    elTotalValue.textContent = `$ ${formatCurrency(totalValue)}`;
    elTotalCount.textContent = `${assets.length} 檔`;

    elInitialPrincipal.value = Math.round(totalValue);
    calculateProjection();

    if (assets.length === 0) {
        elAssetTableBody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#64748b;">尚無資產資料，請從上方新增</td></tr>`;
        return;
    }

    assets.forEach((item, index) => {
        const marketValue = item.price * item.shares;
        const ratio = totalValue > 0 ? ((marketValue / totalValue) * 100).toFixed(1) : 0;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><strong>${item.symbol}</strong></td>
            <td>${item.name}</td>
            <td>${formatCurrency(item.price)}</td>
            <td>${formatCurrency(item.shares)}</td>
            <td><strong>$ ${formatCurrency(marketValue)}</strong></td>
            <td>${ratio}%</td>
            <td><button class="btn-danger" onclick="deleteAsset(${index})">刪除</button></td>
        `;
        elAssetTableBody.appendChild(tr);
    });
}

// 4. 計算未來 1~10 年複利估算
function calculateProjection() {
    const principal = parseFloat(elInitialPrincipal.value) || 0;
    const monthly = parseFloat(elMonthlyContribution.value) || 0;
    const annualRate = (parseFloat(elAnnualRate.value) || 0) / 100;
    const monthlyRate = annualRate / 12;

    elProjectionTableBody.innerHTML = '';

    let currentTotal = principal;
    let totalInvested = principal;

    for (let year = 1; year <= 10; year++) {
        for (let m = 1; m <= 12; m++) {
            currentTotal = (currentTotal + monthly) * (1 + monthlyRate);
            totalInvested += monthly;
        }

        const totalProfit = currentTotal - totalInvested;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>第 ${year} 年</td>
            <td>$ ${formatCurrency(Math.round(totalInvested))}</td>
            <td><strong>$ ${formatCurrency(Math.round(currentTotal))}</strong></td>
            <td class="text-success">+ $ ${formatCurrency(Math.round(totalProfit))}</td>
        `;
        elProjectionTableBody.appendChild(tr);
    }
}

btnCalculate.addEventListener('click', calculateProjection);

// 網頁載入時初始化畫面
renderAssets();