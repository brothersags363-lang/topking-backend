// =====================================================================
// LIVE + COMMENT WORD FILTER (gaali ke alawa)
// Sirf: Live Room / Private / Video Live / Multi-Guest ki chat + video ke comments.
// PRIVATE CHAT (DM), username, bio me NAHI (wahan sirf gaali wala filter).
//
//   1) Doosre live / short-video apps ke naam (promotion band)
//   2) Ladki ko pareshan karna / flirt (janu, jaan, i love you, number do, whatsapp...)
//
// Naya shabd jodna ho: neeche ki list me likh do (chhote akshar). Space wala = poora vaakya.
// Pakadta hai: "Jaaaanu", "J@nu", "i l0ve u", "b i g o", "BigoLive", "जानू".
// =====================================================================
"use strict";

// ---- 1) doosre apps ----
const APPS = [
  // aapke bataye
  "tarendo", "trendo", "tarendi", "trendi", "masti", "tikko", "tiki", "tikki", "swag", "swag app", "swaglive",
  // live streaming / short video apps
  "tango", "bigo", "bigolive", "bigo live", "chamet", "poppo", "mico", "likee", "moj", "moj app",
  "josh app", "roposo", "chingari", "tiktok", "tik tok", "snack video", "snackvideo", "starmaker",
  "streamkar", "olamet", "hago", "uplive", "liveme", "live me app", "azar", "holla", "mitron",
  "sharechat", "takatak", "taka tak", "mx takatak", "kwai", "triller", "imo", "nimo", "rooter",
  "eloelo", "elo elo", "frnd app", "soulchill", "yalla", "yoho", "mango live", "sugo", "tumile",
  "olive live", "bunny live", "lamour", "vone", "parichay app", "haahi", "joyo", "joy live",
  "rizzle", "zili", "vmate", "chamet app", "kiss live", "real live", "uki", "toki", "tumbo",
  "playstore pe search", "link bio me", "download karo",
];

// ---- 2) flirt / pareshan karna ----
const FLIRT = [
  // aapke bataye
  "i love you", "love you", "iloveyou", "loveyou", "ilu", "luv u", "luv you", "love u",
  "miss you", "missyou", "miss u", "i miss you",
  "janu", "jaanu", "jan", "jaan", "jaaneman", "jaan e man", "janeman",
  "sona", "babu", "sona babu", "sona chandi", "dildharkan", "dil ki dhadkan", "dhadkan",
  // aur jo aksar pareshan karne me likhte hain
  "darling", "sweetheart", "babe", "baby", "shona", "jaanu meri", "meri jaan", "mere jaan",
  "sexy", "hot girl", "kiss", "kissi", "pappi", "chumma", "chumi", "hug me",
  "gf", "girlfriend", "gf banogi", "meri gf", "shadi karogi", "shaadi karogi", "shadi karo",
  "date pe", "date chalogi", "pyar", "pyaar", "pyar karta", "pyaar karta", "ishq", "mohabbat",
  "number do", "number de", "num do", "no do", "apna number", "whatsapp", "watsapp", "whatsap",
  "wp number", "insta id", "instagram id", "snap id", "snapchat id", "fb id", "dm karo", "dm me",
  "inbox aao", "inbox me aao", "personal me aao", "akele milo", "video call karo",
];

// Hindi lipi
const DEVA = [
  "जानू", "जानु", "जान", "जानेमन", "सोना", "बाबू", "बाबु", "दिल की धड़कन", "धड़कन", "धडकन",
  "आई लव यू", "लव यू", "मिस यू", "आई मिस यू", "प्यार", "इश्क", "मोहब्बत", "चुम्मा", "पप्पी",
  "नंबर दो", "नंबर दे", "व्हाट्सएप", "व्हाट्सप्प", "मस्ती", "टिक्को", "टिकटॉक", "बिगो", "टैंगो",
];

// ---------------------------------------------------------------
const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i" };
// Inke double akshar nahi hatate, warna normal shabd ban jaate: likee->like, kiss->kis, kissi->kisi
const KEEP_DOUBLE = new Set(["likee", "kiss", "kissi"]);

const collapse1 = (w) => w.replace(/(.)\1+/g, "$1");
const collapse2 = (w) => w.replace(/(.)\1{2,}/g, "$1$1"); // "kisssss" -> "kiss"
function tokens(raw) {
  let s = String(raw || "").replace(/[​-‍﻿]/g, "");
  s = s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  s = s.replace(/[0-9@$!|]/g, (c) => LEET[c] || c);
  s = s.replace(/[^a-z]+/g, " ").trim();
  return s ? s.split(/\s+/) : [];
}
const norm = (w) => (KEEP_DOUBLE.has(w) ? w : collapse1(w));

// list -> ek shabd wale set + vaakya (space wale)
const single = new Set();   // collapse1 roop
const single2 = new Set();  // KEEP_DOUBLE wale (collapse2 roop)
const phrases = [];
[...APPS, ...FLIRT].forEach((w) => {
  const raw = tokens(w);
  if (!raw.length) return;
  if (raw.length === 1) {
    if (KEEP_DOUBLE.has(raw[0])) single2.add(raw[0]);
    else single.add(collapse1(raw[0]));
  } else phrases.push(" " + raw.map(norm).join(" ") + " ");
});
const hitWord = (t) => single.has(collapse1(t)) || single2.has(collapse2(t));
const devaList = DEVA.map((w) => w.replace(/़/g, ""));

/** { found, word } — live chat / comment me mana shabd mila? */
function findLiveBlocked(text) {
  const raw = String(text == null ? "" : text);
  if (!raw.trim()) return { found: false };

  // Hindi lipi
  const d = raw.replace(/़/g, "");
  if (/[ऀ-ॿ]/.test(d)) {
    for (const w of devaList) if (d.indexOf(w) !== -1) return { found: true, word: w };
  }

  const toks = tokens(raw);
  if (!toks.length) return { found: false };
  const nt = toks.map((t) => (KEEP_DOUBLE.has(collapse2(t)) ? collapse2(t) : collapse1(t)));

  // 1) har shabd
  for (const t of toks) if (hitWord(t)) return { found: true, word: t };

  // 2) vaakya ("i love you", "number do")
  const line = " " + nt.join(" ") + " ";
  for (const p of phrases) if (line.indexOf(p) !== -1) return { found: true, word: p.trim() };

  // 3) akshar alag-alag: "b i g o", "j a n u"
  let run = "";
  const runHit = () => (run.length >= 3 && single.has(collapse1(run)) ? run : null);
  for (const t of toks) {
    if (t.length === 1) run += t;
    else { const h = runHit(); if (h) return { found: true, word: h }; run = ""; }
  }
  const h = runHit();
  if (h) return { found: true, word: h };

  // 4) bina space jude: "bigolive", "iloveyou", "missyouu"
  const joined = collapse1(toks.join(""));
  if (joined.length <= 40) {
    for (const p of phrases) {
      const pj = p.replace(/ /g, "");
      if (pj.length >= 6 && joined.indexOf(pj) !== -1) return { found: true, word: p.trim() };
    }
  }
  return { found: false };
}

const LIVE_BLOCK_TITLE = "Not allowed here";
const LIVE_BLOCK_MESSAGE =
  "Promoting other apps, asking for numbers / IDs, or flirty messages are not allowed in lives and comments. Please be respectful.";

module.exports = { findLiveBlocked, LIVE_BLOCK_TITLE, LIVE_BLOCK_MESSAGE };
