// The head of head turning, drawn small: the same measuring head as the Ring look, seen from behind and above, on a floor ring with an arrow
// for the front and a mark that goes where the head faces. Or the head stays and a ball goes round it, where the sound comes from, with an
// arrow to the head. Loaded only when head turning opens (three.js).
import { BufferGeometry, ConeGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderer } from "three";
import { soundFrom, type HeadPose } from "../../../shared/spatial/head-pose";
import { headGeometry } from "./ringHead";

const RAD = Math.PI / 180, FLOOR = -0.66, AROUND = 0.82, HIGH = -0.62;

export function mount(canvas: HTMLCanvasElement): { show(p: HeadPose, sound: boolean): void; dispose(): void } {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  const camera = new PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0, 3.3, 3.2);
  camera.lookAt(0, -0.22, -0.05);
  const scene = new Scene();
  const skin = new ShaderMaterial({
    vertexShader: "varying vec3 n;void main(){n=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}",
    fragmentShader: "varying vec3 n;void main(){vec3 m=normalize(n);float l=.2+.55*max(0.,dot(m,normalize(vec3(-.5,.8,.6))))+.25*max(0.,dot(m,normalize(vec3(.8,.1,-.5))));gl_FragColor=vec4(vec3(l)*vec3(.95,.96,1.),1.);}",
  });
  const head = new Mesh(headGeometry(64), skin);
  head.rotation.order = "YXZ"; // turned, then bent
  scene.add(head);
  const line = (points: number[], color: number) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(points, 3));
    const l = new Line(g, new LineBasicMaterial({ color }));
    scene.add(l);
    return l;
  };
  const ring = Array.from({ length: 65 }, (_, i) => [AROUND * Math.sin((i / 64) * 2 * Math.PI), FLOOR, -AROUND * Math.cos((i / 64) * 2 * Math.PI)]).flat();
  const lines = [line(ring, 0x55565e), line([-0.1, FLOOR, -AROUND - 0.02, 0, FLOOR, -AROUND - 0.18, 0.1, FLOOR, -AROUND - 0.02], 0xbdbec4)]; // the front
  const facing = line([0, HIGH, -0.3, 0, HIGH, -AROUND, -0.07, HIGH, -AROUND + 0.1, 0, HIGH, -AROUND, 0.07, HIGH, -AROUND + 0.1], 0x6c9be0);
  lines.push(facing);

  // the sound: a ball, an arrow from it to the head, and a drop to the level ring when it is above or below. Drawn over everything: the
  // head never hides it, and further from the eye it is smaller and dimmer.
  const BLUE = 0x6c9be0;
  const paint = new MeshBasicMaterial({ color: BLUE, transparent: true, depthTest: false }), stroke = new LineBasicMaterial({ color: BLUE, transparent: true, depthTest: false });
  const ball = new Mesh(new SphereGeometry(0.15, 24, 16), paint), tip = new Mesh(new ConeGeometry(0.075, 0.16, 16), paint);
  const two = () => new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]);
  const shaft = new Line(two(), stroke), drop = new Line(two(), stroke);
  const source = new Group();
  for (const o of [drop, shaft, tip, ball]) { o.renderOrder = 1; o.frustumCulled = false; source.add(o); }
  scene.add(source);
  const at = new Vector3(), UP = new Vector3(0, 1, 0), inward = new Vector3();
  const span = (l: Line, a: Vector3, x: number, y: number, z: number) => {
    const p = l.geometry.getAttribute("position");
    p.setXYZ(0, a.x, a.y, a.z); p.setXYZ(1, x, y, z); p.needsUpdate = true;
  };

  let pose: HeadPose = { yaw: 0, pitch: 0 }, sound = false;
  const draw = () => {
    head.rotation.set(sound ? 0 : pose.pitch * RAD, sound ? 0 : -pose.yaw * RAD, 0);
    facing.rotation.y = head.rotation.y;
    facing.visible = !sound;
    source.visible = sound;
    // the ring lies on the floor under a head that turns, and at the ears' height for the ball to go round on
    lines[0]!.position.y = lines[1]!.position.y = sound ? -FLOOR : 0;
    if (sound) {
      const { az, el } = soundFrom(pose), flat = Math.cos(el * RAD);
      at.set(Math.sin(az * RAD) * flat, Math.sin(el * RAD), -Math.cos(az * RAD) * flat).multiplyScalar(AROUND);
      ball.position.copy(at);
      const far = Math.max(0, -at.z / AROUND); // the eye is behind the listener
      ball.scale.setScalar(1 - 0.25 * far);
      paint.opacity = stroke.opacity = 1 - 0.35 * far;
      tip.position.copy(at).multiplyScalar(0.58);
      tip.quaternion.setFromUnitVectors(UP, inward.copy(at).normalize().negate());
      span(shaft, at, tip.position.x, tip.position.y, tip.position.z);
      span(drop, at, at.x, 0, at.z);
    }
    renderer.render(scene, camera);
  };
  const size = new ResizeObserver(() => {
    if (!canvas.clientWidth || !canvas.clientHeight) return;
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  });
  size.observe(canvas);
  return {
    show(p, s) { pose = p; sound = s; draw(); },
    dispose() {
      size.disconnect();
      head.geometry.dispose();
      skin.dispose();
      for (const l of lines) { l.geometry.dispose(); (l.material as LineBasicMaterial).dispose(); }
      for (const o of [ball, tip, shaft, drop]) o.geometry.dispose();
      paint.dispose();
      stroke.dispose();
      renderer.dispose();
    },
  };
}
