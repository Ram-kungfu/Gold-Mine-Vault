const express = require('express');
const auth = require('../middleware/auth');
const { withdrawUSDT, verifyDeposit, getPlatformWalletInfo } = require('../services/walletService');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const router = express.Router();

// Get user balance + transactions
router.get('/balance', auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    const txs = await Transaction.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(30);
    res.json({
      success: true,
      balanceUSD: user.balanceUSD,
      usdtAddress: user.usdtAddress,
      totalDeposited: user.totalDeposited,
      totalWithdrawn: user.totalWithdrawn,
      transactions: txs
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Platform deposit address (so player knows where to send USDT)
router.get('/deposit-address', auth, async (req, res) => {
  try {
    const info = await getPlatformWalletInfo();
    res.json({ success: true, ...info });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// Submit tx hash to verify deposit and credit
router.post('/deposit', auth, async (req, res) => {
  try {
    const { txHash } = req.body;
    const result = await verifyDeposit(req.userId, txHash);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Withdraw to user's USDT wallet
router.post('/withdraw', auth, async (req, res) => {
  try {
    const amountUSD = Number(req.body.amountUSD);
    let { recipientAddress } = req.body;

    if (!amountUSD || amountUSD < Number(process.env.MIN_WITHDRAW_USD || 1)) {
      return res.status(400).json({
        success: false,
        message: `Minimum withdrawal is $${process.env.MIN_WITHDRAW_USD || 1}`
      });
    }

    const user = await User.findById(req.userId);
    if (!recipientAddress) recipientAddress = user.usdtAddress;
    if (!recipientAddress) {
      return res.status(400).json({
        success: false,
        message: 'Save a USDT address first or supply one'
      });
    }

    const result = await withdrawUSDT(req.userId, amountUSD, recipientAddress);
    res.json({
      success: true,
      message: `Sent $${amountUSD} USDT to ${recipientAddress}`,
      ...result
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

module.exports = router;
