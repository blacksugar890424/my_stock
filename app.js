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

// 多重代理抓取器（防止單一公共代理掛掉）
async function fetchWithFallback(targetUrl) {
    const proxies = [
        url => `https://corsproxy.io/?${encodeURIComponent(url)}`,
        url => `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(url)}`,
        url => `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`
    ];

    for (const makeProxyUrl of proxies) {
        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 6000); // 6秒超時自動換下一個代理

            const response = await fetch(makeProxyUrl(targetUrl), { signal: controller.signal });
            clearTimeout(timeoutId);

            if (response.ok) {
                return await response.json();
            }
        } catch (err) {
            console.warn('代理節點失敗，切換下一個備援...', err);
        }
    }
    throw new Error('所有報價伺服器連線逾時，請稍後再試或手動輸入');
}

// 查詢台股（串接證交所 TWSE 官方即時 API，自動判斷上市 tse / 上櫃 otc）
async function fetchTaiwanStock(code) {
    const cleanCode = code.replace(/\.TWO?$/i, '');
    const twseUrl = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_${cleanCode}.tw|otc_${cleanCode}.tw&json=1&delay=0`;
    
    const data = await fetchWithFallback(twseUrl);
    if (!data || !data.msgArray || data.msgArray.length === 0) {
        throw new Error(`找不到台股代碼 ${cleanCode}`);
    }

    // 過濾出有效資料（有股票名稱 n 的項目）
    const info = data.msgArray.find(item => item.n && item.c === cleanCode);
    if (!info) {
        throw new Error(`找不到台股代碼 ${cleanCode}`);
    }

    // 證交所即時成交價為 z，若盤前或無成交（顯示 '-'）則改取昨收價 y
    let price = parseFloat(info.z);
    if (isNaN(price) || price <= 0) {
        price = parseFloat(info.y);
    }

    if (isNaN(price) || price <= 0) {
        throw new Error(`無法取得 ${info.n} 的有效價格`);
    }

    return {
        symbol: cleanCode,
        name: info.n,
        price: price
    };
}

// 查詢美股（透過 Yahoo Finance API）
async function fetchUSStock(symbol) {
    const cleanSymbol = symbol.trim().toUpperCase();
    const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?interval=1d&range=1d`;
    
    const data = await fetchWithFallback(yahooUrl);
    if (!data.chart || !data.chart.result || data.chart.result.length === 0) {
        throw new Error(`找不到美股代碼 ${cleanSymbol}`);
    }

    const meta = data.chart.result[0].meta;
    return {
        symbol: meta.symbol,
        name: meta.shortName || meta.longName || meta.symbol,
        price: meta.regularMarketPrice
    };
}

// 統一查詢入口（自動判斷台股或美股）
async function fetchStockQuote(rawSymbol) {
    const clean = rawSymbol.trim().toUpperCase();
    // 判斷是否為台股（4~6碼數字開頭，或結尾帶 .TW / .TWO）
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
    setStatus('正在查詢即時股價（自動切換備援線路）...');

    try {
        const quote = await fetchStockQuote(symbol);
        elSymbol.value = quote.symbol;
        elName.value = quote.name;
        elPrice.value = quote.price;
        setStatus(`查詢成功：${quote.name} (${quote.price})`);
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

    // 檢查是否已存在相同代碼，若有則累加股數並更新單價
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

    // 清空輸入框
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

    // 同步更新下方試算器的「初始本金」並重新計算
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
        // 每年 12 個月按月複利計算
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