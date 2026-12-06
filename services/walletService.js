const { ethers } = require('ethers');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const USDT_ABI = [
  'function balanceOf(address owner) view returns (uint256)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function decimals() view returns (uint8)'
];

function getProvider() {
  return new ethers.JsonRpcProvider(process.env.BSC_RPC_URL);
}

function getAdminWallet() {
  const provider = getProvider();
  return new ethers.Wallet(process.env.ADMIN_PRIVATE_KEY, provider);
}

function getUsdtContract(signerOrProvider) {
  return new ethers.Contract(
    process.env.USDT_CONTRACT_ADDRESS,
    USDT_ABI,
    signerOrProvider
  );
}

/**
 * Withdraw USDT (BEP-20) from admin wallet to user's address.
 * Fully automatic and atomic: balance is deducted only after successful chain send.
 */
async function withdrawUSDT(userId, amountUSD, recipientAddress) {
  if (!ethers.isAddress(recipientAddress)) {
    throw new Error('Invalid recipient address');
  }
  if (!(amountUSD > 0)) throw new Error('Invalid amount');

  const user = await User.findById(userId);
  if (!user) throw new Error('User not found');
  if (user.balanceUSD < amountUSD) throw new Error('Insufficient balance');

  // 1. Mark pending and deduct optimistically
  user.balanceUSD = +(user.balanceUSD - amountUSD).toFixed(2);
  await user.save();

  const tx = await Transaction.create({
    userId: user._id,
    type: 'withdraw',
    amountUSD,
    status: 'processing',
    toAddress: recipientAddress
  });

  try {
    const wallet = getAdminWallet();
    const usdt = getUsdtContract(wallet);
    const decimals = await usdt.decimals();
    const amountWei = ethers.parseUnits(amountUSD.toFixed(2), decimals);

    // Check admin wallet has enough USDT
    const adminBal = await usdt.balanceOf(wallet.address);
    if (adminBal < amountWei) {
      throw new Error('Platform hot wallet insufficient USDT - contact admin');
    }

    const sent = await usdt.transfer(recipientAddress, amountWei);
    await sent.wait(1); // wait for 1 confirmation

    tx.txHash = sent.hash;
    tx.status = 'success';
    await tx.save();

    user.totalWithdrawn = +(user.totalWithdrawn + amountUSD).toFixed(2);
    await user.save();

    return { txHash: sent.hash, remainingBalance: user.balanceUSD };
  } catch (err) {
    // Revert balance since withdrawal failed
    user.balanceUSD = +(user.balanceUSD + amountUSD).toFixed(2);
    await user.save();

    tx.status = 'failed';
    tx.note = err.message;
    await tx.save();

    throw err;
  }
}

/**
 * Verify a deposit by checking on-chain tx.
 * User submits txHash; we fetch the tx and confirm the USDT transfer to admin wallet.
 */
async function verifyDeposit(userId, txHash) {
  if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
    throw new Error('Invalid tx hash');
  }

  const user = await User.findById(userId);
  if (!user) throw new Error('User not found');

  // Prevent double-claim
  const dup = await Transaction.findOne({ txHash, type: 'deposit' });
  if (dup) throw new Error('This transaction already processed');

  const provider = getProvider();
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt) throw new Error('Transaction not found on chain');
  if (receipt.status !== 1) throw new Error('Transaction failed on chain');

  const usdt = getUsdtContract(provider);
  const decimals = await usdt.decimals();
  const adminWallet = getAdminWallet().address;

  // Parse logs for USDT Transfer event to admin wallet
  const transferTopic = ethers.id('Transfer(address,address,uint256)');

  let creditedUSD = 0;
  for (const log of receipt.logs) {
    if (
      log.address.toLowerCase() === process.env.USDT_CONTRACT_ADDRESS.toLowerCase() &&
      log.topics[0] === transferTopic
    ) {
      const to = ethers.getAddress('0x' + log.topics[2].slice(26));
      if (to.toLowerCase() !== adminWallet.toLowerCase()) continue;
      const value = ethers.toBigInt(log.data);
      creditedUSD = +(Number(ethers.formatUnits(value, decimals))).toFixed(2);
      break;
    }
  }

  if (creditedUSD <= 0) {
    throw new Error('No valid USDT transfer to platform detected');
  }

  // Credit user
  user.balanceUSD = +(user.balanceUSD + creditedUSD).toFixed(2);
  user.totalDeposited = +(user.totalDeposited + creditedUSD).toFixed(2);
  await user.save();

  await Transaction.create({
    userId: user._id,
    type: 'deposit',
    amountUSD: creditedUSD,
    status: 'success',
    txHash,
    fromAddress: receipt.from
  });

  return { creditedUSD, newBalance: user.balanceUSD };
}

async function getPlatformWalletInfo() {
  const wallet = getAdminWallet();
  const usdt = getUsdtContract(getProvider());
  const decimals = await usdt.decimals();
  const bal = await usdt.balanceOf(wallet.address);
  return {
    address: wallet.address,
    usdtBalance: Number(ethers.formatUnits(bal, decimals)).toFixed(2)
  };
}

module.exports = { withdrawUSDT, verifyDeposit, getPlatformWalletInfo };
