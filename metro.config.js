const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.maxWorkers = 2;

// FAST STARTUP: inlineRequires -> har screen/module tabhi load hota hai jab pehli baar use ho,
// app khulte waqt saare 100+ screens ka JS ek saath evaluate nahi hota (cold start tez).
config.transformer = {
  ...config.transformer,
  getTransformOptions: async () => ({
    transform: {
      experimentalImportSupport: false,
      inlineRequires: true,
    },
  }),
};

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
