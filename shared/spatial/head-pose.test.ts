import { describe, expect, test } from "bun:test";
import { cleanPose, FRONT, headFor, MAX_PITCH, moveSound, poseName, quaternion, soundFrom, soundName, type HeadPose, type SoundFrom } from "./head-pose";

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

/** The room's front as the head has it, from the quaternion OpenJOC gets: R⁻¹ (0, 1, 0). */
const front = ([x, y, z, w]: number[]) => [2 * (x! * y! + w! * z!), 1 - 2 * (x! * x! + z! * z!), 2 * (y! * z! - w! * x!)];
const unit = ({ az, el }: SoundFrom) => { const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180; return [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)]; };
const apart = (a: number[], b: number[]) => (Math.acos(Math.max(-1, Math.min(1, a.reduce((s, v, i) => s + v * b[i]!, 0)))) * 180) / Math.PI;
/** How far one pose's head is from another's, degrees: the angle of the rotation between them. */
const turned = (a: HeadPose, b: HeadPose) => (2 * Math.acos(Math.min(1, Math.abs(quaternion(a).reduce((s, v, i) => s + v * quaternion(b)[i]!, 0)))) * 180) / Math.PI;
const near = (a: { az: number; el: number }, az: number, el: number) => { expect(apart(unit(a), unit({ az, el }))).toBeLessThan(0.001); };

describe("the sound around a still head", () => {
  test("is where the pose OpenJOC gets has the front", () => {
    for (let yaw = -180; yaw < 180; yaw += 15) for (let pitch = -MAX_PITCH; pitch <= MAX_PITCH; pitch += 15) {
      expect(apart(unit(soundFrom({ yaw, pitch })), front(quaternion({ yaw, pitch })))).toBeLessThan(0.001);
    }
  });
  test("is at the other side of the turn", () => {
    near(soundFrom(FRONT), 0, 0);
    near(soundFrom({ yaw: -90, pitch: 0 }), 90, 0);
    near(soundFrom({ yaw: 90, pitch: 0 }), -90, 0);
    near(soundFrom({ yaw: -180, pitch: 0 }), 180, 0);
    near(soundFrom({ yaw: 0, pitch: -40 }), 0, 40); // the head bent down: the front is above it
    near(soundFrom({ yaw: 0, pitch: 40 }), 0, -40);
    near(soundFrom({ yaw: -180, pitch: 40 }), 180, 40);
  });
  test("goes to a pose and back, on every side, above and below", () => {
    for (const [az, el] of [[0, 0], [90, 0], [-90, 0], [180, 0], [0, 60], [0, -60], [180, 30], [180, -60], [45, 30], [-135, -20], [70, 10]]) near(soundFrom(headFor({ az: az!, el: el! })), az!, el!);
    for (let yaw = -180; yaw < 180; yaw += 10) for (let pitch = -MAX_PITCH; pitch <= MAX_PITCH; pitch += 10) {
      // near a side the height is eased: such a pose is only one the head was turned to
      if (Math.abs(pitch) > MAX_PITCH * Math.min(1, 2 * Math.abs(Math.cos((soundFrom({ yaw, pitch }).az * Math.PI) / 180)))) continue;
      expect(turned(headFor(soundFrom({ yaw, pitch })), { yaw, pitch })).toBeLessThan(0.001);
    }
  });
  test("stops where the head cannot put it, at the azimuth asked for", () => {
    near(soundFrom(headFor({ az: 0, el: 90 })), 0, MAX_PITCH);
    near(soundFrom(headFor({ az: 180, el: -90 })), 180, -MAX_PITCH);
    near(soundFrom(headFor({ az: 90, el: 45 })), 90, 0);
    near(soundFrom(headFor({ az: -90, el: -45 })), -90, 0);
    expect(soundFrom(headFor({ az: 45, el: 60 })).az).toBeCloseTo(45);
    expect(soundFrom(headFor({ az: 45, el: 60 })).el).toBeCloseTo(50.77, 1);
    for (let az = -180; az < 180; az += 5) expect(Math.abs(headFor({ az, el: 90 }).pitch)).toBeLessThanOrEqual(MAX_PITCH);
  });
  test("moves past the sides, the back and over the top without a jump", () => {
    for (const el of [-90, -60, -20, 0, 30, 90]) {
      let pose = headFor({ az: 0, el }), want = { az: 0, el };
      for (let i = 0; i < 400; i++) {
        const next = moveSound(pose, want, 1, 0);
        expect(turned(pose, next.pose)).toBeLessThan(4); // a degree of the ball: a few of the head at most, by the sides
        ({ pose, want } = next);
      }
      near(soundFrom(pose), 40, soundFrom(headFor({ az: 40, el })).el); // the height asked for is still there after the way round
    }
    let pose = FRONT, want = { az: 0, el: 0 };
    for (let i = 0; i < 100; i++) ({ pose, want } = moveSound(pose, want, 0, 1));
    near(soundFrom(pose), 0, MAX_PITCH);
    near(soundFrom(moveSound(pose, want, 0, -1).pose), 0, MAX_PITCH - 1); // and it comes down at once
  });
  test("leaves a pose set with the head without a jump", () => {
    for (const start of [{ yaw: 90, pitch: 60 }, { yaw: -80, pitch: -50 }, { yaw: 100, pitch: 40 }]) {
      const s = soundFrom(start);
      for (const [daz, del] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(turned(start, moveSound(start, s, daz!, del!).pose)).toBeLessThan(5);
    }
  });
  test("says where it comes from", () => {
    expect(soundName({ az: 0, el: 0 })).toBe("Sound from straight ahead");
    expect(soundName({ az: 30, el: 10 })).toBe("Sound from 30° right, 10° up");
    expect(soundName({ az: -180, el: -10 })).toBe("Sound from behind, 10° down");
    expect(soundName({ az: 0, el: 20 })).toBe("Sound from ahead, 20° up");
  });
});
