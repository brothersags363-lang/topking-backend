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

// SPEED (release build): 387 console.log line production app me chalti thin (live room me har
// snapshot / gift par) -> JS thread par bekaar kaam. Release bundle se console.log / info / debug
// hata do. console.warn / console.error rehte hain (crash / error dikhte rahen). Dev me koi badlaav nahi.
config.transformer = {
  ...config.transformer,
  minifierConfig: {
    ...(config.transformer && config.transformer.minifierConfig),
    compress: {
      ...((config.transformer && config.transformer.minifierConfig && config.transformer.minifierConfig.compress) || {}),
      pure_funcs: ['console.log', 'console.info', 'console.debug'],
    },
  },
};

module.exports = config;
