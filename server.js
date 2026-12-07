require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const connectDB = require('./config/database');

const authRoutes = require('./routes/authRoutes');
const gameRoutes = require('./routes/gameRoutes');
const walletRoutes = require('./routes/walletRoutes');
const adminRoutes = require('./routes/adminRoutes');

const { scheduleAutoSweep } = require('./services/autoSweep');

const app = express();

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(cors());
app.use(express.static(__dirname));
app.use(express.static(path.join(__dirname, 'public'))); 

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 100 });
const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 120 });

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/game', apiLimiter, gameRoutes);
app.use('/api/wallet', apiLimiter, walletRoutes);
app.use('/api/admin', apiLimiter, adminRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

app.use((err, req, res, next) => {
  console.error('[ERROR]', err);
  res.status(err.status || 500).json({ success: false, message: err.message || 'Server error' });
});

async function start() {
  await connectDB();

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`🚀 Gold Mine Vault running on http://localhost:${PORT}`);
    console.log(`🎮 Game:      http://localhost:${PORT}/index.html`);
    console.log(`👑 Admin:     http://localhost:${PORT}/admin.html`);
  });

  // ⏰ Auto-sweep schedule (रोज़ 2:00 AM)
  if (process.env.COLD_WALLET_ADDRESS && process.env.ADMIN_PRIVATE_KEY) {
    scheduleAutoSweep(2, 0);
    console.log('✅ Auto-sweep scheduler active (daily 2:00 AM)');
  } else {
    console.log('⚠️  Auto-sweep DISABLED — set COLD_WALLET_ADDRESS in .env');
  }
}

// ... (पुराना कोड)

const { startDepositListener } = require('./services/cryptoListener');

async function start() {
  await connectDB();

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`🚀 Gold Mine Vault running on http://localhost:${PORT}`);
  });

  // ✅ बैकग्राउंड जॉब शुरू करें
  startDepositListener();
}

start();


