// Where the listener's head points, as the Spatial audio view's head is dragged. Pure, so it is unit-tested.

/** Degrees: yaw to the right, pitch up. */
export interface HeadPose { yaw: number; pitch: number }
export const FRONT: HeadPose = { yaw: 0, pitch: 0 };
/** As far as a neck bends; turning goes all the way round. */
export const MAX_PITCH = 60;

export function cleanPose(p: HeadPose): HeadPose {
  const yaw = Number.isFinite(p.yaw) ? ((((p.yaw + 180) % 360) + 360) % 360) - 180 : 0;
  const pitch = Number.isFinite(p.pitch) ? Math.max(-MAX_PITCH, Math.min(MAX_PITCH, p.pitch)) : 0;
  return { yaw, pitch };
}

/** The head-to-room rotation (x, y, z, w) OpenJOC takes: x right, y front, z up. The pitch bends the turned head. */
export function quaternion(p: HeadPose): [number, number, number, number] {
  const yaw = (-p.yaw * Math.PI) / 360, pitch = (p.pitch * Math.PI) / 360; // half angles; about z, left is positive
  const cz = Math.cos(yaw), sz = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch);
  return [cz * sx, sz * sx, sz * cx, cz * cx];
}

/** "30° right, 10° up". */
export function poseName(p: HeadPose): string {
  const yaw = Math.round(p.yaw), pitch = Math.round(p.pitch);
  const parts = [yaw ? `${Math.abs(yaw)}° ${yaw > 0 ? "right" : "left"}` : "", pitch ? `${Math.abs(pitch)}° ${pitch > 0 ? "up" : "down"}` : ""].filter(Boolean);
  return parts.join(", ") || "Facing front";
}

// The same state the other way round: the head stays still and the sound goes round it. A SoundFrom is where straight ahead of the mix
// lies as the head has it. Head turned left and sound from the right are one and the same.

/** Degrees: az to the right of the face (±180 behind), el up. */
export interface SoundFrom { az: number; el: number }

const RAD = Math.PI / 180;
/** The pitch a moved sound may ask for eases to nothing within 30° of either side: there the pitch cannot move the sound, and it has to
 *  change its sign on the way past. */
const pitchCap = (c: number) => MAX_PITCH * Math.min(1, 2 * Math.abs(c));
/** Where the sound goes, the head's pitch follows at most this fast, so a pose set with the head is left without a jump. */
const PITCH_PER_DEGREE = 3;

export function soundFrom(p: HeadPose): SoundFrom {
  const yaw = p.yaw * RAD, pitch = p.pitch * RAD;
  const x = -Math.sin(yaw), y = Math.cos(pitch) * Math.cos(yaw), z = -Math.sin(pitch) * Math.cos(yaw); // right, front, up
  return { az: Math.atan2(x, y) / RAD + 0, el: Math.asin(Math.max(-1, Math.min(1, z))) / RAD + 0 };
}

/** The yaw that puts the sound at azimuth `az` with the head bent by `pitch`. */
const yawFor = (az: number, pitch: number) => Math.atan2(-Math.sin(az * RAD) * Math.cos(pitch * RAD), Math.cos(az * RAD)) / RAD + 0;

/** The pose that puts the sound there, or as near in height as the head can: the azimuth is always kept. */
export function headFor(s: SoundFrom): HeadPose {
  const c = Math.cos(s.az * RAD), side = Math.abs(c) < 1e-9 ? 0 : Math.sign(c);
  const want = Math.atan2(Math.tan(Math.min(MAX_PITCH, Math.abs(s.el)) * RAD), Math.abs(c)) / RAD;
  const pitch = -Math.sign(s.el) * side * Math.min(want, pitchCap(c)) + 0;
  return cleanPose({ yaw: yawFor(s.az, pitch), pitch });
}

/** The sound moved by a drag or a key. `want` is where it was asked to be, which is kept while the head cannot put it that high. */
export function moveSound(pose: HeadPose, want: SoundFrom, daz: number, del: number): { pose: HeadPose; want: SoundFrom } {
  const next = { az: ((((want.az + daz + 180) % 360) + 360) % 360) - 180, el: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, want.el + del)) };
  const most = PITCH_PER_DEGREE * (Math.abs(daz) + Math.abs(del));
  const pitch = pose.pitch + Math.max(-most, Math.min(most, headFor(next).pitch - pose.pitch));
  return { pose: cleanPose({ yaw: yawFor(next.az, pitch), pitch }), want: next };
}

/** "Sound from 30° right, 10° up". */
export function soundName(s: SoundFrom): string {
  const az = Math.round(s.az), el = Math.round(s.el);
  const round = Math.abs(az) === 180 ? "behind" : az ? `${Math.abs(az)}° ${az > 0 ? "right" : "left"}` : el ? "ahead" : "straight ahead";
  return `Sound from ${round}${el ? `, ${Math.abs(el)}° ${el > 0 ? "up" : "down"}` : ""}`;
}
