const { ethers } = require('ethers');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

const USDT_ABI = [
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'function decimals() view returns (uint8)'
];

// यह फंक्शन हर 1 मिनट में चलेगा
async function checkDeposits() {
  try {
    const provider = new ethers.JsonRpcProvider(process.env.BSC_RPC_URL);
    const usdt = new ethers.Contract(process.env.USDT_CONTRACT_ADDRESS, USDT_ABI, provider);
    const adminAddress = new ethers.Wallet(process.env.ADMIN_PRIVATE_KEY).address;
    const decimals = await usdt.decimals();

    // पिछले 5 मिनट के ब्लॉक्स चेक करें
    const currentBlock = await provider.getBlockNumber();
    const fromBlock = currentBlock - 20; // लगभग 1 मिनट के ब्लॉक्स

    // सभी Transfer इवेंट्स को ढूंढें जो एडमिन एड्रेस पर आए हैं
    const filter = usdt.filters.Transfer(null, adminAddress);
    const events = await usdt.queryFilter(filter, fromBlock, currentBlock);

    for (const event of events) {
      const amountUSD = Number(ethers.formatUnits(event.args.value, decimals));
      const fromAddress = event.args.from;
      const txHash = event.transactionHash;

      // चेक करें कि क्या यह ट्रांजैक्शन पहले से प्रोसेस हो चुका है
      const alreadyProcessed = await Transaction.findOne({ txHash, type: 'deposit' });
      if (alreadyProcessed) continue;

      // यूनिक अमाउंट के आधार पर यूज़र ढूंढें (हमने डिपॉजिट के समय यह अमाउंट सेव किया था)
      const user = await User.findOne({
        'pendingDeposits.amountUSD': amountUSD,
        'pendingDeposits.status': 'pending'
      });

      if (user) {
        const deposit = user.pendingDeposits.find(d => d.amountUSD === amountUSD && d.status === 'pending');
        if (deposit) {
          deposit.status = 'confirmed';
          user.balanceUSD = +(user.balanceUSD + amountUSD).toFixed(2);
          user.totalDeposited = +(user.totalDeposited + amountUSD).toFixed(2);
          await user.save();

          await Transaction.create({
            userId: user._id,
            type: 'deposit',
            amountUSD: amountUSD,
            status: 'success',
            txHash: txHash,
            fromAddress: fromAddress,
            note: 'Auto USDT Deposit'
          });

          console.log(`✅ Auto Deposit Success: $${amountUSD} credited to ${user.username}`);
        }
      }
    }
  } catch (err) {
    console.error('Auto Deposit Check Error:', err.message);
  }
}

// हर 60 सेकंड (1 मिनट) में चेक करने के लिए
function startDepositListener() {
  console.log('🔄 Auto USDT Deposit Listener Started...');
  setInterval(checkDeposits, 60000); // 1 minute
}

module.exports = { startDepositListener };
