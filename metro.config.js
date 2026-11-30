const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.maxWorkers = 2;

// NOTE: inlineRequires band (default). Chalu karne par imports lazy ho jaate the aur jin files me
// top par getAuth()/getFirestore() hai wo firebaseConfig ke initializeApp() se PEHLE chal jaate the
// ("No Firebase App '[DEFAULT]' has been created" crash).

// credentials/ aur *.backup.js purani copies hain, bundle/watch me nahi chahiye
config.resolver = {
  ...config.resolver,
  blockList: [
    ...(Array.isArray(config.resolver?.blockList)
      ? config.resolver.blockList
      : config.resolver?.blockList
      ? [config.resolver.blockList]
      : []),
    /[\/\\]credentials[\/\\](components|assets)[\/\\].*/,
    /.*\.backup\.js$/,
  ],
};

module.exports = config;
