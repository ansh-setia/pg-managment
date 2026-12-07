import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorBox, FilePick, Loading, SecureImg, fmtDate, fmtTime, inr, monthName } from '../components.jsx';
import {
  CheckoutSettlementModal,
  InviteSuccessModal,
  NoticeModal,
  OfflinePaymentModal,
  ReceiptVoucherModal,
  SettlementVoucherModal,
} from '../pages/Manager.jsx';

const STATUS_BADGE = {
  vacant: { label: 'Vacant', cls: 'bg-success-soft text-on-success-soft' },
  occupied: { label: 'Occupied', cls: 'bg-primary-soft text-primary' },
  notice: { label: 'On Notice', cls: 'bg-warning-soft text-on-warning-soft' },
  invited: { label: 'Invite Sent', cls: 'bg-primary-soft text-primary' },
  active: { label: 'Active', cls: 'bg-success-soft text-on-success-soft' },
  left: { label: 'Past Stay', cls: 'bg-surface-2 text-ink-2 border border-line' },
};

const DOC_CATEGORIES = [
  ['agreement', 'Rental Agreement'],
  ['id_proof', 'ID Proof / Aadhaar'],
  ['police_verification', 'Police Verification'],
  ['receipt', 'Payment Receipt'],
  ['inventory', 'Bed Inventory / Inspection'],
  ['other', 'Other Document'],
];

const toInputDate = (d) => {
  if (!d) return '';
  try {
    return new Date(d).toISOString().slice(0, 10);
  } catch {
    return '';
  }
};

export function BedDetailModal({ bedId, isOpen, onClose, onUpdated }) {
  const [dossier, setDossier] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview'); // 'overview' | 'allocate' | 'history' | 'documents'
  const [msg, setMsg] = useState({ text: '', bad: false });
  const [busy, setBusy] = useState(false);

  // Nested operational modals
  const [payTenant, setPayTenant] = useState(null);
  const [noticeTenant, setNoticeTenant] = useState(null);
  const [checkoutTenant, setCheckoutTenant] = useState(null);
  const [receiptSlip, setReceiptSlip] = useState(null);
  const [settlementSlip, setSettlementSlip] = useState(null);
  const [inviteData, setInviteData] = useState(null);

  // Edit Bed Form state
  const [bedForm, setBedForm] = useState({
    label: '',
    rent: '',
    deposit: '',
    notes: '',
    syncCurrentTenantRent: true,
  });

  // Allocate Vacant Bed Form state
  const [allocMode, setAllocMode] = useState('active'); // 'active' | 'invited'
  const [occupyFullRoom, setOccupyFullRoom] = useState(false);
  const [adjustHostRent, setAdjustHostRent] = useState('');
  const [holdNewRent, setHoldNewRent] = useState('');
  const [allocForm, setAllocForm] = useState({
    name: '',
    phone: '',
    rent: '',
    deposit: '',
    foodCharge: 1000,
    bookingAmount: 2000,
    joinedOn: new Date().toISOString().slice(0, 10),
    aadhaarNumber: '',
    permanentAddress: '',
    collegeOrOffice: '',
    fatherName: '',
    fatherPhone: '',
    motherName: '',
    motherPhone: '',
    notes: '',
    idProof: '',
    photo: '',
    agreement: '',
    policeVerification: 'pending',
    initialPaidAmount: '',
    initialPaymentMethod: 'cash',
    initialPaymentRef: '',
  });

  // Edit Current Occupant / Selected Allocation Form state
  const [editingAllocId, setEditingAllocId] = useState(null);
  const [editAllocForm, setEditAllocForm] = useState(null);

  // Historical Stay Form state
  const [showHistForm, setShowHistForm] = useState(false);
  const [histForm, setHistForm] = useState({
    name: '',
    phone: '',
    rent: '',
    deposit: '',
    foodCharge: 0,
    joinedOn: '',
    leftOn: new Date().toISOString().slice(0, 10),
    historicalPaidAmount: '',
    settlementDeductions: 0,
    settlementNotes: '',
    aadhaarNumber: '',
    permanentAddress: '',
    fatherName: '',
    fatherPhone: '',
    notes: '',
    idProof: '',
    photo: '',
    agreement: '',
    policeVerification: 'done',
  });

  // Documents Tab state
  const [selectedDocAllocId, setSelectedDocAllocId] = useState('current');
  const [customDocForm, setCustomDocForm] = useState({
    target: 'allocation', // 'allocation' | 'bed'
    title: '',
    category: 'agreement',
    file: '',
    notes: '',
  });

  const loadDossier = async () => {
    if (!bedId) return;
    setLoading(true);
    setError('');
    try {
      const data = await api(`/owner/beds/${bedId}/details`);
      setDossier(data);
      setBedForm({
        label: data.bed.label || '',
        rent: data.bed.rent ?? 7500,
        deposit: data.bed.deposit ?? '',
        notes: data.bed.notes || '',
        syncCurrentTenantRent: true,
      });
      setAllocForm((prev) => ({
        ...prev,
        rent: prev.rent || data.bed.rent || 7500,
        deposit: prev.deposit || data.bed.deposit || (data.bed.rent ? data.bed.rent * 2 : 15000),
        bookingAmount: data.bed.bookingAmount || 2000,
      }));
      setOccupyFullRoom(false);
      setAdjustHostRent(data.heldBy ? String(data.bed.rent || '') : '');
      setHoldNewRent(data.roomSuggestedFullRent ? String(data.roomSuggestedFullRent) : '');
      setHistForm((prev) => ({
        ...prev,
        rent: prev.rent || data.bed.rent || 7500,
        deposit: prev.deposit || data.bed.deposit || (data.bed.rent ? data.bed.rent * 2 : 15000),
      }));
      if (data.currentAllocation) {
        setSelectedDocAllocId(String(data.currentAllocation.id));
        initEditAlloc(data.currentAllocation);
      } else if (data.allocations?.length > 0) {
        setSelectedDocAllocId(String(data.allocations[0].id));
        setEditingAllocId(null);
        setEditAllocForm(null);
      } else {
        setSelectedDocAllocId('bed');
        setEditingAllocId(null);
        setEditAllocForm(null);
      }
    } catch (err) {
      setError(err.message || 'Failed to load bed dossier');
    } finally {
      setLoading(false);
    }
  };

  const initEditAlloc = (a) => {
    if (!a) return;
    setEditingAllocId(String(a.id));
    setEditAllocForm({
      id: a.id,
      status: a.status,
      name: a.name || '',
      phone: a.phone || '',
      rent: a.rent ?? 7500,
      foodCharge: a.foodCharge ?? 0,
      deposit: a.deposit ?? 0,
      bookingAmount: a.bookingAmount ?? 0,
      joinedOn: toInputDate(a.joinedOn),
      leftOn: toInputDate(a.leftOn),
      aadhaarNumber: a.aadhaarNumber || '',
      permanentAddress: a.permanentAddress || '',
      collegeOrOffice: a.collegeOrOffice || '',
      fatherName: a.parent?.fatherName || '',
      fatherPhone: a.parent?.fatherPhone || '',
      motherName: a.parent?.motherName || '',
      motherPhone: a.parent?.motherPhone || '',
      notes: a.notes || '',
      syncBedRent: true,
    });
  };

  useEffect(() => {
    if (isOpen && bedId) {
      setTab('overview');
      setMsg({ text: '', bad: false });
      setShowHistForm(false);
      loadDossier();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, bedId]);

  if (!isOpen || !bedId) return null;

  const notifyAndRefresh = (text, nextDossier) => {
    setMsg({ text, bad: false });
    if (nextDossier) {
      setDossier(nextDossier);
    } else {
      loadDossier();
    }
    onUpdated?.();
  };

  const handleSaveBedConfig = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      const res = await api(`/owner/beds/${bedId}/details`, {
        method: 'PUT',
        body: {
          label: bedForm.label,
          rent: Number(bedForm.rent),
          deposit: bedForm.deposit === '' ? null : Number(bedForm.deposit),
          notes: bedForm.notes,
          syncCurrentTenantRent: bedForm.syncCurrentTenantRent,
        },
      });
      notifyAndRefresh('Bed configuration updated successfully ✓', res.dossier);
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleAllocateBed = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      const payload = {
        mode: allocMode,
        name: allocForm.name,
        phone: allocForm.phone,
        rent: Number(allocForm.rent),
        deposit: Number(allocForm.deposit || 0),
        foodCharge: Number(allocForm.foodCharge || 0),
        bookingAmount: Number(allocForm.bookingAmount || 2000),
        joinedOn: allocForm.joinedOn,
        aadhaarNumber: allocForm.aadhaarNumber,
        permanentAddress: allocForm.permanentAddress,
        collegeOrOffice: allocForm.collegeOrOffice,
        parent: {
          fatherName: allocForm.fatherName,
          fatherPhone: allocForm.fatherPhone,
          motherName: allocForm.motherName,
          motherPhone: allocForm.motherPhone,
        },
        notes: allocForm.notes,
        docs: {
          idProof: allocForm.idProof || undefined,
          photo: allocForm.photo || undefined,
          agreement: allocForm.agreement || undefined,
          policeVerification: allocForm.policeVerification,
        },
        initialPaidAmount: allocMode === 'active' ? Number(allocForm.initialPaidAmount || 0) : 0,
        initialPaymentMethod: allocForm.initialPaymentMethod,
        initialPaymentRef: allocForm.initialPaymentRef,
        occupyFullRoom: !dossier?.heldBy && occupyFullRoom,
        adjustHostRent: dossier?.heldBy && adjustHostRent !== '' ? Number(adjustHostRent) : undefined,
      };
      const res = await api(`/owner/beds/${bedId}/allocate`, { method: 'POST', body: payload });
      if (allocMode === 'invited') {
        setInviteData(res);
      }
      await loadDossier();
      onUpdated?.();
      setTab('overview');
      setMsg({
        text: allocMode === 'invited'
          ? 'Bed reserved & onboarding invite generated ✓'
          : `Bed ${dossier?.bed?.label} allocated to ${allocForm.name} ✓`,
        bad: false,
      });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleReleaseHold = async () => {
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      const res = await api(`/owner/beds/${bedId}/release-hold`, {
        method: 'POST',
        body: { adjustHostRent: adjustHostRent !== '' ? Number(adjustHostRent) : undefined },
      });
      notifyAndRefresh(`Bed ${dossier?.bed?.label} is now vacant and open for booking ✓`, res.dossier);
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleHoldRemaining = async () => {
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      const res = await api(`/owner/beds/${bedId}/hold-remaining`, {
        method: 'POST',
        body: { newRent: holdNewRent !== '' ? Number(holdNewRent) : undefined },
      });
      notifyAndRefresh(`Full room held under ${dossier?.currentAllocation?.name} ✓`, res.dossier);
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditAllocation = async (e) => {
    e.preventDefault();
    if (!editAllocForm?.id) return;
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      const res = await api(`/owner/allocations/${editAllocForm.id}`, {
        method: 'PATCH',
        body: {
          name: editAllocForm.name,
          phone: editAllocForm.phone,
          rent: Number(editAllocForm.rent),
          foodCharge: Number(editAllocForm.foodCharge || 0),
          deposit: Number(editAllocForm.deposit || 0),
          bookingAmount: Number(editAllocForm.bookingAmount || 0),
          joinedOn: editAllocForm.joinedOn || undefined,
          leftOn: editAllocForm.leftOn || undefined,
          aadhaarNumber: editAllocForm.aadhaarNumber,
          permanentAddress: editAllocForm.permanentAddress,
          collegeOrOffice: editAllocForm.collegeOrOffice,
          notes: editAllocForm.notes,
          syncBedRent: editAllocForm.syncBedRent,
          parent: {
            fatherName: editAllocForm.fatherName,
            fatherPhone: editAllocForm.fatherPhone,
            motherName: editAllocForm.motherName,
            motherPhone: editAllocForm.motherPhone,
          },
        },
      });
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Allocation & rent details updated ✓', bad: false });
      if (res.dossier?.currentAllocation) initEditAlloc(res.dossier.currentAllocation);
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleAddHistoricalAllocation = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ text: '', bad: false });
    try {
      await api(`/owner/beds/${bedId}/allocate`, {
        method: 'POST',
        body: {
          mode: 'historical',
          name: histForm.name,
          phone: histForm.phone,
          rent: Number(histForm.rent),
          deposit: Number(histForm.deposit || 0),
          foodCharge: Number(histForm.foodCharge || 0),
          joinedOn: histForm.joinedOn || undefined,
          leftOn: histForm.leftOn || undefined,
          historicalPaidAmount: Number(histForm.historicalPaidAmount || 0),
          settlementDeductions: Number(histForm.settlementDeductions || 0),
          settlementNotes: histForm.settlementNotes,
          aadhaarNumber: histForm.aadhaarNumber,
          permanentAddress: histForm.permanentAddress,
          parent: {
            fatherName: histForm.fatherName,
            fatherPhone: histForm.fatherPhone,
          },
          notes: histForm.notes,
          docs: {
            idProof: histForm.idProof || undefined,
            photo: histForm.photo || undefined,
            agreement: histForm.agreement || undefined,
            policeVerification: histForm.policeVerification,
          },
        },
      });
      setShowHistForm(false);
      setHistForm({
        name: '',
        phone: '',
        rent: dossier?.bed?.rent || 7500,
        deposit: dossier?.bed?.deposit || 15000,
        foodCharge: 0,
        joinedOn: '',
        leftOn: new Date().toISOString().slice(0, 10),
        historicalPaidAmount: '',
        settlementDeductions: 0,
        settlementNotes: '',
        aadhaarNumber: '',
        permanentAddress: '',
        fatherName: '',
        fatherPhone: '',
        notes: '',
        idProof: '',
        photo: '',
        agreement: '',
        policeVerification: 'done',
      });
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Historical allocation record added to bed history ✓', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteHistorical = async (alloc) => {
    if (!window.confirm(`Remove historical stay record for ${alloc.name}? Associated historical receipts/slips for this entry will be removed.`)) return;
    setBusy(true);
    try {
      await api(`/owner/allocations/${alloc.id}`, { method: 'DELETE' });
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Historical record removed ✓', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateKycSlot = async (tenantId, patchDocs) => {
    setBusy(true);
    try {
      await api(`/owner/allocations/${tenantId}`, { method: 'PATCH', body: { docs: patchDocs } });
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Document updated ✓', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleAddCustomDocument = async (e) => {
    e.preventDefault();
    if (!customDocForm.file) return setMsg({ text: 'Please select/upload a file first', bad: true });
    if (!customDocForm.title.trim()) return setMsg({ text: 'Please enter a document title', bad: true });

    setBusy(true);
    try {
      if (customDocForm.target === 'bed' || !selectedDocAlloc) {
        await api(`/owner/beds/${bedId}/documents`, {
          method: 'POST',
          body: {
            title: customDocForm.title,
            category: customDocForm.category,
            file: customDocForm.file,
            notes: customDocForm.notes,
          },
        });
      } else {
        await api(`/owner/allocations/${selectedDocAlloc.id}/documents`, {
          method: 'POST',
          body: {
            title: customDocForm.title,
            category: customDocForm.category,
            file: customDocForm.file,
            notes: customDocForm.notes,
          },
        });
      }
      setCustomDocForm({ ...customDocForm, title: '', file: '', notes: '' });
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Document uploaded and attached ✓', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCustomDocument = async (target, ownerId, docId) => {
    if (!window.confirm('Remove this attached document?')) return;
    setBusy(true);
    try {
      if (target === 'bed') {
        await api(`/owner/beds/${bedId}/documents/${docId}`, { method: 'DELETE' });
      } else {
        await api(`/owner/allocations/${ownerId}/documents/${docId}`, { method: 'DELETE' });
      }
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Document deleted ✓', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelNotice = async (t) => {
    if (!window.confirm(`Cancel move-out notice for ${t.name}?`)) return;
    setBusy(true);
    try {
      await api(`/manager/tenants/${t._id}/cancel-notice`, { method: 'POST' });
      await loadDossier();
      onUpdated?.();
      setMsg({ text: 'Notice cancelled successfully ✓', bad: false });
    } catch (err) {
      setMsg({ text: err.message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const bed = dossier?.bed;
  const room = dossier?.room;
  const block = dossier?.block;
  const property = dossier?.property;
  const cur = dossier?.currentAllocation;
  const heldBy = dossier?.heldBy;
  const roomBeds = dossier?.roomBeds || [];
  const otherVacantCount = dossier?.otherVacantCount || 0;
  const allocations = dossier?.allocations || [];
  const stats = dossier?.stats || {};
  const selectedDocAlloc = allocations.find((a) => String(a.id) === String(selectedDocAllocId)) || cur || allocations[0] || null;

  const bedStatusKey = cur?.status === 'invited' ? 'invited' : heldBy ? 'occupied' : bed?.status || 'vacant';
  const statusBadge = heldBy
    ? { label: `Held · Full Room (${heldBy.name})`, cls: 'bg-primary-soft text-primary' }
    : (STATUS_BADGE[bedStatusKey] || STATUS_BADGE.vacant);

  // Gather all system receipts & settlements across allocations on this bed
  const allReceipts = [];
  const allSettlements = [];
  for (const a of allocations) {
    for (const p of a.payments || []) {
      if (p.transactions?.length > 0) {
        for (const tx of p.transactions) {
          allReceipts.push({ tenant: a, payment: p, transaction: tx });
        }
      } else if (p.paidAmount > 0) {
        allReceipts.push({
          tenant: a,
          payment: p,
          transaction: {
            amount: p.paidAmount,
            paidAt: p.paidAt || p.dueDate,
            method: p.method || 'cash',
            receiptNo: p.receiptNo || 'PAID',
          },
        });
      }
    }
    if (a.settlement) {
      allSettlements.push({ tenant: a, settlement: a.settlement });
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div
        className="w-full max-w-3xl bg-surface rounded-3xl shadow-2xl border border-line flex flex-col max-h-[94vh] overflow-hidden print:max-h-none print:shadow-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-line bg-surface-2/70 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[24px]">bed</span>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="font-headline text-lg font-bold text-ink truncate">
                  Bed {bed?.label || '—'}
                </h2>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-xs text-ink-2 truncate">
                {property?.name ? `${property.name} · ` : ''}{block?.name} · Floor {room?.floor ?? 0} · Room {room?.number} ({room?.sharingType || 2}-Sharing)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              title="Print Bed Dossier"
              className="w-8 h-8 rounded-full bg-surface border border-line flex items-center justify-center text-ink-2 hover:text-ink"
            >
              <span className="material-symbols-outlined text-[18px]">print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-surface border border-line flex items-center justify-center text-ink-2 hover:text-ink text-sm font-bold"
            >
              ✕
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8"><Loading /></div>
        ) : error ? (
          <div className="p-6"><ErrorBox text={error} /></div>
        ) : (
          <>
            {/* Quick KPI Ribbon */}
            <div className="grid grid-cols-4 gap-2 px-5 py-3 bg-surface-2/40 border-b border-line shrink-0">
              <div className="bg-surface border border-line rounded-xl px-2.5 py-2 text-center">
                <span className="block text-[10px] text-ink-2 uppercase font-semibold">Rent / Mo</span>
                <b className="text-sm font-bold text-primary tabular-nums">{inr(cur?.rent ?? bed.rent)}</b>
              </div>
              <div className="bg-surface border border-line rounded-xl px-2.5 py-2 text-center">
                <span className="block text-[10px] text-ink-2 uppercase font-semibold">Total Stays</span>
                <b className="text-sm font-bold text-ink tabular-nums">{stats.totalAllocations || 0}</b>
              </div>
              <div className="bg-surface border border-line rounded-xl px-2.5 py-2 text-center">
                <span className="block text-[10px] text-ink-2 uppercase font-semibold">Collected</span>
                <b className="text-sm font-bold text-success tabular-nums">{inr(stats.totalRevenueCollected || 0)}</b>
              </div>
              <div className="bg-surface border border-line rounded-xl px-2.5 py-2 text-center">
                <span className="block text-[10px] text-ink-2 uppercase font-semibold">Documents</span>
                <b className="text-sm font-bold text-ink tabular-nums">{stats.totalDocuments || 0}</b>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="px-5 pt-3 pb-1 border-b border-line bg-surface shrink-0 print:hidden">
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-surface-2 border border-line">
                {[
                  ['overview', 'dashboard', 'Overview'],
                  ['allocate', 'person_add', cur ? 'Occupant & Rent' : heldBy ? 'Add Roommate' : 'Allocate Bed'],
                  ['history', 'history', `History (${allocations.length})`],
                  ['documents', 'folder_open', `Docs (${stats.totalDocuments || 0})`],
                ].map(([k, icon, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTab(k)}
                    className={`py-2 px-2 rounded-lg text-[11px] sm:text-xs font-semibold transition-all inline-flex items-center justify-center gap-1 ${
                      tab === k ? 'bg-surface text-primary shadow-sm font-bold' : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">{icon}</span>
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Main Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
              {msg.text && (
                <div className={`rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center justify-between ${msg.bad ? 'bg-danger-soft text-on-danger-soft' : 'bg-success-soft text-on-success-soft'}`}>
                  <span>{msg.text}</span>
                  <button type="button" onClick={() => setMsg({ text: '', bad: false })} className="font-bold opacity-70 hover:opacity-100">✕</button>
                </div>
              )}

              {/* ================================================================= */}
              {/* TAB 1: OVERVIEW & BED CONFIGURATION                               */}
              {/* ================================================================= */}
              {tab === 'overview' && (
                <div className="flex flex-col gap-4">
                  {/* Current Allocation Card or Vacant Callout */}
                  {cur ? (
                    <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-11 rounded-full bg-primary text-on-primary font-bold flex items-center justify-center text-sm shrink-0">
                            {(cur.name || 'TN').slice(0, 2).toUpperCase()}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-title text-base font-bold text-ink">{cur.name}</h3>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_BADGE[cur.status]?.cls}`}>
                                {STATUS_BADGE[cur.status]?.label}
                              </span>
                            </div>
                            <p className="text-xs text-ink-2 tabular-nums">
                              📞 {cur.phone} · Joined {fmtDate(cur.joinedOn)} · Police Verification:{' '}
                              <b className={cur.docs?.policeVerification === 'done' ? 'text-success' : 'text-warning'}>
                                {cur.docs?.policeVerification === 'done' ? 'Done ✓' : cur.docs?.policeVerification === 'submitted' ? 'Submitted' : 'Pending'}
                              </b>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 print:hidden">
                          <a
                            href={`tel:${cur.phone}`}
                            className="px-3 py-1.5 rounded-full bg-surface border border-line text-ink text-xs font-semibold hover:bg-surface-2 inline-flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[15px]">call</span>
                            <span>Call</span>
                          </a>
                          <a
                            href={`https://wa.me/91${cur.phone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-3 py-1.5 rounded-full bg-[#25D366] text-white text-xs font-bold hover:opacity-90 inline-flex items-center gap-1"
                          >
                            <span className="material-symbols-outlined text-[15px]">chat</span>
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>

                      {/* Rent / Deposit / Paid / Dues breakdown */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div className="bg-surface rounded-xl p-2.5 border border-line">
                          <span className="text-[10px] text-ink-2 block">Monthly Rent</span>
                          <b className="text-sm text-ink tabular-nums">{inr(cur.rent)}</b>
                          {cur.foodCharge > 0 && <span className="block text-[10px] text-ink-2">+{inr(cur.foodCharge)} food</span>}
                        </div>
                        <div className="bg-surface rounded-xl p-2.5 border border-line">
                          <span className="text-[10px] text-ink-2 block">Security Deposit</span>
                          <b className="text-sm text-ink tabular-nums">{inr(cur.deposit)}</b>
                        </div>
                        <div className="bg-surface rounded-xl p-2.5 border border-line">
                          <span className="text-[10px] text-ink-2 block">Rent Collected</span>
                          <b className="text-sm text-success tabular-nums">{inr(cur.totalPaid)}</b>
                        </div>
                        <div className="bg-surface rounded-xl p-2.5 border border-line">
                          <span className="text-[10px] text-ink-2 block">Pending Dues</span>
                          <b className={`text-sm tabular-nums ${cur.pendingDues > 0 ? 'text-warning' : 'text-ink-2'}`}>
                            {inr(cur.pendingDues)}
                          </b>
                        </div>
                      </div>

                      {cur.status === 'notice' && cur.notice && (
                        <div className="bg-warning-soft text-on-warning-soft px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between flex-wrap gap-2">
                          <span>⚠️ Vacating Date: <b>{fmtDate(cur.notice.vacatingDate || cur.noticeDate)}</b></span>
                          <span className="capitalize">Reason: {cur.notice.reason || 'Notice'}</span>
                        </div>
                      )}

                      {cur.status === 'invited' && cur.invitePath && (
                        <div className="bg-surface border border-primary/30 rounded-xl px-3.5 py-2 text-xs flex items-center justify-between gap-2">
                          <span className="text-primary font-semibold">Pending Student Self-Onboarding</span>
                          <button
                            type="button"
                            onClick={() => setInviteData({ tenant: cur, inviteToken: cur.inviteToken, invitePath: cur.invitePath })}
                            className="px-3 py-1 rounded-full bg-primary text-on-primary font-bold text-[11px]"
                          >
                            Share Invite Link
                          </button>
                        </div>
                      )}

                      {/* All Actions Bar */}
                      <div className="flex flex-wrap items-center gap-2 pt-1 print:hidden">
                        <button
                          type="button"
                          onClick={() => setPayTenant({ _id: cur.id, name: cur.name, room: room?.number })}
                          className="px-3.5 py-1.5 rounded-full bg-success-soft text-on-success-soft text-xs font-bold inline-flex items-center gap-1 hover:opacity-90"
                        >
                          <span className="material-symbols-outlined text-[15px]">payments</span>
                          <span>Collect Rent</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab('allocate')}
                          className="px-3.5 py-1.5 rounded-full bg-surface border border-line text-ink text-xs font-semibold inline-flex items-center gap-1 hover:bg-surface-2"
                        >
                          <span className="material-symbols-outlined text-[15px]">edit</span>
                          <span>Edit Occupant & Rent</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTab('documents')}
                          className="px-3.5 py-1.5 rounded-full bg-surface border border-line text-ink text-xs font-semibold inline-flex items-center gap-1 hover:bg-surface-2"
                        >
                          <span className="material-symbols-outlined text-[15px]">description</span>
                          <span>Documents ({stats.totalDocuments || 0})</span>
                        </button>
                        {cur.status !== 'notice' ? (
                          <button
                            type="button"
                            onClick={() => setNoticeTenant({ _id: cur.id, name: cur.name, bed: { label: bed.label } })}
                            className="px-3.5 py-1.5 rounded-full bg-primary-soft text-primary text-xs font-bold inline-flex items-center gap-1 hover:opacity-90"
                          >
                            <span className="material-symbols-outlined text-[15px]">schedule</span>
                            <span>Give Notice</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleCancelNotice(cur)}
                            className="px-3.5 py-1.5 rounded-full bg-surface border border-line text-ink-2 text-xs font-semibold inline-flex items-center gap-1 hover:text-ink"
                          >
                            <span className="material-symbols-outlined text-[15px]">cancel</span>
                            <span>Cancel Notice</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCheckoutTenant({ _id: cur.id, name: cur.name, room: room?.number })}
                          className="px-3.5 py-1.5 rounded-full bg-danger-soft text-on-danger-soft text-xs font-bold inline-flex items-center gap-1 hover:opacity-90"
                        >
                          <span className="material-symbols-outlined text-[15px]">logout</span>
                          <span>Checkout & Settle</span>
                        </button>
                      </div>
                    </div>
                  ) : heldBy ? (
                    <div className="rounded-2xl border border-primary/30 bg-primary-soft/20 p-5 flex flex-col gap-3">
                      <div>
                        <h3 className="font-title text-base font-bold text-ink">
                          Held for {heldBy.name}&apos;s Full-Room Stay
                        </h3>
                        <p className="text-xs text-ink-2 mt-0.5">
                          No duplicate profile was created for {bed.label}. You can assign a roommate here anytime or release this bed back to vacant.
                        </p>
                      </div>
                      <label className="flex flex-col gap-1 max-w-xs print:hidden">
                        <span className="font-label text-[11px] font-semibold text-ink-2">
                          Adjust {heldBy.name}&apos;s rent when adding roommate / releasing (₹/mo)
                        </span>
                        <input
                          type="number"
                          min="0"
                          placeholder={`Keep current (${inr(heldBy.rent)})`}
                          value={adjustHostRent}
                          onChange={(e) => setAdjustHostRent(e.target.value)}
                          className="px-3 py-1.5 rounded-xl bg-surface border border-line text-xs font-bold text-ink tabular-nums focus:border-primary focus:outline-none"
                        />
                      </label>
                      <div className="flex items-center gap-2 flex-wrap print:hidden">
                        <button
                          type="button"
                          onClick={() => { setAllocMode('active'); setTab('allocate'); }}
                          className="px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95"
                        >
                          + Assign Roommate to {bed.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setAllocMode('invited'); setTab('allocate'); }}
                          className="px-4 py-2 rounded-full bg-surface border border-line text-ink text-xs font-semibold hover:bg-surface-2"
                        >
                          ⚡ Spot Allot Roommate
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleReleaseHold}
                          className="px-4 py-2 rounded-full bg-surface border border-line text-ink-2 text-xs font-semibold hover:text-ink disabled:opacity-50"
                        >
                          Release Bed (Make Vacant)
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-success/30 bg-success-soft/25 p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
                      <div>
                        <h3 className="font-title text-base font-bold text-ink">Bed {bed.label} is Ready & Vacant</h3>
                        <p className="text-xs text-ink-2 mt-0.5">
                          Allocate directly with full details & documents, send a WhatsApp invite link, or log past stay history.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 print:hidden">
                        <button
                          type="button"
                          onClick={() => { setAllocMode('active'); setTab('allocate'); }}
                          className="px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95"
                        >
                          + Allocate Bed
                        </button>
                        <button
                          type="button"
                          onClick={() => { setAllocMode('invited'); setTab('allocate'); }}
                          className="px-4 py-2 rounded-full bg-surface border border-line text-ink text-xs font-semibold hover:bg-surface-2"
                        >
                          ⚡ Spot Allot
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Room Sharing Status (for multi-bed rooms when an occupant exists) */}
                  {cur && roomBeds.length > 1 && (
                    <div className="bg-surface border border-line rounded-2xl p-4 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="font-title text-sm font-bold text-ink">
                          Room {room?.number} Sharing Arrangement
                        </span>
                        <span className="text-[11px] font-semibold text-ink-2">
                          {roomBeds.some((rb) => rb.heldBy === String(cur.id))
                            ? 'Independent Full-Room Stay'
                            : `${roomBeds.length}-Sharing`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {roomBeds.map((rb) => (
                          <span
                            key={rb.id}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                              rb.isCurrentBed
                                ? 'bg-primary text-on-primary border-primary'
                                : rb.isRoomHold
                                ? 'bg-primary-soft/50 text-primary border-primary/30'
                                : rb.status === 'vacant'
                                ? 'bg-success-soft text-on-success-soft border-success/30'
                                : 'bg-surface-2 text-ink border-line'
                            }`}
                          >
                            {rb.label}:{' '}
                            {rb.isCurrentBed
                              ? `${cur.name} (This bed)`
                              : rb.isRoomHold
                              ? `Held for ${rb.heldByName || 'Full Room'}`
                              : rb.status === 'vacant'
                              ? 'Vacant'
                              : rb.tenantName || 'Occupied'}
                          </span>
                        ))}
                      </div>
                      {otherVacantCount > 0 && (
                        <div className="pt-2 border-t border-line flex items-center justify-between gap-2 flex-wrap print:hidden">
                          <div className="flex items-center gap-2 text-xs text-ink-2">
                            <span>Want {cur.name} to occupy the complete room solo?</span>
                            <input
                              type="number"
                              min="0"
                              placeholder="Full room rent ₹"
                              value={holdNewRent}
                              onChange={(e) => setHoldNewRent(e.target.value)}
                              className="w-28 px-2.5 py-1 rounded-lg bg-surface border border-line text-xs font-bold text-ink tabular-nums"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleHoldRemaining}
                            className="px-3.5 py-1.5 rounded-full bg-primary-soft text-primary text-xs font-bold hover:opacity-90 disabled:opacity-50"
                          >
                            Hold Remaining {otherVacantCount} Bed(s)
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bed Configuration & Default Pricing Form */}
                  <form onSubmit={handleSaveBedConfig} className="bg-surface border border-line rounded-2xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-title text-sm font-bold text-ink">Bed Details & Default Pricing</h3>
                      {bed.daysVacant != null && (
                        <span className="text-[11px] text-ink-2">Vacant for {bed.daysVacant} day(s)</span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-xs font-semibold text-ink-2">Bed Label</span>
                        <input
                          type="text"
                          required
                          value={bedForm.label}
                          onChange={(e) => setBedForm({ ...bedForm, label: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-sm font-bold text-ink focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-xs font-semibold text-ink-2">Monthly Rent (₹)</span>
                        <input
                          type="number"
                          min="0"
                          required
                          value={bedForm.rent}
                          onChange={(e) => setBedForm({ ...bedForm, rent: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-sm font-bold text-ink tabular-nums focus:border-primary focus:outline-none"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-xs font-semibold text-ink-2">Default Deposit (₹)</span>
                        <input
                          type="number"
                          min="0"
                          placeholder={`Auto (${inr((bedForm.rent || 0) * 2)})`}
                          value={bedForm.deposit}
                          onChange={(e) => setBedForm({ ...bedForm, deposit: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-sm font-semibold text-ink tabular-nums focus:border-primary focus:outline-none"
                        />
                      </label>
                    </div>

                    <label className="flex flex-col gap-1">
                      <span className="font-label text-xs font-semibold text-ink-2">Bed Notes / Amenities</span>
                      <input
                        type="text"
                        placeholder="e.g. Window corner bed, study table, wardrobe key handed over"
                        value={bedForm.notes}
                        onChange={(e) => setBedForm({ ...bedForm, notes: e.target.value })}
                        className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink focus:border-primary focus:outline-none"
                      />
                    </label>

                    <div className="flex items-center justify-between flex-wrap gap-2 pt-1 print:hidden">
                      {cur ? (
                        <label className="flex items-center gap-2 text-xs text-ink-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bedForm.syncCurrentTenantRent}
                            onChange={(e) => setBedForm({ ...bedForm, syncCurrentTenantRent: e.target.checked })}
                            className="accent-primary"
                          />
                          <span>Update current occupant's monthly rent too</span>
                        </label>
                      ) : <span />}

                      <button
                        type="submit"
                        disabled={busy}
                        className="px-5 py-2 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {busy ? 'Saving...' : 'Save Bed Details'}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* ================================================================= */}
              {/* TAB 2: ALLOCATE VACANT BED OR EDIT CURRENT OCCUPANT               */}
              {/* ================================================================= */}
              {tab === 'allocate' && (
                <div className="flex flex-col gap-4">
                  {!cur ? (
                    <form onSubmit={handleAllocateBed} className="bg-surface border border-line rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
                      {/* Allocation Mode Switcher */}
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface-2 border border-line">
                        <button
                          type="button"
                          onClick={() => setAllocMode('active')}
                          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                            allocMode === 'active' ? 'bg-surface text-primary shadow-sm font-bold' : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          Full Direct Check-in (Details & Docs)
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllocMode('invited')}
                          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                            allocMode === 'invited' ? 'bg-surface text-primary shadow-sm font-bold' : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          ⚡ Spot Allot (Send Invite Link)
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Tenant Full Name *</span>
                          <input
                            required
                            placeholder="e.g. Rohan Verma"
                            value={allocForm.name}
                            onChange={(e) => setAllocForm({ ...allocForm, name: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">10-Digit Mobile (WhatsApp) *</span>
                          <input
                            required
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="e.g. 9876543210"
                            value={allocForm.phone}
                            onChange={(e) => setAllocForm({ ...allocForm, phone: e.target.value.replace(/\D/g, '') })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums focus:border-primary focus:outline-none"
                          />
                        </label>
                      </div>

                      {heldBy && (
                        <div className="p-3.5 rounded-2xl bg-primary-soft/30 border border-primary/30 flex flex-col gap-2">
                          <div className="text-xs font-bold text-primary">
                            Adding Roommate to share Room {room?.number} with {heldBy.name}
                          </div>
                          <p className="text-[11px] text-ink-2">
                            {heldBy.name} currently holds this bed as part of an independent room stay (rent {inr(heldBy.rent)}/mo).
                          </p>
                          <label className="flex items-center justify-between gap-2 flex-wrap pt-1">
                            <span className="text-xs font-semibold text-ink">
                              Update {heldBy.name}&apos;s monthly rent to (₹):
                            </span>
                            <input
                              type="number"
                              min="0"
                              placeholder="Leave blank to keep current"
                              value={adjustHostRent}
                              onChange={(e) => setAdjustHostRent(e.target.value)}
                              className="w-36 px-3 py-1.5 rounded-xl bg-surface border border-line text-xs font-bold text-ink tabular-nums focus:border-primary focus:outline-none"
                            />
                          </label>
                        </div>
                      )}

                      {!heldBy && otherVacantCount > 0 && (
                        <label className="p-3.5 rounded-2xl bg-surface-2 border border-line flex items-start gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={occupyFullRoom}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setOccupyFullRoom(checked);
                              setAllocForm((prev) => ({
                                ...prev,
                                rent: checked
                                  ? (dossier?.roomSuggestedFullRent || prev.rent)
                                  : (bed.rent || prev.rent),
                              }));
                            }}
                            className="mt-0.5 w-4 h-4 accent-primary"
                          />
                          <div className="flex flex-col gap-0.5 text-xs">
                            <span className="font-bold text-ink">
                              Book complete Room {room?.number} independently (hold {otherVacantCount} other vacant bed{otherVacantCount > 1 ? 's' : ''})
                            </span>
                            <span className="text-[11px] text-ink-2">
                              Locks the remaining bed(s) under this tenant without duplicating their profile. You can assign a roommate later anytime.
                            </span>
                          </div>
                        </label>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Rent / Mo (₹) *</span>
                          <input
                            type="number"
                            required
                            value={allocForm.rent}
                            onChange={(e) => setAllocForm({ ...allocForm, rent: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm font-bold text-ink tabular-nums focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Deposit (₹)</span>
                          <input
                            type="number"
                            value={allocForm.deposit}
                            onChange={(e) => setAllocForm({ ...allocForm, deposit: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums focus:border-primary focus:outline-none"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Food Charge (₹)</span>
                          <input
                            type="number"
                            value={allocForm.foodCharge}
                            onChange={(e) => setAllocForm({ ...allocForm, foodCharge: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums focus:border-primary focus:outline-none"
                          />
                        </label>
                        {allocMode === 'active' ? (
                          <label className="flex flex-col gap-1">
                            <span className="font-label text-xs font-semibold text-ink-2">Move-in Date</span>
                            <input
                              type="date"
                              value={allocForm.joinedOn}
                              onChange={(e) => setAllocForm({ ...allocForm, joinedOn: e.target.value })}
                              className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink focus:border-primary focus:outline-none"
                            />
                          </label>
                        ) : (
                          <label className="flex flex-col gap-1">
                            <span className="font-label text-xs font-semibold text-ink-2">Token Amount (₹)</span>
                            <input
                              type="number"
                              value={allocForm.bookingAmount}
                              onChange={(e) => setAllocForm({ ...allocForm, bookingAmount: e.target.value })}
                              className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums focus:border-primary focus:outline-none"
                            />
                          </label>
                        )}
                      </div>

                      {allocMode === 'active' && (
                        <>
                          {/* Optional Initial Payment on Check-in */}
                          <div className="p-3 rounded-2xl bg-surface-2 border border-line flex flex-col gap-2.5">
                            <span className="text-xs font-bold text-primary">Initial Rent Payment Received Now (Optional)</span>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <input
                                type="number"
                                min="0"
                                placeholder="Paid Amount (₹)"
                                value={allocForm.initialPaidAmount}
                                onChange={(e) => setAllocForm({ ...allocForm, initialPaidAmount: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs font-bold text-ink tabular-nums"
                              />
                              <select
                                value={allocForm.initialPaymentMethod}
                                onChange={(e) => setAllocForm({ ...allocForm, initialPaymentMethod: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                              >
                                <option value="cash">Cash</option>
                                <option value="upi_owner">UPI to Owner</option>
                                <option value="neft">NEFT / IMPS</option>
                                <option value="cheque">Cheque</option>
                              </select>
                              <input
                                type="text"
                                placeholder="UTR / Ref No."
                                value={allocForm.initialPaymentRef}
                                onChange={(e) => setAllocForm({ ...allocForm, initialPaymentRef: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                              />
                            </div>
                          </div>

                          {/* KYC, Address & Parent Info */}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <label className="flex flex-col gap-1">
                              <span className="font-label text-xs font-semibold text-ink-2">Aadhaar / Govt ID Number</span>
                              <input
                                placeholder="XXXX XXXX XXXX"
                                value={allocForm.aadhaarNumber}
                                onChange={(e) => setAllocForm({ ...allocForm, aadhaarNumber: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="font-label text-xs font-semibold text-ink-2">College / Office</span>
                              <input
                                placeholder="e.g. Delhi University / TCS"
                                value={allocForm.collegeOrOffice}
                                onChange={(e) => setAllocForm({ ...allocForm, collegeOrOffice: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                              />
                            </label>
                            <label className="flex flex-col gap-1 sm:col-span-2">
                              <span className="font-label text-xs font-semibold text-ink-2">Permanent Address</span>
                              <input
                                placeholder="Full home address"
                                value={allocForm.permanentAddress}
                                onChange={(e) => setAllocForm({ ...allocForm, permanentAddress: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="font-label text-xs font-semibold text-ink-2">Father / Guardian Name</span>
                              <input
                                value={allocForm.fatherName}
                                onChange={(e) => setAllocForm({ ...allocForm, fatherName: e.target.value })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                              />
                            </label>
                            <label className="flex flex-col gap-1">
                              <span className="font-label text-xs font-semibold text-ink-2">Parent Contact Phone</span>
                              <input
                                inputMode="numeric"
                                maxLength={10}
                                value={allocForm.fatherPhone}
                                onChange={(e) => setAllocForm({ ...allocForm, fatherPhone: e.target.value.replace(/\D/g, '') })}
                                className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink tabular-nums"
                              />
                            </label>
                          </div>

                          {/* Document Uploads */}
                          <div className="flex flex-col gap-2 pt-1">
                            <span className="font-label text-xs font-bold text-primary">Documents Created / Uploaded</span>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              <FilePick label="ID Proof" value={allocForm.idProof} onChange={(v) => setAllocForm({ ...allocForm, idProof: v })} accept="image/*,application/pdf" />
                              <FilePick label="Tenant Photo" value={allocForm.photo} onChange={(v) => setAllocForm({ ...allocForm, photo: v })} />
                              <FilePick label="Rent Agreement" value={allocForm.agreement} onChange={(v) => setAllocForm({ ...allocForm, agreement: v })} accept="image/*,application/pdf" />
                              <select
                                value={allocForm.policeVerification}
                                onChange={(e) => setAllocForm({ ...allocForm, policeVerification: e.target.value })}
                                className="px-2.5 py-2 rounded-xl bg-surface border border-line text-xs font-semibold text-ink"
                              >
                                <option value="pending">Police Ver: Pending</option>
                                <option value="submitted">Police Ver: Submitted</option>
                                <option value="done">Police Ver: Done ✓</option>
                              </select>
                            </div>
                          </div>
                        </>
                      )}

                      <label className="flex flex-col gap-1">
                        <span className="font-label text-xs font-semibold text-ink-2">Allocation Notes</span>
                        <input
                          placeholder="Any special terms, furniture handed over, etc."
                          value={allocForm.notes}
                          onChange={(e) => setAllocForm({ ...allocForm, notes: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full py-3 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {busy ? 'Allocating...' : allocMode === 'invited' ? '⚡ Reserve Bed & Send Onboarding Link' : 'Allocate Bed & Save Details'}
                      </button>
                    </form>
                  ) : editAllocForm && (
                    /* Edit Existing Allocation (Current or Selected Historical) */
                    <form onSubmit={handleSaveEditAllocation} className="bg-surface border border-line rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div>
                          <h3 className="font-title text-sm font-bold text-ink">
                            Edit Allocation Details — {editAllocForm.name}
                          </h3>
                          <p className="text-xs text-ink-2">Update occupant profile, monthly rent, deposit, move-in date & guardian info</p>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${STATUS_BADGE[editAllocForm.status]?.cls}`}>
                          {STATUS_BADGE[editAllocForm.status]?.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Tenant Name</span>
                          <input
                            required
                            value={editAllocForm.name}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, name: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm font-semibold text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Mobile Number</span>
                          <input
                            required
                            value={editAllocForm.phone}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, phone: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Agreed Rent (₹/mo)</span>
                          <input
                            type="number"
                            required
                            value={editAllocForm.rent}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, rent: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm font-bold text-primary tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Food Charge (₹)</span>
                          <input
                            type="number"
                            value={editAllocForm.foodCharge}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, foodCharge: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Deposit Held (₹)</span>
                          <input
                            type="number"
                            value={editAllocForm.deposit}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, deposit: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-sm text-ink tabular-nums"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Joined Date</span>
                          <input
                            type="date"
                            value={editAllocForm.joinedOn}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, joinedOn: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Aadhaar / ID Number</span>
                          <input
                            value={editAllocForm.aadhaarNumber}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, aadhaarNumber: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">College / Workplace</span>
                          <input
                            value={editAllocForm.collegeOrOffice}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, collegeOrOffice: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1 sm:col-span-2">
                          <span className="font-label text-xs font-semibold text-ink-2">Permanent Address</span>
                          <input
                            value={editAllocForm.permanentAddress}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, permanentAddress: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Father / Guardian Name</span>
                          <input
                            value={editAllocForm.fatherName}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, fatherName: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-xs font-semibold text-ink-2">Father / Guardian Phone</span>
                          <input
                            value={editAllocForm.fatherPhone}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, fatherPhone: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink tabular-nums"
                          />
                        </label>
                      </div>

                      <label className="flex flex-col gap-1">
                        <span className="font-label text-xs font-semibold text-ink-2">Notes / Agreement Remarks</span>
                        <input
                          value={editAllocForm.notes}
                          onChange={(e) => setEditAllocForm({ ...editAllocForm, notes: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                        />
                      </label>

                      <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-line">
                        <label className="flex items-center gap-2 text-xs text-ink-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editAllocForm.syncBedRent}
                            onChange={(e) => setEditAllocForm({ ...editAllocForm, syncBedRent: e.target.checked })}
                            className="accent-primary"
                          />
                          <span>Also sync rent to bed base rate</span>
                        </label>
                        <button
                          type="submit"
                          disabled={busy}
                          className="px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
                        >
                          {busy ? 'Saving...' : 'Save Changes'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* ================================================================= */}
              {/* TAB 3: COMPLETE BED ALLOCATION HISTORY                            */}
              {/* ================================================================= */}
              {tab === 'history' && (
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <h3 className="font-title text-sm font-bold text-ink">Bed Allocation & Rental History</h3>
                      <p className="text-xs text-ink-2">Every past & current tenant on Bed {bed.label}, rent charged & settlements</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowHistForm(!showHistForm)}
                      className="px-3.5 py-1.5 rounded-full bg-primary-soft text-primary text-xs font-bold hover:opacity-90 inline-flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[16px]">{showHistForm ? 'close' : 'add'}</span>
                      <span>{showHistForm ? 'Cancel' : '+ Add Past Allocation'}</span>
                    </button>
                  </div>

                  {/* Add Historical Allocation Form */}
                  {showHistForm && (
                    <form onSubmit={handleAddHistoricalAllocation} className="bg-surface-2 border border-primary/30 rounded-2xl p-4 flex flex-col gap-3">
                      <span className="text-xs font-bold text-primary uppercase tracking-wider">Record Past Stay in History</span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          required
                          placeholder="Past Tenant Name *"
                          value={histForm.name}
                          onChange={(e) => setHistForm({ ...histForm, name: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-xs font-semibold text-ink"
                        />
                        <input
                          placeholder="Mobile Number (10 digits)"
                          value={histForm.phone}
                          onChange={(e) => setHistForm({ ...histForm, phone: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink tabular-nums"
                        />
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-ink-2">Move-in Date</span>
                          <input
                            type="date"
                            value={histForm.joinedOn}
                            onChange={(e) => setHistForm({ ...histForm, joinedOn: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-ink-2">Move-out Date</span>
                          <input
                            type="date"
                            value={histForm.leftOn}
                            onChange={(e) => setHistForm({ ...histForm, leftOn: e.target.value })}
                            className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-ink-2">Rent/Mo (₹) *</span>
                          <input
                            type="number"
                            required
                            value={histForm.rent}
                            onChange={(e) => setHistForm({ ...histForm, rent: e.target.value })}
                            className="px-2.5 py-1.5 rounded-xl bg-surface border border-line text-xs font-bold text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-ink-2">Deposit (₹)</span>
                          <input
                            type="number"
                            value={histForm.deposit}
                            onChange={(e) => setHistForm({ ...histForm, deposit: e.target.value })}
                            className="px-2.5 py-1.5 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-ink-2">Total Rent Paid (₹)</span>
                          <input
                            type="number"
                            placeholder="Optional"
                            value={histForm.historicalPaidAmount}
                            onChange={(e) => setHistForm({ ...histForm, historicalPaidAmount: e.target.value })}
                            className="px-2.5 py-1.5 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="text-[11px] font-semibold text-ink-2">Deductions (₹)</span>
                          <input
                            type="number"
                            value={histForm.settlementDeductions}
                            onChange={(e) => setHistForm({ ...histForm, settlementDeductions: e.target.value })}
                            className="px-2.5 py-1.5 rounded-xl bg-surface border border-line text-xs text-ink"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        <FilePick label="Past ID Proof" value={histForm.idProof} onChange={(v) => setHistForm({ ...histForm, idProof: v })} accept="image/*,application/pdf" />
                        <FilePick label="Past Agreement" value={histForm.agreement} onChange={(v) => setHistForm({ ...histForm, agreement: v })} accept="image/*,application/pdf" />
                        <select
                          value={histForm.policeVerification}
                          onChange={(e) => setHistForm({ ...histForm, policeVerification: e.target.value })}
                          className="px-2.5 py-2 rounded-xl bg-surface border border-line text-xs font-semibold text-ink"
                        >
                          <option value="done">Police Ver: Done ✓</option>
                          <option value="pending">Police Ver: Pending</option>
                        </select>
                      </div>

                      <input
                        placeholder="Notes / Settlement remarks (e.g. Full deposit refunded via UPI)"
                        value={histForm.notes}
                        onChange={(e) => setHistForm({ ...histForm, notes: e.target.value })}
                        className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                      />

                      <button
                        type="submit"
                        disabled={busy}
                        className="px-5 py-2 rounded-full bg-primary text-on-primary text-xs font-bold self-end hover:opacity-95"
                      >
                        {busy ? 'Saving...' : 'Save Past Allocation'}
                      </button>
                    </form>
                  )}

                  {allocations.length === 0 ? (
                    <div className="bg-surface-2 border border-line rounded-2xl p-6 text-center text-xs text-ink-2">
                      No allocations recorded for Bed {bed.label} yet.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {allocations.map((a) => (
                        <article key={a.id} className="bg-surface border border-line rounded-2xl p-4 flex flex-col gap-2.5 shadow-xs">
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <b className="text-sm font-bold text-ink">{a.name}</b>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_BADGE[a.status]?.cls}`}>
                                  {STATUS_BADGE[a.status]?.label}
                                </span>
                              </div>
                              <p className="text-xs text-ink-2 tabular-nums mt-0.5">
                                📞 {a.phone || '—'} · Stay: {fmtDate(a.joinedOn)} → {a.leftOn ? fmtDate(a.leftOn) : 'Present'}
                              </p>
                            </div>

                            <div className="text-right">
                              <span className="text-sm font-bold text-primary tabular-nums block">{inr(a.rent)}/mo</span>
                              <span className="text-[11px] text-ink-2 tabular-nums">Deposit: {inr(a.deposit)}</span>
                            </div>
                          </div>

                          {/* Revenue & Docs strip */}
                          <div className="grid grid-cols-3 gap-2 text-xs bg-surface-2 rounded-xl p-2.5 border border-line/60">
                            <div>
                              <span className="text-[10px] text-ink-2 block">Total Paid</span>
                              <b className="text-success tabular-nums">{inr(a.totalPaid)}</b>
                            </div>
                            <div>
                              <span className="text-[10px] text-ink-2 block">Dues</span>
                              <b className={a.pendingDues > 0 ? 'text-warning tabular-nums' : 'text-ink-2 tabular-nums'}>
                                {inr(a.pendingDues)}
                              </b>
                            </div>
                            <div>
                              <span className="text-[10px] text-ink-2 block">Docs Attached</span>
                              <b className="text-ink tabular-nums">
                                {(a.docs?.idProof ? 1 : 0) + (a.docs?.photo ? 1 : 0) + (a.docs?.agreement ? 1 : 0) + (a.documents?.length || 0)} file(s)
                              </b>
                            </div>
                          </div>

                          {a.notes && (
                            <p className="text-xs text-ink-2 italic">Note: {a.notes}</p>
                          )}

                          {/* Settlement Summary if checked out */}
                          {a.settlement && (
                            <div className="bg-success-soft/20 border border-success/30 rounded-xl p-2.5 text-xs flex items-center justify-between flex-wrap gap-2">
                              <span>
                                Settlement <b>{a.settlement.settlementNo}</b> · Net Refund: <b className="text-success">{inr(a.settlement.netRefundable)}</b>
                              </span>
                              <button
                                type="button"
                                onClick={() => setSettlementSlip(a.settlement)}
                                className="px-2.5 py-1 rounded-full bg-surface border border-line text-ink font-bold text-[11px]"
                              >
                                View Slip
                              </button>
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-1 border-t border-line/60 flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => { setSelectedDocAllocId(String(a.id)); setTab('documents'); }}
                                className="px-3 py-1 rounded-full bg-primary-soft text-primary text-[11px] font-bold"
                              >
                                View Docs & Receipts
                              </button>
                              {a.status === 'left' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteHistorical(a)}
                                  className="px-3 py-1 rounded-full bg-danger-soft text-on-danger-soft text-[11px] font-semibold"
                                >
                                  Delete Past Entry
                                </button>
                              )}
                            </div>
                            {a.payments?.length > 0 && (
                              <span className="text-[11px] text-ink-2">
                                {a.payments.length} bill record(s)
                              </span>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ================================================================= */}
              {/* TAB 4: DOCUMENTS, KYC, RECEIPTS & SETTLEMENT VOUCHERS             */}
              {/* ================================================================= */}
              {tab === 'documents' && (
                <div className="flex flex-col gap-4">
                  {/* Allocation Switcher for Documents */}
                  {allocations.length > 0 && (
                    <div className="bg-surface-2 border border-line rounded-2xl p-3.5 flex flex-col gap-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-xs font-bold text-ink">Documents & KYC for Allocation:</span>
                        <select
                          value={selectedDocAllocId}
                          onChange={(e) => setSelectedDocAllocId(e.target.value)}
                          className="px-3 py-1.5 rounded-xl bg-surface border border-line text-xs font-bold text-ink"
                        >
                          {allocations.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({STATUS_BADGE[a.status]?.label} · {fmtDate(a.joinedOn)})
                            </option>
                          ))}
                        </select>
                      </div>

                      {selectedDocAlloc && (
                        <>
                          {/* Standard KYC Slots */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {[
                              ['idProof', 'ID Proof / Aadhaar'],
                              ['photo', 'Tenant Photo'],
                              ['agreement', 'Rental Agreement'],
                            ].map(([slotKey, slotLabel]) => {
                              const fileVal = selectedDocAlloc.docs?.[slotKey];
                              return (
                                <div key={slotKey} className="bg-surface border border-line rounded-xl p-2.5 flex flex-col gap-2">
                                  <div className="flex items-center justify-between text-xs">
                                    <b className="text-ink">{slotLabel}</b>
                                    <span className={`text-[10px] font-bold ${fileVal ? 'text-success' : 'text-ink-2'}`}>
                                      {fileVal ? 'Uploaded ✓' : 'Missing'}
                                    </span>
                                  </div>
                                  {fileVal && (
                                    <SecureImg name={fileVal} alt={slotLabel} className="w-full h-24 object-cover rounded-lg border border-line" />
                                  )}
                                  <FilePick
                                    label={fileVal ? `Replace` : `Upload`}
                                    value={fileVal}
                                    accept={slotKey === 'photo' ? 'image/*' : 'image/*,application/pdf'}
                                    onChange={(v) => handleUpdateKycSlot(selectedDocAlloc.id, { [slotKey]: v })}
                                  />
                                </div>
                              );
                            })}
                          </div>

                          {/* Police Verification Toggle */}
                          <div className="flex items-center justify-between bg-surface border border-line rounded-xl px-3.5 py-2.5 text-xs flex-wrap gap-2">
                            <span className="font-semibold text-ink">Police Verification Status:</span>
                            <div className="flex items-center gap-1.5">
                              {['pending', 'submitted', 'done'].map((pv) => (
                                <button
                                  key={pv}
                                  type="button"
                                  onClick={() => handleUpdateKycSlot(selectedDocAlloc.id, { policeVerification: pv })}
                                  className={`px-3 py-1 rounded-full font-bold capitalize transition-all ${
                                    selectedDocAlloc.docs?.policeVerification === pv
                                      ? pv === 'done'
                                        ? 'bg-success text-white'
                                        : pv === 'submitted'
                                        ? 'bg-primary text-on-primary'
                                        : 'bg-warning text-white'
                                      : 'bg-surface-2 text-ink-2 hover:text-ink'
                                  }`}
                                >
                                  {pv}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Attached Custom Documents for this Allocation */}
                          {selectedDocAlloc.documents?.length > 0 && (
                            <div className="flex flex-col gap-2 pt-1">
                              <span className="text-xs font-bold text-ink-2">Other Documents Created for {selectedDocAlloc.name}:</span>
                              {selectedDocAlloc.documents.map((doc) => (
                                <div key={doc._id} className="bg-surface border border-line rounded-xl p-2.5 flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-surface-2 border border-line shrink-0 flex items-center justify-center">
                                      <SecureImg name={doc.file} alt={doc.title} className="w-full h-full object-cover" />
                                    </div>
                                    <div className="min-w-0">
                                      <b className="text-xs text-ink block truncate">{doc.title}</b>
                                      <span className="text-[10px] text-ink-2 capitalize">
                                        {doc.category.replace(/_/g, ' ')} · {fmtDate(doc.createdAt)} {doc.notes ? `· ${doc.notes}` : ''}
                                      </span>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCustomDocument('allocation', selectedDocAlloc.id, doc._id)}
                                    className="px-2.5 py-1 rounded-full bg-danger-soft text-on-danger-soft text-[11px] font-bold shrink-0"
                                  >
                                    Remove
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {/* Bed-Level Inventory / Rule Documents */}
                  {bed.documents?.length > 0 && (
                    <div className="bg-surface border border-line rounded-2xl p-3.5 flex flex-col gap-2">
                      <span className="text-xs font-bold text-ink">Bed-Level Documents & Inventory Sheets</span>
                      {bed.documents.map((doc) => (
                        <div key={doc._id} className="bg-surface-2 border border-line rounded-xl p-2.5 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-lg overflow-hidden bg-surface border border-line shrink-0 flex items-center justify-center">
                              <SecureImg name={doc.file} alt={doc.title} className="w-full h-full object-cover" />
                            </div>
                            <div className="min-w-0">
                              <b className="text-xs text-ink block truncate">{doc.title}</b>
                              <span className="text-[10px] text-ink-2 capitalize">{doc.category.replace(/_/g, ' ')} · {fmtDate(doc.createdAt)}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomDocument('bed', bed.id, doc._id)}
                            className="px-2.5 py-1 rounded-full bg-danger-soft text-on-danger-soft text-[11px] font-bold shrink-0"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Upload New Document Form */}
                  <form onSubmit={handleAddCustomDocument} className="bg-surface border border-line rounded-2xl p-4 flex flex-col gap-3 print:hidden">
                    <span className="text-xs font-bold text-primary uppercase tracking-wider">+ Attach / Upload New Document</span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        required
                        placeholder="Document Title (e.g. Signed Agreement)"
                        value={customDocForm.title}
                        onChange={(e) => setCustomDocForm({ ...customDocForm, title: e.target.value })}
                        className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink sm:col-span-2"
                      />
                      <select
                        value={customDocForm.category}
                        onChange={(e) => setCustomDocForm({ ...customDocForm, category: e.target.value })}
                        className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                      >
                        {DOC_CATEGORIES.map(([k, lbl]) => (
                          <option key={k} value={k}>{lbl}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
                      {allocations.length > 0 && (
                        <select
                          value={customDocForm.target}
                          onChange={(e) => setCustomDocForm({ ...customDocForm, target: e.target.value })}
                          className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                        >
                          <option value="allocation">Attach to: {selectedDocAlloc?.name}</option>
                          <option value="bed">Attach to: Bed {bed.label} (Permanent)</option>
                        </select>
                      )}
                      <input
                        placeholder="Notes (optional)"
                        value={customDocForm.notes}
                        onChange={(e) => setCustomDocForm({ ...customDocForm, notes: e.target.value })}
                        className="px-3 py-2 rounded-xl bg-surface border border-line text-xs text-ink"
                      />
                      <FilePick
                        label={customDocForm.file ? 'File Ready ✓' : 'Select Image / PDF'}
                        value={customDocForm.file}
                        accept="image/*,application/pdf"
                        onChange={(f) => setCustomDocForm({ ...customDocForm, file: f })}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy || !customDocForm.file}
                      className="px-5 py-2 rounded-full bg-primary text-on-primary text-xs font-bold self-end disabled:opacity-50"
                    >
                      {busy ? 'Uploading...' : 'Attach Document'}
                    </button>
                  </form>

                  {/* Auto-Generated Rent Receipts & Settlement Vouchers */}
                  <div className="bg-surface border border-line rounded-2xl p-4 flex flex-col gap-3">
                    <h3 className="font-title text-sm font-bold text-ink">Generated Financial Vouchers & Receipts</h3>
                    {allReceipts.length === 0 && allSettlements.length === 0 ? (
                      <p className="text-xs text-ink-2">No receipts or settlement vouchers generated on this bed yet.</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {allSettlements.map(({ tenant, settlement }) => (
                          <div key={settlement._id || settlement.settlementNo} className="p-2.5 rounded-xl bg-warning-soft/20 border border-warning/30 flex items-center justify-between gap-2 text-xs">
                            <div>
                              <b>Settlement Slip · {settlement.settlementNo}</b>
                              <span className="block text-[11px] text-ink-2">
                                {tenant.name} · {fmtDate(settlement.checkoutDate)} · Refund {inr(settlement.netRefundable)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSettlementSlip(settlement)}
                              className="px-3 py-1 rounded-full bg-surface border border-line font-bold text-ink text-[11px]"
                            >
                              Open Slip
                            </button>
                          </div>
                        ))}
                        {allReceipts.map(({ tenant, payment, transaction }, idx) => (
                          <div key={`${payment.id}-${idx}`} className="p-2.5 rounded-xl bg-surface-2 border border-line flex items-center justify-between gap-2 text-xs">
                            <div>
                              <b>Receipt · {transaction.receiptNo || payment.receiptNo}</b>
                              <span className="block text-[11px] text-ink-2">
                                {tenant.name} · {monthName(payment.month)} ({payment.kind}) · {inr(transaction.amount)} ({transaction.method}) · {fmtDate(transaction.paidAt)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setReceiptSlip({
                                tenant: { ...tenant, room: room?.number },
                                transaction,
                                payment,
                                balanceRemaining: payment.balanceRemaining,
                              })}
                              className="px-3 py-1 rounded-full bg-surface border border-line font-bold text-primary text-[11px]"
                            >
                              View Receipt
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Sub-Modals */}
        {payTenant && (
          <OfflinePaymentModal
            tenant={payTenant}
            onClose={() => setPayTenant(null)}
            onSuccess={(res) => {
              setPayTenant(null);
              setReceiptSlip(res);
              loadDossier();
              onUpdated?.();
            }}
          />
        )}
        {noticeTenant && (
          <NoticeModal
            tenant={noticeTenant}
            onClose={() => setNoticeTenant(null)}
            onSuccess={() => {
              setNoticeTenant(null);
              loadDossier();
              onUpdated?.();
              setMsg({ text: 'Notice recorded ✓', bad: false });
            }}
          />
        )}
        {checkoutTenant && (
          <CheckoutSettlementModal
            tenant={checkoutTenant}
            onClose={() => setCheckoutTenant(null)}
            onSuccess={(res) => {
              setCheckoutTenant(null);
              setSettlementSlip(res);
              loadDossier();
              onUpdated?.();
              setMsg({ text: 'Checkout settled & bed vacated ✓', bad: false });
            }}
          />
        )}
        {receiptSlip && <ReceiptVoucherModal data={receiptSlip} onClose={() => setReceiptSlip(null)} />}
        {settlementSlip && <SettlementVoucherModal data={settlementSlip} onClose={() => setSettlementSlip(null)} />}
        {inviteData && <InviteSuccessModal data={inviteData} onClose={() => setInviteData(null)} />}
      </div>
    </div>
  );
}
