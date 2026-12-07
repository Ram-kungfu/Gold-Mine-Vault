const express = require('express');
const auth = require('../middleware/auth');
const { withdrawUSDT, verifyDeposit, getPlatformWalletInfo } = require('../services/walletService');
const { ethers } = require('ethers'); // ✅ यूनिक एड्रेस के लिए जोड़ा गया
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const router = express.Router();

// 1. Get user balance + transactions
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

// 2. Platform deposit address (so player knows where to send USDT)
router.get('/deposit-address', auth, async (req, res) => {
  try {
    const info = await getPlatformWalletInfo();
    res.json({ success: true, ...info });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// 3. Submit tx hash to verify deposit and credit (Manual Entry)
router.post('/generate-deposit', auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    // ✅ यूज़र का बेस अमाउंट लें (डिफ़ॉल्ट 10 डॉलर)
    const baseAmount = Number(req.body.baseAmount) || 10;
    
    if (baseAmount < 1) {
      return res.status(400).json({ success: false, message: 'Minimum deposit is $1' });
    }

    // यूनिक सेंट जोड़ें (जैसे $10.25 या $100.87)
    const uniqueCents = Math.floor(Math.random() * 99) + 1; 
    const uniqueAmount = +(baseAmount + (uniqueCents / 100)).toFixed(2);

    // पुराने pending डिपॉजिट हटाएं
    user.pendingDeposits = user.pendingDeposits.filter(d => d.status === 'confirmed');

    // नया यूनिक अमाउंट सेव करें
    user.pendingDeposits.push({
      amountUSD: uniqueAmount,
      status: 'pending',
      createdAt: new Date()
    });
    await user.save();

    const adminWallet = new ethers.Wallet(process.env.ADMIN_PRIVATE_KEY);
    
    res.json({
      success: true,
      depositAddress: adminWallet.address,
      amountUSD: uniqueAmount,
      message: `कृपया बिल्कुल $${uniqueAmount.toFixed(2)} USDT (BEP-20) भेजें। 1 मिनट में आपका बैलेंस अपने आप जुड़ जाएगा।`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
// 4. Withdraw to user's USDT wallet (Unlimited, Min $1)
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

// ✅ 5. नया रास्ता: यूनिक अमाउंट जनरेट करना (Auto Deposit के लिए)
router.post('/generate-deposit', auth, async (req, res) => {
  try {
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    // यूनिक अमाउंट बनाएं (जैसे $10.00 से $15.99 के बीच)
    const baseAmount = 1; 
    const uniqueCents = Math.floor(Math.random() * 99) + 1; 
    const uniqueAmount = baseAmount + (uniqueCents / 100);

    // अगर यूज़र के पहले से pending डिपॉजिट हैं, तो उन्हें रिफ्रेश कर दें
    // ताकि वे पुराने यूनिक अमाउंट से कन्फ्यूज न हों
    user.pendingDeposits = user.pendingDeposits.filter(d => d.status === 'confirmed');

    // इसे यूज़र के pendingDeposits में सेव करें
    user.pendingDeposits.push({
      amountUSD: uniqueAmount,
      status: 'pending',
      createdAt: new Date()
    });
    await user.save();

    // एडमिन का एड्रेस निकालें (जहाँ पैसे भेजने हैं)
    const adminWallet = new ethers.Wallet(process.env.ADMIN_PRIVATE_KEY);
    
    res.json({
      success: true,
      depositAddress: adminWallet.address,
      amountUSD: uniqueAmount,
      message: `कृपया बिल्कुल $${uniqueAmount.toFixed(2)} USDT (BEP-20) भेजें। 1 मिनट में आपका बैलेंस अपने आप जुड़ जाएगा।`
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
