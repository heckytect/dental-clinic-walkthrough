// VR movement checks without a headset: moves the camera inside the rig the way a headset would and calls vrStep.
// Paste into the loaded page (javascript_tool):  await (0, eval)(await (await fetch('./test_vr.js?t=' + Date.now())).text())
(async () => {
  const W = window.walk, me = W.me, cam = W.camera, rig = W.rig, out = [], V = cam.position.constructor;
  const ok = (n, c, info = '') => out.push(`${c ? 'PASS' : 'FAIL'}  ${n}  ${info}`);
  const f2 = v => v.toFixed(2), none = { lx: 0, ly: 0, rx: 0 }, hp = new V();
  const meta = await (await fetch('./assets/meta.json')).json(), ST = meta.stair, LV = meta.levels;
  // a door straight into a room on 2F: the reception's glass door at the corridor end
  W.teleport(1); Object.assign(me, { x: 5.8, s: 21.95, yaw: Math.PI });
  cam.position.set(0.4, 1.62, -0.3); cam.rotation.set(0, 0.7, 0);
  W.placeHead();
  let yaw = W.headPose(); cam.getWorldPosition(hp);
  ok('head placed at the walker', Math.hypot(hp.x - me.x, hp.z - me.s) < 0.01 && Math.abs(Math.atan2(Math.sin(yaw - Math.PI), Math.cos(yaw - Math.PI))) < 0.01, `${f2(hp.x)},${f2(hp.z)}`);
  ok('rig stands on 2F', Math.abs(rig.position.y - LV[1]) < 1e-6, f2(rig.position.y));
  const along = a => new V(-Math.sin(a), 0, -Math.cos(a));
  for (let i = 0; i < 25; i++) { cam.position.addScaledVector(along(cam.rotation.y), 0.05); W.vrStep(0.016, none); }
  ok('real steps go through the door into the reception', me.f === 1 && me.s > 22.9, `${f2(me.x)},${f2(me.s)}`);
  ok('no fade while walking freely', W.fade.material.opacity < 0.01);
  cam.rotation.y += Math.PI / 2;                 // face east, then walk through the east wall
  for (let i = 0; i < 30; i++) { cam.position.addScaledVector(along(cam.rotation.y), 0.05); W.vrStep(0.016, none); }
  cam.getWorldPosition(hp);
  ok('walking into a wall: walker stops, view fades', me.x < 6.62 && hp.x > 6.82 && W.fade.material.opacity > 0.9, `walker ${f2(me.x)} head ${f2(hp.x)}`);
  for (let i = 0; i < 30; i++) { cam.position.addScaledVector(along(cam.rotation.y), -0.05); W.vrStep(0.016, none); }
  ok('stepping back clears the fade', W.fade.material.opacity < 0.01);
  cam.rotation.y -= Math.PI / 2;
  Object.assign(me, { x: 6.5, s: 23.4, yaw: Math.PI }); W.placeHead();   // clear strip along the east glass, south of the door
  const s0 = me.s;
  for (let i = 0; i < 60; i++) W.vrStep(1 / 60, { lx: 0, ly: -1, rx: 0 });
  cam.getWorldPosition(hp);
  ok('left stick: 1.25 m/s, head carried along', Math.abs(me.s - s0 - 1.25) < 0.1 && Math.hypot(hp.x - me.x, hp.z - me.s) < 0.02, f2(me.s - s0));
  const y0 = W.headPose(); cam.getWorldPosition(hp); const p0 = hp.clone();
  W.vrStep(0.016, { lx: 0, ly: 0, rx: 1 }); W.vrStep(0.016, { lx: 0, ly: 0, rx: 1 }); W.vrStep(0.016, none);
  const y1 = W.headPose(); cam.getWorldPosition(hp);
  ok('snap turn: 30 deg right per push, head in place', Math.abs(Math.atan2(Math.sin(y1 - y0), Math.cos(y1 - y0)) + Math.PI / 6) < 0.01 && hp.distanceTo(p0) < 0.01);
  W.vrStep(0.016, { ...none, A: true }); W.vrStep(0.016, none);
  for (let i = 0; i < 60; i++) W.vrStep(1 / 30, none);
  ok('A: up a floor, standing on it', me.f === 2 && Math.abs(rig.position.y - LV[2]) < 0.01, `f=${me.f}`);
  W.vrStep(0.016, { ...none, B: true }); W.vrStep(0.016, none);
  ok('B: down a floor', me.f === 1, `f=${me.f}`);
  // the stairs by real walking, 2F -> 3F
  const sS = (ST.sf[0] + ST.sf[1]) / 2, sN = (ST.nf[0] + ST.nf[1]) / 2, xl = (ST.xl + ST.xe) / 2;
  Object.assign(me, { x: ST.x0 - 0.35, s: sS, f: 1, well: false, yaw: -Math.PI / 2 }); cam.position.set(0, 1.6, 0); cam.rotation.set(0, 0, 0); W.placeHead();
  const walkTo = (x, s) => { for (let i = 0; i < 400; i++) { cam.getWorldPosition(hp); const d = Math.hypot(x - hp.x, s - hp.z); if (d < 0.03) break;
    const k = Math.min(0.04, d) / d; cam.position.add(new V((x - hp.x) * k, 0, (s - hp.z) * k).applyQuaternion(rig.quaternion.clone().invert())); W.vrStep(0.02, none); } };
  walkTo(ST.x0 + 0.3, sS); walkTo(xl, sS); walkTo(xl, sN); walkTo(ST.x0 - 0.35, sN);
  for (let i = 0; i < 60; i++) W.vrStep(1 / 30, none);
  ok('real walking up the stairs ends on 3F', me.f === 2 && !me.well && Math.abs(rig.position.y - LV[2]) < 0.02, `f=${me.f}`);
  // the guardian: the room the walker is in is laid over the play area (fake play areas, in the headset's own coordinates)
  const rect = (w, d, a, ox, oz) => [[-w, -d], [w, -d], [w, d], [-w, d]].map(([x, z]) =>
    ({ x: ox + (x * Math.cos(a) + z * Math.sin(a)) / 2, z: oz + (-x * Math.sin(a) + z * Math.cos(a)) / 2 }));
  const toWorld = p => rig.localToWorld(new V(p.x, 0, p.z));
  const inRec = p => p.x > 0.18 && p.x < 6.82 && p.z > 22.27 && p.z < 27.27;
  for (const [name, P] of [['3 x 2.4 m play area', rect(3, 2.4, 0.35, 0.4, -0.3)], ['long 6 x 1.2 m play area', rect(6, 1.2, Math.PI / 6, -0.5, 0.8)]]) {
    W.teleport(1); Object.assign(me, { x: 5.9, s: 24.4, yaw: 0 }); W.vr.bounds = P;
    const cx = P.reduce((a, p) => a + p.x, 0) / 4, cz = P.reduce((a, p) => a + p.z, 0) / 4;
    cam.position.set(cx + 0.2, 1.6, cz - 0.1); cam.rotation.set(0, 1.1, 0);
    const fitted = W.fitRoom(); cam.getWorldPosition(hp);
    ok(`guardian: ${name} lies inside the reception`, fitted && P.map(toWorld).every(inRec), P.map(toWorld).map(p => `${f2(p.x)},${f2(p.z)}`).join(' '));
    ok(`guardian: ${name}, walker at the head`, Math.hypot(hp.x - me.x, hp.z - me.s) < 0.01 && Math.abs(rig.position.y - LV[1]) < 1e-6);
  }
  W.vr.bounds = null;
  rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0); W.fade.visible = false; W.teleport(0);
  return out.join('\n');
})()
