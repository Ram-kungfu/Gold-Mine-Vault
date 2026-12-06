const express = require('express');
const auth = require('../middleware/auth');
const { getPlatformWalletInfo, sweepToColdWallet } = require('../services/walletService');
const { sweepToColdWallet: sweepFn } = require('../services/autoSweep');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const GameRound = require('../models/GameRound');

const router = express.Router();

// ⚠️ असली production में User model में `isAdmin: true` field रखें और यहाँ check करें
async function adminCheck(req, res, next) {
  try {
    const user = await User.findById(req.userId).select('username');
    if (!user) return res.status(401).json({ success: false, message: 'Unauthorized' });
    // सिर्फ env में listed admin usernames allow
    const admins = (process.env.ADMIN_USERNAMES || 'admin').split(',');
    if (!admins.includes(user.username)) {
      return res.status(403).json({ success: false, message: 'Admin access required' });
    }
    next();
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
}

// 📊 LIVE DASHBOARD DATA
router.get('/stats', auth, adminCheck, async (req, res) => {
  try {
    const walletInfo = await getPlatformWalletInfo();

    const totalUsers = await User.countDocuments();

    const depositAgg = await Transaction.aggregate([
      { $match: { type: 'deposit', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' }, count: { $sum: 1 } } }
    ]);
    const withdrawAgg = await Transaction.aggregate([
      { $match: { type: 'withdraw', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' }, count: { $sum: 1 } } }
    ]);
    const betAgg = await Transaction.aggregate([
      { $match: { type: 'bet', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' }, count: { $sum: 1 } } }
    ]);
    const winAgg = await Transaction.aggregate([
      { $match: { type: 'win', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' }, count: { $sum: 1 } } }
    ]);
    const refundAgg = await Transaction.aggregate([
      { $match: { type: 'refund', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' }, count: { $sum: 1 } } }
    ]);

    const totalBets = betAgg[0]?.total || 0;
    const totalWins = winAgg[0]?.total || 0;
    const totalRefunds = refundAgg[0]?.total || 0;

    // GROSS PROFIT = totalBets - totalWins - totalRefunds
    const grossProfit = +(totalBets - totalWins - totalRefunds).toFixed(2);
    const houseEdgePct = totalBets > 0 ? +((grossProfit / totalBets) * 100).toFixed(2) : 0;

    // Internal balance = सारे users का कुल balance (जो अभी platform के पास है)
    const balanceAgg = await User.aggregate([
      { $group: { _id: null, total: { $sum: '$balanceUSD' } } }
    ]);
    const totalInternalBalance = +(balanceAgg[0]?.total || 0).toFixed(2);

    res.json({
      success: true,
      wallet: {
        address: walletInfo.address,
        usdtBalance: walletInfo.usdtBalance
      },
      users: {
        totalUsers,
        totalInternalBalance
      },
      money: {
        totalDeposits: +(depositAgg[0]?.total || 0).toFixed(2),
        totalWithdrawals: +(withdrawAgg[0]?.total || 0).toFixed(2),
        totalBets: +totalBets.toFixed(2),
        totalWinsPaid: +totalWins.toFixed(2),
        totalRefundsPaid: +totalRefunds.toFixed(2),
        grossProfit,
        houseEdgePct
      },
      counts: {
        depositCount: depositAgg[0]?.count || 0,
        withdrawCount: withdrawAgg[0]?.count || 0,
        betCount: betAgg[0]?.count || 0,
        winCount: winAgg[0]?.count || 0
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 📜 RECENT TRANSACTIONS (all users)
router.get('/transactions', auth, adminCheck, async (req, res) => {
  try {
    const txs = await Transaction.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('userId', 'username');
    res.json({ success: true, transactions: txs });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 👥 USER LIST
router.get('/users', auth, adminCheck, async (req, res) => {
  try {
    const users = await User.find()
      .select('-password')
      .sort({ createdAt: -1 })
      .limit(200);
    res.json({ success: true, users });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 🎮 RECENT ROUNDS
router.get('/rounds', auth, adminCheck, async (req, res) => {
  try {
    const rounds = await GameRound.find()
      .sort({ createdAt: -1 })
      .limit(100)
      .populate('userId', 'username');
    res.json({ success: true, rounds });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 🧹 MANUAL SWEEP (manual trigger from dashboard)
router.post('/sweep-now', auth, adminCheck, async (req, res) => {
  try {
    const result = await sweepFn();
    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
