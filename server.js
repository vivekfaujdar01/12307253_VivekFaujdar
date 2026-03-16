const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');

const app = express();
const db = new Database(path.join(__dirname, 'model_portfolio.db'));

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── GET /api/clients ──────────────────────────────────────────────
app.get('/api/clients', (req, res) => {
  const clients = db.prepare('SELECT * FROM clients').all();
  res.json(clients);
});

// ── GET /api/holdings/:clientId ───────────────────────────────────
app.get('/api/holdings/:clientId', (req, res) => {
  const holdings = db.prepare(
    'SELECT * FROM client_holdings WHERE client_id = ? ORDER BY fund_id'
  ).all(req.params.clientId);
  res.json(holdings);
});

// ── GET /api/model-funds ──────────────────────────────────────────
app.get('/api/model-funds', (req, res) => {
  const funds = db.prepare('SELECT * FROM model_funds ORDER BY fund_id').all();
  res.json(funds);
});

// ── GET /api/rebalance/:clientId ──────────────────────────────────
// Core logic:
//   1. Sum all holdings (incl. non-plan funds) for totalValue
//   2. For each plan fund: drift = target_pct - current_pct
//      amount = |drift / 100 * totalValue|
//      BUY if drift > 0, SELL if drift < 0, HOLD if ~0
//   3. Non-plan funds -> REVIEW
app.get('/api/rebalance/:clientId', (req, res) => {
  const holdings = db.prepare(
    'SELECT * FROM client_holdings WHERE client_id = ?'
  ).all(req.params.clientId);

  const modelFunds = db.prepare('SELECT * FROM model_funds ORDER BY fund_id').all();

  const holdingMap = {};
  holdings.forEach(h => { holdingMap[h.fund_id] = h; });

  const planIds = new Set(modelFunds.map(f => f.fund_id));

  // IMPORTANT: total includes ALL holdings (even non-plan ones like F006, F007, F008)
  const totalValue = holdings.reduce((s, h) => s + h.current_value, 0);

  const results = [];

  // Plan funds first
  modelFunds.forEach(mf => {
    const holding = holdingMap[mf.fund_id];
    const currentValue = holding ? holding.current_value : 0;
    const currentPct = totalValue > 0 ? (currentValue / totalValue) * 100 : 0;
    const targetPct = mf.allocation_pct;
    const drift = targetPct - currentPct;
    const amount = Math.abs((drift / 100) * totalValue);

    let action;
    if (drift > 0.05)       action = 'BUY';
    else if (drift < -0.05) action = 'SELL';
    else                    action = 'HOLD';

    results.push({
      fund_id:            mf.fund_id,
      fund_name:          mf.fund_name,
      asset_class:        mf.asset_class,
      current_value:      currentValue,
      current_pct:        +currentPct.toFixed(1),
      target_pct:         targetPct,
      drift:              +drift.toFixed(1),
      action,
      amount:             +amount.toFixed(0),
      is_model_fund:      1,
      post_rebalance_pct: targetPct
    });
  });

  // Non-plan funds -> REVIEW
  holdings.forEach(h => {
    if (!planIds.has(h.fund_id)) {
      const currentPct = totalValue > 0 ? (h.current_value / totalValue) * 100 : 0;
      results.push({
        fund_id:            h.fund_id,
        fund_name:          h.fund_name,
        asset_class:        null,
        current_value:      h.current_value,
        current_pct:        +currentPct.toFixed(1),
        target_pct:         null,
        drift:              null,
        action:             'REVIEW',
        amount:             h.current_value,
        is_model_fund:      0,
        post_rebalance_pct: null
      });
    }
  });

  const totalBuy  = results.filter(r => r.action === 'BUY').reduce((s, r) => s + r.amount, 0);
  const totalSell = results.filter(r => r.action === 'SELL').reduce((s, r) => s + r.amount, 0);
  const netCash   = totalBuy - totalSell;

  res.json({ totalValue, results, totalBuy, totalSell, netCash });
});

// ── POST /api/save-rebalance ──────────────────────────────────────
app.post('/api/save-rebalance', (req, res) => {
  const { client_id, totalValue, totalBuy, totalSell, netCash, results } = req.body;

  const insertSession = db.prepare(`
    INSERT INTO rebalance_sessions
      (client_id, created_at, portfolio_value, total_to_buy, total_to_sell, net_cash_needed, status)
    VALUES (?, datetime('now','localtime'), ?, ?, ?, ?, 'PENDING')
  `);

  const insertItem = db.prepare(`
    INSERT INTO rebalance_items
      (session_id, fund_id, fund_name, action, amount,
       current_pct, target_pct, post_rebalance_pct, is_model_fund)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const runAll = db.transaction(() => {
    const info = insertSession.run(client_id, totalValue, totalBuy, totalSell, netCash);
    const sessionId = info.lastInsertRowid;
    results.forEach(r => {
      insertItem.run(
        sessionId, r.fund_id, r.fund_name, r.action, r.amount,
        r.current_pct, r.target_pct, r.post_rebalance_pct, r.is_model_fund
      );
    });
    return sessionId;
  });

  const sessionId = runAll();
  res.json({ success: true, sessionId });
});

// ── GET /api/history/:clientId ────────────────────────────────────
app.get('/api/history/:clientId', (req, res) => {
  const sessions = db.prepare(`
    SELECT * FROM rebalance_sessions
    WHERE client_id = ?
    ORDER BY created_at DESC
  `).all(req.params.clientId);

  const getItems = db.prepare(
    'SELECT * FROM rebalance_items WHERE session_id = ? ORDER BY is_model_fund DESC, fund_id'
  );

  const history = sessions.map(s => ({ ...s, items: getItems.all(s.session_id) }));
  res.json(history);
});

// ── PATCH /api/history/:sessionId/status ─────────────────────────
app.patch('/api/history/:sessionId/status', (req, res) => {
  const { status } = req.body;
  if (!['PENDING', 'APPLIED', 'DISMISSED'].includes(status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }
  db.prepare('UPDATE rebalance_sessions SET status = ? WHERE session_id = ?')
    .run(status, req.params.sessionId);
  res.json({ success: true });
});

// ── PUT /api/model-funds ──────────────────────────────────────────
app.put('/api/model-funds', (req, res) => {
  const { funds } = req.body;

  const total = funds.reduce((s, f) => s + Number(f.allocation_pct), 0);
  if (Math.abs(total - 100) > 0.01) {
    return res.status(400).json({ error: `Allocations must add up to 100%. Got ${total.toFixed(1)}%` });
  }

  const update = db.prepare('UPDATE model_funds SET allocation_pct = ? WHERE fund_id = ?');
  const runAll = db.transaction(() => {
    funds.forEach(f => update.run(Number(f.allocation_pct), f.fund_id));
  });
  runAll();
  res.json({ success: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
