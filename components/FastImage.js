// Instagram jaisa fast image: disk + memory cache, halka fade, repeat load nahi.
// React Native ke <Image> ki jagah drop-in replacement hai (same props).
import React, { memo } from 'react';
import { Image as ExpoImage } from 'expo-image';
import { fixCdn } from '../utils/videoSource';

const FIT = {
  cover: 'cover',
  contain: 'contain',
  stretch: 'fill',
  center: 'none',
  repeat: 'cover',
};

function FastImageBase({ resizeMode, contentFit, cachePolicy, transition, source, ...rest }) {
  // r2.dev (test link, traffic par rukta hai) -> cdn.topkingapp.com
  const src =
    source && typeof source === 'object' && !Array.isArray(source) && source.uri
      ? { ...source, uri: fixCdn(source.uri) }
      : source;
  return (
    <ExpoImage
      {...rest}
      source={src}
      contentFit={contentFit || FIT[resizeMode] || 'cover'}
      cachePolicy={cachePolicy || 'memory-disk'}
      transition={transition === undefined ? 120 : transition}
    />
  );
}

const FastImage = memo(FastImageBase);

// Purane code me Image.prefetch(url).catch(...) use hota hai - wo bhi chalega.
FastImage.prefetch = (urls) => {
  try {
    return Promise.resolve(ExpoImage.prefetch(urls, 'memory-disk'));
  } catch (e) {
    return Promise.resolve(false);
  }
};

export default FastImage;
