const crypto = require('crypto');

// SHA-512 hash - deterministic bomb index from serverSeed + clientSeeds
function generateSHA512(text) {
  return crypto.createHash('sha512').update(text).digest('hex');
}

function randomSeed(len = 16) {
  return crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len);
}

// Deterministically compute bombIndex (0-4) from seed data
function computeBombIndex(serverSeed, clientSeeds) {
  const combined = serverSeed + clientSeeds.join('');
  const hash = generateSHA512(combined);
  const hexPart = hash.substring(0, 8);
  const decimalVal = parseInt(hexPart, 16);
  return { bombIndex: decimalVal % 5, hash, hexPart, decimalVal };
}

module.exports = { generateSHA512, randomSeed, computeBombIndex };
