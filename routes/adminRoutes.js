const express = require('express');
const auth = require('../middleware/auth');
const { getPlatformWalletInfo } = require('../services/walletService');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const router = express.Router();

// Simple check: only allow specific username from env or first user for now
// For production, add a role field on User.
router.get('/platform-wallet', auth, async (req, res) => {
  try {
    const info = await getPlatformWalletInfo();
    const users = await User.countDocuments();
    const deposits = await Transaction.aggregate([
      { $match: { type: 'deposit', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' } } }
    ]);
    const withdrawals = await Transaction.aggregate([
      { $match: { type: 'withdraw', status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amountUSD' } } }
    ]);
    res.json({
      success: true,
      ...info,
      totalUsers: users,
      totalDeposits: deposits[0]?.total || 0,
      totalWithdrawals: withdrawals[0]?.total || 0
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
