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
