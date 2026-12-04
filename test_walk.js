// Paste into the page (javascript_tool) after the site has loaded: checks floors, buttons, keys, stairs and closure.
(async () => {
  const W = window.walk, me = W.me, out = [];
  const meta = await (await fetch('./assets/meta.json')).json();
  const ST = meta.stair, MID = (ST.nf[1] + ST.sf[0]) / 2, top = meta.floors.length - 1;
  const ok = (name, cond, info = '') => out.push(`${cond ? 'PASS' : 'FAIL'}  ${name}  ${info}`);
  const settle = () => new Promise(r => setTimeout(r, 1500));  // the labels change on the next drawn frame
  ok('four floors in meta', JSON.stringify(meta.floors) === '["G","2","3","4"]', JSON.stringify(meta.floors));
  ok('upper floors closed (reach)', Object.entries(meta.reach).every(([k, v]) => k === 'G' || !v[1]), JSON.stringify(meta.reach));
  ok('light maps for every floor', meta.floors.every(k => meta.lm[k] && meta.lm[k].day > 0 && meta.lm[k].lamp > 0), JSON.stringify(meta.lm));
  for (let i = 0; i <= top; i++) {
    document.getElementById('b' + meta.floors[i]).click(); await settle();
    ok(`button ${meta.floors[i]}`, me.f === i && !me.well, `f=${me.f}`);
    ok(`spawn free on ${meta.floors[i]}`, !W.blocked(i, me.x, me.s));
    ok(`label on ${meta.floors[i]}`, document.getElementById('floor').textContent.startsWith(['Ground', '2nd', '3rd', '4th'][i]), `${document.getElementById('floor').textContent} / ${document.getElementById('room').textContent}`);
  }
  for (let i = 0; i <= top; i++) {
    dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit' + (i + 1) })); dispatchEvent(new KeyboardEvent('keyup', { code: 'Digit' + (i + 1) }));
    ok(`key ${i + 1}`, me.f === i, `f=${me.f}`);
  }
  // walk through a list of targets in 5 cm steps; false as soon as a step is refused
  const go = pts => {
    for (const [tx, ts] of pts) {
      for (let n = 0; Math.hypot(tx - me.x, ts - me.s) > 0.03 && n < 4000; n++) {
        const d = Math.hypot(tx - me.x, ts - me.s), k = Math.min(0.05, d) / d;
        if (!W.tryMove(me.x + (tx - me.x) * k, me.s + (ts - me.s) * k)) return false;
      }
    }
    return true;
  };
  const door = (ST.nf[0] + ST.nf[1]) / 2;          // the stair door in the landing's west wall
  for (let f = 1; f <= top; f++) {
    W.teleport(f);
    ok(`walk out of the landing on ${meta.floors[f]}`, go([[ST.x0 - 0.9, door], [ST.x0 - 2.0, door]]) && me.f === f, `at ${me.x.toFixed(2)}, ${me.s.toFixed(2)}`);
  }
  const sS = (ST.sf[0] + ST.sf[1]) / 2, sN = (ST.nf[0] + ST.nf[1]) / 2, xin = ST.x0 - 0.35, xl = (ST.xl + ST.xe) / 2;
  for (let f = 0; f < top; f++) {
    W.teleport(f); Object.assign(me, { x: xin, s: sS });
    const up = go([[ST.x0 + 0.3, sS], [xl, sS], [xl, sN], [xin, sN]]);
    ok(`stairs up from ${meta.floors[f]}`, up && me.f === f + 1 && !me.well, `f=${me.f} at ${me.x.toFixed(2)}, ${me.s.toFixed(2)}`);
    const down = go([[ST.x0 + 0.3, sN], [xl, sN], [xl, sS], [xin, sS]]);
    ok(`stairs back down to ${meta.floors[f]}`, down && me.f === f && !me.well, `f=${me.f}`);
  }
  W.teleport(top); Object.assign(me, { x: xin, s: sS });
  ok('no stair up from the top floor', !W.tryMove(ST.x0 + 0.02, sS) && me.f === top);
  for (let f = 1; f <= top; f++) {                 // long random walk: must never leave the building outline
    W.teleport(f); let outside = 0, floors = new Set();
    for (let i = 0; i < 30000; i++) {
      const a = Math.random() * 2 * Math.PI;
      W.tryMove(me.x + Math.cos(a) * 0.1, me.s + Math.sin(a) * 0.1);
      floors.add(me.f);
      // the L outline, not its bounding box (the box missed a leak past the east wing); the ground floor opens onto the street
      if (me.f > 0 && !((me.x > -0.1 && me.x < 7.1 && me.s > -0.1 && me.s < 27.55) || (me.x > -0.1 && me.x < 12.1 && me.s > -0.1 && me.s < 13.6))) outside++;
    }
    ok(`random walk stays inside from ${meta.floors[f]}`, outside === 0, `visited floors ${[...floors].join(',')}`);
  }
  for (let f = 1; f <= top; f++) {                 // every room on an upper floor can be entered (a pipe across a door shuts it)
    const h = 0.1, seen = new Set(), q = [[Math.round(meta.spawn.x / h), Math.round(meta.spawn.s / h)]];
    seen.add(q[0].join());
    while (q.length) {
      const [i, j] = q.pop();
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (a < 0 || a > 120 || b < 0 || b > 275 || seen.has(a + ',' + b) || W.blocked(f, a * h, b * h)) continue;
        seen.add(a + ',' + b); q.push([a, b]);
      }
    }
    const pts = [...seen].map(k => k.split(',').map(n => n * h));
    const shut = meta.rects.filter(r => r.f === meta.floors[f] && !pts.some(([x, s]) => x > r.x0 && x < r.x1 && s > r.s0 && s < r.s1)).map(r => r.label);
    ok(`every room reachable on ${meta.floors[f]}`, !shut.length, shut.join(', '));
  }
  W.teleport(0);
  return out.join('\n');
})()
