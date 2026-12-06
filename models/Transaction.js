const mongoose = require('mongoose');

const transactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    type: {
      type: String,
      enum: ['deposit', 'withdraw', 'bet', 'win', 'refund'],
      required: true
    },
    amountUSD: { type: Number, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'success', 'failed'],
      default: 'pending'
    },
    txHash: { type: String, default: '' },
    toAddress: { type: String, default: '' },
    fromAddress: { type: String, default: '' },
    note: { type: String, default: '' }
  },
  { timestamps: true }
);

transactionSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('Transaction', transactionSchema);
