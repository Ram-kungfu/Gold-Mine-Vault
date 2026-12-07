const { computeBombIndex, randomSeed } = require('./cryptoService');
const GameRound = require('../models/GameRound');

// ============================================
// ✅ Normal Mode Multipliers (10 बॉक्स)
// ============================================
const NORMAL_MULTIPLIERS = [1.10, 1.25, 1.45, 1.70, 2.00, 2.40, 3.00, 3.80, 5.00];

// ============================================
// ✅ VIP Mode Multipliers (10 बॉक्स)
// ============================================
const VIP_MULTIPLIERS = [1.20, 1.50, 1.90, 2.50, 3.50, 5.00, 7.00, 10.00, 15.00];

// ✅ स्मार्ट रिफंड (स्टेप के हिसाब से बदलेगा ताकि आपको प्रॉफिट रहे)
function getRefundPct(step) {
  if (step <= 2) return 0.50; // 2 स्टेप तक 50% रिफंड
  if (step <= 5) return 0.40; // 5 स्टेप तक 40% रिफंड
  return 0.30;                // 5 से ज्यादा स्टेप पर 30% रिफंड
}

const MAX_STEPS = 9; // 10 बॉक्स में 1 बम, तो 9 सोने के बॉक्स

async function createRound(userId, betAmount, mode) {
  const serverSeed = randomSeed(16);
  const clientSeeds = [randomSeed(16), randomSeed(16), randomSeed(16)];
  const { bombIndex, hash } = computeBombIndex(serverSeed, clientSeeds);

  const round = await GameRound.create({
    userId,
    betAmount,
    mode: mode || 'normal',
    serverSeed,
    clientSeeds,
    hash,
    bombIndex
  });

  const multiplierTable = mode === 'vip' ? VIP_MULTIPLIERS : NORMAL_MULTIPLIERS;

  return {
    roundId: round._id.toString(),
    hash,
    mode: round.mode,
    bombIndex,
    multiplierTable
  };
}

function resolveOpen(round, selectedBox) {
  if (selectedBox < 0 || selectedBox > 9) {
    return { status: 'invalid_box' };
  }
  if (round.openedBoxes.includes(selectedBox)) {
    return { status: 'already_opened' };
  }

  // 💣 Bomb hit
  if (selectedBox === round.bombIndex) {
    const step = round.openedBoxes.length;
    const refundPct = getRefundPct(step);
    const refund = +(round.betAmount * refundPct).toFixed(2);
    
    round.hitBomb = true;
    round.payout = 0;
    round.refund = refund;
    round.finalMultiplier = 0;
    return {
      status: 'hit_bomb',
      refund,
      houseProfit: +(round.betAmount - refund).toFixed(2)
    };
  }

  // 🪙 Safe box
  round.openedBoxes.push(selectedBox);
  const step = round.openedBoxes.length;
  const multipliers = round.mode === 'vip' ? VIP_MULTIPLIERS : NORMAL_MULTIPLIERS;
  const multiplier = multipliers[step - 1];
  const currentWin = +(round.betAmount * multiplier).toFixed(2);

  // Auto-cashout अगर सारे 9 सोने के बॉक्स खुल गए
  if (round.openedBoxes.length === MAX_STEPS) {
    round.cashedOut = true;
    round.finalMultiplier = multiplier;
    round.payout = currentWin;
    return { status: 'auto_cashout', payout: currentWin, multiplier };
  }

  return {
    status: 'safe',
    openedBox: selectedBox,
    multiplier,
    currentWin,
    openedCount: round.openedBoxes.length
  };
}

function resolveCashout(round) {
  if (round.hitBomb) return { status: 'already_ended' };
  const step = round.openedBoxes.length;
  if (step === 0) return { status: 'nothing_to_cashout' };

  const multipliers = round.mode === 'vip' ? VIP_MULTIPLIERS : NORMAL_MULTIPLIERS;
  const multiplier = multipliers[step - 1];
  const payout = +(round.betAmount * multiplier).toFixed(2);
  
  round.cashedOut = true;
  round.finalMultiplier = multiplier;
  round.payout = payout;
  return { status: 'cashed_out', payout, multiplier };
}

module.exports = {
  createRound,
  resolveOpen,
  resolveCashout,
  NORMAL_MULTIPLIERS,
  VIP_MULTIPLIERS,
  getRefundPct
};
