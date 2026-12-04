// stableMemo(Component)
// Bade live screen (videolive) me har chhoti cheez (viewer count, like, gift, PK score) par
// POORI screen dobara banti thi -> saare modal / header / bottom bar bhi. Ye wrapper component
// ko tabhi dobara banata hai jab uska DIKHNE wala data badle.
//
// Event handler props (onX / setX / handleX / openX / sendX ...) ki pehchaan har render badalti
// thi (useCallback nahi) -> memo kabhi kaam nahi karta tha. Yahan unki jagah ek STABLE function
// diya jaata hai jo hamesha NAYA (latest) handler chalata hai -> purana / stale data kabhi nahi.
// Baaki functions (jaise iFollowId(), renderRow) render me use hote hain -> unhe pehle jaise compare.
import React, { memo, useRef, useMemo } from 'react';

const HANDLER_RE =
  /^(on[A-Z]|set[A-Z]|handle|open|close|toggle|send|start|cancel|accept|reject|decline|kick|mute|remove|go[A-Z]|confirm|apply|delete|submit|ask[A-Z]|follow|save|doLeave|stable|retry|leave|invite)/;

const isHandler = (k, v) => typeof v === 'function' && HANDLER_RE.test(k);

function sameProps(a, b) {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!Object.is(a[k], b[k])) return false;
  }
  return true;
}

export default function stableMemo(Comp) {
  const Inner = memo(Comp, sameProps);
  function Stable(props) {
    const latest = useRef(props);
    latest.current = props;
    const proxies = useRef({}).current;
    const out = {};
    for (const k in props) {
      const v = props[k];
      if (isHandler(k, v)) {
        if (!proxies[k]) proxies[k] = (...args) => {
          const fn = latest.current[k];
          return typeof fn === 'function' ? fn(...args) : undefined;
        };
        out[k] = proxies[k];
      } else {
        out[k] = v;
      }
    }
    return React.createElement(Inner, out);
  }
  Stable.displayName = `Stable(${Comp.displayName || Comp.name || 'C'})`;
  return Stable;
}
