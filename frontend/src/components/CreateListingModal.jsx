import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { inr } from '../components.jsx';

const FLOOR_NAMES = [
  'Ground Floor',
  'First Floor',
  'Second Floor',
  'Third Floor',
  'Fourth Floor',
  'Fifth Floor',
  'Sixth Floor',
  'Seventh Floor',
  'Eighth Floor',
  'Ninth Floor',
  'Tenth Floor',
  'Eleventh Floor',
  'Twelfth Floor',
  'Thirteenth Floor',
  'Fourteenth Floor',
  'Fifteenth Floor',
  'Sixteenth Floor',
  'Seventeenth Floor',
  'Eighteenth Floor',
  'Nineteenth Floor',
  'Twentieth Floor',
];

function getFloorLabel(i) {
  if (i === 0) return 'Ground Floor';
  if (i < FLOOR_NAMES.length) return FLOOR_NAMES[i];
  return `Floor ${i}`;
}

function getSampleRoom(prefix, floor, idx) {
  const p = (prefix || '').trim();
  const pad = String(idx).padStart(2, '0');
  if (floor === 0) return `${p}0${pad}`;
  return `${p}${floor}${pad}`;
}

function defaultRentForSharing(sharingType, sharingDefaults = []) {
  const st = Number(sharingType);
  const tier = sharingDefaults.find((d) => d.sharingType === st);
  if (tier?.rent) return tier.rent;
  return st === 1 ? 12000 : st === 2 ? 7500 : st === 3 ? 6000 : 5000;
}

function suggestNextRoomNumber(rooms, blockId, floor) {
  const fl = Number(floor) || 0;
  const inBlockFloor = rooms.filter(
    (r) => (!blockId || String(r.blockId) === String(blockId)) && Number(r.floor) === fl
  );
  if (inBlockFloor.length === 0) {
    return fl === 0 ? '001' : `${fl}01`;
  }
  let bestPrefix = '';
  let maxNum = 0;
  for (const r of inBlockFloor) {
    const m = String(r.number || '').match(/^(.*?)(\d+)$/);
    if (m) {
      const n = parseInt(m[2], 10);
      if (n >= maxNum) {
        maxNum = n;
        bestPrefix = m[1];
      }
    }
  }
  if (maxNum > 0) {
    const nextStr = String(maxNum + 1).padStart(fl === 0 ? 3 : 2, '0');
    return `${bestPrefix}${nextStr}`;
  }
  return fl === 0 ? '001' : `${fl}01`;
}

/**
 * Reusable form for creating a new PG property with optional inline manager assignment.
 */
export function PropertyCreationForm({
  managers = [],
  onCancel,
  onSuccess,
  submitLabel = 'Create PG Property',
}) {
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [managerChoice, setManagerChoice] = useState(managers.length > 0 ? 'existing' : 'none');
  const [selectedManagerId, setSelectedManagerId] = useState(managers[0]?.id || '');
  const [newMgrName, setNewMgrName] = useState('');
  const [newMgrPhone, setNewMgrPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Property name is required');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        address: address.trim(),
        city: city.trim(),
        managerId: managerChoice === 'existing' ? selectedManagerId : undefined,
        managerName: managerChoice === 'new' ? newMgrName.trim() : undefined,
        managerPhone: managerChoice === 'new' ? newMgrPhone.trim() : undefined,
      };
      const res = await api('/owner/properties', { method: 'POST', body: payload });
      onSuccess?.(`PG Property "${res.property.name}" created successfully ✓`, res);
    } catch (err) {
      setError(err.message || 'Failed to create property');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error && (
        <div className="p-3 rounded-2xl bg-danger-soft text-on-danger-soft text-xs font-semibold">
          {error}
        </div>
      )}

      <label className="flex flex-col gap-1">
        <span className="font-label text-xs font-semibold text-ink-2">
          1. What is the new PG / Property name? <b className="text-danger">*</b>
        </span>
        <input
          type="text"
          required
          placeholder="e.g. Green View Residency (Girls Wing)"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink font-bold text-sm focus:border-primary focus:outline-none"
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="font-label text-xs font-semibold text-ink-2">2. Address / Landmark</span>
          <input
            type="text"
            placeholder="e.g. Near North Campus"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-xs focus:border-primary focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label text-xs font-semibold text-ink-2">City</span>
          <input
            type="text"
            placeholder="e.g. Delhi"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-xs focus:border-primary focus:outline-none"
          />
        </label>
      </div>

      <div className="flex flex-col gap-2 pt-2 border-t border-line">
        <span className="font-label text-xs font-bold text-primary uppercase">
          3. Who will manage this property?
        </span>
        <div className="flex flex-col gap-1.5 text-xs">
          {managers.length > 0 && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="mgrChoice"
                checked={managerChoice === 'existing'}
                onChange={() => setManagerChoice('existing')}
                className="accent-primary"
              />
              <span>Assign an existing manager</span>
            </label>
          )}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="mgrChoice"
              checked={managerChoice === 'new'}
              onChange={() => setManagerChoice('new')}
              className="accent-primary"
            />
            <span>Invite a new manager</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="mgrChoice"
              checked={managerChoice === 'none'}
              onChange={() => setManagerChoice('none')}
              className="accent-primary"
            />
            <span>I&apos;ll manage this property myself</span>
          </label>
        </div>

        {managerChoice === 'existing' && managers.length > 0 && (
          <select
            value={selectedManagerId}
            onChange={(e) => setSelectedManagerId(e.target.value)}
            className="mt-1 px-3.5 py-2.5 rounded-xl bg-surface border border-line text-xs font-semibold text-ink focus:border-primary focus:outline-none"
          >
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (+91 {m.phone})
              </option>
            ))}
          </select>
        )}

        {managerChoice === 'new' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
            <input
              type="text"
              placeholder="Manager Name"
              value={newMgrName}
              onChange={(e) => setNewMgrName(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-surface border border-line text-xs focus:border-primary focus:outline-none"
            />
            <input
              type="tel"
              placeholder="10-digit Phone"
              value={newMgrPhone}
              onChange={(e) => setNewMgrPhone(e.target.value)}
              className="px-3 py-2.5 rounded-xl bg-surface border border-line text-xs focus:border-primary focus:outline-none"
            />
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3 pt-3 border-t border-line">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-5 py-2.5 rounded-full border border-line text-xs font-semibold text-ink hover:bg-surface-2 transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !name.trim()}
          className="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
        >
          {busy ? 'Creating...' : submitLabel}
        </button>
      </div>
    </form>
  );
}

function RoomCreationStep({
  properties,
  blocks,
  rooms,
  sharingDefaults,
  initialPropertyId,
  initialBlockId,
  onSwitchToNewBlock,
  onRefresh,
  onDone,
  onCancel,
}) {
  const [propertyId, setPropertyId] = useState(initialPropertyId || properties[0]?.id || '');
  const propBlocks = useMemo(
    () => (propertyId ? blocks.filter((b) => String(b.propertyId) === String(propertyId)) : blocks),
    [blocks, propertyId]
  );

  const [blockId, setBlockId] = useState(() => {
    if (initialBlockId && propBlocks.some((b) => String(b.id) === String(initialBlockId))) {
      return initialBlockId;
    }
    return propBlocks[0]?.id || '';
  });

  useEffect(() => {
    if (!propBlocks.some((b) => String(b.id) === String(blockId))) {
      setBlockId(propBlocks[0]?.id || '');
    }
  }, [propBlocks, blockId]);

  const [floor, setFloor] = useState(1);
  const [number, setNumber] = useState('');
  const [sharingType, setSharingType] = useState(2);
  const [rent, setRent] = useState(() => defaultRentForSharing(2, sharingDefaults));
  const [initialReading, setInitialReading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inlineSuccess, setInlineSuccess] = useState('');

  const suggestedNumber = useMemo(
    () => suggestNextRoomNumber(rooms, blockId, floor),
    [rooms, blockId, floor]
  );

  const handleSharingChange = (val) => {
    const st = Number(val);
    setSharingType(st);
    setRent(defaultRentForSharing(st, sharingDefaults));
  };

  const selectedBlock = propBlocks.find((b) => String(b.id) === String(blockId));

  const submitRoom = async (addAnother) => {
    const roomNo = number.trim();
    if (!roomNo) {
      setError('Please enter a room number');
      return;
    }
    setBusy(true);
    setError('');
    setInlineSuccess('');
    try {
      await api('/owner/rooms', {
        method: 'POST',
        body: {
          propertyId: propertyId || undefined,
          blockId: blockId || undefined,
          floor: Number(floor),
          number: roomNo,
          sharingType: Number(sharingType),
          rent: Number(rent),
          initialReading: Number(initialReading || 0),
        },
      });
      const successMsg = `Room ${roomNo} (${sharingType} beds) created in ${selectedBlock?.name || 'Main Wing'} ✓`;
      if (addAnother) {
        setInlineSuccess(successMsg);
        setNumber('');
        onRefresh?.();
      } else {
        onDone?.(successMsg);
      }
    } catch (err) {
      setError(err.message || 'Failed to create room');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submitRoom(false);
      }}
      className="flex flex-col gap-4"
    >
      {error && (
        <p className="rounded-xl px-4 py-2.5 text-xs font-semibold bg-danger-soft text-on-danger-soft">
          {error}
        </p>
      )}
      {inlineSuccess && (
        <p className="rounded-xl px-4 py-2.5 text-xs font-semibold bg-success-soft text-on-success-soft">
          {inlineSuccess}
        </p>
      )}

      {/* Question 1: PG & Block */}
      <div className="flex flex-col gap-3 p-3.5 rounded-2xl bg-surface-2/60 border border-line">
        <span className="font-label text-xs font-bold text-primary uppercase">
          1. Where should this room be added?
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {properties.length > 1 && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-xs font-semibold text-ink-2">PG / Property</span>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm font-semibold focus:border-primary focus:outline-none"
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className={`flex flex-col gap-1 ${properties.length <= 1 ? 'sm:col-span-2' : ''}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-xs font-semibold text-ink-2">Block / Wing</span>
              <button
                type="button"
                onClick={() => onSwitchToNewBlock?.(propertyId)}
                className="text-[11px] font-bold text-primary hover:underline"
              >
                + Need a new block instead?
              </button>
            </div>
            {propBlocks.length > 0 ? (
              <select
                value={blockId}
                onChange={(e) => setBlockId(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm font-semibold focus:border-primary focus:outline-none"
              >
                {propBlocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-xs text-ink-2 flex items-center justify-between">
                <span>No blocks in this PG yet (will auto-create Main Wing)</span>
              </div>
            )}
          </label>
        </div>
      </div>

      {/* Question 2: Floor & Room Number */}
      <div className="flex flex-col gap-3">
        <span className="font-label text-xs font-bold text-primary uppercase">
          2. Which floor and room number?
        </span>
        <div className="flex items-center gap-1.5 flex-wrap">
          {[0, 1, 2, 3, 4].map((fl) => (
            <button
              key={fl}
              type="button"
              onClick={() => setFloor(fl)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                Number(floor) === fl
                  ? 'bg-primary text-on-primary border-primary'
                  : 'bg-surface border-line text-ink-2 hover:text-ink'
              }`}
            >
              {fl === 0 ? 'Ground (0)' : `Floor ${fl}`}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-semibold text-ink-2">Floor Number</span>
            <input
              type="number"
              min="0"
              max="50"
              value={floor}
              onChange={(e) => setFloor(e.target.value)}
              required
              className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm tabular-nums focus:border-primary focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <span className="font-label text-xs font-semibold text-ink-2">
                Room Number <b className="text-danger">*</b>
              </span>
              {!number && suggestedNumber && (
                <button
                  type="button"
                  onClick={() => setNumber(suggestedNumber)}
                  className="text-[11px] font-bold text-primary hover:underline"
                >
                  Use {suggestedNumber}
                </button>
              )}
            </div>
            <input
              placeholder={`e.g. ${suggestedNumber}`}
              value={number}
              onChange={(e) => setNumber(e.target.value)}
              required
              className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm font-semibold focus:border-primary focus:outline-none"
            />
          </label>
        </div>
      </div>

      {/* Question 3: Sharing & Rent */}
      <div className="flex flex-col gap-3">
        <span className="font-label text-xs font-bold text-primary uppercase">
          3. Bed sharing, rent &amp; meter reading
        </span>

        <label className="flex flex-col gap-1">
          <span className="font-label text-xs font-semibold text-ink-2">
            Sharing Type (1 to 15 beds)
          </span>
          <select
            value={sharingType}
            onChange={(e) => handleSharingChange(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm focus:border-primary focus:outline-none"
          >
            {Array.from({ length: 15 }, (_, i) => i + 1).map((n) => {
              const tier = sharingDefaults.find((d) => d.sharingType === n);
              return (
                <option key={n} value={n}>
                  {n === 1 ? 'Single Room (1-Bed)' : `${n}-Sharing (${n} Beds)`}{' '}
                  {tier ? `· Default: ${inr(tier.rent)}` : ''}
                </option>
              );
            })}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-semibold text-ink-2">Rent per Bed (₹/mo)</span>
            <input
              type="number"
              min="0"
              value={rent}
              onChange={(e) => setRent(e.target.value)}
              required
              className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm tabular-nums focus:border-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-xs font-semibold text-ink-2">Initial Meter Reading</span>
            <input
              type="number"
              min="0"
              value={initialReading}
              onChange={(e) => setInitialReading(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm tabular-nums focus:border-primary focus:outline-none"
            />
          </label>
        </div>
      </div>

      <div className="p-3 rounded-2xl bg-primary-soft/30 border border-primary/20 text-xs text-ink-2">
        Creates <b className="text-ink">Room {number || suggestedNumber}</b> on{' '}
        <b className="text-ink">{getFloorLabel(Number(floor) || 0)}</b> with{' '}
        <b className="text-primary">{sharingType} vacant bed(s)</b> ({number || suggestedNumber}-A
        {sharingType > 1 ? `, ${number || suggestedNumber}-B...` : ''}) at{' '}
        <b className="text-ink">{inr(Number(rent) || 0)}/mo</b> each.
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-line flex-wrap">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-4 py-2.5 rounded-full border border-line text-xs font-semibold text-ink hover:bg-surface-2"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !number.trim()}
          onClick={() => submitRoom(true)}
          className="px-4 py-2.5 rounded-full bg-primary-soft text-primary text-xs font-bold hover:opacity-90 disabled:opacity-50"
        >
          Save &amp; Add Another
        </button>
        <button
          type="submit"
          disabled={busy || !number.trim()}
          className="px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
        >
          {busy ? 'Creating...' : `Create Room & ${sharingType} Beds`}
        </button>
      </div>
    </form>
  );
}

function BlockCreationStep({
  properties,
  sharingDefaults,
  initialPropertyId,
  onDone,
  onSwitchToAddRoom,
  onRefresh,
  onCancel,
}) {
  const [propertyId, setPropertyId] = useState(initialPropertyId || properties[0]?.id || '');
  const [setupMode, setSetupMode] = useState('bulk'); // 'bulk' | 'empty'
  const [blockName, setBlockName] = useState('');
  const [description, setDescription] = useState('');
  const [prefix, setPrefix] = useState('');
  const [prefixEdited, setPrefixEdited] = useState(false);
  const [numFloors, setNumFloors] = useState(4);
  const [groundRooms, setGroundRooms] = useState(8);
  const [defaultBeds, setDefaultBeds] = useState(2);
  const [bedRent, setBedRent] = useState(() => defaultRentForSharing(2, sharingDefaults));
  const [initialReading] = useState(0);
  const [sameForAll, setSameForAll] = useState(true);
  const [floors, setFloors] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setBedRent(defaultRentForSharing(defaultBeds, sharingDefaults));
  }, [defaultBeds, sharingDefaults]);

  useEffect(() => {
    if (!prefixEdited) {
      const clean = blockName
        .trim()
        .replace(/^Block\s+/i, '')
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, 4)
        .toUpperCase();
      setPrefix(clean || (blockName ? blockName.slice(0, 1).toUpperCase() : 'A'));
    }
  }, [blockName, prefixEdited]);

  useEffect(() => {
    const count = Math.max(1, Math.min(20, Number(numFloors) || 1));
    const gRooms = Math.max(1, Math.min(100, Number(groundRooms) || 1));

    setFloors((prev) => {
      const next = [];
      for (let i = 0; i < count; i++) {
        const existing = prev.find((f) => f.floor === i);
        let roomsCount;
        if (i === 0 || sameForAll) {
          roomsCount = gRooms;
        } else if (existing && existing.customized) {
          roomsCount = existing.rooms;
        } else {
          roomsCount = gRooms;
        }
        next.push({
          floor: i,
          name: getFloorLabel(i),
          rooms: roomsCount,
          customized: existing ? existing.customized && !sameForAll : false,
        });
      }
      return next;
    });
  }, [numFloors, groundRooms, sameForAll]);

  const handleFloorRoomChange = (floorIdx, val) => {
    const parsed = parseInt(val, 10);
    const rooms = isNaN(parsed) ? '' : Math.max(1, Math.min(100, parsed));
    setFloors((prev) =>
      prev.map((f) => (f.floor === floorIdx ? { ...f, rooms, customized: true } : f))
    );
    if (sameForAll) setSameForAll(false);
  };

  const totalRooms = floors.reduce((s, f) => s + (Number(f.rooms) || 0), 0);
  const totalBeds = totalRooms * Number(defaultBeds || 1);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!blockName.trim()) {
      setError('Please enter a Block Name (e.g. "Block A" or "Girls Wing")');
      return;
    }

    setBusy(true);
    setError('');
    try {
      if (setupMode === 'empty') {
        const blk = await api('/owner/blocks', {
          method: 'POST',
          body: {
            propertyId: propertyId || undefined,
            name: blockName.trim(),
            description: description.trim(),
          },
        });
        onRefresh?.();
        onSwitchToAddRoom?.(propertyId, blk._id || blk.id);
        return;
      }

      if (floors.some((f) => !f.rooms || Number(f.rooms) < 1)) {
        setError('All floors must have at least 1 room');
        setBusy(false);
        return;
      }

      const res = await api('/owner/blocks/bulk', {
        method: 'POST',
        body: {
          propertyId: propertyId || undefined,
          name: blockName.trim(),
          prefix: (prefix || 'A').trim().toUpperCase(),
          defaultBeds: Number(defaultBeds),
          bedRent: Number(bedRent),
          initialReading: Number(initialReading || 0),
          floors: floors.map((f) => ({ floor: f.floor, rooms: Number(f.rooms) })),
        },
      });
      onDone?.(
        `Block "${res.block?.name}" generated successfully with ${res.stats?.floors} floors, ${res.stats?.rooms} rooms, and ${res.stats?.beds} beds ✓`
      );
    } catch (err) {
      setError(err.message || 'Failed to create block');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      {error && (
        <p className="rounded-xl px-4 py-2.5 text-xs font-semibold bg-danger-soft text-on-danger-soft">
          {error}
        </p>
      )}

      {/* Question 1: PG & Block Name */}
      <div className="flex flex-col gap-3">
        <span className="font-label text-xs uppercase tracking-wider font-bold text-primary">
          1. Which PG &amp; Block Name?
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {properties.length > 0 && (
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="font-label text-xs font-semibold text-ink-2">PG / Property</span>
              <select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink font-semibold text-sm focus:border-primary focus:outline-none"
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.city ? ` (${p.city})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold text-ink-2">
              Block Name <b className="text-danger">*</b>
            </span>
            <input
              type="text"
              required
              placeholder="e.g. Block A, Boys Wing, Tower 2"
              value={blockName}
              onChange={(e) => setBlockName(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm focus:border-primary focus:outline-none"
            />
          </label>

          {setupMode === 'bulk' ? (
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-ink-2">
                Room Prefix (Auto-derived)
              </span>
              <input
                type="text"
                required
                placeholder="e.g. A"
                value={prefix}
                onChange={(e) => {
                  setPrefix(e.target.value.toUpperCase());
                  setPrefixEdited(true);
                }}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm font-mono uppercase focus:border-primary focus:outline-none"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-ink-2">
                Description (Optional)
              </span>
              <input
                type="text"
                placeholder="e.g. Annex Wing"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm focus:border-primary focus:outline-none"
              />
            </label>
          )}
        </div>
      </div>

      {/* Question 2: Setup Mode */}
      <div className="flex flex-col gap-2.5 pt-2 border-t border-line">
        <span className="font-label text-xs uppercase tracking-wider font-bold text-primary">
          2. How would you like to set up rooms in this block?
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setSetupMode('bulk')}
            className={`p-3 rounded-2xl border text-left transition-all ${
              setupMode === 'bulk'
                ? 'bg-primary-soft/40 border-primary ring-1 ring-primary'
                : 'bg-surface border-line hover:bg-surface-2'
            }`}
          >
            <div className="font-bold text-xs text-ink">Bulk Generate Floors &amp; Rooms</div>
            <div className="text-[11px] text-ink-2 mt-0.5">
              Auto-create all floors, rooms &amp; beds in one click
            </div>
          </button>
          <button
            type="button"
            onClick={() => setSetupMode('empty')}
            className={`p-3 rounded-2xl border text-left transition-all ${
              setupMode === 'empty'
                ? 'bg-primary-soft/40 border-primary ring-1 ring-primary'
                : 'bg-surface border-line hover:bg-surface-2'
            }`}
          >
            <div className="font-bold text-xs text-ink">Create Empty Block Only</div>
            <div className="text-[11px] text-ink-2 mt-0.5">
              Create the block now and add custom rooms one by one
            </div>
          </button>
        </div>
      </div>

      {setupMode === 'bulk' && (
        <>
          <div className="grid grid-cols-2 gap-3.5">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-ink-2">
                Number of Floors <b className="text-danger">*</b>
              </span>
              <input
                type="number"
                min="1"
                max="20"
                required
                value={numFloors}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  setNumFloors(isNaN(parsed) ? '' : Math.max(1, Math.min(20, parsed)));
                }}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm tabular-nums focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-ink-2">
                Ground Floor Rooms <b className="text-danger">*</b>
              </span>
              <input
                type="number"
                min="1"
                max="100"
                required
                value={groundRooms}
                onChange={(e) => {
                  const parsed = parseInt(e.target.value, 10);
                  setGroundRooms(isNaN(parsed) ? '' : Math.max(1, Math.min(100, parsed)));
                }}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm tabular-nums focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-ink-2">
                Default Beds per Room <b className="text-danger">*</b>
              </span>
              <select
                value={defaultBeds}
                onChange={(e) => setDefaultBeds(Number(e.target.value))}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm focus:border-primary focus:outline-none"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'Single Room (1 Bed)' : `${n}-Sharing (${n} Beds)`}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold text-ink-2">
                Default Rent / Bed (₹/mo)
              </span>
              <input
                type="number"
                min="0"
                value={bedRent}
                onChange={(e) => setBedRent(Number(e.target.value) || 0)}
                className="px-3.5 py-2.5 rounded-xl bg-surface border border-line text-ink text-sm tabular-nums focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-col gap-2.5 pt-2 border-t border-line">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-label text-xs uppercase tracking-wider font-bold text-primary">
                3. Floor-by-Floor Rooms
              </span>
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sameForAll}
                  onChange={(e) => setSameForAll(e.target.checked)}
                  className="w-4 h-4 rounded text-primary border-line"
                />
                <span className="text-xs font-semibold text-ink">Same room count on all floors</span>
              </label>
            </div>

            <div className="border border-line rounded-2xl overflow-hidden bg-surface">
              <div className="grid grid-cols-12 bg-surface-2 px-4 py-2 text-[11px] font-bold text-ink-2 border-b border-line">
                <span className="col-span-4">Floor</span>
                <span className="col-span-3 text-center">Rooms</span>
                <span className="col-span-2 text-center">Beds</span>
                <span className="col-span-3 text-right">Numbers</span>
              </div>
              <div className="divide-y divide-line/60">
                {floors.map((fl) => {
                  const rCount = Number(fl.rooms) || 0;
                  const sampleRange =
                    rCount > 0
                      ? `${getSampleRoom(prefix, fl.floor, 1)}–${getSampleRoom(prefix, fl.floor, rCount)}`
                      : '—';
                  return (
                    <div key={fl.floor} className="grid grid-cols-12 items-center px-4 py-2 text-xs">
                      <span className="col-span-4 font-bold text-ink">{fl.name}</span>
                      <div className="col-span-3 flex justify-center">
                        <input
                          type="number"
                          min="1"
                          max="100"
                          required
                          value={fl.rooms}
                          onChange={(e) => {
                            if (fl.floor === 0) {
                              const parsed = parseInt(e.target.value, 10);
                              setGroundRooms(isNaN(parsed) ? '' : Math.max(1, Math.min(100, parsed)));
                            } else {
                              handleFloorRoomChange(fl.floor, e.target.value);
                            }
                          }}
                          className="w-16 px-2 py-1 text-center font-bold rounded-lg border border-line bg-surface text-ink tabular-nums text-xs focus:border-primary focus:outline-none"
                        />
                      </div>
                      <span className="col-span-2 text-center tabular-nums text-ink-2 font-medium">
                        {rCount * defaultBeds}
                      </span>
                      <span className="col-span-3 text-right font-mono text-[11px] text-ink-2 font-semibold">
                        {sampleRange}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-primary-soft/30 border border-primary/20 rounded-2xl p-3.5 flex items-center justify-between text-xs">
            <span className="font-bold text-primary">
              Summary: {floors.length} floors · {totalRooms} rooms · {totalBeds} beds
            </span>
            <span className="font-bold text-ink tabular-nums">
              {inr(totalBeds * bedRent)}/mo potential
            </span>
          </div>
        </>
      )}

      <div className="flex items-center justify-end gap-3 pt-2 border-t border-line">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-5 py-2.5 rounded-full border border-line text-xs font-semibold text-ink hover:bg-surface-2"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !blockName.trim() || (setupMode === 'bulk' && totalRooms === 0)}
          className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95 disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[16px]">
            {setupMode === 'bulk' ? 'rocket_launch' : 'domain_add'}
          </span>
          <span>
            {busy
              ? 'Creating...'
              : setupMode === 'bulk'
              ? `Generate Block (${totalRooms} Rooms · ${totalBeds} Beds)`
              : 'Create Block & Add Rooms'}
          </span>
        </button>
      </div>
    </form>
  );
}

/**
 * Guided unified modal for creating a Room in an existing block, a new Block/Wing, or a new PG Property.
 */
export function CreateListingModal({
  onClose,
  onSuccess,
  onRefresh,
  properties = [],
  blocks = [],
  rooms = [],
  sharingDefaults = [],
  managers = [],
  defaultPropertyId = 'all',
  defaultBlockId = 'all',
}) {
  const [mode, setMode] = useState('choose'); // 'choose' | 'room' | 'block' | 'pg' | 'pg_created'
  const [activePropertyId, setActivePropertyId] = useState(
    defaultPropertyId !== 'all' ? defaultPropertyId : properties[0]?.id || ''
  );
  const [activeBlockId, setActiveBlockId] = useState(
    defaultBlockId !== 'all' ? defaultBlockId : ''
  );
  const [createdPg, setCreatedPg] = useState(null);

  const selectedPropName =
    properties.find((p) => String(p.id) === String(activePropertyId))?.name ||
    properties[0]?.name ||
    'Current PG';
  const currentPropBlocks = activePropertyId
    ? blocks.filter((b) => String(b.propertyId) === String(activePropertyId))
    : blocks;
  const activeBlockName =
    blocks.find((b) => String(b.id) === String(activeBlockId))?.name ||
    currentPropBlocks[0]?.name ||
    null;

  const titles = {
    choose: ['Create Property Listing', 'What would you like to add to your PG setup?'],
    room: ['Add Room in Existing Block', 'Create a room and auto-generate its beds inside a block'],
    block: ['Add New Block / Wing', 'Create a building wing with bulk generation or custom rooms'],
    pg: ['Add New PG Property', 'Register a separate PG building or branch'],
    pg_created: ['PG Property Created', 'Continue setting up blocks or rooms in your new PG'],
  };
  const [title, subtitle] = titles[mode];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div
        className="w-full max-w-2xl bg-surface rounded-3xl shadow-2xl border border-line flex flex-col max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-surface-2/60 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {mode !== 'choose' && mode !== 'pg_created' && (
              <button
                type="button"
                onClick={() => setMode('choose')}
                className="w-8 h-8 rounded-full bg-surface border border-line flex items-center justify-center text-ink hover:bg-surface-2 shrink-0"
                title="Back to options"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
              </button>
            )}
            <div className="min-w-0">
              <h2 className="font-headline text-lg font-bold text-ink truncate">{title}</h2>
              <p className="font-body text-xs text-ink-2 truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface-2 shrink-0"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {mode === 'choose' && (
            <div className="flex flex-col gap-3">
              <p className="text-xs font-semibold text-ink-2">
                Choose the option that matches what you want to set up:
              </p>

              <button
                type="button"
                onClick={() => setMode('room')}
                className="w-full text-left p-4 rounded-2xl border border-line bg-surface hover:border-primary hover:bg-primary-soft/20 transition-all flex items-start gap-3.5 group"
              >
                <div className="w-11 h-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[24px]">meeting_room</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-sm font-bold text-ink group-hover:text-primary">
                      Add Room in Current Block
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-ink-2 group-hover:text-primary">
                      chevron_right
                    </span>
                  </div>
                  <p className="text-xs text-ink-2 mt-0.5">
                    Add a single room with custom room number, floor, sharing (1–15 beds), rent &amp; meter reading.
                  </p>
                  {activeBlockName && (
                    <span className="inline-block mt-2 px-2.5 py-0.5 rounded-full bg-surface-2 border border-line text-[11px] font-semibold text-ink">
                      Target: {selectedPropName} → {activeBlockName}
                    </span>
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('block')}
                className="w-full text-left p-4 rounded-2xl border border-line bg-surface hover:border-primary hover:bg-primary-soft/20 transition-all flex items-start gap-3.5 group"
              >
                <div className="w-11 h-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[24px]">domain_add</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-sm font-bold text-ink group-hover:text-primary">
                      Create New Block / Wing
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-ink-2 group-hover:text-primary">
                      chevron_right
                    </span>
                  </div>
                  <p className="text-xs text-ink-2 mt-0.5">
                    Add a new wing or building block and bulk-generate floors, rooms &amp; beds in one go (or create an empty block).
                  </p>
                  <span className="inline-block mt-2 px-2.5 py-0.5 rounded-full bg-surface-2 border border-line text-[11px] font-semibold text-ink">
                    In PG: {selectedPropName}
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode('pg')}
                className="w-full text-left p-4 rounded-2xl border border-line bg-surface hover:border-primary hover:bg-primary-soft/20 transition-all flex items-start gap-3.5 group"
              >
                <div className="w-11 h-11 rounded-2xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[24px]">apartment</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-title text-sm font-bold text-ink group-hover:text-primary">
                      Add New PG Property
                    </span>
                    <span className="material-symbols-outlined text-[18px] text-ink-2 group-hover:text-primary">
                      chevron_right
                    </span>
                  </div>
                  <p className="text-xs text-ink-2 mt-0.5">
                    Register a separate PG building or branch with its own address, city &amp; manager assignment.
                  </p>
                </div>
              </button>
            </div>
          )}

          {mode === 'room' && (
            <RoomCreationStep
              properties={properties}
              blocks={blocks}
              rooms={rooms}
              sharingDefaults={sharingDefaults}
              initialPropertyId={activePropertyId}
              initialBlockId={activeBlockId}
              onSwitchToNewBlock={(propId) => {
                if (propId) setActivePropertyId(propId);
                setMode('block');
              }}
              onRefresh={onRefresh}
              onDone={(text) => onSuccess?.(text)}
              onCancel={onClose}
            />
          )}

          {mode === 'block' && (
            <BlockCreationStep
              properties={properties}
              sharingDefaults={sharingDefaults}
              initialPropertyId={activePropertyId}
              onSwitchToAddRoom={(propId, blkId) => {
                if (propId) setActivePropertyId(propId);
                if (blkId) setActiveBlockId(blkId);
                setMode('room');
              }}
              onRefresh={onRefresh}
              onDone={(text) => onSuccess?.(text)}
              onCancel={onClose}
            />
          )}

          {mode === 'pg' && (
            <PropertyCreationForm
              managers={managers}
              onCancel={onClose}
              onSuccess={(text, res) => {
                const newPropId = res?.property?._id ? String(res.property._id) : '';
                if (newPropId) {
                  setActivePropertyId(newPropId);
                  setCreatedPg({ id: newPropId, name: res.property.name, text, res });
                  onRefresh?.(res);
                  setMode('pg_created');
                } else {
                  onSuccess?.(text, res);
                }
              }}
            />
          )}

          {mode === 'pg_created' && createdPg && (
            <div className="flex flex-col gap-4 py-2">
              <div className="p-4 rounded-2xl bg-success-soft text-on-success-soft text-sm font-semibold">
                {createdPg.text}
              </div>
              <p className="text-xs font-semibold text-ink-2">
                Would you like to add rooms or a block to <b>{createdPg.name}</b> right now?
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('block')}
                  className="p-4 rounded-2xl border border-line bg-surface hover:border-primary hover:bg-primary-soft/20 text-left transition-all"
                >
                  <div className="font-bold text-sm text-ink">+ Add Block (Bulk Generate)</div>
                  <div className="text-xs text-ink-2 mt-0.5">
                    Generate floors, rooms &amp; beds for {createdPg.name}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('room')}
                  className="p-4 rounded-2xl border border-line bg-surface hover:border-primary hover:bg-primary-soft/20 text-left transition-all"
                >
                  <div className="font-bold text-sm text-ink">+ Add Single Room</div>
                  <div className="text-xs text-ink-2 mt-0.5">
                    Add one room with custom sharing &amp; rent
                  </div>
                </button>
              </div>
              <div className="flex justify-end pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => onSuccess?.(createdPg.text, createdPg.res)}
                  className="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-bold shadow-sm hover:opacity-95"
                >
                  Done for Now
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
