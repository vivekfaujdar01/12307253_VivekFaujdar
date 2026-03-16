# Match The Model — Portfolio Rebalancer

A small full-stack app to rebalance client portfolios against a model portfolio and generate advisor recommendations.

## 🚀 What this project does
- Loads clients, model target allocations, and client holdings from SQLite.
- Calculates how much to BUY/SELL to align actual portfolio vs. target model.
- Flags non-model holdings for REVIEW.
- Saves rebalance sessions and actions for audit/history.
- Includes an HTML frontend and backend API endpoints.

## 🧱 Tech stack
- **Backend**: Node.js + Express
- **Database**: SQLite (via `better-sqlite3`)
- **Frontend**: Plain HTML/CSS/JS (no frameworks)

## ▶️ Run locally
```bash
cd "match-the-model 1/match-the-model"
npm install
node server.js
# Open http://localhost:3000
```

The repository includes `model_portfolio.db` with seed data.

## 📁 Key files
- `server.js` — Express server and API routes
- `public/index.html` — UI for selecting client, rebalance view, save history
- `model_portfolio.db` — SQLite database with `clients`, `model_funds`, `client_holdings`, `rebalance_sessions`, `rebalance_items`

## 🧠 Core rebalance logic (in plain terms)
1. Compute total portfolio value from every holding.
2. For each model fund (F001–F005):
   - current % = current value / total value
   - drift = target allocation % - current %
   - amount = abs(drift% * total value)
   - action = BUY if drift > 0, SELL if drift < 0, HOLD if ~0
3. For non-model holdings (e.g. F006/F007/F008): mark as REVIEW.
4. Summarize totals:
   - total_to_buy, total_to_sell, net cash needed.

## 🧭 API reference
### GET `/api/clients`
Returns all clients.

### GET `/api/model-funds`
Returns model funds and target allocations.

### GET `/api/holdings/:clientId`
Returns current holdings for specified client.

### GET `/api/rebalance/:clientId`
Calculates recommendations (BUY/SELL/REVIEW + amounts).

### POST `/api/save-rebalance`
Saves a rebalance session + detail items.
Body example:
```json
{
  "clientId":"C001",
  "totalValue":580000,
  "totalToBuy":200000,
  "totalToSell":120000,
  "netCashNeeded":80000,
  "status":"PENDING",
  "items":[
    {"fundId":"F001","action":"BUY","amount":84000},
    {"fundId":"F002","action":"SELL","amount":10000}
  ]
}
```

### GET `/api/history/:clientId`
Returns saved sessions and items for a client.

### PATCH `/api/history/:sessionId/status`
Update a session's status (`PENDING`, `APPLIED`, `DISMISSED`).

### PUT `/api/model-funds`
Update target model allocations (must sum to 100).

## ✅ Quick use case
1. Start server.
2. In browser, pick a client.
3. Click Rebalance to compute recommendations.
4. Save recommendations into history.
5. Optionally update model fund targets and recompute.

## 🔎 Why this is useful
This project is a simple advisor tool to standardize rebalancing decisions and record what was recommended for each client.

## 🧪 Validate via curl
```bash
curl http://localhost:3000/api/clients
curl http://localhost:3000/api/rebalance/C001
```

If you want, I can also add a **“Developer” README section** with file-by-file code map and API examples in Postman format.
