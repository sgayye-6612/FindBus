/* =====================================================================
   Find Bus — places and journey planner
   - Places: stops grouped by area ("Uppal X Road Twd …" ×6 → "Uppal X Road"),
     ranked by how many buses serve them, with common spellings understood.
   - Journeys: RAPTOR (round-based public transit routing) over the published
     timetable: up to 3 buses, walking between stops ≤ 400 m, walking to/from
     the first and last stop. Every time comes from the timetable; nothing is made up.
   ===================================================================== */
const WALK_MPS = 1.2, WALK_DETOUR = 1.3, MAX_FOOT_M = 400, ACCESS_M = 700, MIN_CHANGE_S = 120, MAX_BUSES = 3;
const walkSec = m => Math.round(m * WALK_DETOUR / WALK_MPS);
const walkM = m => Math.round(m * WALK_DETOUR);

/* the same place written different ways */
const SPELLINGS = [
  ["hanumakonda","hanamkonda","hanmakonda","hanamakonda","hnk"], ["jntu","jntuh","jntu kukatpally","jntu hyderabad"],
  ["secunderabad","secbad","sec bad"], ["mgbs","mahatma gandhi bus station","imlibun","imliban"], ["jbs","jubilee bus station"],
  ["kazipet","kazipeta","kazhipet"], ["lb nagar","l b nagar","lbnagar"], ["rgia","airport","shamshabad airport","hyderabad airport"],
  ["hitech city","hitec city","hi tech city","hitex"], ["dilsukhnagar","dsnr","dilsukh nagar"], ["kphb","kphb colony"],
  ["ecil","ecil x road"], ["nampally","hyderabad railway station"], ["koti","koti bus stop"], ["uppal","uppal x road"],
  ["gachibowli","gachi bowli"], ["mehdipatnam","mehdipatnam bus stop"], ["kukatpally","kukatpalli"], ["ameerpet","ameerpeta"],
  ["warangal","orugallu"], ["karimnagar","karimnagaram"], ["vijayawada","bezawada"], ["visakhapatnam","vizag","vishakapatnam"]];

/* "Uppal X Road Twd Secunderabad" → "uppal x road" */
function baseName(name){
  return norm(String(name).replace(/\(.*?\)/g," ").replace(/\s+(twd|towards|to wards)\s+.*$/i,""))
    .replace(/\b(x|cross)\s*(roads|road|rds|rd)\b/g,"x road").replace(/\bjn\b|\bjunc\b/g,"junction")
    .replace(/\bbus (stn|stand)\b/g,"bus station").replace(/\s+/g," ").trim();
}
function buildPlaces(g){
  if(g._places) return g._places;
  const busy = new Float64Array(g.sid.length);
  g.pat.forEach((p,pid) => { const n = g.patTrips[pid].length; for(const s of p.s) busy[s] += n; });
  const byBase = new Map();
  for(let i=0;i<g.sid.length;i++){ const b = baseName(g.sname[i]); if(!b) continue; if(!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(i); }
  const places = [];
  for(const [b, ids] of byBase){
    const left = ids.slice().sort((x,y) => busy[y]-busy[x]);
    while(left.length){ const seed = left.shift(), cl = [seed];
      for(let k=left.length-1;k>=0;k--){ const j = left[k]; if(km(g.slat[seed],g.slon[seed],g.slat[j],g.slon[j]) <= 0.7){ cl.push(j); left.splice(k,1); } }
      let lat = 0, lon = 0, bz = 0; for(const i of cl){ lat += g.slat[i]; lon += g.slon[i]; bz += busy[i]; }
      const name = g.sname[seed].replace(/\s+(twd|towards)\s+.*$/i,"").replace(/\s+/g," ").trim();
      places.push({base:b, toks:b.split(" "), name, ids:cl, lat:lat/cl.length, lon:lon/cl.length, busy:bz}); } }
  g._places = places; g._busy = busy; return places;
}
function variantsOf(q){
  const n = norm(STOP_ALIASES[String(q).trim()] || q), out = [n];
  for(const grp of SPELLINGS){ const hit = grp.find(v => n === v || n.startsWith(v+" ") || n.endsWith(" "+v));
    if(hit) for(const v of grp) if(v !== hit) out.push(n.replace(hit, v)); }
  return [...new Set(out)];
}
/* ranked places for what someone typed */
function findPlaces(g, q, limit=8){
  const places = buildPlaces(g), vs = variantsOf(q); if(!vs[0] || vs[0].length < 2) return [];
  const scored = new Map();
  vs.forEach((v, vi) => { const toks = v.split(" ");
    for(const p of places){ let m = 0, ok = true;
      for(const t of toks){ if(p.toks.includes(t)) m += 2; else if(p.toks.some(w => w.startsWith(t))) m += 1; else { ok = false; break; } }
      if(!ok) continue;
      const sc = m/toks.length*10 + (p.base === v ? 15 : p.base.startsWith(v+" ") || p.base === v ? 6 : 0) + Math.log10(1+p.busy)*6 - vi*0.5;
      const prev = scored.get(p); if(prev == null || sc > prev) scored.set(p, sc); } });
  return [...scored].sort((a,b) => b[1]-a[1]).slice(0, limit).map(([p,score]) => ({...p, score}));
}
const insideBigger = c => CITIES.some(o => o !== c && o.r > c.r && km(o.lat, o.lon, c.lat, c.lon) < o.r);
/* a place to plan from/to: a known town or area (CITIES), else the best stop group */
function resolvePlace2(g, text){
  if(!g || !text) return null;
  // a town (Warangal, Karimnagar…) is a whole city; an area inside a bigger city (Secunderabad, Uppal…) is planned as an area
  for(const v of variantsOf(text)){ const c = findCity(v); if(c && !insideBigger(c)){ const cp = cityPlace(g, c); if(cp){ cp.alts = []; return cp; } } }
  const found = findPlaces(g, text, 6); if(!found.length) return null;
  const p = found[0];
  return {name:p.name, kind:"area", ids:p.ids, lat:p.lat, lon:p.lon, alts:found.slice(1).map(x => x.name)};
}

/* stops within walking distance of a point (or of a group of stops) */
function stopsNear(g, lat, lon, maxM){
  const out = [], dLat = maxM/111000 + 0.0005;
  for(let i=0;i<g.sid.length;i++){ if(Math.abs(g.slat[i]-lat) > dLat) continue; const m = km(lat,lon,g.slat[i],g.slon[i])*1000; if(m <= maxM) out.push([i, m]); }
  return out;
}
function footpaths(g){
  if(g._foot) return g._foot;
  const cell = 0.004, grid = new Map(), key = (a,b) => a*100000+b;
  for(let i=0;i<g.sid.length;i++){ const k = key(Math.floor(g.slat[i]/cell), Math.floor(g.slon[i]/cell)); if(!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  const foot = new Array(g.sid.length);
  for(let i=0;i<g.sid.length;i++){ const a = Math.floor(g.slat[i]/cell), b = Math.floor(g.slon[i]/cell), nb = [];
    for(let x=-1;x<=1;x++) for(let y=-1;y<=1;y++){ const L = grid.get(key(a+x,b+y)); if(!L) continue;
      for(const j of L){ if(j === i) continue; const m = km(g.slat[i],g.slon[i],g.slat[j],g.slon[j])*1000; if(m <= MAX_FOOT_M) nb.push(j, walkSec(m)); } }
    foot[i] = nb; }
  g._foot = foot; return foot;
}
/* where a journey can start/end: the place's stops plus anything within a short walk */
function accessOf(g, P, gps){
  const m = new Map(), add = (i, d) => { if(!m.has(i) || m.get(i) > d) m.set(i, d); };
  if(gps){ for(const [i,d] of stopsNear(g, gps.lat, gps.lon, ACCESS_M + 100)) add(i, d); return m; }
  let ids = P.ids;
  if(P.kind === "city"){ const st = ids.filter(i => STATION.test(baseName(g.sname[i]))); if(st.length) ids = st; for(const i of ids) add(i, 0); return m; }
  for(const i of ids) add(i, 0);
  for(const i of ids) for(const [j,d] of stopsNear(g, g.slat[i], g.slon[i], 400)) add(j, d);
  return m;
}

/* trips of a pattern running on the given service days, sorted by departure */
function makeCtx(g, now){
  const days = [-1,0,1].map(o => istDay(now, o)), cache = new Map(), foot = footpaths(g);
  return { foot, trips(pid){ let t = cache.get(pid); if(t) return t; t = [];
      for(const tid of g.patTrips[pid]){ const tr = g.trip[tid]; for(const d of days) if(svcActive(g, tr[4], d)) t.push([d.mid + g.tt[tr[5]], tid, d.mid, tr[5]]); }
      t.sort((a,b) => a[0]-b[0]); cache.set(pid, t); return t; } };
}
function earliestTrip(g, trips, pos, t){
  let lo = 0, hi = trips.length;
  while(lo < hi){ const mid = (lo+hi)>>1; if(trips[mid][2] + g.tt[trips[mid][3]+pos] < t) lo = mid+1; else hi = mid; }
  return lo < trips.length ? lo : -1;
}
/* one RAPTOR run: best journey with 1, 2 … MAX_BUSES buses, leaving at t0 */
function raptor(g, ctx, access, egress, t0){
  const n = g.sid.length, INF = 4e9, best = new Float64Array(n).fill(INF), labels = [new Map()];
  let marked = new Set(), bestTarget = INF; const out = [];
  for(const [s, m] of access){ const t = t0 + walkSec(m); if(t < best[s]){ best[s] = t; labels[0].set(s, {t, how:{kind:"access", m}}); marked.add(s); } }
  // walking only (origin and destination next to each other)
  for(const [s, m] of access) if(egress.has(s)){ const t = t0 + walkSec(m) + walkSec(egress.get(s)); if(t < bestTarget){ bestTarget = t; } }
  for(let k=1;k<=MAX_BUSES;k++){
    const prev = labels[k-1], cur = new Map(); labels.push(cur);
    const Q = new Map(); for(const s of marked) for(const [pid,pos] of g.atStop[s]){ const q = Q.get(pid); if(q == null || pos < q) Q.set(pid, pos); }
    const newMarked = new Set();
    for(const [pid, pos0] of Q){ const p = g.pat[pid], trips = ctx.trips(pid); if(!trips.length) continue;
      let ti = -1, bPos = -1, bStop = -1;
      for(let pos=pos0; pos<p.s.length; pos++){ const s = p.s[pos];
        if(ti >= 0){ const T = trips[ti], arr = T[2] + g.tt[T[3]+pos];
          if(arr < best[s] && arr < bestTarget){ best[s] = arr; cur.set(s, {t:arr, how:{kind:"bus", pid, tid:T[1], mid:T[2], from:bStop, fromPos:bPos, toPos:pos}}); newMarked.add(s); } }
        const pl = prev.get(s);
        if(pl && pos < p.s.length-1){ const ready = pl.t + (pl.how.kind === "access" ? 0 : MIN_CHANGE_S);
          const curDep = ti >= 0 ? trips[ti][2] + g.tt[trips[ti][3]+pos] : INF;
          if(ready < curDep){ const c = earliestTrip(g, trips, pos, ready); if(c >= 0){ const dep = trips[c][2] + g.tt[trips[c][3]+pos]; if(dep < curDep){ ti = c; bPos = pos; bStop = s; } } } } } }
    for(const s of [...newMarked]){ const lab = cur.get(s); if(lab.how.kind !== "bus") continue; const nb = ctx.foot[s];
      for(let x=0;x<nb.length;x+=2){ const j = nb[x], t = lab.t + nb[x+1]; if(t < best[j] && t < bestTarget){ best[j] = t; cur.set(j, {t, how:{kind:"walk", from:s, sec:nb[x+1]}}); newMarked.add(j); } } }
    let end = null; for(const [s, m] of egress){ const lab = cur.get(s); if(!lab) continue; const t = lab.t + walkSec(m); if(!end || t < end.t) end = {t, s, m}; }
    if(end && end.t < bestTarget){ bestTarget = end.t; out.push(rebuild(g, labels, k, end, t0)); }
    marked = newMarked; if(!marked.size) break;
  }
  return out;
}
function rebuild(g, labels, k, end, t0){
  const legs = []; let s = end.s, r = k;
  if(end.m > 0) legs.push({kind:"walk", role:"egress", from:s, to:null, m:walkM(end.m), sec:walkSec(end.m)});
  for(let guard=0; guard<20; guard++){ const lab = labels[r].get(s); if(!lab) break; const h = lab.how;
    if(h.kind === "walk"){ legs.unshift({kind:"walk", role:"transfer", from:h.from, to:s, m:Math.round(h.sec*WALK_MPS), sec:h.sec}); s = h.from; continue; }
    if(h.kind === "bus"){ legs.unshift({kind:"bus", pid:h.pid, tid:h.tid, mid:h.mid, pos:h.fromPos, j:h.toPos, board:h.from, alight:s}); s = h.from; r--; continue; }
    if(h.kind === "access"){ if(h.m > 0) legs.unshift({kind:"walk", role:"access", from:null, to:s, m:walkM(h.m), sec:walkSec(h.m)}); break; } }
  for(let k=legs.length-1;k>0;k--) if(legs[k].kind === "walk" && legs[k-1].kind === "walk"){   // two walks in a row = one walk
    legs[k-1] = {...legs[k-1], to:legs[k].to, role:legs[k].role === "egress" ? "egress" : legs[k-1].role, m:legs[k-1].m + legs[k].m, sec:legs[k-1].sec + legs[k].sec}; legs.splice(k, 1); }
  const buses = legs.filter(l => l.kind === "bus");
  const dep = buses.length ? buses[0].mid + g.tt[g.trip[buses[0].tid][5] + buses[0].pos] : t0;
  const lead = legs[0].kind === "walk" && legs[0].role === "access" ? legs[0].sec : 0;
  return {legs, buses:buses.length, dep, leave:dep - lead, arr:end.t, key:buses.map(b => b.tid+"@"+b.pos).join(">")};
}
/* every good journey in a time window (repeated RAPTOR runs, one per departure), best few kept */
function planJourneys(g, A, B, opts){
  const now = opts.now, ctx = makeCtx(g, now), access = accessOf(g, A, opts.fromGps), egress = accessOf(g, B, opts.toGps);
  for(const s of [...access.keys()]) if(B.ids.includes(s) && A.kind !== "city") access.delete(s);   // don't start inside the destination
  const found = new Map(); let t = opts.from, runs = 0;
  const maxRuns = opts.maxRuns || 16;
  while(t <= opts.to && runs < maxRuns){ runs++;
    const rs = raptor(g, ctx, access, egress, t); if(!rs.length) break;
    for(const j of rs) if(j.buses && j.leave <= opts.to && !found.has(j.key)) found.set(j.key, j);
    const firstLeave = Math.min(...rs.filter(j => j.buses).map(j => j.leave)); if(!isFinite(firstLeave)) break;
    t = Math.max(t + 60, firstLeave + 60); }
  let list = [...found.values()];
  // if an earlier bus already reaches the destination, the extra buses after it are pointless
  const reached = B.kind === "city" ? new Set(B.ids) : egress;   // for a city: any of its stops counts as arrived
  list = list.filter(j => { const bs = j.legs.filter(l => l.kind === "bus"); return bs.slice(0,-1).every(l => { const p = g.pat[l.pid]; for(let k=l.pos+1;k<=l.j;k++) if(reached.has(p.s[k])) return false; return true; }); });
  // drop journeys another option beats on every count (later or same departure, earlier or same arrival, no more buses)
  list = list.filter(j => !list.some(o => o !== j && o.leave >= j.leave && o.arr <= j.arr && o.buses <= j.buses && (o.leave > j.leave || o.arr < j.arr || o.buses < j.buses)));
  // a journey with more buses must save real time against a simpler one that leaves no earlier
  list = list.filter(j => !list.some(o => o.buses < j.buses && o.leave >= j.leave && o.arr <= j.arr + 15*60));
  const fastest = Math.min(...list.map(j => j.arr - j.leave));
  list = list.filter(j => j.arr - j.leave <= Math.max(fastest*2.5, fastest + 90*60));
  list.sort((a,b) => a.leave - b.leave || a.arr - b.arr);
  return {journeys:list, runs, access:access.size, egress:egress.size};
}

/* departures of every trip of the given patterns at one stop, on the service days around t */
function departuresAt(g, pidsPos, t, before, after){ const days = [-1,0,1].map(o => istDay(t, o)), out = [];
  for(const [pid, pos] of pidsPos) for(const tid of g.patTrips[pid]){ const tr = g.trip[tid];
    for(const d of days){ if(!svcActive(g, tr[4], d)) continue; const x = d.mid + g.tt[tr[5]+pos]; if(x >= t - before && x <= t + after) out.push(x); } }
  return out.sort((a,b) => a-b); }
/* other routes that run the same stretch (board → alight) around this time — "280 or 18B, 18B/S" */
function alsoRoutes(g, board, alight, ownName, t){ const names = new Map();
  for(const [pid, pos] of g.atStop[board]){ const p = g.pat[pid], k = p.s.indexOf(alight, pos+1); if(k < 0) continue;
    const nm = routeName(g, p.r); if(nm === ownName || names.has(nm)) continue;
    if(departuresAt(g, [[pid, pos]], t, 15*60, 45*60).length) names.set(nm, true); }
  return [...names.keys()].slice(0, 4); }
/* how often a route leaves this stop around this time ("about every 7 min"); null when it's not frequent */
function headwayMin(g, name, board, t){ const pp = g.atStop[board].filter(([pid]) => routeName(g, g.pat[pid].r) === name);
  const d = [...new Set(departuresAt(g, pp, t, 60*60, 60*60))]; if(d.length < 3) return null;
  const gaps = []; for(let i=1;i<d.length;i++) gaps.push(d[i]-d[i-1]); gaps.sort((a,b) => a-b);
  const m = Math.round(gaps[gaps.length>>1]/60); return m >= 1 && m <= 60 ? m : null; }
/* all options for a trip: every direct bus (with the walk to/from it) + journeys with changes that save real time */
function planAll(g, A, B, opts, L){
  const access = accessOf(g, A, opts.fromGps), egress = accessOf(g, B, opts.toGps);
  const Aids = A.kind === "city" && !opts.fromGps ? A.ids : [...access.keys()], Bids = B.kind === "city" ? B.ids : [...egress.keys()];
  const direct = findBuses(g, {kind:opts.fromGps ? "area" : A.kind, ids:Aids}, {kind:B.kind, ids:Bids}, opts, L);
  const out = [];
  for(const r of direct.results){ const p = g.pat[r.pid], bs = p.s[r.pos], as = p.s[r.j], aM = access.get(bs) || 0, eM = B.kind === "city" ? 0 : (egress.get(as) || 0);
    const legs = []; if(aM > 0) legs.push({kind:"walk", role:"access", from:null, to:bs, m:walkM(aM), sec:walkSec(aM)});
    legs.push({kind:"bus", pid:r.pid, tid:r.trip, mid:r.dep - g.tt[g.trip[r.trip][5]+r.pos], pos:r.pos, j:r.j, board:bs, alight:as});
    if(eM > 0) legs.push({kind:"walk", role:"egress", from:as, to:null, m:walkM(eM), sec:walkSec(eM)});
    out.push({legs, buses:1, dep:r.dep, leave:r.dep - (aM ? walkSec(aM) : 0), arr:r.arr + (eM ? walkSec(eM) : 0), key:r.trip+"@"+r.pos, direct:r}); }
  const multi = planJourneys(g, A, B, opts);
  let rejected = direct.rejected;
  for(const j of multi.journeys){ if(out.some(o => o.key === j.key)) continue;
    if(j.buses > 1 && out.some(o => o.buses === 1 && o.leave >= j.leave && o.arr <= j.arr + 15*60)) continue;   // a direct bus is nearly as good
    if(!j.legs.filter(l => l.kind === "bus").every(l => plausible(legFacts(g, l)))){ rejected++; continue; }
    out.push(j); }
  out.sort((a,b) => a.leave - b.leave || a.arr - b.arr);
  // the published timetable sometimes lists the same bus twice (two calendars): show it once
  const seen = new Set(), uniq = out.filter(j => { const k = j.legs.filter(l => l.kind === "bus").map(l => routeName(g, g.trip[l.tid][0])).join(">") + "|" + Math.round(j.leave/60) + "|" + Math.round(j.arr/60); if(seen.has(k)) return false; seen.add(k); return true; });
  return {journeys:uniq, rejected, access, egress};
}
function legFacts(g, l){ const p = g.pat[l.pid], off = g.trip[l.tid][5]; let d = 0;
  for(let k=l.pos;k<l.j;k++){ const a = p.s[k], b = p.s[k+1]; d += km(g.slat[a],g.slon[a],g.slat[b],g.slon[b]); }
  return {km:d, dur:g.tt[off+l.j] - g.tt[off+l.pos]}; }

if(typeof module !== "undefined") Object.assign(module.exports, {baseName, buildPlaces, findPlaces, resolvePlace2, variantsOf, planJourneys, planAll, alsoRoutes, headwayMin, accessOf, footpaths, stopsNear, walkSec, walkM, MAX_BUSES});
