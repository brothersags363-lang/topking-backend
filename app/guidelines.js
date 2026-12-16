import React, { useEffect } from "react";
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Image, BackHandler } from "react-native";
import { scopedBackHandler } from "../utils/scopedBack";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "../utils/safeRouter";
import { Ionicons } from "@expo/vector-icons";
import AppLogo from "../assets/images/topking-logo.png";

const Y = "#FFE500";

// Each rule: n = number, t = title, p = intro line (optional), l = bullet list, steps = numbered steps, note = highlighted note
const RULES = [
  {
    n: 1, t: "Video Content – Original Only", hero: true,
    p: "Only upload original videos that you created yourself on TopKing.",
    l: [
      "Do not post someone else's video, a screen recording or downloaded content as your own.",
      "Do not use copyrighted music, movie clips or TV content without permission.",
      "Your video must be clear and must not be misleading or fake.",
      "Copied or re-uploaded videos will be removed and action may be taken on your account.",
    ],
    tick: "5 videos x 300+ views this month = White Tick",
    note: "Ticks are earned every calendar month. Only videos you post in the current month count, and fake views are never counted. See point 3 for the White, Grey V and Blue ticks.",
  },
  {
    n: 2, t: "For You – Yellow Warning and Freeze",
    p: "The TopKing team checks videos in For You. If your video breaks the rules, it is removed from For You and you get a YELLOW WARNING.",
    l: [
      "Only users who have verified their face (ID verified) or have a verified tick can appear in For You. Complete face verification so your videos can reach more people.",
      "Do not post a video made only from photos (a photo slideshow).",
      "Do not post a video that shows the logo or watermark of any other app.",
      "Do not post copied, downloaded or re-uploaded videos, or any content that breaks these guidelines.",
      "A removed video gets a yellow \"Rules not followed\" mark on its thumbnail in your profile. It still plays on your profile, but never in For You again.",
      "You can see your total warnings on your own profile.",
      "More than 10 warnings (the 11th warning): your account is FROZEN for 15 days. During this time none of your videos will show in For You, no matter how many you post.",
      "After that, more than 3 new warnings (the 4th warning): your account is FROZEN for 30 days. Every further 4th warning adds another 30 days.",
    ],
    note: "Warnings and freezes are given only by the TopKing team and cannot be removed by yourself. Post only original videos to keep your videos in For You.",
  },
  {
    n: 2, t: "Verified Ticks – White, Grey V and Blue",
    p: "TopKing has 3 kinds of verified ticks. White and Grey V are given automatically by the app based on your monthly video views.",
    ticks: [
      {
        color: "#FFFFFF", name: "White Tick", sub: "Original creator",
        how: [
          "Post at least 5 original videos in the current calendar month.",
          "When 5 of those videos each reach 300+ views, you get the White tick automatically.",
          "Copied videos and fake views are not counted.",
        ],
      },
      {
        color: "#A99BD6", grey: true, name: "Grey V Tick", sub: "Verified Creator",
        how: [
          "Post 5 more original videos in the same month (different from the 5 used for the White tick).",
          "When those 5 videos each reach 3,000+ views, the Grey V tick is applied automatically.",
          "You can follow your progress in Creator Verification from the Profile menu.",
        ],
        perks: "Benefits: only Grey V creators can create a Family, more visibility and priority support.",
      },
      {
        color: "#1E90FF", name: "Blue Tick", sub: "Premium Creator",
        how: [
          "The Blue tick is approved only by the TopKing team.",
          "You need to already have the Grey V tick and a clean guidelines record.",
          "The team selects top creators itself, so keep making great original content.",
        ],
        perks: "Benefits: full TopKing support, events and creator programs, monthly salary opportunities, premium creator account.",
      },
    ],
    note: "White and Grey V ticks reset on the 1st of every month (Indian time), and you earn them again with that month's videos. If you delete or hide a video that was counted for your tick, the tick is removed. A tick can also be removed for breaking the rules.",
  },
  {
    n: 3, t: "Face Verification (ID Verified)",
    p: "Verify your face from your Profile to get the ID verified badge (shield icon) on your profile.",
    l: [
      "Use only your own real face. Using someone else's photo or face is a serious violation.",
      "Only one ID can be face-verified on one mobile. If this mobile already has a verified ID, another ID can't be verified on it.",
      "You get a one-time reward of 35 Stars for your first face verification.",
      "Face verification lets your videos appear in For You.",
    ],
  },
  {
    n: 3, t: "About the TopKing App",
    p: "TopKing is a video and live-streaming social app where creators show their talent and connect with fans.",
    l: [
      "Upload short videos, and like, comment and share.",
      "Go live in Audio Live Rooms, Video Live, Multi-Guest rooms and Private rooms.",
      "Invite live friends to a PK battle and compete.",
      "Support your favourite creator with stars and gifts.",
      "Join an agency or a family, and climb the monthly rankings.",
      "Give your profile a premium look with level frames, badges and Video Rank.",
      "Stay connected with 1-to-1 chat and stories.",
    ],
  },
  {
    n: 4, t: "Your Account and Login",
    l: [
      "One person, one account. Do not create multiple accounts to cheat rankings, rewards or gifts.",
      "Your account can be logged in on only one phone at a time. To use it on another phone, log out from the first phone.",
      "If you lose your phone or uninstall the app without logging out, the old phone is released automatically after 7 days, or you can contact TopKing support.",
      "A username is required to go live or join a live.",
      "Only one account per device can go live. The TopKing team may allow more for verified hosts.",
      "Do not sell, rent, share or buy accounts. You are responsible for everything done from your account.",
      "Usernames, names and bios with abusive or offensive words are blocked automatically.",
      "A device that is banned cannot be used to create new accounts.",
      "Delete account: go to Settings > Manage Account. You are logged out and your ID is permanently deleted after 7 days. If you log in again within 7 days, the delete is cancelled.",
      "After permanent deletion, your videos, followers, chats, Stars and Gift Stars are lost forever and can't be recovered.",
    ],
  },
  {
    n: 5, t: "How to Get Live Access",
    steps: [
      "Complete your profile: username, name, photo and bio.",
      "Be at least 18 years old.",
      "Upload your original videos and follow the guidelines.",
      "Get the White tick (5 videos x 300+ views in a month). With the White tick (or Grey V / Blue), the Live option opens directly.",
      "Or: complete face verification AND join an agency as a host. Then the Live option opens too.",
      "Your account must have no ban or serious violation.",
    ],
    note: "Live access can be turned off at any time if a rule violation is reported.",
  },
  { n: 6, t: "Live Room Rules", l: [
    "The host is responsible for their room. Do not allow abuse, vulgar talk or fights in the room.",
    "Audio Live Rooms have up to 9 seats. Multi-Guest rooms start with 4 seats and grow to 6 and then 9 as seats fill.",
    "You can join a seat by sending a request, or when the host invites you. In Multi-Guest rooms your camera stays off until you turn it on from the menu.",
    "If you mute yourself on a seat, only you can unmute yourself.",
    "The host, room moderators and the TopKing team can mute, remove or kick anyone who breaks the rules.",
    "In a Family Room, seats are for members of that family unless the host invites someone.",
    "Do not share the password of a Private room with people the host did not invite.",
    "Play PK battles fairly. Winning with fake votes or fake gifts is prohibited.",
    "Do not pressure viewers to send gifts.",
    "Do not record and spread someone's screen or voice without their permission.",
  ]},
  { n: 7, t: "Chat and Comments", l: [
    "Be respectful in live chat, comments and messages.",
    "Abusive and offensive words are blocked automatically. Trying to get around the filter is also a violation.",
    "Do not spam. Sending messages too fast is limited automatically.",
    "You can reply to any message. You can delete your own messages, and the host and moderators can delete any message in their room.",
    "The host can lock the chat. When it is locked, only the host and moderators can write.",
  ]},
  { n: 8, t: "Daily Rewards", l: [
    "Go live for 2 hours in a day to claim 150 Stars. Time in a Private or locked room does not count.",
    "Share videos to earn 5 Stars per share, up to 3 shares (15 Stars) a day.",
    "Rewards reset every night at 12 AM (Indian time). Each reward can be claimed once per day.",
    "Rewards are counted by the server. Cheating, fake viewers or fake gifts will cancel your rewards and can lead to a ban.",
  ]},
  { n: 9, t: "Stars, Levels and Frames", l: [
    "Your level grows only when you spend Stars that you recharged or that were given by the TopKing team. Converted Stars and reward Stars do not increase your level.",
    "The highest level is 50, which needs 799,000 Stars spent in total. Your level never goes down.",
    "Level frames unlock automatically: Sky Blue at Lv 30, Royal Blue at Lv 40 and SVIP frames from Lv 50.",
    "Your level and frame are the same everywhere in the app: profile, chat, live rooms and gift panel.",
  ]},
  { n: 10, t: "Wallet, Gift Stars and Withdrawals", l: [
    "Gifts you receive become Gift Stars. 600 Gift Stars = 1 TK = ₹37.",
    "The minimum withdrawal is 25 TK (15,000 Gift Stars). You can withdraw once every 7 days, and payment takes 5–7 working days.",
    "You can convert TK into Stars to send gifts: 1 TK = 200 Stars (minimum 1 TK).",
    "Use your own correct UPI or bank details. If the same payout account is used by more than one TopKing ID, the withdrawal is flagged and may be held for checking.",
    "Withdrawals where almost all gifts came from very few people are checked more carefully.",
    "If you are in an agency, your agency owner is told when you request a withdrawal.",
    "Buy Stars only through the app's official methods, never from a third party.",
    "Fake gifting, self-gifting with other accounts, abusing glitches or bugs, and hacking attempts lead to a permanent ban and the balance may be seized.",
    "Never share your password, OTP or wallet details with anyone.",
  ]},
  {
    n: 11, t: "Agencies",
    steps: [
      "Open Agency or Agency Request from the Profile menu.",
      "Enter the agency ID or invite code, or send a request.",
      "The agency owner or the TopKing team approves your request.",
      "Once approved, you become a host of that agency.",
    ],
    l: [
      "Stay in only one agency at a time.",
      "After joining an agency you can leave it only after 3 months. After 3 months, use Leave Agency on your agency page.",
      "The agency owner or the TopKing team can still remove a host at any time.",
      "TopKing never charges a fee to join an agency. Do not pay money or trust false promises.",
      "Agency rankings count the Gift Stars received by the agency's hosts. From 1 January 2027 the ranking restarts on the 1st of every month.",
      "Withdrawing or converting your Gift Stars does not lower your agency's rank.",
      "Both the agency and its hosts must follow these guidelines. The TopKing team can remove a host or take action against the agency.",
    ],
  },
  { n: 12, t: "Families", l: [
    "Only Grey V creators can create a family. New family requests are reviewed within 72 hours.",
    "Only users with the White V tick can join a family. Users with no tick, or with only face verification, can't join.",
    "A user can be in only one family at a time.",
    "Family points are earned only from gifts sent inside a live that was started as a Family Room. Normal lives do not add family points.",
    "Families are ranked weekly and monthly.",
    "Fake or copied family names, and wrong or offensive logos, are not allowed.",
  ]},
  { n: 13, t: "Respect and Safety", l: [
    "Abuse, bullying, threats and harassment are not allowed.",
    "Spreading hate based on religion, caste, country, gender or body is prohibited.",
    "Repeatedly messaging someone or forming groups to harass them is prohibited.",
  ]},
  { n: 14, t: "Age and Child Safety", l: [
    "You must be 18+ for Live and withdrawals.",
    "Do not show children in harmful, exploitative or inappropriate content.",
    "Report anything like this immediately. This is a zero tolerance rule.",
  ]},
  { n: 15, t: "Adult, Violent and Dangerous Content", l: [
    "Nudity, sexual or vulgar content is not allowed in videos, lives, profile photos or chats.",
    "Fighting, gore, weapons or content that encourages self-harm is prohibited.",
    "Promoting drugs, gambling or illegal activity is prohibited.",
    "Do not show dangerous stunts or challenges that could get someone hurt.",
  ]},
  { n: 16, t: "Copyright", l: [
    "Use only music, photos and videos that you have the rights to.",
    "Do not misuse the name or logo of any brand, creator or celebrity.",
    "Content will be removed after a copyright complaint.",
  ]},
  { n: 17, t: "Fake Accounts, Spam and Impersonation", l: [
    "Do not create a fake profile using someone else's name or photo.",
    "Fake follows, likes, views and bots are prohibited. Such views do not count towards a verified tick.",
    "Do not send spam links, scams or unauthorised ads.",
  ]},
  { n: 18, t: "Privacy", l: [
    "Do not share anyone's personal information, number, address or photos without permission.",
    "Making private chats public or blackmailing someone is prohibited.",
    "Do not reveal your own sensitive information on live.",
  ]},
  { n: 19, t: "How to Report",
    p: "If you see a video, user, chat or live that breaks the rules, tap it and choose Report. Every report is reviewed. Repeatedly filing false reports is also against the rules." },
  { n: 20, t: "Action for Breaking Rules", l: [
    "First minor mistake: warning or content removal.",
    "Repeated mistakes: restriction on live or comments, and loss of the verified tick.",
    "Serious violations: temporary or permanent account ban, and the device can be banned too.",
    "Withdrawals can be held or cancelled when cheating or fraud is found.",
    "If a host breaks the rules, action can also be taken against their agency.",
  ], note: "If you have questions about an action, you can appeal through Feedback." },
  { n: 21, t: "Changes to the Guidelines",
    p: "TopKing may update these guidelines and app rules when needed. Continuing to use the app means you accept the new rules." },
];

RULES.forEach((r, i) => { r.n = i + 1; });

const Rule = ({ r }) => {
  const dark = r.hero;
  const txt = dark ? "#2a2800" : "#bdbdbd";
  return (
    <View style={[s.rule, r.hero && s.hero]}>
      <Text style={[s.num, dark && { color: "#111" }]}>{r.n}</Text>
      <View style={{ flex: 1 }}>
        <Text style={[s.h, dark && { color: "#111" }]}>{r.t}</Text>
        {!!r.p && <Text style={[s.p, { color: txt }]}>{r.p}</Text>}
        {r.steps && r.steps.map((x, i) => (
          <View key={i} style={s.stepRow}>
            <View style={s.stepDot}><Text style={s.stepNum}>{i + 1}</Text></View>
            <Text style={[s.p, { flex: 1, color: txt, marginBottom: 0 }]}>{x}</Text>
          </View>
        ))}
        {r.l && r.l.map((x, i) => (
          <View key={i} style={s.bulletRow}>
            <View style={[s.bullet, dark && { backgroundColor: "#111" }]} />
            <Text style={[s.p, { flex: 1, color: txt, marginBottom: 0 }]}>{x}</Text>
          </View>
        ))}
        {r.ticks && r.ticks.map((t) => (
          <View key={t.name} style={s.tickCard}>
            <View style={s.tickHead}>
              {t.grey ? (
                <Image source={require("../assets/images/grey-v-tick.png")} style={{ width: 30, height: 30 }} resizeMode="contain" />
              ) : (
                <Ionicons name="checkmark-circle" size={30} color={t.color} />
              )}
              <View style={{ marginLeft: 10 }}>
                <Text style={s.tickName}>{t.name}</Text>
                <Text style={s.tickSub}>{t.sub}</Text>
              </View>
            </View>
            {t.how.map((x, i) => (
              <View key={i} style={s.stepRow}>
                <View style={[s.stepDot, { backgroundColor: t.color }]}><Text style={[s.stepNum, t.color === "#1E90FF" && { color: "#fff" }]}>{i + 1}</Text></View>
                <Text style={[s.p, { flex: 1, color: txt, marginBottom: 0 }]}>{x}</Text>
              </View>
            ))}
            {!!t.perks && <Text style={s.perks}>{t.perks}</Text>}
          </View>
        ))}
        {!!r.tick && (
          <View style={s.tickPill}>
            <Ionicons name="checkmark-circle" size={20} color="#fff" />
            <Text style={s.tickText}>{r.tick}</Text>
          </View>
        )}
        {!!r.note && (
          <View style={[s.note, dark && { backgroundColor: "rgba(0,0,0,0.12)", borderLeftColor: "#111" }]}>
            <Text style={[s.p, { color: dark ? "#111" : "#eee", marginBottom: 0 }]}>{r.note}</Text>
          </View>
        )}
      </View>
    </View>
  );
};

export default function Guidelines() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/profile");
  };

  // Phone back button: own handler so the profile tab handler does not take over
  useEffect(() => {
    const sub = scopedBackHandler('/guidelines', "hardwareBackPress", () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [router]);

  const hero = RULES[0];
  const rest = RULES.slice(1);

  return (
    <SafeAreaView style={s.container} edges={["top", "left", "right"]}>
      <View style={s.header}>
        <TouchableOpacity onPress={goBack} style={{ padding: 6 }}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </TouchableOpacity>
        <Text style={s.title}>Community Guidelines</Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 40 + insets.bottom }}
      >
        <View style={s.top}>
          <Image source={AppLogo} style={s.logo} resizeMode="cover" />
          <Text style={s.brand}>TopKing Community Guidelines</Text>
          <Text style={s.sub}>
            TopKing is a safe, original and respectful community. Please read and follow these rules before using the app.
          </Text>
          <View style={s.badge}><Text style={s.badgeText}>Premium Community</Text></View>
        </View>

        <Rule r={hero} />
        {rest.map((r) => <Rule key={r.n} r={r} />)}

        <Text style={s.footBrand}>TopKing</Text>
        <Text style={s.foot}>Be original. Show respect. Stay on top.</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0e0e0e" },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 8, paddingVertical: 6 },
  title: { color: "#fff", fontSize: 18, fontWeight: "800", marginLeft: 6 },
  top: { alignItems: "center", paddingVertical: 26, borderBottomWidth: 1, borderBottomColor: "#2c2a1c" },
  logo: { width: 104, height: 104, borderRadius: 26, borderWidth: 2, borderColor: Y },
  brand: { color: "#fff", fontSize: 24, fontWeight: "800", marginTop: 16, textAlign: "center" },
  sub: { color: "#a8a592", fontSize: 14, lineHeight: 21, textAlign: "center", marginTop: 6, maxWidth: 320 },
  badge: { backgroundColor: Y, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 5, marginTop: 14 },
  badgeText: { color: "#111", fontSize: 12, fontWeight: "800" },
  rule: { flexDirection: "row", paddingVertical: 22, borderBottomWidth: 1, borderBottomColor: "#2c2a1c" },
  hero: { backgroundColor: Y, borderRadius: 20, padding: 20, marginTop: 22, borderBottomWidth: 0 },
  num: { color: Y, fontSize: 28, fontWeight: "900", width: 46 },
  h: { color: "#fff", fontSize: 18, fontWeight: "800", marginBottom: 8 },
  p: { fontSize: 14, lineHeight: 22, marginBottom: 8 },
  bulletRow: { flexDirection: "row", alignItems: "flex-start", marginTop: 6 },
  bullet: { width: 6, height: 6, borderRadius: 3, backgroundColor: Y, marginTop: 8, marginRight: 10 },
  stepRow: { flexDirection: "row", alignItems: "flex-start", marginTop: 8 },
  stepDot: { width: 24, height: 24, borderRadius: 12, backgroundColor: Y, alignItems: "center", justifyContent: "center", marginRight: 10, marginTop: 1 },
  stepNum: { color: "#111", fontSize: 13, fontWeight: "800" },
  tickPill: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", backgroundColor: "#111", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginTop: 14 },
  tickText: { color: Y, fontSize: 14, fontWeight: "800", marginLeft: 8 },
  tickCard: { backgroundColor: "#171717", borderRadius: 16, padding: 14, marginTop: 12, borderWidth: 1, borderColor: "#2c2a1c" },
  tickHead: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  tickName: { color: "#fff", fontSize: 16, fontWeight: "800" },
  tickSub: { color: "#a8a592", fontSize: 12 },
  perks: { color: "#eee", fontSize: 13, lineHeight: 20, marginTop: 10, fontWeight: "600" },
  note: { backgroundColor: "#171717", borderLeftWidth: 3, borderLeftColor: Y, borderRadius: 10, padding: 12, marginTop: 12 },
  footBrand: { color: Y, fontSize: 18, fontWeight: "900", textAlign: "center", marginTop: 30 },
  foot: { color: "#a8a592", fontSize: 13, textAlign: "center", marginTop: 4 },
});
