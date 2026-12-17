// The stage: everything BabylonJS draws (lights, camera, track and marble meshes) and nothing about the race rules.
import { BABYLON, V3, Q, C3 } from './lib.js';
import { R } from './constants.js';
import { PALETTE } from '../colors.js';

const FOLLOW_DIST = 20;      // camera distance when it follows a marble

export function createStage(canvas) {
  const engine = new BABYLON.Engine(canvas, true, { stencil: false });
  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0.875, 0.906, 0.918, 1);

  const hemi = new BABYLON.HemisphericLight('hemi', new V3(0.2, 1, -0.3), scene);
  hemi.intensity = 0.6; hemi.groundColor = new C3(0.55, 0.52, 0.5);
  const sun = new BABYLON.DirectionalLight('sun', new V3(-0.45, -1, 0.55), scene);
  sun.intensity = 0.65;
  const shadows = new BABYLON.ShadowGenerator(2048, sun);
  shadows.useBlurExponentialShadowMap = true; shadows.blurKernel = 24;

  const HOME = new V3(0, 8, 0);      // centre of the track: what the overview looks at
  let homeDist = 40;
  const camera = new BABYLON.ArcRotateCamera('cam', -1.95, 1.0, 40, HOME.clone(), scene);
  camera.lowerRadiusLimit = 4; camera.upperRadiusLimit = 400; camera.upperBetaLimit = 1.52;
  camera.wheelDeltaPercentage = 0.01; camera.pinchDeltaPercentage = 0.01; camera.panningSensibility = 0;
  camera.attachControl(canvas, true);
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

  let trackMeshes = [], bumperViews = [], moverViews = [], gateMesh = null;
  function buildMeshes(track) {
    for (const m of trackMeshes) { shadows.removeShadowCaster(m); m.dispose(); }
    for (const v of bumperViews) v.mat.dispose();
    trackMeshes = []; bumperViews = []; moverViews = [];
    const groups = {};
    for (const mod of track.modules) for (const p of mod.parts) {
      let mesh;
      if (p.k === 'box' || p.k === 'gate') mesh = BABYLON.MeshBuilder.CreateBox('b', { width: p.size.x, height: p.size.y, depth: p.size.z }, scene);
      else if (p.k === 'cyl') mesh = BABYLON.MeshBuilder.CreateCylinder('c', { diameter: p.d, height: p.h, tessellation: 14 }, scene);
      else if (p.k === 'mesh') {         // a curved surface: kept as its own mesh, with normals that shade it smoothly
        mesh = new BABYLON.Mesh('t', scene);
        const data = new BABYLON.VertexData();
        data.positions = p.verts; data.indices = p.idx; data.normals = [];
        BABYLON.VertexData.ComputeNormals(p.verts, p.idx, data.normals);
        data.applyToMesh(mesh);
        mesh.position.copyFrom(p.pos); mesh.material = mats[p.g]; mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh); trackMeshes.push(mesh);
        continue;
      } else if (p.k === 'bumper') {
        mesh = BABYLON.MeshBuilder.CreateCylinder('bumper', { diameter: 2 * p.r, height: 0.7, tessellation: 32 }, scene);
        mesh.position.copyFrom(p.vpos); mesh.rotationQuaternion = p.q.clone();
        mesh.material = mat('bm', '#c8452f'); mesh.receiveShadows = true;
        shadows.addShadowCaster(mesh); trackMeshes.push(mesh); bumperViews.push({ part: p, mat: mesh.material });
        continue;
      } else if (p.k === 'mover') {
        const bits = p.boxes.map(bx => {
          const bit = bx.cyl ? BABYLON.MeshBuilder.CreateCylinder('m', { diameter: bx.d, height: bx.h, tessellation: 20 }, scene)
                             : BABYLON.MeshBuilder.CreateBox('m', { width: bx.size.x, height: bx.size.y, depth: bx.size.z }, scene);
          bit.position.copyFrom(bx.off); bit.rotationQuaternion = bx.q.clone();
          return bit;
        });
        mesh = BABYLON.Mesh.MergeMeshes(bits, true, true);
        mesh.material = mats.mover; mesh.rotationQuaternion = p.q.clone(); mesh.position.copyFrom(p.pos);
        shadows.addShadowCaster(mesh); trackMeshes.push(mesh); moverViews.push({ part: p, mesh });
        continue;
      } else continue;
      mesh.position.copyFrom(p.pos); mesh.rotationQuaternion = p.q.clone();
      if (p.k === 'gate') { mesh.material = mats.gate; gateMesh = mesh; trackMeshes.push(mesh); continue; }
      (groups[p.g] = groups[p.g] || []).push(mesh);
    }
    for (const key in groups) {
      const merged = BABYLON.Mesh.MergeMeshes(groups[key], true, true);
      merged.material = mats[key]; merged.receiveShadows = key !== 'glass';
      if (key !== 'glass') shadows.addShadowCaster(merged);
      trackMeshes.push(merged);
    }
    const c = track.min.add(track.max).scale(0.5), span = track.max.subtract(track.min);
    HOME.set(c.x, track.max.y * 0.45, c.z);
    homeDist = 1.15 * Math.hypot(span.x, track.max.y, span.z);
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

  return {
    home: HOME,
    start() {
      engine.runRenderLoop(() => scene.render());
      addEventListener('resize', () => engine.resize());
    },
    // Calls cb(dt, now) before every frame: dt in seconds (at most 0.05), now in milliseconds.
    onFrame(cb) {
      scene.onBeforeRenderObservable.add(() => cb(Math.min(engine.getDeltaTime() / 1000, 0.05), performance.now()));
    },
    // Replaces the meshes on stage with this track's, and frames the camera's overview on it.
    showTrack: buildMeshes,
    setGateVisible(on) { gateMesh.setEnabled(on); },
    // A hidden marble in the colours of this option; the race moves and shows it.
    addMarbleMesh(option) {
      const mesh = BABYLON.MeshBuilder.CreateSphere('marble', { diameter: 2 * R, segments: 12 }, scene);
      mesh.material = marbleMats[option];
      mesh.rotationQuaternion = Q.Identity(); mesh.setEnabled(false);
      shadows.addShadowCaster(mesh);
      return mesh;
    },
    // Bumpers glow for a moment after a hit; moving parts follow their physics bodies.
    animateParts(now) {
      for (const v of bumperViews) { const f = Math.max(0, 1 - (now - v.part.hit) / 250); v.mat.emissiveColor.set(f, f * 0.8, f * 0.5); }
      for (const v of moverViews) {
        const bp = v.part.body.position, bq = v.part.body.quaternion;
        v.mesh.position.set(bp.x, bp.y, bp.z); v.mesh.rotationQuaternion.set(bq.x, bq.y, bq.z, bq.w);
      }
    },
    // Camera: zoom out to the whole track or in to following distance, jump to a point, or glide towards one.
    zoom(overview) { camera.radius = overview ? homeRadius() : FOLLOW_DIST; },
    jumpTo(point) { camera.target.copyFrom(point); },
    follow(point, dt) { camera.target.addInPlace(point.subtract(camera.target).scale(1 - Math.pow(0.02, dt))); },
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
