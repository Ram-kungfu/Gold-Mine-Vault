const { computeBombIndex, randomSeed } = require('./cryptoService');
const GameRound = require('../models/GameRound');

// 4 steps max since 5 boxes, 1 bomb → max 4 safe opens
const STEP_MULTIPLIERS = [1.22, 1.50, 1.95, 2.60];
const HOUSE_REFUND_PCT = 0.5; // 50% shield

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
  const alreadyOpened = round.openedBoxes.includes(selectedBox);
  if (alreadyOpened) {
    return { status: 'already_opened' };
  }

  if (selectedBox < 0 || selectedBox > 4) {
    return { status: 'invalid_box' };
  }

  // Hit the bomb
  if (selectedBox === round.bombIndex) {
    const refund = +(round.betAmount * HOUSE_REFUND_PCT).toFixed(2);
    round.hitBomb = true;
    round.payout = 0;
    round.refund = refund;
    round.finalMultiplier = 0;
    return { status: 'hit_bomb', refund };
  }

  // Safe box
  round.openedBoxes.push(selectedBox);
  const step = round.openedBoxes.length;
  const multiplier = STEP_MULTIPLIERS[step - 1];
  const currentWin = +(round.betAmount * multiplier).toFixed(2);

  // Auto-cashout if all 4 safe boxes opened
  if (round.openedBoxes.length === 4) {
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

module.exports = { createRound, resolveOpen, resolveCashout, STEP_MULTIPLIERS };
