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

// BAJAT METER: '@react-native-firebase/firestore' ki jagah utils/fsMeter.js (asli module hi chalta hai,
// bas phone ke reads gine jaate hain -> Render Logs me "READMETER"). Band karna ho to ye block hata do.
const path = require('path');
const METER_FILE = path.resolve(__dirname, 'utils/fsMeter.js');
const prevResolveRequest = config.resolver.resolveRequest; // pehle se koi resolver ho to use bhi chalne do
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === '@react-native-firebase/firestore' &&
    context.originModulePath !== METER_FILE &&
    !String(context.originModulePath || '').includes(`${path.sep}node_modules${path.sep}`)
  ) {
    return { type: 'sourceFile', filePath: METER_FILE };
  }
  if (typeof prevResolveRequest === 'function') return prevResolveRequest(context, moduleName, platform);
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
