const crypto = require('crypto');

// SHA-512 hash बनाने का फंक्शन
function generateSHA512(text) {
  return crypto.createHash('sha512').update(text).digest('hex');
}

// रैंडम सीड (Server Seed और Client Seed) जनरेट करने का फंक्शन
function randomSeed(len = 16) {
  return crypto.randomBytes(Math.ceil(len / 2)).toString('hex').slice(0, len);
}

// ✅ 10 बॉक्स के लिए बम की जगह तय करने का फंक्शन
function computeBombIndex(serverSeed, clientSeeds) {
  const combined = serverSeed + clientSeeds.join('');
  const hash = generateSHA512(combined);
  
  // हैश के पहले 8 अक्षरों को नंबर में बदलें
  const hexPart = hash.substring(0, 8);
  const decimalVal = parseInt(hexPart, 16);
  
  // ✅ 10 बॉक्स में से 1 बम (0 से 9 तक) के लिए % 10 का इस्तेमाल करें
  return { bombIndex: decimalVal % 10, hash, hexPart, decimalVal };
}

module.exports = { generateSHA512, randomSeed, computeBombIndex };
