import { describe, expect, test } from "bun:test";
import { cleanPose, FRONT, MAX_PITCH, poseName, quaternion } from "./head-pose";

/** Where the head looks: front (0, 1, 0) turned by the quaternion. x right, y front, z up. */
const looks = ([x, y, z, w]: number[]) => [2 * (x! * y! - w! * z!), 1 - 2 * (x! * x! + z! * z!), 2 * (y! * z! + w! * x!)].map((v) => Math.round(v * 1000) / 1000 + 0);

describe("head pose", () => {
  test("turns right and bends up the way it says", () => {
    expect(looks(quaternion(FRONT))).toEqual([0, 1, 0]);
    expect(looks(quaternion({ yaw: 90, pitch: 0 }))).toEqual([1, 0, 0]);
    expect(looks(quaternion({ yaw: 0, pitch: 30 }))).toEqual([0, 0.866, 0.5]);
    expect(looks(quaternion({ yaw: 90, pitch: 30 }))).toEqual([0.866, 0, 0.5]);
  });
  test("goes all the way round but bends only so far", () => {
    expect(cleanPose({ yaw: 190, pitch: 100 })).toEqual({ yaw: -170, pitch: MAX_PITCH });
    expect(cleanPose({ yaw: -541, pitch: NaN })).toEqual({ yaw: 179, pitch: 0 });
  });
  test("says where it points", () => {
    expect(poseName(FRONT)).toBe("Facing front");
    expect(poseName({ yaw: 30, pitch: -10 })).toBe("30° right, 10° down");
  });
});
