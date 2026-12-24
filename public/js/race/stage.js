// The stage: everything BabylonJS draws (lights, camera, track and marble meshes) and nothing about the race rules.
import { R } from './constants.js';
import { poseAt } from './motion.js';
import { PALETTE } from '../colors.js';

const BABYLON = window.BABYLON;    // loaded by race.html as a plain script; pages/race.js checks that it arrived
const V3 = BABYLON.Vector3, C3 = BABYLON.Color3;
// What comes out of a recording is plain { x, y, z }, which Babylon's own copyFrom does not read.
const put = (target, v) => target.copyFromFloats(v.x, v.y, v.z);
const quat = q => new BABYLON.Quaternion(q.x, q.y, q.z, q.w);

const FOLLOW_DIST = 20;      // camera distance when it follows a marble
const MAX_PIXEL_RATIO = 2;   // sharp on dense screens, without drawing nine pixels for one on a phone

export function createStage(canvas) {
  const engine = new BABYLON.Engine(canvas, true, { stencil: false });
  const fitPixels = () => engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  fitPixels();
  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0.875, 0.906, 0.918, 1);

  const hemi = new BABYLON.HemisphericLight('hemi', new V3(0.2, 1, -0.3), scene);
  hemi.intensity = 0.6; hemi.groundColor = new C3(0.55, 0.52, 0.5);
  const sun = new BABYLON.DirectionalLight('sun', new V3(-0.45, -1, 0.55), scene);
  sun.intensity = 0.65;
  const HOME = new V3(0, 8, 0);      // centre of the track: what the overview looks at
  let homeDist = 40;
  const camera = new BABYLON.ArcRotateCamera('cam', -1.95, 1.0, 40, HOME.clone(), scene);
  camera.lowerRadiusLimit = 4; camera.upperRadiusLimit = 400; camera.upperBetaLimit = 1.52;
  camera.wheelDeltaPercentage = 0.01; camera.pinchDeltaPercentage = 0.01; camera.panningSensibility = 0;
  camera.attachControl(canvas, true);
  // Shadows: several maps, the nearest covering only what is close to the camera, so a marble's shadow stays sharp on a
  // track a hundred units long. WebGL 1 has no such thing and gets a single map.
  const cascaded = BABYLON.CascadedShadowGenerator.IsSupported;
  const shadows = cascaded ? new BABYLON.CascadedShadowGenerator(2048, sun, undefined, camera) : new BABYLON.ShadowGenerator(2048, sun);
  if (cascaded) {
    shadows.numCascades = 3; shadows.lambda = 0.85; shadows.depthClamp = true; shadows.cascadeBlendPercentage = 0.1;
    shadows.filteringQuality = BABYLON.ShadowGenerator.QUALITY_MEDIUM;
    shadows.bias = 0.004; shadows.normalBias = 0.02;
  } else { shadows.useBlurExponentialShadowMap = true; shadows.blurKernel = 24; }
  const fitShadows = () => {             // shadows reach as far as there is something to see
    const reach = Math.ceil((camera.radius + Math.min(homeDist, 60 + camera.radius)) / 10) * 10;
    if (cascaded && shadows.shadowMaxZ !== reach) shadows.shadowMaxZ = reach;
  };
  const homeRadius = () => homeDist * Math.max(1, 1.25 / engine.getAspectRatio(camera));

  function mat(name, hex, opts) {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseColor = C3.FromHexString(hex); m.specularColor = new C3(0.12, 0.12, 0.12);
    return Object.assign(m, opts || {});
  }
  const mats = {
    floor: mat('floor', '#ecc994'), wall: mat('wall', '#dcae72'), post: mat('post', '#8d6f4f'),
    funnel: mat('funnel', '#5f9ea0'), board: mat('board', '#3f5a66'), peg: mat('peg', '#f3efe6'),
    glass: mat('glass', '#cfe6ee', { alpha: 0.16, backFaceCulling: false }),
    gate: mat('gate', '#c8452f', { alpha: 0.22, backFaceCulling: false }),
    shaft: mat('shaft', '#3f5a66'), loop: mat('loop', '#e3b23c'), mover: mat('mover', '#6b4aa0'),
    boost: mat('boost', '#ff7a1a', { emissiveColor: new C3(0.9, 0.35, 0.05) }), brake: mat('brake', '#2f7fd0', { emissiveColor: new C3(0.1, 0.35, 0.8) })
  };
  const ground = BABYLON.MeshBuilder.CreateDisc('ground', { radius: 1, tessellation: 64 }, scene);
  ground.rotation.x = Math.PI / 2;
  ground.material = mat('ground', '#b9c4bf', { specularColor: new C3(0, 0, 0) });
  ground.receiveShadows = true;

  let bumperViews = [], moverViews = [], gateMesh = null;
  // `track` is the one in a recording.
  function buildMeshes(track) {
    const groups = {};
    for (const p of track.parts) {
      let mesh;
      if (p.k === 'box' || p.k === 'gate') mesh = BABYLON.MeshBuilder.CreateBox('b', { width: p.size.x, height: p.size.y, depth: p.size.z }, scene);
      else if (p.k === 'cyl') mesh = BABYLON.MeshBuilder.CreateCylinder('c', { diameter: p.d, height: p.h, tessellation: 14 }, scene);
      else if (p.k === 'mesh') {         // a curved surface: kept as its own mesh, with normals that shade it smoothly
        mesh = new BABYLON.Mesh('t', scene);
        const data = new BABYLON.VertexData();
        data.positions = p.verts; data.indices = p.idx; data.normals = [];
        BABYLON.VertexData.ComputeNormals(p.verts, p.idx, data.normals);
        for (const [a, b] of p.weld || []) for (let k = 0; k < 3; k++) {      // one normal for two points in one place: no seam
          const n = data.normals[3 * a + k] + data.normals[3 * b + k];
          data.normals[3 * a + k] = data.normals[3 * b + k] = n / 2;
        }
        data.applyToMesh(mesh);
        put(mesh.position, p.pos); mesh.material = mats[p.g]; mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh);
        continue;
      } else if (p.k === 'bumper') {
        mesh = BABYLON.MeshBuilder.CreateCylinder('bumper', { diameter: 2 * p.r, height: 0.7, tessellation: 32 }, scene);
        put(mesh.position, p.vpos); mesh.rotationQuaternion = quat(p.q);
        mesh.material = mat('bm', '#c8452f'); mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh); bumperViews.push(mesh.material);
        continue;
      } else if (p.k === 'mover') {
        const bits = p.boxes.map(bx => {
          const bit = bx.cyl ? BABYLON.MeshBuilder.CreateCylinder('m', { diameter: bx.d, height: bx.h, tessellation: 20 }, scene)
                             : BABYLON.MeshBuilder.CreateBox('m', { width: bx.size.x, height: bx.size.y, depth: bx.size.z }, scene);
          put(bit.position, bx.off); bit.rotationQuaternion = quat(bx.q);
          return bit;
        });
        mesh = BABYLON.Mesh.MergeMeshes(bits, true, true);
        mesh.material = mats.mover; mesh.rotationQuaternion = quat(p.q); put(mesh.position, p.pos);
        shadows.addShadowCaster(mesh); moverViews.push({ part: p, mesh });
        continue;
      } else continue;
      put(mesh.position, p.pos); mesh.rotationQuaternion = quat(p.q);
      if (p.k === 'gate') { mesh.material = mats.gate; gateMesh = mesh; continue; }
      (groups[p.g] = groups[p.g] || []).push(mesh);
    }
    for (const key in groups) {
      const merged = BABYLON.Mesh.MergeMeshes(groups[key], true, true);
      merged.material = mats[key]; merged.receiveShadows = key !== 'glass';
      if (key !== 'glass') shadows.addShadowCaster(merged);
      
    }
    const { min, max } = track, c = { x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 }, span = { x: max.x - min.x, z: max.z - min.z };
    HOME.set(c.x, max.y * 0.45, c.z);
    homeDist = 1.15 * Math.hypot(span.x, max.y, span.z);
    ground.position.set(c.x, 0, c.z); ground.scaling.setAll(Math.max(60, Math.hypot(span.x, span.z) * 1.3));
    sun.position = new V3(c.x + 40, 110, c.z - 50);
  }

  // One striped material per team.
  const marbleMats = PALETTE.map(([base, swirl], i) => {
    const tex = new BABYLON.DynamicTexture('mt' + i, { width: 256, height: 128 }, scene, true);
    const g = tex.getContext();
    g.fillStyle = base; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = swirl; g.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      g.lineWidth = 7 + 5 * k; g.beginPath();
      for (let x = 0; x <= 256; x += 8) g.lineTo(x, 34 + 30 * k + 14 * Math.sin(x / 256 * Math.PI * 4 + k * 2));
      g.stroke();
    }
    tex.update();
    const m = new BABYLON.StandardMaterial('mm' + i, scene);
    m.diffuseTexture = tex; m.specularColor = new C3(1, 1, 1); m.specularPower = 120;
    m.emissiveColor = C3.FromHexString(base).scale(0.12);
    return m;
  });

  const marbleViews = [], size = new V3(), place = new V3(), turn = new BABYLON.Quaternion(), matrix = new BABYLON.Matrix();

  return {
    home: HOME,
    start() {
      engine.runRenderLoop(() => { fitShadows(); scene.render(); });
      addEventListener('resize', () => { fitPixels(); engine.resize(); });
    },
    // Calls cb(dt) before every frame: dt in seconds, at most 0.05.
    onFrame(cb) {
      scene.onBeforeRenderObservable.add(() => cb(Math.min(engine.getDeltaTime() / 1000, 0.05)));
    },
    // Puts a track on the stage, and frames the camera's overview on it. Called once.
    showTrack: buildMeshes,
    setGateVisible(on) { gateMesh.setEnabled(on); },
    // One mesh per team, drawn once for each of its marbles. Takes the player's marbles.
    addMarbles(marbles) {
      for (const option of new Set(marbles.map(m => m.option))) {
        const team = marbles.filter(m => m.option === option), matrices = new Float32Array(16 * team.length);
        const mesh = BABYLON.MeshBuilder.CreateSphere('marbles', { diameter: 2 * R, segments: 16 }, scene);
        mesh.material = marbleMats[option]; mesh.alwaysSelectAsActiveMesh = true;
        mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
        shadows.addShadowCaster(mesh);
        marbleViews.push({ team, matrices, mesh });
      }
    },
    showMarbles() {
      for (const { team, matrices, mesh } of marbleViews) {
        team.forEach(({ live, p, q }, i) => {
          size.setAll(live ? 1 : 0);     // a marble off the track shrinks to nothing
          BABYLON.Matrix.ComposeToRef(size, turn.copyFromFloats(q.x, q.y, q.z, q.w), put(place, p), matrix);
          matrix.copyToArray(matrices, 16 * i);
        });
        mesh.thinInstanceBufferUpdated('matrix');
      }
    },
    // Moving parts at this time of the race; bumpers glow for a moment after a hit (`bumps`: when each was last hit).
    animateParts(time, bumps) {
      bumperViews.forEach((mat, n) => { const f = Math.max(0, 1 - (time - (bumps[n] ?? -1)) / 0.25); mat.emissiveColor.set(f, f * 0.8, f * 0.5); });
      for (const { part, mesh } of moverViews) {
        const { pos, q } = poseAt(part, time);
        put(mesh.position, pos); mesh.rotationQuaternion.set(q.x, q.y, q.z, q.w);
      }
    },
    // Camera: zoom out to the whole track or in to following distance, jump to a point, or glide towards one.
    zoom(overview) { camera.radius = overview ? homeRadius() : FOLLOW_DIST; },
    jumpTo(point) { put(camera.target, point); },
    follow(point, dt) { const k = 1 - Math.pow(0.02, dt), t = camera.target; t.addInPlaceFromFloats((point.x - t.x) * k, (point.y - t.y) * k, (point.z - t.z) * k); },
    // Free camera: slide the point the camera looks at. `right`, `up` and `forward` are -1, 0 or 1, relative to
    // where the camera faces; the further out the camera is zoomed, the faster it moves.
    move(right, up, forward, dt, fast) {
      const fx = -Math.cos(camera.alpha), fz = -Math.sin(camera.alpha);        // facing direction, flat on the ground
      const d = Math.max(8, camera.radius * 0.9) * (fast ? 2.5 : 1) * dt;
      camera.target.addInPlaceFromFloats((fx * forward + fz * right) * d, up * d, (fz * forward - fx * right) * d);
      camera.target.y = Math.max(0, Math.min(camera.target.y, 150));
    }
  };
}
