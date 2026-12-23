// The head of head turning, drawn small: the same measuring head as the Ring look, seen from behind and above, on a floor ring with an arrow
// for the front and a mark that goes where the head faces. Loaded only when head turning opens (three.js).
import { BufferGeometry, Float32BufferAttribute, Line, LineBasicMaterial, Mesh, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer } from "three";
import type { HeadPose } from "../../../shared/spatial/head-pose";
import { headGeometry } from "./ringHead";

const RAD = Math.PI / 180, FLOOR = -0.66, AROUND = 0.82, HIGH = -0.62;

export function mount(canvas: HTMLCanvasElement): { show(p: HeadPose): void; dispose(): void } {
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

  let pose: HeadPose = { yaw: 0, pitch: 0 };
  const draw = () => {
    head.rotation.set(pose.pitch * RAD, -pose.yaw * RAD, 0);
    facing.rotation.y = head.rotation.y;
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
    show(p) { pose = p; draw(); },
    dispose() {
      size.disconnect();
      head.geometry.dispose();
      skin.dispose();
      for (const l of lines) { l.geometry.dispose(); (l.material as LineBasicMaterial).dispose(); }
      renderer.dispose();
    },
  };
}
