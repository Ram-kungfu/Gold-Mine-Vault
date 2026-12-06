const { computeBombIndex, randomSeed } = require('./cryptoService');
const GameRound = require('../models/GameRound');

// ============================================
// ✅ FIXED MULTIPLIERS — Platform हमेशा profit में
// ============================================
// Math verification (Step 1):
//   80% win × 1.15x = 0.92
//   20% loss × 0.30 refund = 0.06
//   Expected payout = 0.98 → House Edge = 2%
// (बाकी steps पर और ज़्यादा margin — औसत 3-5% गारंटीड)
const STEP_MULTIPLIERS = [1.15, 1.40, 1.75, 2.20];

// हारने पर सिर्फ 30% refund (बाकी 70% = House Profit)
const HOUSE_REFUND_PCT = 0.30;

// Max 4 steps (5 boxes, 1 bomb = max 4 safe opens)
const MAX_STEPS = 4;

async function createRound(userId, betAmount) {
  const serverSeed = randomSeed(16);
  const clientSeeds = [randomSeed(16), randomSeed(16), randomSeed(16)];
  const { bombIndex, hash } = computeBombIndex(serverSeed, clientSeeds);

  const round = await GameRound.create({
    userId,
    betAmount,
    serverSeed,
    clientSeeds,
    hash,
    bombIndex
  });

  return {
    roundId: round._id.toString(),
    hash,
    bombIndex,
    multiplierTable: STEP_MULTIPLIERS
  };
}

function resolveOpen(round, selectedBox) {
  if (selectedBox < 0 || selectedBox > 4) {
    return { status: 'invalid_box' };
  }
  if (round.openedBoxes.includes(selectedBox)) {
    return { status: 'already_opened' };
  }

  // 💣 Bomb hit — player हारा, platform को profit
  if (selectedBox === round.bombIndex) {
    const refund = +(round.betAmount * HOUSE_REFUND_PCT).toFixed(2);
    round.hitBomb = true;
    round.payout = 0;
    round.refund = refund;
    round.finalMultiplier = 0;
    return {
      status: 'hit_bomb',
      refund,
      houseProfit: +(round.betAmount - refund).toFixed(2) // ← यही platform की कमाई
    };
  }

  // 🪙 Safe box
  round.openedBoxes.push(selectedBox);
  const step = round.openedBoxes.length;
  const multiplier = STEP_MULTIPLIERS[step - 1];
  const currentWin = +(round.betAmount * multiplier).toFixed(2);

  // Auto-cashout अगर सारे 4 safe boxes खुल गए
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

  const multiplier = STEP_MULTIPLIERS[step - 1];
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
  STEP_MULTIPLIERS,
  HOUSE_REFUND_PCT
};
