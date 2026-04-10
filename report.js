const contentEl = document.getElementById('content');
const metaEl = document.getElementById('meta');

function parsePrice(s) {
  if (!s || s === 'N/A') return 0;
  const m = String(s).match(/[\d,]+\.\d{2}/);
  return m ? parseFloat(m[0].replace(/,/g, '')) : 0;
}

function parseDate(s) {
  if (!s || s === 'Unknown') return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function fmt(n) {
  return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function monthKey(d) {
  return d.toLocaleString('en-US', { month: 'short', year: '2-digit' });
}

function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function render(data) {
  const orders = (data.orders || []).map((o) => ({
    ...o,
    _date: parseDate(o.order_date),
    _total: parsePrice(o.totals && o.totals.total),
  })).filter((o) => o._date);

  if (orders.length === 0) {
    contentEl.innerHTML = `
      <div class="empty">
        <div class="empty-title">No orders with valid dates</div>
        <div>The scan didn't find parseable dates in your order data. Try scanning again from walmart.com/orders.</div>
      </div>`;
    return;
  }

  orders.sort((a, b) => a._date - b._date);
  const totalSpend = orders.reduce((s, o) => s + o._total, 0);
  const avgOrder = totalSpend / orders.length;

  // Frequency
  let freqText = '\u2014';
  if (orders.length >= 2) {
    const span = (orders[orders.length - 1]._date - orders[0]._date) / (1000 * 60 * 60 * 24);
    const avgDays = span / (orders.length - 1);
    freqText = `${avgDays.toFixed(0)} days`;
  }

  // 30d vs prev 30d
  const now = Date.now();
  const d30 = 30 * 24 * 60 * 60 * 1000;
  const last30 = orders.filter((o) => now - o._date <= d30).reduce((s, o) => s + o._total, 0);
  const prev30 = orders.filter((o) => {
    const age = now - o._date;
    return age > d30 && age <= 2 * d30;
  }).reduce((s, o) => s + o._total, 0);

  let trendHtml = '<span class="stat-sub">no prior 30-day data</span>';
  if (prev30 > 0) {
    const pct = ((last30 - prev30) / prev30) * 100;
    const cls = pct >= 0 ? 'trend-up' : 'trend-down';
    const arrow = pct >= 0 ? '\u2191' : '\u2193';
    trendHtml = `<span class="stat-sub ${cls}">${arrow} ${Math.abs(pct).toFixed(0)}% vs prior 30 days</span>`;
  }

  // Monthly spend
  const monthly = {};
  orders.forEach((o) => {
    const k = monthKey(o._date);
    monthly[k] = (monthly[k] || 0) + o._total;
  });
  const monthEntries = Object.entries(monthly);
  const maxMonth = Math.max(...monthEntries.map(([, v]) => v));

  // Top items
  const itemMap = {};
  orders.forEach((o) => {
    (o.items || []).forEach((it) => {
      const name = it.name;
      if (!name) return;
      if (!itemMap[name]) itemMap[name] = { name, count: 0, spend: 0 };
      itemMap[name].count += it.quantity || 1;
      itemMap[name].spend += parsePrice(it.price);
    });
  });
  const topItems = Object.values(itemMap)
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const username = data.username && data.username !== 'Unknown' ? `${data.username} \u00b7 ` : '';
  metaEl.textContent = `${username}${orders.length} orders \u00b7 scanned ${new Date(data.scrapedAt).toLocaleString()}`;

  contentEl.innerHTML = `
    <div class="stats">
      <div class="stat-primary">
        <div class="stat-label">Total Spend</div>
        <div class="stat-value">${fmt(totalSpend)}</div>
        <div class="stat-sub">${orders.length} orders</div>
      </div>
      <div class="stat">
        <div class="stat-label">Avg Order</div>
        <div class="stat-value">${fmt(avgOrder)}</div>
        <div class="stat-sub">per purchase</div>
      </div>
      <div class="stat">
        <div class="stat-label">Last 30 Days</div>
        <div class="stat-value">${fmt(last30)}</div>
        ${trendHtml}
      </div>
      <div class="stat">
        <div class="stat-label">Frequency</div>
        <div class="stat-value">${freqText}</div>
        <div class="stat-sub">avg between orders</div>
      </div>
    </div>

    <div class="section">
      <div class="section-header">Monthly Spend</div>
      ${monthEntries.map(([m, v]) => `
        <div class="bar-row">
          <div class="name">${escapeHtml(m)}</div>
          <div class="bar-bg"><div class="bar-fill" style="width:${(v / maxMonth) * 100}%"></div></div>
          <div class="amount">${fmt(v)}</div>
        </div>
      `).join('')}
    </div>

    <div class="section">
      <div class="section-header">Most Purchased Items</div>
      ${topItems.length === 0 ? '<div class="empty">No item-level data in this scan.</div>' : `
        <table>
          <thead><tr><th>Item</th><th class="right">Qty</th><th class="right">Spent</th></tr></thead>
          <tbody>
            ${topItems.map((item, idx) => {
              const rankCls = idx === 0 ? 'rank-1' : idx < 3 ? 'rank-2' : 'rank-rest';
              return `
              <tr>
                <td><span class="rank ${rankCls}">${idx + 1}</span>${escapeHtml(item.name)}</td>
                <td class="num">${item.count}</td>
                <td class="num">${fmt(item.spend)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      `}
    </div>

    <div class="danger-zone">
      <div class="dz-text">
        <span class="dz-label">Delete local data</span>
        Remove all stored scan data and consent from this browser.
      </div>
      <button id="deleteBtn">Delete My Data</button>
    </div>
  `;

  document.getElementById('deleteBtn').addEventListener('click', async () => {
    if (!confirm('Delete all locally stored Walmart data? This cannot be undone.')) return;
    await chrome.storage.local.remove(['wmt_report_data', 'wmt_consent']);
    contentEl.innerHTML = `
      <div class="empty">
        <div class="empty-title">Data deleted</div>
        <div>All local scan data and consent have been removed.</div>
      </div>`;
    metaEl.textContent = '';
  });
}

(async () => {
  const { wmt_report_data } = await chrome.storage.local.get('wmt_report_data');
  if (!wmt_report_data) {
    contentEl.innerHTML = `
      <div class="empty">
        <div class="empty-title">No scan data yet</div>
        <div>Click the extension icon on walmart.com/orders to analyze your purchases.</div>
      </div>`;
    return;
  }
  render(wmt_report_data);
})();
