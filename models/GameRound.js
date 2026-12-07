const mongoose = require('mongoose');

const gameRoundSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    betAmount: { type: Number, required: true },
    mode: { type: String, enum: ['normal', 'vip'], default: 'normal' }, // ✅ VIP / Normal मोड के लिए
    serverSeed: { type: String, required: true },
    clientSeeds: { type: [String], required: true },
    hash: { type: String, required: true },
    bombIndex: { type: Number, required: true }, // 10 बॉक्स में 1 बम
    openedBoxes: { type: [Number], default: [] },
    cashedOut: { type: Boolean, default: false },
    hitBomb: { type: Boolean, default: false },
    finalMultiplier: { type: Number, default: 0 },
    payout: { type: Number, default: 0 },
    refund: { type: Number, default: 0 }
  },
  { timestamps: true }
);

// ✅ 24 घंटे (86400 सेकंड) बाद डेटा अपने आप डिलीट हो जाएगा
gameRoundSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86400 });

module.exports = mongoose.model('GameRound', gameRoundSchema);
