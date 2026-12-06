const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, 'Username required'],
      unique: true,
      trim: true,
      minlength: 3,
      maxlength: 30
    },
    password: {
      type: String,
      required: [true, 'Password required'],
      minlength: 6
    },
    balanceUSD: {
      type: Number,
      default: 0,
      min: 0
    },
    usdtAddress: {
      type: String,
      default: '',
      validate: {
        validator: function (v) {
          if (!v) return true;
          return /^0x[a-fA-F0-9]{40}$/.test(v);
        },
        message: 'Invalid BEP-20 wallet address'
      }
    },
    totalDeposited: { type: Number, default: 0 },
    totalWithdrawn: { type: Number, default: 0 },
    totalBets: { type: Number, default: 0 },
    totalWins: { type: Number, default: 0 },
    pendingDeposits: [
      {
        txHash: { type: String, required: true },
        amountUSD: { type: Number, required: true },
        fromAddress: { type: String, required: true },
        status: {
          type: String,
          enum: ['pending', 'confirmed', 'failed'],
          default: 'pending'
        },
        createdAt: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
