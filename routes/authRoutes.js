const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Transaction = require('../models/Transaction'); // ✅ रेफरल बोनस के लिए ज़रूरी
const auth = require('../middleware/auth');

const router = express.Router();

function signToken(id) {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });
}

// ==========================================
// 1. Register (नया यूज़र और रेफरल बोनस)
// ==========================================
router.post('/register', async (req, res) => {
  try {
    const { username, password, usdtAddress, referralCode } = req.body;

    if (!username || !password || !usdtAddress) {
      return res.status(400).json({ success: false, message: 'Username, password, and USDT address required' });
    }
    if (username.length < 3 || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Username min 3 chars, password min 6 chars' });
    }

    const exists = await User.findOne({ username });
    if (exists) return res.status(400).json({ success: false, message: 'Username already taken' });

    // यूनिक रेफरल कोड बनाएं (जैसे: RAMBHAI1234)
    const myReferralCode = username.toUpperCase().slice(0, 6) + Math.floor(1000 + Math.random() * 9000);

    let referrerId = null;
    let bonusForNewUser = 0;

    // अगर किसी ने रेफरल कोड डाला है
    if (referralCode) {
      const referrer = await User.findOne({ referralCode: referralCode.toUpperCase() });
      if (referrer) {
        referrerId = referrer._id;
        bonusForNewUser = 0.20; // नए यूज़र को $0.20 बोनस
        
        // रेफर करने वाले को तुरंत $0.30 बोनस दें
        referrer.balanceUSD = +(referrer.balanceUSD + 0.30).toFixed(2);
        referrer.referralEarnings = +(referrer.referralEarnings + 0.30).toFixed(2);
        await referrer.save();

        await Transaction.create({
          userId: referrer._id,
          type: 'deposit',
          amountUSD: 0.30,
          status: 'success',
          note: `रेफरल बोनस (${username} जॉइन हुआ)`
        });
      }
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({
      username,
      password: hashed,
      usdtAddress,
      referralCode: myReferralCode,
      referredBy: referrerId,
      balanceUSD: bonusForNewUser // नए यूज़र को बोनस
    });

    if (bonusForNewUser > 0) {
      await Transaction.create({
        userId: user._id,
        type: 'deposit',
        amountUSD: bonusForNewUser,
        status: 'success',
        note: `जॉइनिंग बोनस`
      });
    }

    const token = signToken(user._id.toString());
    res.json({
      success: true,
      token,
      user: { 
        id: user._id, 
        username: user.username, 
        balanceUSD: user.balanceUSD, 
        usdtAddress: user.usdtAddress, 
        referralCode: user.referralCode 
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 2. Login (लॉगिन)
// ==========================================
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username });
    if (!user) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ success: false, message: 'Invalid credentials' });

    const token = signToken(user._id.toString());
    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        balanceUSD: user.balanceUSD,
        usdtAddress: user.usdtAddress,
        referralCode: user.referralCode // ✅ रेफरल कोड भी भेजें
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 3. Get Current User (मेरा प्रोफाइल)
// ==========================================
router.get('/me', auth, async (req, res) => {
  try {
    let user = await User.findById(req.userId).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    // ✅ अगर पुराने यूज़र के पास रेफरल कोड नहीं है, तो अपने आप बना दें
    if (!user.referralCode) {
      const newCode = user.username.toUpperCase().slice(0, 6) + Math.floor(1000 + Math.random() * 9000);
      user.referralCode = newCode;
      await user.save();
    }

    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 4. Update Wallet Address (USDT एड्रेस अपडेट)
// ==========================================
router.put('/wallet-address', auth, async (req, res) => {
  try {
    const { usdtAddress } = req.body;
    if (!/^0x[a-fA-F0-9]{40}$/.test(usdtAddress)) {
      return res.status(400).json({ success: false, message: 'Invalid BEP-20 address' });
    }
    const user = await User.findByIdAndUpdate(
      req.userId,
      { usdtAddress },
      { new: true }
    ).select('-password');
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
