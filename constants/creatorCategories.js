// Creator category verification: categories (app me yahi list, backend/creatorCategory.js me sirf keys)
// key kabhi mat badlo (Firestore me save hoti hai); label / emoji / desc badal sakte ho.
export const CREATOR_CATEGORIES = [
  { key: "fashion", label: "Fashion", emoji: "🕶️", desc: "Outfits, styling tips, trends aur fashion se jude creative looks." },
  { key: "lifestyle", label: "Lifestyle", emoji: "📷", desc: "Rozana ki zindagi, vlogs, routine, ghar aur family ke pal." },
  { key: "lipsync", label: "Lipsync", emoji: "👄", desc: "Gaano / dialogues par expression ke saath lipsync performance." },
  { key: "magic", label: "Magic", emoji: "🪄", desc: "Magic tricks, illusions aur unke tutorial." },
  { key: "editing", label: "Creative Editing", emoji: "🎬", desc: "Transitions, effects, VFX aur creative editing wale videos." },
  { key: "handwork", label: "Handwork", emoji: "🎨", desc: "Drawing, painting, craft, DIY aur haath se bani cheezein." },
  { key: "dance", label: "Dance", emoji: "💃", desc: "Folk, hip-hop, freestyle ya kisi bhi style ka dance, ya dance tutorial." },
  { key: "music", label: "Music", emoji: "🎤", desc: "Gaana gana, instrument bajana ya original music." },
  { key: "comedy", label: "Comedy", emoji: "🤣", desc: "Original comedy skits, funny acting, jokes jinse log hasein." },
  { key: "shortfilm", label: "Short Film", emoji: "🎭", desc: "Kahani wale original videos: script, acting aur scenes ke saath." },
  { key: "knowledge", label: "Knowledge", emoji: "📖", desc: "Facts, tips, padhai, general knowledge aur kaam ki jaankari." },
  { key: "inspiration", label: "Inspiration", emoji: "☀️", desc: "Motivation, positive soch, life lessons aur prerna wale videos." },
  { key: "food", label: "Food", emoji: "🍜", desc: "Cooking, recipe, food tasting ya restaurant review." },
  { key: "culture", label: "Culture", emoji: "🏛️", desc: "Dharm, tyohaar, parampara, itihaas aur sanskriti." },
  { key: "sports", label: "Sports", emoji: "⚽", desc: "Khel, fitness, gym, yoga aur sports skills." },
  { key: "beauty", label: "Beauty", emoji: "💄", desc: "Makeup, skincare, hair care aur beauty tutorial." },
  { key: "gaming", label: "Gaming", emoji: "🎮", desc: "Gameplay, gaming tips, highlights aur gaming reviews." },
  { key: "pets", label: "Pets", emoji: "🐶", desc: "Paltu jaanwar, unki care aur pyaare pal." },
  { key: "travel", label: "Travel", emoji: "✈️", desc: "Ghoomna, nayi jagah, safar ke vlogs aur travel tips." },
];

export const categoryOf = (key) => CREATOR_CATEGORIES.find((c) => c.key === key) || null;
