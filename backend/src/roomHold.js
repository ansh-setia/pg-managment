import { Bed, Tenant } from './models.js';

/**
 * Claims all other vacant beds in a room for a solo/full-room tenant
 * without creating duplicate tenant profiles.
 */
export async function claimOtherRoomBedsForSolo(roomId, primaryBedId, tenantId) {
  if (!roomId || !tenantId) return [];
  const vacantOthers = await Bed.find({
    room: roomId,
    _id: { $ne: primaryBedId },
    status: 'vacant',
  });
  if (!vacantOthers.length) return [];

  await Bed.updateMany(
    { _id: { $in: vacantOthers.map((b) => b._id) }, status: 'vacant' },
    { status: 'occupied', vacantSince: null, heldBy: tenantId },
  );
  await Tenant.findByIdAndUpdate(tenantId, { fullRoom: true });
  return vacantOthers.map((b) => b.label);
}

/**
 * Updates a host tenant's fullRoom flag and optionally adjusts their monthly rent
 * when a held bed is released or assigned to a roommate.
 */
export async function syncHostAfterHoldChange(hostTenantId, adjustHostRent) {
  if (!hostTenantId) return;
  const stillHolding = await Bed.exists({ heldBy: hostTenantId });
  const patch = { fullRoom: Boolean(stillHolding) };
  if (adjustHostRent != null && adjustHostRent !== '' && Number(adjustHostRent) > 0) {
    patch.rent = Number(adjustHostRent);
  }
  await Tenant.findByIdAndUpdate(hostTenantId, patch);
}

/**
 * Releases a single held bed back to vacant so it can be booked or listed publicly.
 */
export async function releaseRoomHoldBed(bedId, { adjustHostRent } = {}) {
  const bed = await Bed.findById(bedId);
  if (!bed) return null;
  const hostId = bed.heldBy;
  bed.status = 'vacant';
  bed.heldBy = null;
  bed.vacantSince = new Date();
  await bed.save();
  if (hostId) {
    await syncHostAfterHoldChange(hostId, adjustHostRent);
  }
  return bed;
}

/**
 * Releases all held beds belonging to a tenant (e.g. on checkout or cancellation).
 */
export async function releaseAllHoldsForTenant(tenantId) {
  if (!tenantId) return;
  await Bed.updateMany(
    { heldBy: tenantId },
    { status: 'vacant', heldBy: null, vacantSince: new Date() },
  );
  await Tenant.findByIdAndUpdate(tenantId, { fullRoom: false });
}
