const { ethers } = require('ethers');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

// अगर आप .env में COLD_WALLET_ADDRESS और HOT_WALLET_THRESHOLD_USDT डालेंगे तो यह चलेगा
const USDT_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function decimals() view returns (uint8)'
];

const BNB_ABI = [];

function getProvider() {
  return new ethers.JsonRpcProvider(process.env.BSC_RPC_URL);
}

function getHotWallet() {
  return new ethers.Wallet(process.env.ADMIN_PRIVATE_KEY, getProvider());
}

function getUsdtContract(signerOrProvider) {
  return new ethers.Contract(
    process.env.USDT_CONTRACT_ADDRESS,
    USDT_ABI,
    signerOrProvider
  );
}

/**
 * Auto-Sweep: Hot wallet से excess USDT को Cold wallet में भेजना।
 *
 * Logic:
 *  - Hot wallet में जितना USDT है, उसमें से KEEP_AMOUNT_USDT छोड़कर बाकी सब cold wallet में भेजो
 *  - KEEP_AMOUNT_USDT = daily withdrawals के लिए पर्याप्त (default: 50 USDT)
 *  - Cold wallet address .env में COLD_WALLET_ADDRESS से आता है
 */
async function sweepToColdWallet() {
  const coldAddress = process.env.COLD_WALLET_ADDRESS;
  const keepAmountUSD = Number(process.env.KEEP_IN_HOT_WALLET_USDT || 50);
  const minSweepUSD = Number(process.env.MIN_SWEEP_USDT || 10);

  if (!coldAddress || !/^0x[a-fA-F0-9]{40}$/.test(coldAddress)) {
    console.log('[AUTO-SWEEP] ⏭️  Skipped — COLD_WALLET_ADDRESS not configured');
    return { skipped: true, reason: 'No cold wallet address' };
  }

  try {
    const hotWallet = getHotWallet();
    const usdt = getUsdtContract(hotWallet);
    const decimals = await usdt.decimals();

    const hotBalanceWei = await usdt.balanceOf(hotWallet.address);
    const hotBalance = Number(ethers.formatUnits(hotBalanceWei, decimals));

    console.log(`[AUTO-SWEEP] Hot wallet balance: ${hotBalance.toFixed(2)} USDT`);

    if (hotBalance <= keepAmountUSD + minSweepUSD) {
      console.log(`[AUTO-SWEEP] ⏭️  Below threshold (keep: ${keepAmountUSD}, min sweep: ${minSweepUSD})`);
      return { skipped: true, reason: 'Below threshold', hotBalance };
    }

    const sweepAmount = +(hotBalance - keepAmountUSD).toFixed(2);
    const sweepWei = ethers.parseUnits(sweepAmount.toFixed(2), decimals);

    console.log(`[AUTO-SWEEP] 🚀 Sweeping ${sweepAmount} USDT to ${coldAddress}`);

    const tx = await usdt.transfer(coldAddress, sweepWei);
    console.log(`[AUTO-SWEEP] Tx submitted: ${tx.hash}`);
    const receipt = await tx.wait(1);

    console.log(`[AUTO-SWEEP] ✅ Confirmed in block ${receipt.blockNumber}`);
    return {
      success: true,
      sweptUSD: sweepAmount,
      txHash: tx.hash,
      keptUSD: keepAmountUSD,
      coldAddress
    };
  } catch (err) {
    console.error('[AUTO-SWEEP] ❌ Error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Schedule auto-sweep to run daily at given hour (24h format).
 * Default: 2:00 AM local time.
 */
function scheduleAutoSweep(hour = 2, minute = 0) {
  const scheduleNext = () => {
    const now = new Date();
    const next = new Date();
    next.setHours(hour, minute, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    const delay = next.getTime() - now.getTime();

    console.log(`[AUTO-SWEEP] ⏰ Next sweep at ${next.toLocaleString()}`);

    setTimeout(async () => {
      console.log('[AUTO-SWEEP] ⏱️  Running scheduled sweep...');
      await sweepToColdWallet();
      scheduleNext(); // अगले दिन के लिए फिर से set
    }, delay);
  };

  scheduleNext();
}

module.exports = { sweepToColdWallet, scheduleAutoSweep };
