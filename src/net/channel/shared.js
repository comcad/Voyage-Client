/**
 * What several of the channel's areas read the same way: stat masks and the decoders they share.
 */


/** Guild emblem: background, its colour, mark, its colour. */
export const readEmblem = (r) => ({ bg: r.short(), bgColor: r.ubyte(), logo: r.short(), logoColor: r.ubyte() });

/** A pet: item id, name, cash SN, position, stance, foothold, Label Ring and Quote Ring on */
export function readPet(r) {
  const id = r.int(), name = r.string().replace(/\t/g, ' '), sn = r.long(), pos = r.pos2(), stance = r.ubyte(), fh = r.short(), nameTag = r.ubyte(), balloon = r.ubyte();
  return { id, name, sn, uid: Number(BigInt.asIntN(32, sn)), x: pos.x, y: pos.y, stance, fh, nameTag, balloon };
}

/**
 * Channel server session. Decodes in-game packets into calls on `handler`
 * (methods named after the event, all optional) and exposes typed senders.
 */
/** A shop / mini-game sign over a character (addAnnounceBox / updatePlayerShopBoxInfo). 0 = none. */
export function readBox(r) {
  const type = r.ubyte();
  if (!type) return null;
  const box = { type, oid: r.int(), title: r.string() };
  if (type === 4) { r.ubyte(); box.permit = r.ubyte(); box.players = r.ubyte(); box.max = r.ubyte(); r.ubyte(); }
  else { box.locked = r.bool(); box.piece = r.ubyte(); box.players = r.ubyte(); box.max = r.ubyte(); box.playing = r.ubyte() !== 0; }
  return box;
}
export const TWO_STATE_NAMES = ['energyCharged', 'dashSpeed', 'dashJump', 'ride', 'partyBooster', 'guidedBullet', 'undead'];
