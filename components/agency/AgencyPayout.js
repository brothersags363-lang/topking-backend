// =====================================================
// AGENCY PAYOUT (UPI ya Bank) - ek hi form har jagah:
//   BD Panel / Official Panel / Admin Agency Panel (agency banate waqt, optional)
//   Agency owner ka panel (Add / Edit)
//   Admin Withdrawal Details -> "Agency details" popup (sirf dekhna)
// Data server par agencyPayouts/{agencyId} me (public agency doc me nahi).
// =====================================================
import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Image from '../FastImage';
import { callApi } from '../../utils/api';

export const EMPTY_PAYOUT = { method: '', holderName: '', mobile: '', upiId: '', bankName: '', accountNumber: '', ifsc: '' };

// Khali form -> null (optional). Galat -> Error. Sahi -> saaf object.
export function checkPayout(p) {
  if (!p || (p.method !== 'UPI' && p.method !== 'BANK')) return null;
  const holderName = String(p.holderName || '').trim();
  const mobile = String(p.mobile || '').replace(/\D/g, '');
  if (holderName.length < 3) throw new Error('Enter the account holder name');
  if (mobile && !/^[6-9]\d{9}$/.test(mobile)) throw new Error('Enter a valid 10-digit mobile number');
  if (p.method === 'UPI') {
    const upiId = String(p.upiId || '').trim();
    if (!/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(upiId)) throw new Error('Enter a valid UPI ID (example: name@ybl)');
    return { method: 'UPI', holderName, mobile, upiId };
  }
  const bankName = String(p.bankName || '').trim();
  const accountNumber = String(p.accountNumber || '').replace(/\s/g, '');
  const ifsc = String(p.ifsc || '').trim().toUpperCase();
  if (bankName.length < 2) throw new Error('Enter the bank name');
  if (!/^\d{9,18}$/.test(accountNumber)) throw new Error('Enter a valid account number (9 to 18 digits)');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new Error('Enter a valid IFSC code (example: SBIN0001234)');
  return { method: 'BANK', holderName, mobile, bankName, accountNumber, ifsc };
}

export const getAgencyPayout = (agencyId) => callApi('/agency/payout/get', { agencyId });
export const saveAgencyPayout = (agencyId, payout) => callApi('/agency/payout/save', { agencyId, payout });

// ---------- FORM ----------
function Field({ label, ...rest }) {
  return (
    <View style={s.field}>
      <Text style={s.fLabel}>{label}</Text>
      <TextInput placeholderTextColor="#666" style={s.input} {...rest} />
    </View>
  );
}

export const PayoutForm = memo(function PayoutForm({ value, onChange, optional }) {
  const v = value || EMPTY_PAYOUT;
  const set = (k) => (t) => onChange({ ...v, [k]: t });
  const pick = (m) => onChange({ ...v, method: v.method === m && optional ? '' : m });
  return (
    <View style={s.box}>
      <Text style={s.boxTitle}>💳 Payout details{optional ? ' (optional)' : ''}</Text>
      <View style={s.tabs}>
        {['UPI', 'BANK'].map((m) => (
          <TouchableOpacity key={m} style={[s.tab, v.method === m && s.tabOn]} onPress={() => pick(m)}>
            <Text style={[s.tabText, v.method === m && s.tabTextOn]}>{m === 'UPI' ? 'UPI ID' : 'Bank Account'}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {!v.method ? (
        <Text style={s.hint}>{optional ? 'Choose UPI or Bank to add it now, or add it later from the agency panel.' : 'Choose UPI or Bank.'}</Text>
      ) : (
        <>
          <Field label="Account holder name" value={v.holderName} onChangeText={set('holderName')} placeholder="Name as in bank / UPI" />
          {v.method === 'UPI' ? (
            <Field label="UPI ID" value={v.upiId} onChangeText={set('upiId')} placeholder="name@ybl" autoCapitalize="none" autoCorrect={false} />
          ) : (
            <>
              <Field label="Bank name" value={v.bankName} onChangeText={set('bankName')} placeholder="e.g. State Bank of India" />
              <Field label="Account number" value={v.accountNumber} onChangeText={set('accountNumber')} placeholder="9 to 18 digits" keyboardType="number-pad" maxLength={18} />
              <Field label="IFSC code" value={v.ifsc} onChangeText={(t) => set('ifsc')(t.toUpperCase())} placeholder="SBIN0001234" autoCapitalize="characters" autoCorrect={false} maxLength={11} />
            </>
          )}
          <Field label="Mobile (optional)" value={v.mobile} onChangeText={set('mobile')} placeholder="10-digit mobile" keyboardType="phone-pad" maxLength={10} />
        </>
      )}
    </View>
  );
});

// ---------- DEKHNA (copy ke saath) ----------
function Line({ label, value, copy }) {
  if (!value) return null;
  return (
    <View style={s.line}>
      <View style={{ flex: 1 }}>
        <Text style={s.lLabel}>{label}</Text>
        <Text style={s.lValue} selectable>{value}</Text>
      </View>
      {copy && (
        <TouchableOpacity
          style={s.copy}
          onPress={() => {
            Clipboard.setStringAsync(String(value)).catch(() => {});
            Alert.alert('Copied', `${label} copied`);
          }}
        >
          <Text style={s.copyText}>Copy</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export const PayoutView = memo(function PayoutView({ payout }) {
  if (!payout) return <Text style={s.none}>No UPI / bank added for this agency yet.</Text>;
  return (
    <View>
      <Line label="Method" value={payout.method === 'BANK' ? 'Bank Account' : 'UPI'} />
      <Line label="Account holder" value={payout.holderName} copy />
      {payout.method === 'BANK' ? (
        <>
          <Line label="Bank name" value={payout.bankName} copy />
          <Line label="Account number" value={payout.accountNumber} copy />
          <Line label="IFSC" value={payout.ifsc} copy />
        </>
      ) : (
        <Line label="UPI ID" value={payout.upiId} copy />
      )}
      <Line label="Mobile" value={payout.mobile} copy />
    </View>
  );
});

// ---------- POPUP: agency details (admin withdrawal) / add-edit (owner) ----------
// mode="view" -> sirf dekhna (+ Edit button agar canEdit). mode="edit" -> seedha form.
export const AgencyPayoutModal = memo(function AgencyPayoutModal({ visible, agencyId, onClose, canEdit, startInEdit }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY_PAYOUT);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!agencyId) return;
    setLoading(true);
    try {
      const r = await getAgencyPayout(agencyId);
      setData(r);
      if (startInEdit) {
        setForm(r.payout ? { ...EMPTY_PAYOUT, ...r.payout } : { ...EMPTY_PAYOUT, method: 'UPI' });
        setEditing(true);
      }
    } catch (e) {
      Alert.alert('Error', e?.message || 'Could not load');
      onClose && onClose();
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencyId, startInEdit]);

  useEffect(() => {
    if (visible) { setEditing(false); setData(null); load(); }
  }, [visible, load]);

  const save = async () => {
    if (busy) return;
    let p;
    try { p = checkPayout(form); } catch (e) { Alert.alert('Check details', e.message); return; }
    if (!p) { Alert.alert('Choose UPI or Bank'); return; }
    setBusy(true);
    try {
      await saveAgencyPayout(agencyId, p);
      setData((d) => (d ? { ...d, payout: { ...p, updatedAt: Date.now() } } : d));
      setEditing(false);
      Alert.alert('Saved ✅', 'Payout details updated.');
    } catch (e) {
      Alert.alert('Error', e?.message || 'Could not save');
    }
    setBusy(false);
  };

  const ag = data?.agency;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={s.bg} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
            {loading ? (
              <ActivityIndicator color="#FFD700" style={{ marginVertical: 40 }} />
            ) : (
              <>
                {ag && (
                  <View style={s.head}>
                    {ag.logo ? <Image source={{ uri: ag.logo }} style={s.logo} /> : <View style={[s.logo, s.logoEmpty]}><Text style={{ fontSize: 22 }}>🏢</Text></View>}
                    <View style={{ flex: 1 }}>
                      <Text style={s.agName} numberOfLines={1}>{ag.agencyName || 'Agency'}</Text>
                      <Text style={s.agSub} numberOfLines={1}>
                        Owner: {ag.ownerName || '-'}{ag.ownerUsername ? ` (@${ag.ownerUsername})` : ''}
                      </Text>
                      <Text style={s.agSub} numberOfLines={1}>
                        BD: {ag.bdUsername || '-'} • Hosts: {ag.totalMembers} • {ag.status === 'blocked' ? '🔴 Blocked' : '🟢 Active'}
                      </Text>
                    </View>
                  </View>
                )}
                {editing ? (
                  <PayoutForm value={form} onChange={setForm} />
                ) : (
                  <View style={s.box}>
                    <Text style={s.boxTitle}>💳 Agency payout</Text>
                    <PayoutView payout={data?.payout} />
                  </View>
                )}
              </>
            )}
          </ScrollView>

          <View style={s.btnRow}>
            <TouchableOpacity style={[s.btn, s.btnGrey]} onPress={editing && !startInEdit ? () => setEditing(false) : onClose}>
              <Text style={s.btnText}>{editing && !startInEdit ? 'Back' : 'Close'}</Text>
            </TouchableOpacity>
            {!loading && editing && (
              <TouchableOpacity style={[s.btn, s.btnGold, busy && { opacity: 0.6 }]} disabled={busy} onPress={save}>
                {busy ? <ActivityIndicator color="#000" /> : <Text style={[s.btnText, { color: '#000' }]}>Save</Text>}
              </TouchableOpacity>
            )}
            {!loading && !editing && canEdit && (
              <TouchableOpacity
                style={[s.btn, s.btnGold]}
                onPress={() => { setForm(data?.payout ? { ...EMPTY_PAYOUT, ...data.payout } : { ...EMPTY_PAYOUT, method: 'UPI' }); setEditing(true); }}
              >
                <Text style={[s.btnText, { color: '#000' }]}>{data?.payout ? 'Edit' : 'Add'}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
});

const s = StyleSheet.create({
  box: { backgroundColor: '#151515', borderRadius: 12, padding: 12, marginTop: 10, borderWidth: 1, borderColor: '#262626' },
  boxTitle: { color: '#FFD700', fontWeight: 'bold', fontSize: 15, marginBottom: 8 },
  tabs: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: '#222', alignItems: 'center', borderWidth: 1, borderColor: '#333' },
  tabOn: { backgroundColor: '#FFD700', borderColor: '#FFD700' },
  tabText: { color: '#bbb', fontWeight: 'bold', fontSize: 13 },
  tabTextOn: { color: '#000' },
  hint: { color: '#888', fontSize: 12, marginTop: 4 },
  field: { marginTop: 8 },
  fLabel: { color: '#999', fontSize: 12, marginBottom: 4 },
  input: { backgroundColor: '#0d0d0d', color: '#fff', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, borderWidth: 1, borderColor: '#2a2a2a' },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#2a2a2a' },
  lLabel: { color: '#888', fontSize: 12 },
  lValue: { color: '#fff', fontSize: 16, fontWeight: 'bold', marginTop: 2 },
  copy: { backgroundColor: '#262626', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, marginLeft: 10 },
  copyText: { color: '#FFD700', fontWeight: 'bold', fontSize: 12 },
  none: { color: '#ff9500', fontSize: 14, paddingVertical: 6 },
  bg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 18 },
  sheet: { backgroundColor: '#0b0b0b', borderRadius: 18, padding: 16, maxHeight: '88%', borderWidth: 1, borderColor: '#333' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#222' },
  logoEmpty: { alignItems: 'center', justifyContent: 'center' },
  agName: { color: '#fff', fontSize: 18, fontWeight: 'bold' },
  agSub: { color: '#aaa', fontSize: 12, marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  btn: { flex: 1, paddingVertical: 13, borderRadius: 12, alignItems: 'center' },
  btnGrey: { backgroundColor: '#2a2a2a' },
  btnGold: { backgroundColor: '#FFD700' },
  btnText: { color: '#fff', fontWeight: 'bold', fontSize: 15 },
});
