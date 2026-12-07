const express = require('express');
const User = require('../models/User');
const GameRound = require('../models/GameRound');
const Transaction = require('../models/Transaction');
const auth = require('../middleware/auth');
const { createRound, resolveOpen, resolveCashout } = require('../services/gameEngine');

const router = express.Router();

// ==========================================
// 1. Start a new game round (Normal/VIP)
// ==========================================
router.post('/start', auth, async (req, res) => {
  try {
    const betAmount = Number(req.body.betAmount);
    const mode = req.body.mode || 'normal'; // ✅ Normal या VIP

    if (!betAmount || betAmount < 0.10) {
      return res.status(400).json({ success: false, message: 'Minimum bet is $0.10' });
    }
    
    // VIP मोड में कम से कम $1 का बेट ज़रूरी है
    if (mode === 'vip' && betAmount < 1) {
      return res.status(400).json({ success: false, message: 'VIP mode requires minimum $1 bet' });
    }

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    if (user.balanceUSD < betAmount) {
      return res.status(400).json({ success: false, message: 'Insufficient balance' });
    }

    // 5 मिनट से पुराना राउंड अपने आप खत्म माना जाएगा
    const activeRound = await GameRound.findOne({
      userId: user._id,
      cashedOut: false,
      hitBomb: false,
      createdAt: { $gte: new Date(Date.now() - 1 * 60 * 1000) }
    });
    if (activeRound) {
      return res.status(400).json({
        success: false,
        message: 'You have an unfinished round. Finish it first.',
        roundId: activeRound._id
      });
    }

    // बेट काटें
    user.balanceUSD = +(user.balanceUSD - betAmount).toFixed(2);
    user.totalBets += 1;
    await user.save();

    await Transaction.create({
      userId: user._id,
      type: 'bet',
      amountUSD: betAmount,
      status: 'success'
    });

    // राउंड बनाएं (mode पास करें)
    const roundInfo = await createRound(user._id, betAmount, mode);

    res.json({
      success: true,
      round: {
        roundId: roundInfo.roundId,
        hash: roundInfo.hash,
        mode: roundInfo.mode,
        multiplierTable: roundInfo.multiplierTable
      },
      balance: user.balanceUSD
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 2. Open a vault box
// ==========================================
router.post('/open', auth, async (req, res) => {
  try {
    const { roundId, boxIndex } = req.body;
    const box = Number(boxIndex);
    if (!roundId || isNaN(box)) {
      return res.status(400).json({ success: false, message: 'roundId and boxIndex required' });
    }

    const round = await GameRound.findOne({ _id: roundId, userId: req.userId });
    if (!round) return res.status(404).json({ success: false, message: 'Round not found' });
    if (round.hitBomb || round.cashedOut) {
      return res.status(400).json({ success: false, message: 'Round already ended' });
    }

    const result = resolveOpen(round, box);
    const user = await User.findById(req.userId);

    if (result.status === 'already_opened' || result.status === 'invalid_box') {
      return res.status(400).json({ success: false, message: result.status });
    }

    // 💣 Bomb Hit (हारने पर रेफरल कमीशन)
    if (result.status === 'hit_bomb') {
      user.balanceUSD = +(user.balanceUSD + result.refund).toFixed(2);
      await user.save();
      await round.save();

      // ✅ ऑटोमैटिक रेफरल कमीशन (सिर्फ हारने पर 5%)
      if (user.referredBy) {
        const commission = result.houseProfit * 0.05; // 5% कमीशन
        if (commission > 0) {
          const referrer = await User.findById(user.referredBy);
          if (referrer) {
            referrer.balanceUSD = +(referrer.balanceUSD + commission).toFixed(2);
            referrer.referralEarnings = +(referrer.referralEarnings + commission).toFixed(2);
            await referrer.save();

            await Transaction.create({
              userId: referrer._id,
              type: 'deposit',
              amountUSD: commission,
              status: 'success',
              note: `रेफरल कमीशन (${user.username} हारा)`
            });
          }
        }
      }

      await Transaction.create({
        userId: user._id,
        type: 'refund',
        amountUSD: result.refund,
        status: 'success',
        note: 'Shield refund'
      });

      return res.json({
        success: true,
        hitBomb: true,
        bombIndex: round.bombIndex,
        refund: result.refund,
        balance: user.balanceUSD,
        proof: {
          serverSeed: round.serverSeed,
          clientSeeds: round.clientSeeds,
          hash: round.hash
        }
      });
    }

    // 🪙 Auto Cashout (सारे बॉक्स खुलने पर)
    if (result.status === 'auto_cashout') {
      user.balanceUSD = +(user.balanceUSD + result.payout).toFixed(2);
      user.totalWins += 1;
      await user.save();
      await round.save();

      await Transaction.create({
        userId: user._id,
        type: 'win',
        amountUSD: result.payout,
        status: 'success',
        note: `Auto cashout at ${result.multiplier}x`
      });

      return res.json({
        success: true,
        autoCashout: true,
        payout: result.payout,
        multiplier: result.multiplier,
        balance: user.balanceUSD,
        bombIndex: round.bombIndex,
        proof: {
          serverSeed: round.serverSeed,
          clientSeeds: round.clientSeeds,
          hash: round.hash
        }
      });
    }

    // Safe open (not final)
    await round.save();
    return res.json({
      success: true,
      opened: true,
      openedBox: box,
      multiplier: result.multiplier,
      currentWin: result.currentWin,
      openedCount: result.openedCount
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 3. Cash out (मैन्युअल निकासी)
// ==========================================
router.post('/cashout', auth, async (req, res) => {
  try {
    const { roundId } = req.body;
    const round = await GameRound.findOne({ _id: roundId, userId: req.userId });
    if (!round) return res.status(404).json({ success: false, message: 'Round not found' });
    if (round.hitBomb || round.cashedOut) {
      return res.status(400).json({ success: false, message: 'Round already ended' });
    }

    const result = resolveCashout(round);
    if (result.status === 'nothing_to_cashout') {
      return res.status(400).json({ success: false, message: 'Open at least one box first' });
    }
    if (result.status === 'already_ended') {
      return res.status(400).json({ success: false, message: 'Round already ended' });
    }

    const user = await User.findById(req.userId);
    user.balanceUSD = +(user.balanceUSD + result.payout).toFixed(2);
    user.totalWins += 1;
    await user.save();
    await round.save();

    await Transaction.create({
      userId: user._id,
      type: 'win',
      amountUSD: result.payout,
      status: 'success',
      note: `Manual cashout at ${result.multiplier}x`
    });

    res.json({
      success: true,
      payout: result.payout,
      multiplier: result.multiplier,
      balance: user.balanceUSD,
      bombIndex: round.bombIndex,
      proof: {
        serverSeed: round.serverSeed,
        clientSeeds: round.clientSeeds,
        hash: round.hash
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 4. History (गेम हिस्ट्री)
// ==========================================
router.get('/history', auth, async (req, res) => {
  try {
    const rounds = await GameRound.find({ userId: req.userId })
      .sort({ createdAt: -1 })
      .limit(30)
      .select('-serverSeed -clientSeeds');
    res.json({ success: true, rounds });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==========================================
// 5. Online Users Count (लाइव यूज़र्स)
// ==========================================
router.get('/online', async (req, res) => {
  try {
    const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000);
    const activeUsers = await GameRound.distinct('userId', {
      createdAt: { $gte: fifteenMinsAgo }
    });

    let count = activeUsers.length;
    count = count + 45; // थोड़ा बढ़ा हुआ नंबर ताकि गेम भरा-भरा लगे

    res.json({ success: true, onlineUsers: count });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
