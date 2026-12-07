import { Router } from 'express';
import crypto from 'crypto';
import { Block, Room, Bed, Tenant, User, Payment, Settlement, Leave, Setting, Property } from '../models.js';
import { ensureDues, getSettings, receiptNo, recordPaymentTransaction, settlementNo } from '../billing.js';
import { sendWhatsApp } from '../notify.js';
import { ensureDefaultWorkspaceAndProperties, logActivity } from '../workspace.js';
import { claimOtherRoomBedsForSolo, releaseRoomHoldBed, syncHostAfterHoldChange } from '../roomHold.js';
import { HttpError, daysLate, daysSince, isMonth, monthStr, normPhone, wrap } from '../util.js';

const escapeRegex = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const r = Router(); // role: malik only

// ---- Screen 8: rent + deposit ----
r.get('/summary', wrap(async (req, res) => {
  const month = req.query.month || monthStr();
  if (!isMonth(month)) throw new HttpError(400, 'Month galat hai');
  await ensureDues(month);
  const [payments, beds, tenants] = await Promise.all([
    Payment.find({ month }).populate({ path: 'tenant', populate: { path: 'room', select: 'number' } }),
    Bed.find(),
    Tenant.find({ status: { $in: ['active', 'notice'] } }),
  ]);
  const sumCollected = (arr) => arr.reduce((s, p) => s + (p.paidAmount != null ? p.paidAmount : (p.status === 'paid' ? p.total : 0)), 0);
  const sumPending = (arr) => arr.reduce((s, p) => s + Math.max(0, p.total - (p.paidAmount != null ? p.paidAmount : (p.status === 'paid' ? p.total : 0))), 0);
  const pendingPayments = payments.filter((p) => p.status === 'due' || p.status === 'partial');
  const overdue = pendingPayments
    .filter((p) => p.dueDate < new Date())
    .sort((a, b) => a.dueDate - b.dueDate)
    .map((p) => {
      const remaining = Math.max(0, p.total - (p.paidAmount || 0));
      return {
        paymentId: p._id,
        tenant: p.tenant?.name,
        room: p.tenant?.room?.number,
        amount: remaining,
        total: p.total,
        paidAmount: p.paidAmount || 0,
        status: p.status,
        daysLate: daysLate(p.dueDate),
        reminderSentAt: p.reminderSentAt,
      };
    });
  res.json({
    month,
    collected: sumCollected(payments),
    pending: sumPending(payments),
    pendingPeople: new Set(pendingPayments.map((p) => String(p.tenant?._id))).size,
    deposits: tenants.reduce((s, t) => s + t.deposit, 0),
    beds: { total: beds.length, occupied: beds.filter((b) => b.status !== 'vacant').length },
    overdue,
  });
}));

r.post('/remind', wrap(async (req, res) => {
  const month = req.body.month || monthStr();
  if (!isMonth(month)) throw new HttpError(400, 'Month galat hai');
  const q = { month, status: { $in: ['due', 'partial'] }, dueDate: { $lt: new Date() } };
  if (req.body.paymentId) q._id = req.body.paymentId;
  const list = await Payment.find(q).populate('tenant');
  let sent = 0;
  for (const p of list) {
    if (!req.body.paymentId && p.reminderSentAt && Date.now() - p.reminderSentAt < 24 * 3600 * 1000) continue;
    const balance = Math.max(0, p.total - (p.paidAmount || 0));
    await sendWhatsApp(p.tenant.phone, 'rent_reminder', { name: p.tenant.name, amount: balance, daysLate: daysLate(p.dueDate) });
    p.reminderSentAt = new Date();
    await p.save();
    sent++;
  }
  res.json({ sent });
}));

r.get('/deposits', wrap(async (_req, res) => {
  const list = await Tenant.find({ status: { $in: ['active', 'notice'] } }).populate('room', 'number').sort({ deposit: -1 });
  res.json(list.map((t) => ({ id: t._id, name: t.name, room: t.room?.number, deposit: t.deposit, since: t.joinedOn })));
}));

// ---- Screen 9: beds & hierarchy ----
r.get('/blocks', wrap(async (_req, res) => {
  const blocks = await Block.find().sort({ name: 1 });
  const rooms = await Room.find();
  const beds = await Bed.find();
  const out = blocks.map((blk) => {
    const blkRooms = rooms.filter((r) => String(r.block) === String(blk._id));
    const blkRoomIds = new Set(blkRooms.map((r) => String(r._id)));
    const blkBeds = beds.filter((b) => blkRoomIds.has(String(b.room)));
    return {
      id: blk._id,
      name: blk.name,
      description: blk.description,
      roomCount: blkRooms.length,
      bedCount: blkBeds.length,
    };
  });
  res.json(out);
}));

r.post('/blocks', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new HttpError(400, 'Block name is required');

  const wsData = await ensureDefaultWorkspaceAndProperties(req.user);
  const targetPropId = req.body.propertyId || wsData?.properties[0]?._id;

  const existing = await Block.findOne({ property: targetPropId, name: new RegExp(`^${escapeRegex(name)}$`, 'i') });
  if (existing) throw new HttpError(409, 'A block with this name already exists in this property');

  const block = await Block.create({
    property: targetPropId,
    name,
    description: String(req.body.description || '').trim(),
  });
  res.status(201).json(block);
}));

export function generateRoomNumber(prefix, floor, roomIndex) {
  const p = (prefix || '').trim();
  const pad = String(roomIndex).padStart(2, '0');
  if (floor === 0) {
    return `${p}0${pad}`;
  }
  return `${p}${floor}${pad}`;
}

r.post('/blocks/bulk', wrap(async (req, res) => {
  const { name, description = '', prefix, defaultBeds = 2, bedRent, initialReading = 0, floors = [] } = req.body;
  const blockName = String(name || '').trim();
  if (!blockName) throw new HttpError(400, 'Block name is required');

  const bedsPerRoom = Number(defaultBeds);
  if (!bedsPerRoom || bedsPerRoom < 1 || bedsPerRoom > 15) {
    throw new HttpError(400, 'Default beds per room must be between 1 and 15');
  }

  if (!Array.isArray(floors) || floors.length === 0) {
    throw new HttpError(400, 'At least one floor configuration is required');
  }

  // Validate floor counts
  for (const fl of floors) {
    const rCount = Number(fl.rooms);
    if (!rCount || rCount < 1 || rCount > 100) {
      throw new HttpError(400, `Invalid room count for Floor ${fl.floor ?? 'unknown'}. Must be between 1 and 100.`);
    }
  }

  const wsData = await ensureDefaultWorkspaceAndProperties(req.user);
  const targetPropId = req.body.propertyId || wsData?.properties[0]?._id;

  // Check unique block name within property
  const existingBlock = await Block.findOne({ property: targetPropId, name: new RegExp(`^${escapeRegex(blockName)}$`, 'i') });
  if (existingBlock) throw new HttpError(409, `A block named "${blockName}" already exists in this property`);

  // Compute prefix
  let cleanPrefix = String(prefix || '').trim();
  if (!cleanPrefix) {
    cleanPrefix = blockName.replace(/^Block\s+/i, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'A';
  }

  // Determine rent
  const settings = await getSettings();
  const tier = settings.sharingDefaults?.find((s) => s.sharingType === bedsPerRoom);
  const finalRent = Number(bedRent) || tier?.rent || (bedsPerRoom === 1 ? 12000 : bedsPerRoom === 2 ? 7500 : bedsPerRoom === 3 ? 6000 : 5000);

  // Generate room numbers and check collisions
  const roomDefs = [];
  const roomNumbers = [];
  for (const fl of floors) {
    const floorNum = Number(fl.floor ?? 0);
    const count = Number(fl.rooms);
    for (let rIdx = 1; rIdx <= count; rIdx++) {
      const roomNo = generateRoomNumber(cleanPrefix, floorNum, rIdx);
      roomNumbers.push(roomNo);
      roomDefs.push({
        number: roomNo,
        floor: floorNum,
        sharingType: bedsPerRoom,
        initialReading: Number(initialReading || 0),
      });
    }
  }

  // Check duplicates in payload
  const uniqueInPayload = new Set(roomNumbers);
  if (uniqueInPayload.size !== roomNumbers.length) {
    throw new HttpError(400, 'Generated room numbers contain duplicates. Check floor numbers.');
  }

  // Check collisions in database within the target property
  const conflicts = await Room.find({ property: targetPropId, number: { $in: roomNumbers } }).populate('block');
  if (conflicts.length > 0) {
    const sample = conflicts.slice(0, 3).map((c) => `Room ${c.number} (${c.block?.name || 'existing block'})`).join(', ');
    throw new HttpError(409, `Room numbers already exist in this PG: ${sample}. Please choose a different block name or prefix.`);
  }

  const block = await Block.create({
    property: targetPropId,
    name: blockName,
    description: String(description || '').trim(),
  });

  let createdRoomIds = [];
  try {
    const roomsToInsert = roomDefs.map((rd) => ({
      property: block.property,
      block: block._id,
      number: rd.number,
      floor: rd.floor,
      sharingType: rd.sharingType,
      initialReading: rd.initialReading,
    }));
    const createdRooms = await Room.insertMany(roomsToInsert);
    createdRoomIds = createdRooms.map((r) => r._id);

    const bedsToInsert = [];
    const now = new Date();
    for (const rm of createdRooms) {
      for (let b = 1; b <= rm.sharingType; b++) {
        bedsToInsert.push({
          room: rm._id,
          label: `${rm.number}-${b}`,
          rent: finalRent,
          status: 'vacant',
          vacantSince: now,
        });
      }
    }
    const createdBeds = await Bed.insertMany(bedsToInsert);

    res.status(201).json({
      ok: true,
      block,
      stats: {
        floors: floors.length,
        rooms: createdRooms.length,
        beds: createdBeds.length,
      },
    });
  } catch (err) {
    // Rollback completely
    if (createdRoomIds.length > 0) {
      await Bed.deleteMany({ room: { $in: createdRoomIds } });
      await Room.deleteMany({ _id: { $in: createdRoomIds } });
    }
    await Block.findByIdAndDelete(block._id);
    throw err;
  }
}));

r.delete('/blocks/:id', wrap(async (req, res) => {
  const hasRooms = await Room.exists({ block: req.params.id });
  if (hasRooms) throw new HttpError(400, 'This block still contains rooms. Please delete or move them first.');
  const b = await Block.findByIdAndDelete(req.params.id);
  if (!b) throw new HttpError(404, 'Block not found');
  res.json({ ok: true });
}));

r.get('/hierarchy', wrap(async (req, res) => {
  const wsData = await ensureDefaultWorkspaceAndProperties(req.user);
  const properties = await Property.find({ workspace: wsData?.workspace?._id, status: 'active' }).sort({ createdAt: 1 });
  const defaultPropId = properties[0]?._id;

  if (defaultPropId) {
    await Promise.all([
      Block.updateMany({ $or: [{ property: null }, { property: { $exists: false } }] }, { property: defaultPropId }),
      Room.updateMany({ $or: [{ property: null }, { property: { $exists: false } }] }, { property: defaultPropId }),
    ]);
  }

  const filterPropId = req.query.propertyId && req.query.propertyId !== 'all' ? req.query.propertyId : null;
  const blockQuery = filterPropId ? { property: filterPropId } : {};
  const roomQuery = filterPropId ? { property: filterPropId } : {};

  let [blocks, rooms, beds, allTenants, settlements, settings] = await Promise.all([
    Block.find(blockQuery).sort({ name: 1 }),
    Room.find(roomQuery).populate('block').sort({ floor: 1, number: 1 }),
    Bed.find().sort({ label: 1 }),
    Tenant.find().select('bed name phone status docs documents rent deposit joinedOn leftOn'),
    Settlement.find().select('bed tenant settlementNo'),
    getSettings(),
  ]);

  if (!blocks.length && !filterPropId) {
    const def = await Block.create({ property: defaultPropId, name: 'Main Wing', description: 'Primary Building' });
    blocks = [def];
    await Room.updateMany({ block: null }, { block: def._id, property: defaultPropId });
  }

  const activeTenants = allTenants.filter((t) => ['invited', 'active', 'notice'].includes(t.status));
  const occMap = new Map(activeTenants.map((t) => [String(t.bed), t]));
  const tenantById = new Map(activeTenants.map((t) => [String(t._id), t]));

  const historyCountMap = new Map();
  const docsCountMap = new Map();
  for (const t of allTenants) {
    const bid = String(t.bed);
    historyCountMap.set(bid, (historyCountMap.get(bid) || 0) + 1);
    const tDocsCount =
      (t.docs?.idProof ? 1 : 0) +
      (t.docs?.photo ? 1 : 0) +
      (t.docs?.agreement ? 1 : 0) +
      (t.documents?.length || 0);
    docsCountMap.set(bid, (docsCountMap.get(bid) || 0) + tDocsCount);
  }
  for (const s of settlements) {
    const bid = String(s.bed);
    if (bid) docsCountMap.set(bid, (docsCountMap.get(bid) || 0) + 1);
  }

  const propNameMap = new Map(properties.map((p) => [String(p._id), p.name]));

  const bedList = beds.map((b) => {
    const bid = String(b._id);
    const occ = occMap.get(bid);
    const holdTenant = b.heldBy ? tenantById.get(String(b.heldBy)) : null;
    const bDocs = (b.documents?.length || 0) + (docsCountMap.get(bid) || 0);
    return {
      id: b._id,
      roomId: String(b.room),
      label: b.label,
      rent: b.rent,
      deposit: b.deposit ?? null,
      notes: b.notes || '',
      status: b.status,
      isRoomHold: Boolean(b.heldBy),
      heldBy: b.heldBy ? String(b.heldBy) : null,
      heldByName: holdTenant?.name || null,
      tenant: occ?.name || null,
      tenantId: occ?._id || null,
      tenantPhone: occ?.phone || null,
      tenantStatus: occ?.status || null,
      tenantRent: occ?.rent ?? null,
      tenantDeposit: occ?.deposit ?? null,
      fullRoom: Boolean(occ?.fullRoom),
      notice: occ?.status === 'notice' ? occ.notice : null,
      daysVacant: b.status === 'vacant' ? daysSince(b.vacantSince) : null,
      historyCount: historyCountMap.get(bid) || 0,
      docsCount: bDocs,
    };
  });

  const roomList = rooms.map((r) => {
    const roomBeds = bedList.filter((b) => b.roomId === String(r._id));
    const propId = r.property || r.block?.property || defaultPropId || null;
    return {
      id: r._id,
      propertyId: propId,
      propertyName: propNameMap.get(String(propId)) || 'Main PG',
      number: r.number,
      floor: r.floor ?? 0,
      sharingType: r.sharingType || (roomBeds.length || 2),
      blockId: r.block?._id || r.block || null,
      blockName: r.block?.name || 'Main Wing',
      initialReading: r.initialReading || 0,
      beds: roomBeds,
      totalBeds: roomBeds.length,
      vacantBeds: roomBeds.filter((b) => b.status === 'vacant').length,
    };
  });

  res.json({
    properties: properties.map((p) => ({ id: p._id, name: p.name, address: p.address, city: p.city })),
    blocks: blocks.map((blk) => ({
      id: blk._id,
      name: blk.name,
      description: blk.description,
      propertyId: blk.property || defaultPropId,
      propertyName: propNameMap.get(String(blk.property || defaultPropId)) || 'Main PG',
    })),
    rooms: roomList,
    sharingDefaults: settings.sharingDefaults || [],
  });
}));

r.post('/rooms', wrap(async (req, res) => {
  let { blockId, propertyId, floor, number, sharingType, rent, initialReading } = req.body;
  number = String(number || '').trim();
  if (!number) throw new HttpError(400, 'Room number is required');
  floor = Number(floor ?? 0);
  sharingType = Number(sharingType || 2);
  if (sharingType < 1 || sharingType > 15) throw new HttpError(400, 'Sharing type must be between 1 and 15');

  const wsData = await ensureDefaultWorkspaceAndProperties(req.user);
  const fallbackPropId = propertyId || wsData?.properties[0]?._id;

  let block;
  if (blockId) {
    block = await Block.findById(blockId);
    if (!block) throw new HttpError(404, 'Block not found');
  } else {
    block =
      (await Block.findOne({ property: fallbackPropId })) ||
      (await Block.create({ property: fallbackPropId, name: 'Main Wing', description: 'Primary Building' }));
  }

  const targetPropertyId = block.property || fallbackPropId;
  const exists = await Room.findOne({ block: block._id, number });
  if (exists) throw new HttpError(409, `Room ${number} already exists in this block`);

  const settings = await getSettings();
  const defaultTier = settings.sharingDefaults?.find((s) => s.sharingType === sharingType);
  const bedRent = Number(rent) || defaultTier?.rent || 7500;

  const room = await Room.create({
    property: targetPropertyId,
    block: block._id,
    number,
    floor,
    sharingType,
    initialReading: Number(initialReading || 0),
  });

  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const beds = [];
  for (let i = 0; i < sharingType; i++) {
    const suffix = i < 26 ? letters[i] : `${i + 1}`;
    beds.push({
      room: room._id,
      label: `${number}-${suffix}`,
      rent: bedRent,
      status: 'vacant',
      vacantSince: new Date(),
    });
  }
  const createdBeds = await Bed.insertMany(beds);
  res.status(201).json({ room, beds: createdBeds });
}));

r.delete('/rooms/:id', wrap(async (req, res) => {
  const beds = await Bed.find({ room: req.params.id });
  const hasOccupants = beds.some((b) => b.status !== 'vacant');
  if (hasOccupants) throw new HttpError(400, 'This room still has occupied or on-notice beds. Please check out tenants first.');
  await Bed.deleteMany({ room: req.params.id });
  const rm = await Room.findByIdAndDelete(req.params.id);
  if (!rm) throw new HttpError(404, 'Room not found');
  res.json({ ok: true });
}));

r.put('/rooms/:id', wrap(async (req, res) => {
  const { number, floor, initialReading, blockId, beds: updatedBeds } = req.body;
  const room = await Room.findById(req.params.id);
  if (!room) throw new HttpError(404, 'Room not found');

  // Check unique room number if changing
  const cleanNumber = String(number || '').trim();
  if (cleanNumber && cleanNumber !== room.number) {
    const targetBlockId = blockId || room.block;
    const exists = await Room.findOne({ _id: { $ne: room._id }, block: targetBlockId, number: cleanNumber });
    if (exists) throw new HttpError(409, `Room ${cleanNumber} already exists in this block`);
    room.number = cleanNumber;
  }

  if (floor !== undefined) {
    const fNum = Number(floor);
    if (!isNaN(fNum)) room.floor = fNum;
  }

  if (initialReading !== undefined) {
    const ir = Number(initialReading);
    if (!isNaN(ir)) room.initialReading = Math.max(0, ir);
  }

  if (blockId && String(blockId) !== String(room.block)) {
    const blk = await Block.findById(blockId);
    if (!blk) throw new HttpError(404, 'Block not found');
    room.block = blk._id;
  }

  // Process beds if provided
  if (Array.isArray(updatedBeds)) {
    const existingBeds = await Bed.find({ room: room._id });
    const existingMap = new Map(existingBeds.map((b) => [String(b._id), b]));
    const retainedIds = new Set();

    for (let idx = 0; idx < updatedBeds.length; idx++) {
      const bData = updatedBeds[idx];
      const bedId = bData.id || bData._id;

      if (bedId && existingMap.has(String(bedId))) {
        // Update existing bed
        const bed = existingMap.get(String(bedId));
        if (bData.label !== undefined && String(bData.label).trim()) {
          bed.label = String(bData.label).trim();
        }
        if (bData.rent !== undefined) {
          const rVal = Number(bData.rent);
          if (rVal >= 0) bed.rent = rVal;
        }
        await bed.save();
        retainedIds.add(String(bed._id));
      } else if (bData.isNew || !bedId) {
        // Create new bed
        const label = String(bData.label || `${room.number}-${idx + 1}`).trim();
        const rent = Number(bData.rent) >= 0 ? Number(bData.rent) : 7500;
        const newBed = await Bed.create({
          room: room._id,
          label,
          rent,
          status: 'vacant',
          vacantSince: new Date(),
        });
        retainedIds.add(String(newBed._id));
      }
    }

    // Delete any existing beds that were omitted in updatedBeds
    for (const b of existingBeds) {
      if (!retainedIds.has(String(b._id))) {
        if (b.status !== 'vacant') {
          throw new HttpError(400, `Cannot remove Bed ${b.label} because it is currently occupied or on notice.`);
        }
        await Bed.findByIdAndDelete(b._id);
      }
    }

    const totalActiveBeds = await Bed.countDocuments({ room: room._id });
    room.sharingType = Math.max(1, totalActiveBeds);
  }

  await room.save();
  const freshBeds = await Bed.find({ room: room._id }).sort({ label: 1 });
  res.json({ ok: true, room, beds: freshBeds });
}));

r.post('/rooms/:id/beds', wrap(async (req, res) => {
  const room = await Room.findById(req.params.id);
  if (!room) throw new HttpError(404, 'Room not found');

  const existingBeds = await Bed.find({ room: room._id });
  const count = existingBeds.length;
  const label = String(req.body.label || `${room.number}-${count + 1}`).trim();
  const rent = Number(req.body.rent) >= 0 ? Number(req.body.rent) : (existingBeds[0]?.rent || 7500);

  const bed = await Bed.create({
    room: room._id,
    label,
    rent,
    status: 'vacant',
    vacantSince: new Date(),
  });

  room.sharingType = count + 1;
  await room.save();

  res.status(201).json({ ok: true, bed, room });
}));

r.patch('/beds/:id', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id);
  if (!bed) throw new HttpError(404, 'Bed not found');

  const { rent, label } = req.body;
  if (rent !== undefined) {
    const rVal = Number(rent);
    if (rVal >= 0) bed.rent = rVal;
  }
  if (label !== undefined && String(label).trim()) {
    bed.label = String(label).trim();
  }
  await bed.save();
  res.json({ ok: true, bed });
}));

r.delete('/beds/:id', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id);
  if (!bed) throw new HttpError(404, 'Bed not found');
  if (bed.status !== 'vacant') {
    throw new HttpError(400, `Cannot delete Bed ${bed.label} as it is currently occupied or on notice.`);
  }

  const roomId = bed.room;
  await Bed.findByIdAndDelete(bed._id);

  if (roomId) {
    const remaining = await Bed.countDocuments({ room: roomId });
    await Room.findByIdAndUpdate(roomId, { sharingType: Math.max(1, remaining) });
  }

  res.json({ ok: true });
}));

r.get('/beds', wrap(async (req, res) => {
  const filterPropId = req.query.propertyId && req.query.propertyId !== 'all' ? String(req.query.propertyId) : null;
  const [beds, allTenants] = await Promise.all([
    Bed.find().populate({ path: 'room', populate: { path: 'block' } }).sort({ label: 1 }),
    Tenant.find().select('bed name status docs documents fullRoom'),
  ]);
  const occ = allTenants.filter((t) => ['invited', 'active', 'notice'].includes(t.status));
  const tenantById = new Map(occ.map((t) => [String(t._id), t]));
  const filteredBeds = filterPropId
    ? beds.filter((b) => String(b.room?.property || b.room?.block?.property || '') === filterPropId)
    : beds;

  const items = filteredBeds.map((b) => {
    const bid = String(b._id);
    const activeT = occ.find((t) => String(t.bed) === bid);
    const holdTenant = b.heldBy ? tenantById.get(String(b.heldBy)) : null;
    const bedTenants = allTenants.filter((t) => String(t.bed) === bid);
    return {
      id: b._id,
      roomId: b.room?._id || null,
      propertyId: b.room?.property || b.room?.block?.property || null,
      blockId: b.room?.block?._id || null,
      label: b.label,
      room: b.room?.number,
      floor: b.room?.floor ?? 0,
      block: b.room?.block?.name || 'Main Wing',
      sharingType: b.room?.sharingType || 2,
      rent: b.rent,
      deposit: b.deposit ?? null,
      status: b.status,
      isRoomHold: Boolean(b.heldBy),
      heldBy: b.heldBy ? String(b.heldBy) : null,
      heldByName: holdTenant?.name || null,
      tenant: activeT?.name || null,
      tenantStatus: activeT?.status || null,
      fullRoom: Boolean(activeT?.fullRoom),
      historyCount: bedTenants.length,
      docsCount: (b.documents?.length || 0) + bedTenants.reduce((s, t) => s + (t.docs?.idProof ? 1 : 0) + (t.docs?.photo ? 1 : 0) + (t.docs?.agreement ? 1 : 0) + (t.documents?.length || 0), 0),
      daysVacant: b.status === 'vacant' ? daysSince(b.vacantSince) : null,
    };
  });
  const vacant = items.filter((b) => b.status === 'vacant');
  res.json({
    items,
    counts: { occupied: items.filter((b) => b.status === 'occupied').length, vacant: vacant.length, notice: items.filter((b) => b.status === 'notice').length },
    vacantRent: vacant.reduce((s, b) => s + b.rent, 0),
  });
}));

// ---- Per-Bed Complete Details, Allocation, History & Documents ----
async function buildBedDossier(bedId) {
  const bed = await Bed.findById(bedId).populate({
    path: 'room',
    populate: [{ path: 'block' }, { path: 'property' }],
  });
  if (!bed) throw new HttpError(404, 'Bed not found');

  const [allocations, settings, roomBeds, roomTenants, heldByDoc] = await Promise.all([
    Tenant.find({ bed: bed._id }).sort({ joinedOn: -1, createdAt: -1 }),
    getSettings(),
    bed.room?._id ? Bed.find({ room: bed.room._id }).sort({ label: 1 }) : [],
    bed.room?._id ? Tenant.find({ room: bed.room._id, status: { $in: ['invited', 'active', 'notice'] } }).select('name phone rent status bed fullRoom') : [],
    bed.heldBy ? Tenant.findById(bed.heldBy).select('name phone rent status bed fullRoom') : null,
  ]);

  const tenantIds = allocations.map((t) => t._id);
  const [payments, settlements, leaves] = tenantIds.length
    ? await Promise.all([
        Payment.find({ tenant: { $in: tenantIds } }).sort({ month: -1, createdAt: -1 }),
        Settlement.find({ $or: [{ tenant: { $in: tenantIds } }, { bed: bed._id }] }).sort({ checkoutDate: -1 }),
        Leave.find({ tenant: { $in: tenantIds } }).sort({ createdAt: -1 }),
      ])
    : [[], [], []];

  const sharingType = bed.room?.sharingType || 2;
  const tier = settings.sharingDefaults?.find((d) => d.sharingType === sharingType);

  let totalRevenueCollected = 0;
  let totalPendingDues = 0;
  let totalDocuments = bed.documents?.length || 0;

  const formattedAllocations = allocations.map((t) => {
    const tId = String(t._id);
    const tPayments = payments.filter((p) => String(p.tenant) === tId).map((p) => {
      const paid = p.paidAmount != null ? p.paidAmount : (p.status === 'paid' ? p.total : 0);
      const balance = Math.max(0, p.total - paid);
      return {
        id: p._id,
        month: p.month,
        kind: p.kind,
        rent: p.rent,
        food: p.food,
        electricity: p.electricity,
        total: p.total,
        paidAmount: paid,
        balanceRemaining: balance,
        status: p.status,
        dueDate: p.dueDate,
        paidAt: p.paidAt,
        method: p.method,
        receiptNo: p.receiptNo,
        transactions: p.transactions || [],
      };
    });

    const totalBilled = tPayments.reduce((s, p) => s + p.total, 0);
    const totalPaid = tPayments.reduce((s, p) => s + p.paidAmount, 0);
    const pendingDues = tPayments.reduce((s, p) => s + p.balanceRemaining, 0);
    totalRevenueCollected += totalPaid;
    totalPendingDues += pendingDues;

    const settlement = settlements.find((s) => String(s.tenant) === tId) || null;
    const tLeaves = leaves.filter((l) => String(l.tenant) === tId);

    const kycCount =
      (t.docs?.idProof ? 1 : 0) +
      (t.docs?.photo ? 1 : 0) +
      (t.docs?.agreement ? 1 : 0);
    const customDocsCount = t.documents?.length || 0;
    const receiptsCount = tPayments.filter((p) => p.paidAmount > 0).length;
    totalDocuments += kycCount + customDocsCount + receiptsCount + (settlement ? 1 : 0);

    return {
      _id: t._id,
      id: t._id,
      name: t.name,
      phone: t.phone,
      status: t.status,
      rent: t.rent,
      foodCharge: t.foodCharge || 0,
      deposit: t.deposit || 0,
      bookingAmount: t.bookingAmount || 0,
      joinedOn: t.joinedOn,
      leftOn: t.leftOn,
      inviteToken: t.inviteToken || null,
      invitePath: t.inviteToken ? `/onboard/${t.inviteToken}` : null,
      aadhaarNumber: t.aadhaarNumber || '',
      permanentAddress: t.permanentAddress || '',
      collegeOrOffice: t.collegeOrOffice || '',
      notes: t.notes || '',
      parent: t.parent || {},
      notice: t.notice || null,
      noticeDate: t.noticeDate || null,
      docs: t.docs || { policeVerification: 'pending' },
      documents: t.documents || [],
      payments: tPayments,
      totalBilled,
      totalPaid,
      pendingDues,
      settlement,
      leaves: tLeaves,
    };
  });

  const currentAllocation =
    formattedAllocations.find((a) => ['invited', 'active', 'notice'].includes(a.status)) || null;

  const roomTenantByBed = new Map(roomTenants.map((t) => [String(t.bed), t]));
  const roomTenantById = new Map(roomTenants.map((t) => [String(t._id), t]));
  const roomBedSummaries = roomBeds.map((rb) => {
    const tOcc = roomTenantByBed.get(String(rb._id));
    const hOcc = rb.heldBy ? roomTenantById.get(String(rb.heldBy)) : null;
    return {
      id: rb._id,
      label: rb.label,
      rent: rb.rent,
      status: rb.status,
      isCurrentBed: String(rb._id) === String(bed._id),
      isRoomHold: Boolean(rb.heldBy),
      heldBy: rb.heldBy ? String(rb.heldBy) : null,
      heldByName: hOcc?.name || null,
      tenantId: tOcc?._id ? String(tOcc._id) : null,
      tenantName: tOcc?.name || null,
    };
  });
  const otherVacantCount = roomBeds.filter(
    (rb) => String(rb._id) !== String(bed._id) && rb.status === 'vacant'
  ).length;
  const roomSuggestedFullRent = roomBeds.reduce(
    (sum, rb) => (String(rb._id) === String(bed._id) || rb.status === 'vacant' ? sum + (rb.rent || 0) : sum),
    0
  );

  return {
    bed: {
      id: bed._id,
      label: bed.label,
      rent: bed.rent,
      deposit: bed.deposit ?? tier?.deposit ?? (bed.rent * 2),
      bookingAmount: tier?.bookingAmount ?? 1500,
      status: bed.status,
      isRoomHold: Boolean(bed.heldBy),
      vacantSince: bed.vacantSince,
      notes: bed.notes || '',
      documents: bed.documents || [],
    },
    heldBy: heldByDoc
      ? {
          tenantId: heldByDoc._id,
          name: heldByDoc.name,
          phone: heldByDoc.phone,
          rent: heldByDoc.rent,
          status: heldByDoc.status,
          primaryBedId: heldByDoc.bed,
        }
      : null,
    roomBeds: roomBedSummaries,
    otherVacantCount,
    roomSuggestedFullRent: roomSuggestedFullRent || bed.rent,
    room: bed.room
      ? {
          id: bed.room._id,
          number: bed.room.number,
          floor: bed.room.floor ?? 0,
          sharingType,
          initialReading: bed.room.initialReading || 0,
        }
      : null,
    block: bed.room?.block
      ? { id: bed.room.block._id, name: bed.room.block.name }
      : { id: null, name: 'Main Wing' },
    property: bed.room?.property
      ? { id: bed.room.property._id, name: bed.room.property.name, address: bed.room.property.address, city: bed.room.property.city }
      : null,
    currentAllocation,
    allocations: formattedAllocations,
    stats: {
      totalAllocations: formattedAllocations.length,
      pastAllocations: formattedAllocations.filter((a) => a.status === 'left').length,
      totalRevenueCollected,
      totalPendingDues,
      totalDocuments,
    },
  };
}

r.get('/beds/:id/details', wrap(async (req, res) => {
  res.json(await buildBedDossier(req.params.id));
}));

r.put('/beds/:id/details', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id).populate('room');
  if (!bed) throw new HttpError(404, 'Bed not found');

  const { label, rent, deposit, notes, syncCurrentTenantRent } = req.body;
  if (label !== undefined && String(label).trim()) bed.label = String(label).trim();
  if (rent !== undefined && Number(rent) >= 0) bed.rent = Number(rent);
  if (deposit !== undefined) {
    bed.deposit = deposit === '' || deposit === null ? undefined : Math.max(0, Number(deposit));
  }
  if (notes !== undefined) bed.notes = String(notes || '').trim();
  await bed.save();

  if (syncCurrentTenantRent && rent !== undefined && Number(rent) >= 0) {
    await Tenant.updateMany(
      { bed: bed._id, status: { $in: ['invited', 'active', 'notice'] } },
      { rent: Number(rent) },
    );
  }

  res.json({ ok: true, dossier: await buildBedDossier(bed._id) });
}));

r.post('/beds/:id/allocate', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id).populate('room');
  if (!bed) throw new HttpError(404, 'Bed not found');

  const {
    mode = 'active', // 'active' | 'invited' | 'historical'
    name,
    phone: rawPhone,
    rent: customRent,
    foodCharge = 0,
    deposit: customDeposit,
    bookingAmount = 2000,
    joinedOn,
    leftOn,
    aadhaarNumber = '',
    permanentAddress = '',
    collegeOrOffice = '',
    parent = {},
    notes = '',
    docs = {},
    documents = [],
    initialPaidAmount = 0,
    initialPaymentMethod = 'cash',
    initialPaymentRef = '',
    historicalPaidAmount = 0,
    settlementDeductions = 0,
    settlementNotes = '',
    occupyFullRoom = false,
    adjustHostRent,
  } = req.body;

  if (!['active', 'invited', 'historical'].includes(mode)) {
    throw new HttpError(400, 'Invalid allocation mode');
  }
  if (!String(name || '').trim()) throw new HttpError(400, 'Tenant name is required');

  const cleanPhone = normPhone(rawPhone || '');
  if (mode !== 'historical' && cleanPhone.length !== 10) {
    throw new HttpError(400, 'Please enter a valid 10-digit mobile number');
  }

  const finalRent = Number(customRent != null && customRent !== '' ? customRent : bed.rent || 7500);
  if (!(finalRent > 0)) throw new HttpError(400, 'Monthly rent must be greater than 0');
  const finalDeposit = Number(customDeposit != null && customDeposit !== '' ? customDeposit : (bed.deposit ?? finalRent * 2));
  const finalFood = Math.max(0, Number(foodCharge || 0));

  const wsData = await ensureDefaultWorkspaceAndProperties(req.user);

  if (mode === 'historical') {
    const startDt = joinedOn ? new Date(joinedOn) : new Date(Date.now() - 90 * 86400000);
    const endDt = leftOn ? new Date(leftOn) : new Date();
    const tenant = await Tenant.create({
      name: String(name).trim(),
      phone: cleanPhone || String(rawPhone || '0000000000').trim(),
      room: bed.room?._id,
      bed: bed._id,
      rent: finalRent,
      foodCharge: finalFood,
      deposit: finalDeposit,
      bookingAmount: Number(bookingAmount || 0),
      joinedOn: startDt,
      leftOn: endDt,
      status: 'left',
      aadhaarNumber: String(aadhaarNumber || '').trim(),
      permanentAddress: String(permanentAddress || '').trim(),
      collegeOrOffice: String(collegeOrOffice || '').trim(),
      notes: String(notes || '').trim(),
      parent: {
        fatherName: String(parent.fatherName || '').trim(),
        fatherPhone: String(parent.fatherPhone || '').trim(),
        motherName: String(parent.motherName || '').trim(),
        motherPhone: String(parent.motherPhone || '').trim(),
        parentAddress: String(parent.parentAddress || '').trim(),
      },
      docs: {
        idProof: docs.idProof || undefined,
        photo: docs.photo || undefined,
        agreement: docs.agreement || undefined,
        policeVerification: ['pending', 'submitted', 'done'].includes(docs.policeVerification) ? docs.policeVerification : 'done',
      },
      documents: Array.isArray(documents)
        ? documents.filter((d) => d?.file && d?.title).map((d) => ({
            title: String(d.title).trim(),
            category: d.category || 'other',
            file: d.file,
            notes: String(d.notes || '').trim(),
            uploadedBy: req.user._id,
          }))
        : [],
    });

    const histPaid = Number(historicalPaidAmount || 0);
    const histMonth = endDt.toISOString().slice(0, 7);
    if (histPaid > 0) {
      const rNo = receiptNo(histMonth);
      await Payment.create({
        tenant: tenant._id,
        month: histMonth,
        kind: 'rent',
        rent: histPaid,
        food: 0,
        electricity: 0,
        total: histPaid,
        paidAmount: histPaid,
        status: 'paid',
        dueDate: endDt,
        paidAt: endDt,
        method: 'cash',
        receiptNo: rNo,
        transactions: [{
          amount: histPaid,
          paidAt: endDt,
          method: 'cash',
          receiptNo: rNo,
          recordedBy: req.user._id,
          note: 'Historical rent recorded by owner',
        }],
      });
    }

    const dedAmt = Math.max(0, Number(settlementDeductions || 0));
    if (finalDeposit > 0 || dedAmt > 0 || settlementNotes) {
      await Settlement.create({
        tenant: tenant._id,
        settlementNo: settlementNo(),
        room: bed.room?._id,
        bed: bed._id,
        checkoutDate: endDt,
        depositHeld: finalDeposit,
        pendingDues: 0,
        deductions: dedAmt > 0 ? [{ category: 'other', title: settlementNotes || 'Checkout deductions', amount: dedAmt }] : [],
        totalDeductions: dedAmt,
        netRefundable: finalDeposit - dedAmt,
        refundStatus: finalDeposit - dedAmt >= 0 ? 'refunded' : 'collected_extra',
        refundMethod: 'upi',
        settledBy: req.user._id,
        notes: String(settlementNotes || 'Historical checkout record').trim(),
      });
    }

    await logActivity({
      workspace: wsData?.workspace?._id,
      property: bed.room?.property,
      performedBy: req.user._id,
      actionType: 'bed_history_added',
      description: `Added historical allocation (${tenant.name}) to Bed ${bed.label}`,
    });

    return res.status(201).json({ ok: true, tenant, dossier: await buildBedDossier(bed._id) });
  }

  // Live allocation ('active' or 'invited') - supports both vacant beds and full-room-held beds (adding a roommate)
  const prevStatus = bed.status;
  const prevHeldBy = bed.heldBy;
  const claimed = await Bed.findOneAndUpdate(
    { _id: bed._id, $or: [{ status: 'vacant' }, { heldBy: { $ne: null } }] },
    { status: 'occupied', vacantSince: null, heldBy: null, rent: finalRent },
    { new: true },
  );
  if (!claimed) throw new HttpError(409, 'This bed is already occupied or on notice');

  try {
    let user = await User.findOne({ phone: cleanPhone });
    if (user && user.role !== 'tenant') {
      throw new HttpError(409, 'This phone number belongs to a staff member');
    }
    if (user && (await Tenant.exists({ user: user._id, status: { $in: ['invited', 'active', 'notice'] } }))) {
      throw new HttpError(409, 'This tenant is already assigned to another active bed');
    }

    if (user) {
      user.active = true;
      user.name = String(name).trim();
      await user.save();
    } else {
      user = await User.create({ phone: cleanPhone, name: String(name).trim(), role: 'tenant' });
    }

    const inviteToken = mode === 'invited' ? crypto.randomBytes(16).toString('hex') : undefined;
    const joinDt = joinedOn ? new Date(joinedOn) : new Date();

    const tenant = await Tenant.create({
      user: user._id,
      name: String(name).trim(),
      phone: cleanPhone,
      room: bed.room?._id,
      bed: bed._id,
      rent: finalRent,
      foodCharge: finalFood,
      deposit: finalDeposit,
      bookingAmount: Number(bookingAmount || 2000),
      joinedOn: joinDt,
      status: mode,
      inviteToken,
      aadhaarNumber: String(aadhaarNumber || '').trim(),
      permanentAddress: String(permanentAddress || '').trim(),
      collegeOrOffice: String(collegeOrOffice || '').trim(),
      notes: String(notes || '').trim(),
      parent: {
        fatherName: String(parent.fatherName || '').trim(),
        fatherPhone: String(parent.fatherPhone || '').trim(),
        motherName: String(parent.motherName || '').trim(),
        motherPhone: String(parent.motherPhone || '').trim(),
        parentAddress: String(parent.parentAddress || '').trim(),
      },
      docs: {
        idProof: docs.idProof || undefined,
        photo: docs.photo || undefined,
        agreement: docs.agreement || undefined,
        policeVerification: ['pending', 'submitted', 'done'].includes(docs.policeVerification) ? docs.policeVerification : 'pending',
      },
      documents: Array.isArray(documents)
        ? documents.filter((d) => d?.file && d?.title).map((d) => ({
            title: String(d.title).trim(),
            category: d.category || 'other',
            file: d.file,
            notes: String(d.notes || '').trim(),
            uploadedBy: req.user._id,
          }))
        : [],
    });

    if (prevHeldBy) {
      await syncHostAfterHoldChange(prevHeldBy, adjustHostRent);
    } else if (occupyFullRoom) {
      await claimOtherRoomBedsForSolo(bed.room?._id, bed._id, tenant._id);
    }

    if (mode === 'active') {
      const m = joinDt.toISOString().slice(0, 7);
      await ensureDues(m, tenant._id);
      const payAmt = Number(initialPaidAmount || 0);
      if (payAmt > 0) {
        const payDoc = await Payment.findOne({ tenant: tenant._id, month: m, kind: 'rent' });
        if (payDoc) {
          const capped = Math.min(payAmt, payDoc.total);
          await recordPaymentTransaction(payDoc._id, {
            amount: capped,
            method: ['cash', 'upi_owner', 'cheque', 'neft'].includes(initialPaymentMethod) ? initialPaymentMethod : 'cash',
            reference: initialPaymentRef,
            note: 'Initial payment during bed allocation',
            recordedBy: req.user._id,
          });
        }
      }
      await sendWhatsApp(cleanPhone, 'welcome', { name: tenant.name });
    } else {
      await sendWhatsApp(cleanPhone, 'onboarding_invite', {
        name: tenant.name,
        room: bed.room?.number,
        bed: bed.label,
        inviteToken,
      });
    }

    await logActivity({
      workspace: wsData?.workspace?._id,
      property: bed.room?.property,
      performedBy: req.user._id,
      targetUser: user._id,
      actionType: 'bed_allocated',
      description: `Allocated Bed ${bed.label} to ${tenant.name} at ₹${finalRent}/mo (${mode}${occupyFullRoom ? ', full room' : ''})`,
    });

    res.status(201).json({
      ok: true,
      tenant,
      inviteToken,
      invitePath: inviteToken ? `/onboard/${inviteToken}` : null,
      dossier: await buildBedDossier(bed._id),
    });
  } catch (err) {
    await Bed.updateOne(
      { _id: bed._id },
      { status: prevStatus, heldBy: prevHeldBy || null, vacantSince: prevStatus === 'vacant' ? new Date() : null },
    );
    throw err;
  }
}));

r.post('/beds/:id/release-hold', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id);
  if (!bed) throw new HttpError(404, 'Bed not found');
  if (!bed.heldBy) throw new HttpError(400, 'This bed is not held under a full-room booking');
  await releaseRoomHoldBed(bed._id, { adjustHostRent: req.body?.adjustHostRent });
  res.json({ ok: true, dossier: await buildBedDossier(bed._id) });
}));

r.post('/beds/:id/hold-remaining', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id);
  if (!bed) throw new HttpError(404, 'Bed not found');
  const tenant = await Tenant.findOne({ bed: bed._id, status: { $in: ['invited', 'active', 'notice'] } });
  if (!tenant) throw new HttpError(400, 'Allocate an occupant to this bed first');
  const claimedLabels = await claimOtherRoomBedsForSolo(bed.room, bed._id, tenant._id);
  if (!claimedLabels.length) throw new HttpError(400, 'No other vacant beds available in this room to hold');
  if (req.body?.newRent != null && Number(req.body.newRent) > 0) {
    tenant.rent = Number(req.body.newRent);
    await tenant.save();
  }
  res.json({ ok: true, claimedLabels, dossier: await buildBedDossier(bed._id) });
}));

r.patch('/allocations/:tenantId', wrap(async (req, res) => {
  const t = await Tenant.findById(req.params.tenantId);
  if (!t) throw new HttpError(404, 'Allocation record not found');

  const {
    name,
    phone,
    rent,
    foodCharge,
    deposit,
    bookingAmount,
    joinedOn,
    leftOn,
    aadhaarNumber,
    permanentAddress,
    collegeOrOffice,
    notes,
    parent,
    docs,
    syncBedRent,
  } = req.body;

  if (name !== undefined && String(name).trim()) t.name = String(name).trim();
  if (phone !== undefined && String(phone).trim()) {
    const clean = normPhone(phone);
    t.phone = clean.length === 10 ? clean : String(phone).trim();
  }
  if (rent !== undefined && Number(rent) > 0) t.rent = Number(rent);
  if (foodCharge !== undefined && Number(foodCharge) >= 0) t.foodCharge = Number(foodCharge);
  if (deposit !== undefined && Number(deposit) >= 0) t.deposit = Number(deposit);
  if (bookingAmount !== undefined && Number(bookingAmount) >= 0) t.bookingAmount = Number(bookingAmount);
  if (joinedOn) t.joinedOn = new Date(joinedOn);
  if (leftOn !== undefined) t.leftOn = leftOn ? new Date(leftOn) : undefined;
  if (aadhaarNumber !== undefined) t.aadhaarNumber = String(aadhaarNumber || '').trim();
  if (permanentAddress !== undefined) t.permanentAddress = String(permanentAddress || '').trim();
  if (collegeOrOffice !== undefined) t.collegeOrOffice = String(collegeOrOffice || '').trim();
  if (notes !== undefined) t.notes = String(notes || '').trim();

  if (parent && typeof parent === 'object') {
    t.parent = {
      ...(t.parent?.toObject ? t.parent.toObject() : t.parent || {}),
      ...(parent.fatherName !== undefined ? { fatherName: String(parent.fatherName || '').trim() } : {}),
      ...(parent.fatherPhone !== undefined ? { fatherPhone: String(parent.fatherPhone || '').trim() } : {}),
      ...(parent.motherName !== undefined ? { motherName: String(parent.motherName || '').trim() } : {}),
      ...(parent.motherPhone !== undefined ? { motherPhone: String(parent.motherPhone || '').trim() } : {}),
      ...(parent.parentAddress !== undefined ? { parentAddress: String(parent.parentAddress || '').trim() } : {}),
    };
  }

  if (docs && typeof docs === 'object') {
    if (!t.docs) t.docs = {};
    if (docs.idProof !== undefined) t.docs.idProof = docs.idProof || undefined;
    if (docs.photo !== undefined) t.docs.photo = docs.photo || undefined;
    if (docs.agreement !== undefined) t.docs.agreement = docs.agreement || undefined;
    if (['pending', 'submitted', 'done'].includes(docs.policeVerification)) {
      t.docs.policeVerification = docs.policeVerification;
    }
  }

  await t.save();

  if (syncBedRent && rent !== undefined && Number(rent) > 0 && t.bed && ['invited', 'active', 'notice'].includes(t.status)) {
    await Bed.findByIdAndUpdate(t.bed, { rent: Number(rent) });
  }

  res.json({ ok: true, tenant: t, dossier: t.bed ? await buildBedDossier(t.bed) : null });
}));

r.delete('/allocations/:tenantId', wrap(async (req, res) => {
  const t = await Tenant.findById(req.params.tenantId);
  if (!t) throw new HttpError(404, 'Allocation record not found');
  if (t.status !== 'left') {
    throw new HttpError(400, 'Active allocations must be checked out before removing from history');
  }
  const bedId = t.bed;
  await Promise.all([
    Payment.deleteMany({ tenant: t._id }),
    Settlement.deleteMany({ tenant: t._id }),
    Leave.deleteMany({ tenant: t._id }),
    Tenant.findByIdAndDelete(t._id),
  ]);
  res.json({ ok: true, dossier: bedId ? await buildBedDossier(bedId) : null });
}));

r.post('/allocations/:tenantId/documents', wrap(async (req, res) => {
  const t = await Tenant.findById(req.params.tenantId);
  if (!t) throw new HttpError(404, 'Allocation record not found');
  const { title, category = 'other', file, notes = '' } = req.body;
  if (!file) throw new HttpError(400, 'Please upload a document file');
  if (!String(title || '').trim()) throw new HttpError(400, 'Document title is required');

  if (!t.documents) t.documents = [];
  t.documents.push({
    title: String(title).trim(),
    category,
    file,
    notes: String(notes || '').trim(),
    uploadedBy: req.user._id,
  });
  await t.save();
  res.status(201).json({ ok: true, dossier: t.bed ? await buildBedDossier(t.bed) : null });
}));

r.delete('/allocations/:tenantId/documents/:docId', wrap(async (req, res) => {
  const t = await Tenant.findById(req.params.tenantId);
  if (!t) throw new HttpError(404, 'Allocation record not found');
  t.documents = (t.documents || []).filter((d) => String(d._id) !== String(req.params.docId));
  await t.save();
  res.json({ ok: true, dossier: t.bed ? await buildBedDossier(t.bed) : null });
}));

r.post('/beds/:id/documents', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id);
  if (!bed) throw new HttpError(404, 'Bed not found');
  const { title, category = 'inventory', file, notes = '' } = req.body;
  if (!file) throw new HttpError(400, 'Please upload a document file');
  if (!String(title || '').trim()) throw new HttpError(400, 'Document title is required');

  if (!bed.documents) bed.documents = [];
  bed.documents.push({
    title: String(title).trim(),
    category,
    file,
    notes: String(notes || '').trim(),
    uploadedBy: req.user._id,
  });
  await bed.save();
  res.status(201).json({ ok: true, dossier: await buildBedDossier(bed._id) });
}));

r.delete('/beds/:id/documents/:docId', wrap(async (req, res) => {
  const bed = await Bed.findById(req.params.id);
  if (!bed) throw new HttpError(404, 'Bed not found');
  bed.documents = (bed.documents || []).filter((d) => String(d._id) !== String(req.params.docId));
  await bed.save();
  res.json({ ok: true, dossier: await buildBedDossier(bed._id) });
}));

// ---- settings ----
r.get('/settings', wrap(async (_req, res) => res.json(await getSettings())));
r.put('/settings', wrap(async (req, res) => {
  const { name, ratePerUnit, dueDay, contactPhone, sharingDefaults } = req.body;
  const upd = {};
  if (name != null) upd.name = String(name).slice(0, 60);
  if (ratePerUnit != null) {
    if (!(Number(ratePerUnit) > 0)) throw new HttpError(400, 'Please enter a valid rate per unit');
    upd.ratePerUnit = Number(ratePerUnit);
  }
  if (dueDay != null) {
    if (!(dueDay >= 1 && dueDay <= 28)) throw new HttpError(400, 'Due date must be between the 1st and 28th of the month');
    upd.dueDay = Number(dueDay);
  }
  if (contactPhone != null) upd.contactPhone = String(contactPhone).replace(/\D/g, '').slice(-10);
  if (Array.isArray(sharingDefaults)) {
    upd.sharingDefaults = sharingDefaults.map((d) => ({
      sharingType: Number(d.sharingType),
      name: String(d.name || `${d.sharingType}-Sharing`),
      rent: Number(d.rent || 0),
      deposit: Number(d.deposit || 0),
      maintenance: Number(d.maintenance || 0),
      bookingAmount: Number(d.bookingAmount || 0),
    }));
  }
  res.json(await Setting.findOneAndUpdate({ key: 'pg' }, upd, { new: true, upsert: true }));
}));

export default r;
