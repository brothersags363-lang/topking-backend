import { walletLevelOf } from '../utils/levelProgress';
import { getIdToken as fbIdToken } from '@react-native-firebase/auth';
import TKCoin from '../components/TKCoin';
import { fetchT } from '../utils/api'; // SLOW NET: 25 sec ke baad saaf error (spinner hamesha nahi ghoomta)
import { MIN_WITHDRAW_TK, RUPEES_PER_TK, fmtRs, fmtTk, fmtTkRs, tkToRupees } from '../utils/withdrawMoney';
import React, { useState, useEffect, useRef } from 'react';
// @ts-ignore (JS file)
import { peekScreenCache, readScreenCache, writeScreenCache } from '../utils/screenCache';
import {
  View,
  Text,
 StyleSheet,
  
  TouchableOpacity,
  BackHandler,
  StatusBar,
  FlatList,
  TextInput,
  ScrollView,
  Modal,
  Image,
  ActivityIndicator,
  Platform,
} from 'react-native';
import SafeAreaView from '../components/SafeView';
import { scopedBackHandler } from '../utils/scopedBack';
import { Ionicons } from '@expo/vector-icons';
import { useIAP, ErrorCode } from 'expo-iap';
import { useRouter } from '../utils/safeRouter';
import { useLocalSearchParams } from 'expo-router';


import { auth, db } from "./firebaseConfig";


import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  increment,
  onSnapshot,
  addDoc,
  collection,
  serverTimestamp,
  query,
  orderBy,
  Timestamp,
  runTransaction,
  where,
  limit,
} from "@react-native-firebase/firestore";



export default function WalletScreen() {

  const router = useRouter();
  const params: any = useLocalSearchParams();

  // Tabs (Tiki jaisa): "Gift Stars" (kamai / withdraw) | "Stars" (recharge).
  // Recharge ke liye /wallet khulta hai to Stars; profile se ?tab=gift aata hai to Gift Stars.
  const [activeTab, setActiveTab] = useState(params?.tab === 'gift' ? 'Gift' : 'Star');


  // =========================
  // MOBILE HARDWARE BACK
  // =========================

  useEffect(() => {

    const backAction = () => {

      router.back();

      return true;
    };


    const subscription =
      scopedBackHandler('/wallet', 
        "hardwareBackPress",
        backAction
      );


    return () => {
      subscription.remove();
    };

  }, [router]);

  const [withdrawAmount, setWithdrawAmount] = useState('');
const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
const [upiId, setUpiId] = useState('');
const [withdrawHistory, setWithdrawHistory] = useState([]);
const [wdStatusMap, setWdStatusMap] = useState<Record<string,string>>({});
const liveStatus = (item: any) => {
  const raw = wdStatusMap[item.id] || item.status || "Pending";
  return raw === "Success" || raw === "Completed" ? "Completed" : raw;
};

  // INSTANT: pichla balance turant (pehle 0 dikhta tha, phir asli number). Live data aate hi badal jaata hai.
  const walletKey = 'wallet_' + (auth.currentUser?.uid || 'x');
  const w0: any = peekScreenCache(walletKey) || {};
  const [stars, setStars] = useState(w0.stars || 0);

const [receivedStars, setReceivedStars] = useState(w0.receivedStars || 0);

const [earnings, setEarnings] = useState(w0.earnings || 0);

const [level, setLevel] = useState(w0.level || 1);

const walletLiveRef = useRef(false);
useEffect(() => {
  if (peekScreenCache(walletKey)) return;
  let gotLive = false;
  readScreenCache(walletKey)
    .then((c: any) => {
      if (!c || gotLive || walletLiveRef.current) return;
      setStars((p) => p || c.stars || 0);
      setReceivedStars((p) => p || c.receivedStars || 0);
      setEarnings((p) => p || c.earnings || 0);
      setLevel((p) => (p > 1 ? p : c.level || 1));
    })
    .catch(() => {});
  return () => { gotLive = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, []);

const [showHistory, setShowHistory] = useState(false);
const [purchaseHistory, setPurchaseHistory] = useState([]);

const [withdrawModal, setWithdrawModal] = useState(false);

const [accountName, setAccountName] = useState("");
const [withdrawMethod, setWithdrawMethod] = useState("UPI"); // "UPI" | "BANK"
const [accountNumber, setAccountNumber] = useState("");
const [confirmAccountNumber, setConfirmAccountNumber] = useState("");
const [ifsc, setIfsc] = useState("");
const [mobileNumber, setMobileNumber] = useState("");

 useEffect(() => {

const uid = auth.currentUser?.uid;

if(!uid) return;

const unsubscribe =
onSnapshot(
doc(db,"wallets",uid),

(snapshot)=>{

if (snapshot.exists()) {
walletLiveRef.current = true;
const wd = snapshot.data();
writeScreenCache('wallet_' + uid, {
  stars: wd.stars || 0,
  receivedStars: wd.receivedStars || 0,
  earnings: wd.earnings || 0,
  level: wd.level || 1,
});

setStars(snapshot.data().stars || 0);

setReceivedStars(
  snapshot.data().receivedStars || 0
);

setEarnings(
  snapshot.data().earnings || 0
);

setLevel(
walletLevelOf(snapshot.data()) || 1
);


}



});

return ()=>unsubscribe();


  }, []);




// (purchase / withdraw history ab History screen (app/walletHistory.tsx) me padhi jaati hai -> yahan faltu reads nahi)

const getLevel = (stars) => {
  if (stars >= 999000) return 50;
  if (stars >= 840000) return 49;
  if (stars >= 775000) return 48;
  if (stars >= 699000) return 47;
  if (stars >= 630000) return 46;
  if (stars >= 590000) return 45;
  if (stars >= 520000) return 44;
  if (stars >= 379000) return 43;
  if (stars >= 325000) return 42;
  if (stars >= 285000) return 41;
  if (stars >= 250000) return 40;
  if (stars >= 239100) return 39;
  if (stars >= 220000) return 38;
  if (stars >= 199000) return 37;
  if (stars >= 188000) return 36;
  if (stars >= 157000) return 35;
  if (stars >= 131000) return 34;
  if (stars >= 123000) return 33;
  if (stars >= 100000) return 32;
  if (stars >= 92000) return 31;
  if (stars >= 83000) return 30;
  if (stars >= 79000) return 29;
  if (stars >= 67000) return 28;
  if (stars >= 54000) return 27;
  if (stars >= 42300) return 26;
  if (stars >= 31150) return 25;
  if (stars >= 29000) return 24;
  if (stars >= 25200) return 23;
  if (stars >= 19000) return 22;
  if (stars >= 12100) return 21;
  if (stars >= 8050) return 20;
  if (stars >= 4000) return 19;
  if (stars >= 3500) return 18;
  if (stars >= 2800) return 17;
  if (stars >= 2400) return 16;
  if (stars >= 1900) return 15;
  if (stars >= 1600) return 14;
  if (stars >= 1300) return 13;
  if (stars >= 1150) return 12;
  if (stars >= 1000) return 11;
  if (stars >= 870) return 10;
  if (stars >= 670) return 9;
  if (stars >= 540) return 8; // 75 rupaye = 600 stars = Level 8
  if (stars >= 360) return 7;
  if (stars >= 280) return 6;
  if (stars >= 200) return 5;
  if (stars >= 160) return 4;
  if (stars >= 100) return 3; // 15 rupaye = 120 stars = Level 3
  if (stars >= 60) return 2;
  if (stars >= 10) return 1;  // 10 star kharch = Level 1 (100 star = Level 3)
  return 0;
};

const getLevelColor = (level) => {

  if (level >= 25) return "#ff0000";   // Red

  if (level >= 20) return "#ff6600";   // Orange

  if (level >= 15) return "#FFD700";   // Gold

  if (level >= 10) return "#00ff66";   // Green

  return "#00BFFF";                    // Blue
};



const packages = [
  { stars: '120', price: '15' },      // 15 * 8 = 120
  { stars: '800', price: '100' },     // 100 * 8 = 800
  { stars: '4000', price: '500' },    // 500 * 8 = 4000
  { stars: '20000', price: '2500' },  // 2500 * 8 = 20000
  { stars: '40000', price: '5000' },  // 5000 * 8 = 40000
  { stars: '80000', price: '10000' }  // 10000 * 8 = 80000
];


// =========================
// PHONEPE QR RECHARGE
// =========================

const BACKEND = "https://topking-backend.onrender.com";
// UPI ID neeche likho (QR ke niche dikhega, copy karne ke liye)

const MY_UPI_ID = "yourname@ybl";

const [payModal, setPayModal] = useState(false);
const [selectedPkg, setSelectedPkg] = useState(null);
const [utr, setUtr] = useState("");
const [submittingPay, setSubmittingPay] = useState(false);

// =========================
// GOOGLE PLAY BILLING RECHARGE
// =========================
// price -> Play Console Product ID (backend/playBilling.js ke PRODUCTS jaise)
const SKU_BY_PRICE = {
  "15": "stars_120",
  "100": "stars_800",
  "500": "stars_4000",
  "2500": "stars_20000",
  "5000": "stars_40000",
  "10000": "stars_80000",
};
const ALL_SKUS = Object.values(SKU_BY_PRICE);
const [buying, setBuying] = useState(false);
const handledTokens = useRef(new Set());

// Server se verify -> stars add -> phir Google ko "finish" (consume)
const verifyAndFinish = async (purchase, silent) => {
  const token = purchase?.purchaseToken;
  if (!token || handledTokens.current.has(token)) return;
  if (purchase.purchaseState === "pending") {
    if (!silent) alert("Payment pending ⏳ Stars will be added once it completes.");
    return;
  }
  handledTokens.current.add(token);
  try {
    const idToken = await (auth.currentUser ? fbIdToken(auth.currentUser) : undefined);
    if (!idToken) throw new Error("NO_LOGIN");
    const res = await fetchT(`${BACKEND}/play/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ productId: purchase.productId, purchaseToken: token }),
    });
    const data = await res.json().catch(() => null);

    if (data?.success) {
      try {
        await finishTransaction({ purchase, isConsumable: true });
      } catch (_) {} // server pehle hi consume kar chuka ho to error aata hai - theek hai
      if (!data.alreadyCredited) alert(`Recharge successful ✅ ${data.stars} Stars added`);
      return;
    }
    handledTokens.current.delete(token); // dobara try ho sake
    if (data?.pending) {
      if (!silent) alert("Payment pending ⏳ Stars will be added once it completes.");
    } else if (!silent) {
      alert(data?.error || "Could not add Stars. Reopen the app and they will be added automatically.");
    }
  } catch (e) {
    handledTokens.current.delete(token);
    if (!silent) alert("Network error. Stars will be added automatically when you reopen the app.");
  } finally {
    setBuying(false);
  }
};

const {
  connected: iapConnected,
  products: iapProducts,
  fetchProducts,
  requestPurchase,
  finishTransaction,
  availablePurchases,
  getAvailablePurchases,
} = useIAP({
  onPurchaseSuccess: (purchase) => verifyAndFinish(purchase, false),
  onPurchaseError: (error) => {
    setBuying(false);
    if (error?.code === ErrorCode.UserCancelled) return;
    alert(error?.message || "Payment failed, please try again");
  },
});

// Store connect hote hi products laao + adhoori (paid but not credited) purchases poori karo
useEffect(() => {
  if (!iapConnected || Platform.OS !== "android") return;
  fetchProducts({ skus: ALL_SKUS, type: "in-app" }).catch((e) => console.log("IAP PRODUCTS ERROR", e));
  getAvailablePurchases().catch(() => {});
}, [iapConnected]);

useEffect(() => {
  (availablePurchases || [])
    .filter((p) => ALL_SKUS.includes(p.productId))
    .forEach((p) => verifyAndFinish(p, true));
}, [availablePurchases]);

const priceLabel = (price) => {
  const sku = SKU_BY_PRICE[String(price)];
  const prod = (iapProducts || []).find((x) => x.id === sku);
  return prod?.displayPrice || `₹${price}`;
};

const buyStars = async (stars, price) => {
  if (buying) return;
  if (Platform.OS !== "android") return alert("Recharge is only available in the Android app for now");
  const sku = SKU_BY_PRICE[String(price)];
  const uid = auth.currentUser?.uid;
  if (!uid) return alert("Please login again");
  if (!iapConnected) return alert("Connecting to Google Play, try again in 2 seconds");
  if (!(iapProducts || []).some((x) => x.id === sku)) {
    fetchProducts({ skus: ALL_SKUS, type: "in-app" }).catch(() => {});
    return alert("This pack hasn't loaded yet. Please try again later.");
  }
  try {
    setBuying(true);
    await requestPurchase({
      request: {
        google: { skus: [sku], obfuscatedAccountId: uid },
        android: { skus: [sku], obfuscatedAccountIdAndroid: uid },
      },
      type: "in-app",
    });
    // Result onPurchaseSuccess / onPurchaseError me aata hai
  } catch (e) {
    setBuying(false);
    console.log("IAP BUY ERROR", e);
  }
};

const submitRecharge = async () => {
  if (submittingPay || !selectedPkg) return;

  const cleanUtr = utr.trim();

  if (!/^[A-Za-z0-9]{8,30}$/.test(cleanUtr)) {
    alert("Enter a valid Transaction ID / UTR (shown as 'Transaction ID' or 'UTR' in PhonePe)");
    return;
  }

  try {
    setSubmittingPay(true);

    const token = await (auth.currentUser ? fbIdToken(auth.currentUser) : undefined);

    if (!token) {
      alert("Please login again");
      return;
    }

    const res = await fetchT(`${BACKEND}/recharge-request`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        amount: Number(selectedPkg.price),
        utr: cleanUtr,
      }),
    });

    const raw = await res.text();

    let data = null;
    try {
      data = JSON.parse(raw);
    } catch (_) {}

    if (!data) {
      console.log("RECHARGE BAD RESPONSE", res.status, raw.slice(0, 200));
      alert(
        res.status === 404
          ? "The recharge feature is not deployed on the server yet (404). Deploy the backend."
          : `Server error (${res.status}). Please try again later.`
      );
      return;
    }

    if (!res.ok || !data.success) {
      alert(data.error || "Request failed, try again");
      return;
    }

    setPayModal(false);
    setUtr("");

    alert(
      "Request sent. The admin will check the payment and add the Stars."
    );
  } catch (error) {
    console.log(error);
    alert("Network error, try again");
  } finally {
    setSubmittingPay(false);
  }
};


const withdrawNow = async () => {


const tk = Math.floor(Number(String(withdrawAmount).replace(/,/g, "")) * 100) / 100; // max 2 decimal
const availableTK = Math.floor((receivedStars / GIFT_STARS_PER_TK) * 100) / 100;

if (!Number.isFinite(tk) || tk <= 0) {
  alert("Please Enter TK");
  return;
}

if (tk < MIN_WITHDRAW_TK) {
  alert(`Minimum Withdrawal is ${MIN_WITHDRAW_TK} TK (${fmtRs(tkToRupees(MIN_WITHDRAW_TK))})`);
  return;
}

if (tk > availableTK) {
  alert(`You only have ${fmtTkRs(availableTK)}`);
  return;
}

// ---- Payment details validation ----
const cleanName = accountName.trim();
const cleanMobile = mobileNumber.trim();
const cleanUpi = upiId.trim();
const cleanAccNo = accountNumber.trim();
const cleanConfirmAccNo = confirmAccountNumber.trim();
const cleanIfsc = ifsc.trim().toUpperCase();

if (cleanName.length < 3) {
  alert("Enter the Account Holder Name correctly");
  return;
}

if (!/^[6-9]\d{9}$/.test(cleanMobile)) {
  alert("Enter a valid 10-digit Mobile Number");
  return;
}

if (withdrawMethod === "UPI") {
  if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(cleanUpi)) {
    alert("Enter a valid UPI ID (example: name@ybl)");
    return;
  }
} else {
  if (!/^\d{9,18}$/.test(cleanAccNo)) {
    alert("Enter a valid Account Number (9 to 18 digits)");
    return;
  }
  if (cleanAccNo !== cleanConfirmAccNo) {
    alert("Account Number and Confirm Account Number do not match");
    return;
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
    alert("Enter a valid IFSC Code (example: SBIN0001234)");
    return;
  }
}

const payout =
  withdrawMethod === "BANK"
    ? { accountNumber: cleanAccNo, ifsc: cleanIfsc }
    : { upiId: cleanUpi };






if (submittingWithdraw) return;

try {

setSubmittingWithdraw(true);

const uid = auth.currentUser?.uid;
if (!uid) { alert("Please login again"); return; }

const token = await (auth.currentUser ? fbIdToken(auth.currentUser) : undefined);

const res = await fetchT(`${BACKEND}/withdraw/request`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({
    tk,
    method: withdrawMethod,
    accountName: cleanName,
    mobile: cleanMobile,
    upiId: cleanUpi,
    accountNumber: cleanAccNo,
    ifsc: cleanIfsc,
  }),
});

const data = await res.json().catch(() => ({}));

if (!res.ok || !data.success) {
  alert(data.error || "Withdrawal request failed, please try again");
  return;
}

alert(`Withdrawal Request Submitted\n\n${fmtTk(tk)} = ${fmtRs(tkToRupees(tk))}`);
setWithdrawModal(false);

setAccountName("");
setMobileNumber("");
setWithdrawAmount("");
setUpiId("");
setAccountNumber("");
setConfirmAccountNumber("");
setIfsc("");
setWithdrawMethod("UPI");

}
catch(error){

console.log(error);
alert("Network error, try again");

} finally {
  setSubmittingWithdraw(false);
}

};


// =========================
// TK -> STARS CONVERT + GIFT
// =========================

// Convert rate: 1 TK (600 Gift Stars) = 200 Stars, yani 3 guna (pehle 300 = 2 guna tha).
// Badalna ho to firestore.rules (wallets -> "TK -> Stars convert") me bhi wahi guna badlo.
const TK_TO_STARS = 200;
// 1 TK = 600 Gift Stars (withdraw wala same rate)
const GIFT_STARS_PER_TK = 600;

const [convertModal, setConvertModal] = useState(false);
const [convertTk, setConvertTk] = useState("");
const [converting, setConverting] = useState(false);

const [giftModal, setGiftModal] = useState(false);
const [giftUsername, setGiftUsername] = useState("");
const [giftAmount, setGiftAmount] = useState("");
const [sendingGift, setSendingGift] = useState(false);

const convertTkToStars = async () => {

  if (converting) return;

  const uid = auth.currentUser?.uid;

  if (!uid) {
    alert("Please login again");
    return;
  }

  const tk = Number(convertTk);

  if (!tk || tk <= 0) {
    alert("Please Enter TK");
    return;
  }

  if (tk < 1) {
    alert("You can convert a minimum of 1 TK");
    return;
  }

  const giftStarsNeeded = Math.round(tk * GIFT_STARS_PER_TK);
  const starsToAdd = Math.floor(tk * TK_TO_STARS);

  try {

    setConverting(true);

    await runTransaction(db, async (t) => {

      const walletRef = doc(db, "wallets", uid);
      const snap = await t.get(walletRef);
      const data = snap.exists() ? snap.data() : {};

      if ((data.receivedStars || 0) < giftStarsNeeded) {
        throw new Error("NOT_ENOUGH_TK");
      }

      t.update(walletRef, {
        receivedStars: increment(-giftStarsNeeded),
        stars: increment(starsToAdd),
      });

      t.set(doc(collection(db, "wallets", uid, "convertHistory")), {
        tk,
        giftStarsUsed: giftStarsNeeded,
        starsAdded: starsToAdd,
        createdAt: serverTimestamp(),
      });
    });

    alert(`${tk} TK converted. ${starsToAdd} Stars added.`);
    setConvertModal(false);
    setConvertTk("");

  } catch (error) {

    console.log(error);

    if (error?.message === "NOT_ENOUGH_TK") {
      alert("Not enough TK balance");
    } else {
      alert("Conversion failed, please try again");
    }

  } finally {
    setConverting(false);
  }
};

const sendGift = async () => {

  if (sendingGift) return;

  const uid = auth.currentUser?.uid;

  if (!uid) {
    alert("Please login again");
    return;
  }

  const uname = giftUsername.trim().replace(/^@/, "");
  const amount = Math.floor(Number(giftAmount));

  if (!uname) {
    alert("Enter the user's username");
    return;
  }

  if (!amount || amount <= 0) {
    alert("Enter a valid Stars amount");
    return;
  }

  if (amount > stars) {
    alert(`You only have ${stars} Stars`);
    return;
  }

  try {

    setSendingGift(true);

    // Gift SERVER par hota hai (level sirf recharge/admin wale stars kharch hone par badhta hai)
    const token = await (auth.currentUser ? fbIdToken(auth.currentUser) : undefined);
    if (!token) {
      alert("Please login again");
      return;
    }
    const res = await fetchT(`${BACKEND}/wallet/gift`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ username: uname, stars: amount }),
    });
    let data = null;
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || !data || !data.success) {
      alert((data && data.error) || "Gift failed, please try again");
      return;
    }

    alert(`${amount} Stars gifted to ${uname} 🎁`);
    setGiftModal(false);
    setGiftUsername("");
    setGiftAmount("");

  } catch (error) {

    console.log(error);

    if (error?.message === "NOT_ENOUGH_STARS") {
      alert("Not enough Stars");
    } else {
      alert("Gift failed, please try again");
    }

  } finally {
    setSendingGift(false);
  }
};


  const giftTk = receivedStars / GIFT_STARS_PER_TK;
  const giftRupee = Math.floor(giftTk * RUPEES_PER_TK);
  const openWithdraw = () => {
    if (giftTk < MIN_WITHDRAW_TK) {
      alert(`Minimum ${MIN_WITHDRAW_TK} TK (${fmtRs(tkToRupees(MIN_WITHDRAW_TK))}) required.\n\nYour balance: ${fmtTkRs(Math.floor(giftTk * 100) / 100)}`);
      return;
    }
    setWithdrawModal(true);
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar backgroundColor="#141414" barStyle="light-content" />

      {/* Header: < Wallet */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={28} color="#fff" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Wallet</Text>
        <View style={{ width: 28 }} />
      </View>

      {/* Tabs: underline wale (Tiki) */}
      <View style={styles.tabContainer}>
        {[
          ['Gift', 'Gift Stars'],
          ['Star', 'Stars'],
        ].map(([key, label]) => (
          <TouchableOpacity key={key} style={styles.tabButton} activeOpacity={0.8} onPress={() => setActiveTab(key)}>
            <Text style={[styles.tabText, activeTab === key && styles.activeTabText]}>{label}</Text>
            <View style={[styles.tabLine, activeTab !== key && { backgroundColor: 'transparent' }]} />
          </TouchableOpacity>
        ))}
      </View>

      {activeTab === 'Gift' ? (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
          {/* Balance card */}
          <View style={styles.balCard}>
            <TouchableOpacity
              style={styles.historyLink}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              onPress={() => router.push({ pathname: '/walletHistory', params: { mode: 'gift' } } as any)}
            >
              <Ionicons name="time-outline" size={17} color="#ccc" />
              <Text style={styles.historyLinkTxt}>History</Text>
            </TouchableOpacity>

            <View style={styles.balRow}>
              <TKCoin size={34} style={{ marginRight: 8 }} />
              <Text style={styles.balNum}>{receivedStars}</Text>
              <Text style={styles.balApprox}>≈₹{giftRupee}</Text>
            </View>
            <Text style={styles.balLabel}>Account balance  ·  {giftTk.toFixed(2)} TK</Text>

            <TouchableOpacity style={styles.bigYellowBtn} activeOpacity={0.85} onPress={openWithdraw}>
              <Text style={styles.bigYellowTxt}>Withdraw</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.convertLink} onPress={() => setConvertModal(true)}>
              <Text style={styles.convertLinkTxt}>Convert TK → Stars</Text>
            </TouchableOpacity>
          </View>

          {/* Withdrawal rules */}
          <View style={styles.rules}>
            <Text style={styles.rulesTitle}>Withdrawal rules</Text>
            <Text style={styles.ruleTxt}>1. {GIFT_STARS_PER_TK} Gift Stars = 1 TK = ₹{RUPEES_PER_TK}</Text>
            <Text style={styles.ruleTxt}>2. Minimum withdrawal 25 TK (15000 Gift Stars) is required for the cash transaction.</Text>
            <Text style={styles.ruleTxt}>3. You can only withdraw money once every 7 days.</Text>
            <Text style={styles.ruleTxt}>4. Payment is processed in 5-7 working days.</Text>
            <Text style={styles.ruleTxt}>
              5. If you encounter any other problems, please click{' '}
              <Text style={styles.ruleLink} onPress={() => router.push('/Feedback' as any)}>feedback</Text> to contact us
            </Text>
          </View>
        </ScrollView>
      ) : (
        <FlatList
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          data={packages}
          keyExtractor={(item, index) => index.toString()}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 40 }}
          ListHeaderComponent={
            <>
              {/* Stars balance card */}
              <View style={styles.balCard}>
                <TouchableOpacity
                  style={styles.historyLink}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  onPress={() => router.push({ pathname: '/walletHistory', params: { mode: 'stars' } } as any)}
                >
                  <Ionicons name="time-outline" size={17} color="#ccc" />
                  <Text style={styles.historyLinkTxt}>History</Text>
                </TouchableOpacity>
                <View style={styles.balRow}>
                  <Image source={require('../assets/star-logo.webp')} style={{ width: 34, height: 34, marginRight: 6 }} resizeMode="contain" />
                  <Text style={styles.balNum}>{stars}</Text>
                </View>
                <Text style={styles.balLabel}>Account balance</Text>
                <TouchableOpacity style={styles.bigYellowBtn} activeOpacity={0.85} onPress={() => setGiftModal(true)}>
                  <Text style={styles.bigYellowTxt}>🎁 Gift Stars</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.sectionTitle}>Recharge Packages</Text>
            </>
          }
          renderItem={({ item }) => (
            <View style={styles.packageCard}>
              <View style={styles.leftSide}>
                <View style={styles.starCircle}>
                  <Image source={require('../assets/star-logo.webp')} style={{ width: 30, height: 30 }} resizeMode="contain" />
                </View>
                <View>
                  <Text style={styles.starCount}>{item.stars} Stars</Text>
                  <Text style={styles.bonusText}>Instant Recharge</Text>
                </View>
              </View>
              <TouchableOpacity
                style={[styles.buyBtn, buying && { opacity: 0.6 }]}
                disabled={buying}
                onPress={() => buyStars(item.stars, item.price)}
              >
                <Text style={styles.buyText}>{buying ? '...' : priceLabel(item.price)}</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      )}

<Modal
visible={withdrawModal}
transparent
animationType="slide"
>

<View style={styles.modalBg}>

<ScrollView
contentContainerStyle={{ justifyContent:"center", flexGrow:1 }}
keyboardShouldPersistTaps="handled"
>

<View style={styles.modalBox}>

<Text style={styles.modalTitle}>
Withdrawal Details
</Text>

<Text style={{ color:"#FFD700", marginBottom:12, fontSize:13, textAlign:"center" }}>
Fill in the details carefully so the payment reaches the right place
</Text>

{/* Method select */}
<View style={{ flexDirection:"row", marginBottom:15 }}>

<TouchableOpacity
style={[
  styles.methodBtn,
  withdrawMethod === "UPI" && styles.methodBtnActive
]}
onPress={() => setWithdrawMethod("UPI")}
>
<Text style={[
  styles.methodBtnText,
  withdrawMethod === "UPI" && styles.methodBtnTextActive
]}>
UPI
</Text>
</TouchableOpacity>

<TouchableOpacity
style={[
  styles.methodBtn,
  withdrawMethod === "BANK" && styles.methodBtnActive
]}
onPress={() => setWithdrawMethod("BANK")}
>
<Text style={[
  styles.methodBtnText,
  withdrawMethod === "BANK" && styles.methodBtnTextActive
]}>
Bank Account
</Text>
</TouchableOpacity>

</View>

<TextInput
placeholder="Account Holder Name"
placeholderTextColor="#777"
style={styles.input}
value={accountName}
onChangeText={setAccountName}
/>

<TextInput
placeholder="Mobile Number"
placeholderTextColor="#777"
keyboardType="phone-pad"
maxLength={10}
style={styles.input}
value={mobileNumber}
onChangeText={setMobileNumber}
/>

{withdrawMethod === "UPI" ? (

<TextInput
placeholder="UPI ID (example: name@ybl)"
placeholderTextColor="#777"
autoCapitalize="none"
autoCorrect={false}
style={styles.input}
value={upiId}
onChangeText={setUpiId}
/>

) : (

<>

<TextInput
placeholder="Account Number"
placeholderTextColor="#777"
keyboardType="number-pad"
maxLength={18}
style={styles.input}
value={accountNumber}
onChangeText={setAccountNumber}
/>

<TextInput
placeholder="Confirm Account Number"
placeholderTextColor="#777"
keyboardType="number-pad"
maxLength={18}
style={styles.input}
value={confirmAccountNumber}
onChangeText={setConfirmAccountNumber}
/>

<TextInput
placeholder="IFSC Code (example: SBIN0001234)"
placeholderTextColor="#777"
autoCapitalize="characters"
autoCorrect={false}
maxLength={11}
style={styles.input}
value={ifsc}
onChangeText={setIfsc}
/>

</>

)}

<View style={{ flexDirection: "row", alignItems: "center" }}>
<TextInput
placeholder={`Enter TK (Minimum ${MIN_WITHDRAW_TK} TK)`}
placeholderTextColor="#777"
keyboardType="decimal-pad"
style={[styles.input, { flex: 1 }]}
value={withdrawAmount}
onChangeText={(t) => setWithdrawAmount(t.replace(/[^0-9.]/g, ""))}
/>
<TouchableOpacity
style={{ marginLeft: 8, marginBottom: 12, backgroundColor: "#FFD700", paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 }}
onPress={() => setWithdrawAmount(String(Math.floor(receivedStars / GIFT_STARS_PER_TK)))}
>
<Text style={{ color: "#000", fontWeight: "bold" }}>Max</Text>
</TouchableOpacity>
</View>

{/* TK -> Rupaye turant (1 TK = ₹37, min 25 TK) */}
<View style={{ marginBottom: 15, marginLeft: 5 }}>
<Text style={{ color: "#FFD700", fontSize: 13 }}>
1 TK = ₹{RUPEES_PER_TK}  ·  Available: {fmtTk(Math.floor((receivedStars / GIFT_STARS_PER_TK) * 100) / 100)}
</Text>
{Number(withdrawAmount) > 0 && (
<Text style={{ color: Number(withdrawAmount) >= MIN_WITHDRAW_TK ? "#00e676" : "#ff9500", fontSize: 16, fontWeight: "bold", marginTop: 4 }}>
{fmtTk(Math.floor(Number(withdrawAmount) * 100) / 100)} = {fmtRs(tkToRupees(Math.floor(Number(withdrawAmount) * 100) / 100))}
{Number(withdrawAmount) < MIN_WITHDRAW_TK ? `  (min ${MIN_WITHDRAW_TK} TK)` : ""}
</Text>
)}
</View>

<View
style={{
flexDirection:"row",
justifyContent:"space-between",
marginTop:20
}}
>

<TouchableOpacity
style={styles.cancelBtn}
onPress={()=>setWithdrawModal(false)}
>

<Text style={{color:"#fff"}}>
Cancel
</Text>

</TouchableOpacity>

<TouchableOpacity
style={styles.submitBtn}
onPress={withdrawNow}
>

<Text
style={{
color:"#000",
fontWeight:"bold"
}}
>
Submit
</Text>

</TouchableOpacity>

</View>

</View>

</ScrollView>

</View>

</Modal>



{/* ===== Convert TK -> Stars ===== */}
<Modal visible={convertModal} transparent animationType="slide">
  <View style={styles.modalBg}>
    <View style={styles.modalBox}>

      <Text style={styles.modalTitle}>Convert TK → Stars</Text>

      <Text style={{ color: "#aaa", textAlign: "center", marginBottom: 6 }}>
        Available: {(receivedStars / GIFT_STARS_PER_TK).toFixed(2)} TK
      </Text>

      <Text style={{ color: "#FFD700", textAlign: "center", marginBottom: 15, fontSize: 13 }}>
        1 TK = {TK_TO_STARS} Stars
      </Text>

      <TextInput
        placeholder="Enter TK (Minimum 1 TK)"
        placeholderTextColor="#777"
        keyboardType="numeric"
        style={styles.input}
        value={convertTk}
        onChangeText={setConvertTk}
      />

      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 15, marginLeft: 5 }}>
        <Text style={{ color: "#fff" }}>You will get: </Text>
        <Image source={require('../assets/star-logo.webp')} style={{ width: 16, height: 16, marginRight: 4 }} resizeMode="contain" />
        <Text style={{ color: "#fff" }}>{Math.floor((Number(convertTk) || 0) * TK_TO_STARS)} Stars</Text>
      </View>

      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>

        <TouchableOpacity
          style={styles.cancelBtn}
          onPress={() => setConvertModal(false)}
          disabled={converting}
        >
          <Text style={{ color: "#fff" }}>Cancel</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.submitBtn}
          onPress={convertTkToStars}
          disabled={converting}
        >
          {converting ? (
            <ActivityIndicator color="#000" />
          ) : (
            <Text style={{ color: "#000", fontWeight: "bold" }}>Convert</Text>
          )}
        </TouchableOpacity>

      </View>
    </View>
  </View>
</Modal>

{/* ===== Gift Stars to a user ===== */}
<Modal visible={giftModal} transparent animationType="slide">
  <View style={styles.modalBg}>
    <ScrollView
      contentContainerStyle={{ justifyContent: "center", flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.modalBox}>

        <Text style={styles.modalTitle}>🎁 Gift Stars</Text>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", marginBottom: 15 }}>
          <Text style={{ color: "#aaa" }}>Your Stars: </Text>
          <Image source={require('../assets/star-logo.webp')} style={{ width: 16, height: 16, marginRight: 4 }} resizeMode="contain" />
          <Text style={{ color: "#aaa" }}>{stars}</Text>
        </View>

        <TextInput
          placeholder="Receiver Username"
          placeholderTextColor="#777"
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          value={giftUsername}
          onChangeText={setGiftUsername}
        />

        <TextInput
          placeholder="Stars Amount"
          placeholderTextColor="#777"
          keyboardType="number-pad"
          style={styles.input}
          value={giftAmount}
          onChangeText={setGiftAmount}
        />

        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={() => setGiftModal(false)}
            disabled={sendingGift}
          >
            <Text style={{ color: "#fff" }}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.submitBtn}
            onPress={sendGift}
            disabled={sendingGift}
          >
            {sendingGift ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text style={{ color: "#000", fontWeight: "bold" }}>Send Gift</Text>
            )}
          </TouchableOpacity>

        </View>
      </View>
    </ScrollView>
  </View>
</Modal>

<Modal visible={payModal} transparent animationType="slide">
  <View style={styles.modalBg}>
    <ScrollView
      contentContainerStyle={{ justifyContent: "center", flexGrow: 1 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.modalBox}>

        <Text style={styles.modalTitle}>
          Pay ₹{selectedPkg?.price}
        </Text>

        <Text style={{ color: "#aaa", textAlign: "center", marginBottom: 12 }}>
          Scan with PhonePe and pay ₹{selectedPkg?.price}
        </Text>

        <Text selectable style={styles.upiText}>
          UPI: {MY_UPI_ID}
        </Text>

        <Text style={{ color: "#FFD700", marginBottom: 8, fontSize: 13 }}>
          After paying, enter the Transaction ID / UTR here:
        </Text>

        <TextInput
          placeholder="Transaction ID / UTR"
          placeholderTextColor="#777"
          autoCapitalize="characters"
          style={styles.input}
          value={utr}
          onChangeText={setUtr}
        />

        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>

          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={() => setPayModal(false)}
            disabled={submittingPay}
          >
            <Text style={{ color: "#fff" }}>Cancel</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.submitBtn}
            onPress={submitRecharge}
            disabled={submittingPay}
          >
            {submittingPay ? (
              <ActivityIndicator color="#000" />
            ) : (
              <Text style={{ color: "#000", fontWeight: "bold" }}>
                I Have Paid
              </Text>
            )}
          </TouchableOpacity>

        </View>

      </View>
    </ScrollView>
  </View>
</Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({

  giftBtn: {
    backgroundColor: '#FFD700',
    paddingVertical: 8,
    paddingHorizontal: 22,
    borderRadius: 10,
    marginTop: 10,
    marginBottom: 8,
  },

  giftBtnText: {
    color: '#000',
    fontWeight: 'bold',
    fontSize: 13,
  },

  convertBtn: {
    borderWidth: 1,
    borderColor: '#FFD700',
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },

  convertBtnText: {
    color: '#FFD700',
    fontWeight: 'bold',
    fontSize: 12,
  },

  methodBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    backgroundColor: '#1d1d1d',
    marginHorizontal: 4,
    borderWidth: 1,
    borderColor: '#333',
  },

  methodBtnActive: {
    backgroundColor: '#FFD700',
    borderColor: '#FFD700',
  },

  methodBtnText: {
    color: '#888',
    fontWeight: 'bold',
  },

  methodBtnTextActive: {
    color: '#000',
  },

  upiText: {
    color: '#fff',
    textAlign: 'center',
    marginVertical: 12,
    fontWeight: 'bold',
  },

  container: {
    flex: 1,
    backgroundColor: '#141414',
  },

  header: {
    marginTop: Platform.OS === 'android' ? 34 : 6,
    paddingHorizontal: 14,
    height: 48,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },

  balanceCard: {
    backgroundColor: '#111',
    marginHorizontal: 15,
    marginTop: 20,
    borderRadius: 20,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#333',
  },

  balanceText: {
    color: '#fff',
    fontSize: 25,
    fontWeight: 'bold',
    marginTop: 10,
  },

  balanceSub: {
    color: '#888',
    marginTop: 5,
  },

  tabContainer: {
    flexDirection: 'row',
    marginTop: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2a2a2a',
  },

  tabButton: {
    flex: 1,
    paddingTop: 10,
    alignItems: 'center',
  },

  activeTab: {},

  tabText: {
    color: '#9a9a9a',
    fontSize: 16,
    fontWeight: '500',
  },

  activeTabText: {
    color: '#fff',
    fontWeight: 'bold',
  },

  tabLine: { width: 24, height: 3, borderRadius: 2, backgroundColor: '#FFE600', marginTop: 8, marginBottom: 6 },

  // ===== Tiki jaisa balance card =====
  balCard: {
    backgroundColor: '#262626',
    marginHorizontal: 16,
    marginTop: 18,
    borderRadius: 14,
    paddingTop: 44,
    paddingBottom: 28,
    paddingHorizontal: 30,
    alignItems: 'center',
  },
  historyLink: { position: 'absolute', top: 14, right: 16, flexDirection: 'row', alignItems: 'center' },
  historyLinkTxt: { color: '#ccc', fontSize: 13, marginLeft: 4 },
  balRow: { flexDirection: 'row', alignItems: 'center' },
  coin: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F7A928',
    borderWidth: 2,
    borderColor: '#FFD36B',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  coinTxt: { color: '#fff', fontWeight: '900', fontSize: 16 },
  balNum: { color: '#fff', fontSize: 34, fontWeight: 'bold' },
  balApprox: { color: '#fff', fontSize: 15, marginLeft: 4, marginTop: 8 },
  balLabel: { color: '#8a8a8a', fontSize: 14, marginTop: 8 },
  bigYellowBtn: {
    alignSelf: 'stretch',
    backgroundColor: '#FFE600',
    height: 50,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 26,
  },
  bigYellowTxt: { color: '#111', fontSize: 17, fontWeight: 'bold' },
  convertLink: { marginTop: 14 },
  convertLinkTxt: { color: '#FFE600', fontSize: 13, fontWeight: '600' },
  rules: { marginHorizontal: 16, marginTop: 28 },
  rulesTitle: { color: '#fff', fontSize: 17, fontWeight: '600', marginBottom: 12 },
  ruleTxt: { color: '#9a9a9a', fontSize: 14, lineHeight: 20, marginBottom: 10 },
  ruleLink: { color: '#D9C51E', textDecorationLine: 'underline' },

  banner: {
    backgroundColor: '#151515',
    marginHorizontal: 20,
    marginTop: 25,
    borderRadius: 20,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
  },

  logoBox: {
    width: 75,
    height: 75,
    backgroundColor: '#FFD700',
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },

  logoText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#000',
  },

  bannerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },

  bannerSub: {
    color: '#FFD700',
    marginTop: 5,
  },

  agency: {
    color: '#fff',
    marginTop: 8,
  },

  sectionTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: 'bold',
    marginHorizontal: 20,
    marginTop: 25,
    marginBottom: 15,
  },

  packageCard: {
    backgroundColor: '#111',
    marginHorizontal: 20,
    marginBottom: 15,
    borderRadius: 20,
    padding: 15,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#222',
  },

  leftSide: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  starCircle: {
    width: 50,
    height: 50,
    backgroundColor: '#1d1d1d',
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },

  starCount: {
    color: '#fff',
    fontSize: 15,
    fontWeight: 'bold',
  },

  bonusText: {
    color: '#888',
    marginTop: 5,
  },

  buyBtn: {
    backgroundColor: '#FFD700',
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 10,
  },

  buyText: {
    color: '#000',
    fontWeight: 'bold',
    fontSize: 16,
  },

withdrawCard:{
backgroundColor:"#111",
marginHorizontal:20,
marginTop:20,
borderRadius:20,
padding:20,
borderWidth:1,
borderColor:"#222",
alignItems:"center"
},

withdrawTitle:{
color:"#aaa",
fontSize:15
},

withdrawBalance:{
color:"#FFD700",
fontSize:35,
fontWeight:"bold",
marginTop:10
},

withdrawInfo:{
color:"#777",
marginTop:8
},

paymentCard:{
backgroundColor:"#111",
marginHorizontal:20,
marginTop:18,
borderRadius:20,
padding:18,
borderWidth:1,
borderColor:"#222"
},

cardTitle:{
color:"#fff",
fontSize:17,
fontWeight:"bold",
marginBottom:15
},

methodRow:{
flexDirection:"row",
alignItems:"center"
},

methodText:{
color:"#fff",
fontSize:16,
marginLeft:10
},

amountBox:{
backgroundColor:"#1a1a1a",
padding:15,
borderRadius:15
},

amountText:{
color:"#fff",
fontSize:18
},

withdrawBtn:{
backgroundColor:"#FFD700",
paddingVertical:15,
borderRadius:15,
marginTop:20,
alignItems:"center"
},

withdrawBtnText:{
color:"#000",
fontWeight:"bold",
fontSize:15
},

historyCard:{
backgroundColor:"#111",
marginHorizontal:20,
marginBottom:15,
borderRadius:20,
padding:18,
borderWidth:1,
borderColor:"#222",
flexDirection:"row",
justifyContent:"space-between",
alignItems:"center"
},

historyAmount:{
color:"#fff",
fontSize:18,
fontWeight:"bold"
},

historyDate:{
color:"#888",
marginTop:5
},

completed:{
color:"#00ff66",
fontWeight:"bold"
},

pending:{
color:"#FFD700",
fontWeight:"bold"
},

withdrawTopCard:{
backgroundColor:"#111",
marginHorizontal:20,
marginTop:20,
borderRadius:20,
padding:25,
alignItems:"center",
borderWidth:1,
borderColor:"#222"
},

walletStar:{
fontSize:38,
fontWeight:"bold",
color:"#fff"
},

walletSub:{
color:"#888",
marginTop:10,
fontSize:18
},

withdrawMainCard:{
backgroundColor:"#151515",
marginHorizontal:20,
marginTop:25,
padding:20,
borderRadius:20
},

withdrawRow:{
flexDirection:"row",
justifyContent:"space-between",
alignItems:"center",

},

coinText:{
fontSize:35,
fontWeight:"bold",
color:"#fff"
},

tkText:{
fontSize:25,
fontWeight:"bold",
color:"#fff"
},

availableText:{
color:"#999",
marginTop:10,
fontSize:15,
textAlign:"center"
},

bigWithdrawBtn:{
  backgroundColor:"#FFD700",
  marginTop:20,
  paddingVertical:12,
  paddingHorizontal:110,
  borderRadius:8,
  alignSelf:"center",   // Button content ke hisab se width lega
},

bigWithdrawText:{
  fontSize:12,
  fontWeight:"bold",
  color:"#000"
},

guideText:{
color:"#fff",
fontSize:15,
marginBottom:8,
fontWeight:"500"
},



modalBg:{
flex:1,
backgroundColor:"rgba(0,0,0,0.6)",
justifyContent:"center",
padding:20
},

modalBox:{
backgroundColor:"#111",
borderRadius:20,
padding:20
},

modalTitle:{
color:"#FFD700",
fontSize:20,
fontWeight:"bold",
marginBottom:20,
textAlign:"center"
},

input:{
backgroundColor:"#1d1d1d",
color:"#fff",
borderRadius:10,
paddingHorizontal:15,
height:50,
marginBottom:15
},

cancelBtn:{
backgroundColor:"#444",
paddingVertical:12,
paddingHorizontal:35,
borderRadius:10
},

submitBtn:{
backgroundColor:"#FFD700",
paddingVertical:12,
paddingHorizontal:35,
borderRadius:10
},




});        


