/* ===================== BusBharat core: data + search logic (no screen code) =====================
   Everything here works on real data only. If something is unknown it is returned as null,
   and the screens show "not available" instead of guessing. */

const LIVE_S = 120, HIDE_S = 900, LATE_S = 300;

/* ---------- data providers (where each kind of information comes from) ---------- */
const PROVIDERS = {
  timetable: { name: "Official GTFS timetables (mirrored by reclaim.city)", kind: "government" },
  live:      { name: "GTFS-Realtime feeds (reclaim.city)", kind: "government" },
  crowd:     { name: "Passenger reports", note: "preview: stored on this device only" },
  private:   { name: "Private bus operators", connected: false,
               note: "No open data source for private buses is connected yet. Operators can be added through the server's provider interface." },
};

/* ---------- regions (each one is one transport network) ---------- */
const NETS = {
  tgsrtc:   {n:"Telangana",       op:"TGSRTC", c:[17.385,78.487], zip:"/gtfs/tgsrtc.zip",   raw:"telangana/tgsrtc.zip", extras:[{tag:"hmr", mode:"metro", name:"Hyderabad Metro", zip:"/gtfs/hyderabad-india-metro.zip"}]},
  apsrtc:   {n:"Andhra Pradesh",  op:"APSRTC", c:[16.506,80.648], zip:"/gtfs/apsrtc.zip",   raw:"andhra-pradesh/apsrtc.zip"},
  bengaluru:{n:"Bengaluru",       op:"BMTC",   c:[12.972,77.595], zip:"/gtfs/bengaluru.zip",raw:"karnataka/bengaluru/bus.zip"},
  mapsv2:   {n:"Chennai",         op:"MTC",    c:[13.083,80.271], zip:"/gtfs/mtc.zip",      raw:"tamil-nadu/chennai/mtc-bus.zip"},
  delhi:    {n:"Delhi",           op:"DTC",    c:[28.614,77.209], zip:"/gtfs/delhi.zip",    raw:"delhi/bus.zip"},
  mumbai:   {n:"Mumbai region",   op:"BEST/TMT/KDMT/VVMT", c:[19.076,72.878], zip:"/gtfs/mumbai.zip", raw:"maharashtra/mumbai/bus.zip"},
  osrtc:    {n:"Odisha",          op:"OSRTC",  c:[20.296,85.825], zip:"/osrtc/rt/gtfs.zip", raw:null},
  hr:       {n:"Haryana",         op:"Haryana Roadways", c:[29.06,76.09], zip:"/gtfs/hr.zip", raw:"haryana/haryana-roadways.zip"},
  gurugram: {n:"Gurugram",        op:"GMCBL",  c:[28.459,77.027], zip:"/gtfs/gurugram.zip", raw:"haryana/gurugram/bus.zip"},
  tricity:  {n:"Chandigarh",      op:"CTU",    c:[30.733,76.779], zip:"/gtfs/tricity.zip",  raw:"chandigarh/tricity/bus.zip"},
  amts:     {n:"Ahmedabad",       op:"AMTS",   c:[23.023,72.571], zip:"/gtfs/ahmedabad.zip",raw:"gujarat/ahmedabad/bus.zip"},
};

/* ---------- towns and cities: name, centre, radius (km), networks that serve it, names in Telugu / Hindi ---------- */
const CITIES = [
 ["Hyderabad",17.385,78.4867,18,["tgsrtc","apsrtc"],"హైదరాబాద్|హైదరాబాదు","हैदराबाद"],
 ["Secunderabad",17.4399,78.4983,3,["tgsrtc"],"సికింద్రాబాద్","सिकंदराबाद"],
 ["Warangal",17.9689,79.5941,9,["tgsrtc"],"వరంగల్|వరంగల్లు","वारंगल"],
 ["Hanamkonda",18.0072,79.5583,3,["tgsrtc"],"హనుమకొండ|హన్మకొండ","हनमकोंडा"],
 ["Karimnagar",18.4386,79.1288,6,["tgsrtc"],"కరీంనగర్","करीमनगर"],
 ["Nizamabad",18.6725,78.0941,6,["tgsrtc"],"నిజామాబాద్","निज़ामाबाद|निजामाबाद"],
 ["Khammam",17.2473,80.1514,6,["tgsrtc"],"ఖమ్మం","खम्मम"],
 ["Nalgonda",17.0575,79.2684,5,["tgsrtc"],"నల్గొండ|నల్లగొండ","नलगोंडा"],
 ["Mahabubnagar",16.7488,78.0035,5,["tgsrtc"],"మహబూబ్‌నగర్|మహబూబ్ నగర్","महबूबनगर"],
 ["Adilabad",19.6641,78.532,5,["tgsrtc"],"ఆదిలాబాద్","आदिलाबाद"],
 ["Siddipet",18.1018,78.852,5,["tgsrtc"],"సిద్దిపేట","सिद्दीपेट"],
 ["Suryapet",17.1405,79.6236,5,["tgsrtc"],"సూర్యాపేట","सूर्यापेट"],
 ["Mancherial",18.8756,79.4591,5,["tgsrtc"],"మంచిర్యాల","मंचेरियल"],
 ["Sangareddy",17.614,78.0816,5,["tgsrtc"],"సంగారెడ్డి","संगारेड्डी"],
 ["Kamareddy",18.3205,78.337,4,["tgsrtc"],"కామారెడ్డి","कामारेड्डी"],
 ["Jagtial",18.7895,78.912,4,["tgsrtc"],"జగిత్యాల","जगतियाल"],
 ["Kothagudem",17.5515,80.619,5,["tgsrtc"],"కొత్తగూడెం","कोठागुडेम"],
 ["Bhadrachalam",17.6688,80.8936,4,["tgsrtc"],"భద్రాచలం","भद्राचलम"],
 ["Miryalaguda",16.8722,79.5625,4,["tgsrtc"],"మిర్యాలగూడ","मिर्यालगुडा"],
 ["Medak",18.0453,78.2608,4,["tgsrtc"],"మెదక్","मेदक"],
 ["Nirmal",19.096,78.344,4,["tgsrtc"],"నిర్మల్","निर्मल"],
 ["Vijayawada",16.5062,80.648,10,["apsrtc","tgsrtc"],"విజయవాడ|బెజవాడ","विजयवाड़ा|विजयवाडा"],
 ["Visakhapatnam",17.6868,83.2185,14,["apsrtc"],"విశాఖపట్నం|వైజాగ్|విశాఖ","विशाखापत्तनम|विशाखापट्टनम|वाइज़ैग"],
 ["Guntur",16.3067,80.4365,7,["apsrtc"],"గుంటూరు","गुंटूर"],
 ["Tirupati",13.6288,79.4192,7,["apsrtc"],"తిరుపతి","तिरुपति"],
 ["Nellore",14.4426,79.9865,6,["apsrtc"],"నెల్లూరు","नेल्लोर"],
 ["Kurnool",15.8281,78.0373,6,["apsrtc"],"కర్నూలు","कुरनूल"],
 ["Rajahmundry",17.0005,81.804,7,["apsrtc"],"రాజమండ్రి|రాజమహేంద్రవరం","राजमुंदरी"],
 ["Kakinada",16.9891,82.2475,6,["apsrtc"],"కాకినాడ","काकीनाडा"],
 ["Anantapur",14.6819,77.6006,6,["apsrtc"],"అనంతపురం","अनंतपुर"],
 ["Kadapa",14.4673,78.8242,6,["apsrtc"],"కడప","कडपा"],
 ["Ongole",15.5057,80.0499,5,["apsrtc"],"ఒంగోలు","ओंगोल"],
 ["Eluru",16.7107,81.0952,5,["apsrtc"],"ఏలూరు","एलुरु"],
 ["Chittoor",13.2172,79.1003,5,["apsrtc"],"చిత్తూరు","चित्तूर"],
 ["Srikakulam",18.2949,83.8938,5,["apsrtc"],"శ్రీకాకుళం","श्रीकाकुलम"],
 ["Vizianagaram",18.1067,83.3956,5,["apsrtc"],"విజయనగరం","विजयनगरम"],
 ["Machilipatnam",16.1875,81.1389,5,["apsrtc"],"మచిలీపట్నం","मछलीपट्टनम"],
 ["Amalapuram",16.5787,82.0061,4,["apsrtc"],"అమలాపురం","अमलापुरम"],
 ["Bengaluru",12.9716,77.5946,18,["bengaluru","apsrtc"],"బెంగళూరు|బెంగుళూరు","बेंगलुरु|बैंगलोर"],
 ["Chennai",13.0827,80.2707,18,["mapsv2","apsrtc"],"చెన్నై","चेन्नई"],
 ["Delhi",28.6139,77.209,22,["delhi","hr"],"ఢిల్లీ","दिल्ली"],
 ["Mumbai",19.076,72.8777,22,["mumbai"],"ముంబై","मुंबई"],
 ["Thane",19.2183,72.9781,8,["mumbai"],"థానే","ठाणे"],
 ["Bhubaneswar",20.2961,85.8245,10,["osrtc"],"భువనేశ్వర్","भुवनेश्वर"],
 ["Cuttack",20.4625,85.883,8,["osrtc"],"కటక్","कटक"],
 ["Puri",19.8135,85.8312,6,["osrtc"],"పూరి","पुरी"],
 ["Chandigarh",30.7333,76.7794,8,["tricity","hr"],"చండీగఢ్","चंडीगढ़"],
 ["Mohali",30.7046,76.7179,6,["tricity"],"మొహాలి","मोहाली"],
 ["Panchkula",30.6942,76.8606,6,["tricity"],"పంచకుల","पंचकूला"],
 ["Gurugram",28.4595,77.0266,12,["gurugram","hr"],"గురుగ్రామ్","गुरुग्राम|गुड़गांव"],
 ["Rohtak",28.8955,76.6066,6,["hr"],"రోహతక్","रोहतक"],
 ["Hisar",29.1492,75.7217,6,["hr"],"హిసార్","हिसार"],
 ["Karnal",29.6857,76.9905,6,["hr"],"కర్నాల్","करनाल"],
 ["Panipat",29.3909,76.9635,6,["hr"],"పానిపట్","पानीपत"],
 ["Ambala",30.3782,76.7767,6,["hr"],"అంబాలా","अंबाला"],
 ["Ahmedabad",23.0225,72.5714,15,["amts"],"అహ్మదాబాద్","अहमदाबाद"],
 ["Gandhinagar",23.2156,72.6369,8,["amts"],"గాంధీనగర్","गांधीनगर"],
].map(([name,lat,lon,r,nets,te,hi]) => ({name,lat,lon,r,nets,te:te.split("|")[0],hi:hi.split("|")[0],alias:[name.toLowerCase(),...te.split("|"),...hi.split("|")]}));
/* A place name in the reader's language (cities only; stop names stay as published) */
const placeName = (name, l) => { const c = CITIES.find(x => x.name === name); return c && (l === "te" || l === "hi") ? c[l] : name; };

/* Common bus-stop names written in Telugu / Hindi -> the English name used in the timetables */
const STOP_ALIASES = {
  "ఎంజీబీఎస్":"MGBS","ఎంజిబిఎస్":"MGBS","एमजीबीएस":"MGBS","జేబీఎస్":"JBS","జెబిఎస్":"JBS","जेबीएस":"JBS",
  "మెహదీపట్నం":"Mehdipatnam","मेहदीपटनम":"Mehdipatnam","కోఠి":"Koti","कोठी":"Koti","ఉప్పల్":"Uppal","उप्पल":"Uppal",
  "ఎల్బీ నగర్":"Lb Nagar","एलबी नगर":"Lb Nagar","దిల్‌సుఖ్‌నగర్":"Dilsukhnagar","దిల్సుఖ్ నగర్":"Dilsukhnagar","दिलसुखनगर":"Dilsukhnagar",
  "అమీర్‌పేట":"Ameerpet","అమీర్ పేట":"Ameerpet","अमीरपेट":"Ameerpet","కూకట్‌పల్లి":"Kukatpally","కూకట్ పల్లి":"Kukatpally","कुकटपल्ली":"Kukatpally",
  "చార్మినార్":"Charminar","चारमीनार":"Charminar","గచ్చిబౌలి":"Gachibowli","गच्चीबौली":"Gachibowli","హైటెక్ సిటీ":"Hitech City","हाईटेक सिटी":"Hitech City",
  "ఈసీఐఎల్":"Ecil","ईसीआईएल":"Ecil","పటాన్‌చెరు":"Patancheru","पटनचेरु":"Patancheru","మెజెస్టిక్":"Kempegowda Bus Station","मैजेस्टिक":"Kempegowda Bus Station",
  "శివాజీనగర్":"Shivajinagara","शिवाजीनगर":"Shivajinagara",
};

/* ---------- small helpers ---------- */
const norm = s => String(s||"").toLowerCase().replace(/[^a-z0-9ऀ-෿]+/g," ").trim();
function km(aLat,aLon,bLat,bLon){ const R=x=>x*Math.PI/180, dl=R(bLat-aLat), dn=R(bLon-aLon);
  const h=Math.sin(dl/2)**2+Math.cos(R(aLat))*Math.cos(R(bLat))*Math.sin(dn/2)**2; return 12742*Math.asin(Math.sqrt(h)); }
/* India time: service-day midnight (epoch s), date "YYYYMMDD", weekday index Mon=0 */
function istDay(epochS, dayOffset=0){
  const mid = Math.floor((epochS + 19800) / 86400) * 86400 - 19800 + dayOffset*86400;
  const d = new Date((mid + 19800) * 1000);
  const ds = d.getUTCFullYear() + String(d.getUTCMonth()+1).padStart(2,"0") + String(d.getUTCDate()).padStart(2,"0");
  return {mid, date:ds, wd:(d.getUTCDay()+6)%7};
}
const pretty = s => s.replace(/-/g," ").replace(/\ba c\b/g,"AC").replace(/\b\w/g,c=>c.toUpperCase());

/* ---------- reading GTFS zip files in the browser ---------- */
function zipEntries(buf){
  const dv = new DataView(buf); let e = -1;
  for(let i = buf.byteLength-22; i >= Math.max(0, buf.byteLength-65557); i--) if(dv.getUint32(i,true) === 0x06054b50){ e = i; break; }
  if(e < 0) throw new Error("not a zip file");
  const n = dv.getUint16(e+10,true); let p = dv.getUint32(e+16,true); const out = {};
  for(let k=0;k<n;k++){
    const method=dv.getUint16(p+10,true), csize=dv.getUint32(p+20,true), usize=dv.getUint32(p+24,true),
          nl=dv.getUint16(p+28,true), el=dv.getUint16(p+30,true), cl=dv.getUint16(p+32,true), lho=dv.getUint32(p+42,true);
    const name = new TextDecoder().decode(new Uint8Array(buf,p+46,nl)).split("/").pop();
    const start = lho+30+dv.getUint16(lho+26,true)+dv.getUint16(lho+28,true);
    out[name] = {method, usize, data:new Uint8Array(buf,start,csize)};
    p += 46+nl+el+cl;
  }
  return out;
}
async function eachRow(entry, onRow, onProgress){
  if(!entry) return;
  let s = new Blob([entry.data]).stream();
  if(entry.method === 8) s = s.pipeThrough(new DecompressionStream("deflate-raw"));
  const rd = s.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "", head = null, seen = 0, rows = 0, stop = false;
  const split = line => { if(line.indexOf('"') < 0) return line.split(",");
    const o=[]; let c="", q=false; for(let i=0;i<line.length;i++){ const ch=line[i];
      if(q){ if(ch==='"'){ if(line[i+1]==='"'){c+='"';i++;} else q=false; } else c+=ch; }
      else if(ch==='"') q=true; else if(ch===","){o.push(c);c="";} else c+=ch; } o.push(c); return o; };
  while(!stop){
    const {value, done} = await rd.read(); if(done) break;
    seen += value.length; const txt = rest + value; let a = 0, i;
    while((i = txt.indexOf("\n", a)) >= 0){
      const line = txt.slice(a, i).replace(/\r$/,""); a = i+1; if(!line) continue;
      const f = split(line);
      if(!head){ head = {}; f.forEach((h,j)=>head[h.replace(/^﻿/,"").trim()] = j); continue; }
      rows++; if(onRow(f, head) === false){ stop = true; break; }
    }
    rest = txt.slice(a);
    if(onProgress) onProgress(rows, Math.min(1, seen/(entry.usize||1)));
  }
  if(!stop && rest.trim() && head) onRow(split(rest.replace(/\r$/,"")), head);
  try{ rd.cancel(); }catch(e){}
}
const hms = t => { if(!t) return -1; const p = t.trim().split(":"); return p.length<3 ? -1 : (+p[0])*3600 + (+p[1])*60 + (+p[2]); };

/* ---------- parse one network's timetable into compact arrays ---------- */
async function parseGTFS(buf, onProgress=()=>{}){
  const z = zipEntries(buf);
  const g = {v:3, saved:Date.now(), sid:[], sname:[], slat:[], slon:[], szone:[],
    rid:[], rshort:[], rlong:[], rdesc:[], ragency:[], agency:{}, trip:{}, pat:[], tt:null,
    svc:[], cal:{}, cdates:{}, hasFares:!!z["fare_rules.txt"]};
  const sIdx = new Map(), rIdx = new Map(), svcIdx = new Map();
  const svcOf = id => { if(!svcIdx.has(id)){ svcIdx.set(id, g.svc.length); g.svc.push(id); } return svcIdx.get(id); };
  await eachRow(z["feed_info.txt"], (f,h) => { g.feed = {publisher:f[h.feed_publisher_name]||"", version:f[h.feed_version]||"", start:f[h.feed_start_date]||"", end:f[h.feed_end_date]||""}; });
  await eachRow(z["agency.txt"], (f,h) => { g.agency[h.agency_id!=null ? f[h.agency_id] : ""] = f[h.agency_name]; });
  const firstAgency = Object.values(g.agency)[0] || "";
  await eachRow(z["stops.txt"], (f,h) => { const lat=+f[h.stop_lat], lon=+f[h.stop_lon]; if(!lat||!lon) return;
    sIdx.set(f[h.stop_id], g.sid.length); g.sid.push(f[h.stop_id]); g.sname.push((f[h.stop_name]||"").trim());
    g.slat.push(lat); g.slon.push(lon); g.szone.push(h.zone_id!=null?f[h.zone_id]:""); }, (r,p)=>onProgress("stops",r,p));
  await eachRow(z["routes.txt"], (f,h) => { rIdx.set(f[h.route_id], g.rid.length); g.rid.push(f[h.route_id]);
    g.rshort.push((f[h.route_short_name]||"").trim()); g.rlong.push((f[h.route_long_name]||"").trim());
    g.rdesc.push(h.route_desc!=null ? (f[h.route_desc]||"").trim() : "");
    g.ragency.push(h.agency_id!=null && g.agency[f[h.agency_id]] ? g.agency[f[h.agency_id]] : firstAgency); }, (r,p)=>onProgress("routes",r,p));
  const tripInfo = new Map();
  await eachRow(z["trips.txt"], (f,h) => { tripInfo.set(f[h.trip_id], [rIdx.get(f[h.route_id]) ?? -1,
    (f[h.trip_headsign]||"").trim(), h.wheelchair_accessible!=null ? +f[h.wheelchair_accessible]||0 : 0, svcOf(f[h.service_id])]); }, (r,p)=>onProgress("trips",r,p));
  await eachRow(z["calendar.txt"], (f,h) => { g.cal[svcOf(f[h.service_id])] = [
    ["monday","tuesday","wednesday","thursday","friday","saturday","sunday"].map(d=>f[h[d]]).join(""), f[h.start_date], f[h.end_date]]; });
  await eachRow(z["calendar_dates.txt"], (f,h) => { const s = svcOf(f[h.service_id]); (g.cdates[s] ||= {})[f[h.date]] = +f[h.exception_type]; });
  // stop_times: one stop pattern per (route, stop list) + one time per stop per trip
  const patKey = new Map(), tt = []; let cur = null, list = [];
  const flush = () => {
    if(!cur || !list.length) return; const ti = tripInfo.get(cur); if(!ti) return;
    list.sort((a,b)=>a[0]-b[0]); const rows = list.filter(x=>x[1]>=0); if(rows.length < 2) return;
    // fill missing intermediate times by straight-line interpolation between known times
    const times = rows.map(x=>x[2]);
    for(let i=0;i<times.length;i++) if(times[i] < 0){ let a=i-1, b=i+1; while(b<times.length && times[b]<0) b++;
      if(a>=0 && b<times.length) for(let k=i;k<b;k++) times[k] = Math.round(times[a] + (times[b]-times[a])*(k-a)/(b-a)); i=b; }
    const stops = rows.map(x=>x[1]); const key = ti[0]+"#"+stops.join(",");
    let pid = patKey.get(key); if(pid == null){ pid = g.pat.length; patKey.set(key,pid); g.pat.push({r:ti[0], s:stops}); }
    g.trip[cur] = [ti[0], pid, ti[1], ti[2], ti[3], tt.length]; for(const t of times) tt.push(t);
  };
  await eachRow(z["stop_times.txt"], (f,h) => { const tr=f[h.trip_id]; if(tr!==cur){ flush(); cur=tr; list=[]; }
    const dep = hms(f[h.departure_time]), arr = hms(f[h.arrival_time]);
    list.push([+f[h.stop_sequence], sIdx.get(f[h.stop_id]) ?? -1, dep>=0?dep:arr]); }, (r,p)=>onProgress("stop times",r,p));
  flush();
  g.tt = Int32Array.from(tt);
  return g;
}

/* ---------- build lookup indexes after loading (not cached) ---------- */
/* add another operator's timetable (e.g. Hyderabad Metro) to a network, so journeys can combine them.
   Every id is prefixed with the tag; stops, routes, services and times are appended, nothing else changes. */
function mergeGTFS(a, b, tag, mode){
  const S = a.sid.length, Rr = a.rid.length, P = a.pat.length, T = a.tt.length, V = a.svc.length;
  b.sid.forEach((id,i) => { a.sid.push(tag+":"+id); a.sname.push(b.sname[i] + (mode === "metro" ? " Metro" : "")); a.slat.push(b.slat[i]); a.slon.push(b.slon[i]); a.szone.push(b.szone[i] ? tag+":"+b.szone[i] : ""); });
  b.rid.forEach((id,i) => { a.rid.push(tag+":"+id); a.rshort.push(mode === "metro" ? (b.rlong[i] || b.rshort[i]).replace(/\s*line$/i,"") + " Line" : b.rshort[i]); a.rlong.push(b.rlong[i]); a.rdesc.push(mode || b.rdesc[i]); a.ragency.push(b.ragency[i]); });
  b.svc.forEach((sv,i) => { a.svc.push(tag+":"+sv); if(b.cal[i]) a.cal[V+i] = b.cal[i]; if(b.cdates[i]) a.cdates[V+i] = b.cdates[i]; });
  for(const p of b.pat) a.pat.push({...p, r:p.r + Rr, s:p.s.map(x => x + S)});
  const tt = new Int32Array(T + b.tt.length); tt.set(a.tt, 0); tt.set(b.tt, T); a.tt = tt;
  for(const id in b.trip){ const x = b.trip[id]; a.trip[tag+":"+id] = [x[0] + Rr, x[1] + P, x[2], x[3], x[4] + V, x[5] + T]; }
  (a.extra = a.extra || []).push({tag, mode, publisher:b.feed && b.feed.publisher, version:b.feed && b.feed.version, end:b.feed && b.feed.end});
  return a;
}
/* compact, compressible form of a parsed timetable (what the server sends instead of the 25 MB zip) */
function toSnapshot(g){ const o = {}; for(const k of ["v","saved","sid","sname","slat","slon","szone","rid","rshort","rlong","rdesc","ragency","agency","trip","pat","svc","cal","cdates","hasFares","feed","extra"]) o[k] = g[k];
  o.tt = (typeof Buffer !== "undefined") ? Buffer.from(g.tt.buffer, g.tt.byteOffset, g.tt.byteLength).toString("base64") : null; return o; }
function fromSnapshot(o){ const bin = atob(o.tt), u8 = new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u8[i] = bin.charCodeAt(i); o.tt = new Int32Array(u8.buffer); return o; }
function indexGTFS(g){
  g.sIdx = new Map(g.sid.map((id,i)=>[id,i])); g.rIdx = new Map(g.rid.map((id,i)=>[id,i]));
  g.sNorm = g.sname.map(norm); g.rNorm = g.rshort.map(norm);
  g.atStop = Array.from({length:g.sid.length}, () => []);
  g.pat.forEach((p,pid) => p.s.forEach((si,pos) => g.atStop[si].push([pid,pos])));
  g.patTrips = Array.from({length:g.pat.length}, () => []);
  for(const id in g.trip) g.patTrips[g.trip[id][1]].push(id);
  return g;
}
function svcActive(g, svc, day){
  const ex = g.cdates[svc] && g.cdates[svc][day.date];
  if(ex === 1) return true; if(ex === 2) return false;
  const c = g.cal[svc]; if(!c) return false;
  return c[0][day.wd] === "1" && day.date >= c[1] && day.date <= c[2];
}

/* ---------- describing a route ---------- */
function busType(g, ri){
  if(ri < 0) return null;
  const m = /^tgc-[^-]+-(.+)$/.exec(g.rid[ri]);
  if(m){ const k = m[1];   // only real TGSRTC service types; some ids carry place names instead
    if(/^(e-)?(mini-)?(pallevelugu|express|super-luxury|rajadhani|deluxe|city-ordinary|ordinary|metro-express|metro-deluxe|metro-luxury|garuda(-plus)?|lahari.*|vajra|indra|sleeper.*|seater.*|non-a-c.*|a-c.*)$/.test(k)) return pretty(k);
    if(/-pushpak$/.test(k)) return "Pushpak"; return null; }
  if(g.rdesc[ri] === "metro") return "Metro Rail";
  const d = g.rdesc[ri] || "";
  if(d.includes(";")) return d.split(";").pop().trim() || null;        // BMTC: "Mobile ticketing; Ordinary"
  if(d.includes("·")){ const k = d.split("·")[0].trim();               // APSRTC: "Intercity · Other · 2 trips/day"
    if(/^(intercity|city|express|ordinary|deluxe|ultra|super|indra|garuda|amaravathi|palle|metro|sleeper|non.?ac|ac)\b/i.test(k)) return k; }
  return null;
}
function isAC(g, ri){
  if(ri < 0) return null;
  const s = (g.rid[ri]+" "+(busType(g,ri)||"")+" "+g.rlong[ri]+" "+g.rdesc[ri]).toLowerCase();
  if(/non[ -]?a[ -]?c\b/.test(s)) return false;                                   // "Lahari Non AC Sleeper"
  return /rajadhani|garuda|\ba-c\b|\bac\b|vajra|airavat|pushpak|volvo/.test(s) ? true : null;  // null = not stated
}
const routeName = (g, ri) => ri >= 0 ? (g.rshort[ri] || g.rlong[ri].split(" - ")[0] || g.rid[ri]) : null;
const lastStopName = (g, pid) => { const p = g.pat[pid]; return g.sname[p.s[p.s.length-1]]; };

/* ---------- places: a city (all stops in its radius) or a stop (all stops within a 400 m walk) ---------- */
function cityPlace(g, c){
  const ids = []; for(let i=0;i<g.sid.length;i++) if(Math.abs(g.slat[i]-c.lat) < c.r/100 && km(c.lat,c.lon,g.slat[i],g.slon[i]) <= c.r) ids.push(i);
  return ids.length ? {name:c.name, kind:"city", ids, lat:c.lat, lon:c.lon} : null;
}
function widenStop(g, ids, name){
  const s = new Set(ids);
  for(const i of ids) for(let j=0;j<g.sid.length;j++)
    if(Math.abs(g.slat[j]-g.slat[i]) < 0.005 && km(g.slat[i],g.slon[i],g.slat[j],g.slon[j]) <= 0.4) s.add(j);
  return {name, kind:"stop", ids:[...s], lat:g.slat[ids[0]], lon:g.slon[ids[0]]};
}
function findCity(text){
  const t = String(text||"").toLowerCase().trim();
  return CITIES.find(c => c.alias.some(a => a && t === a)) || null;
}
function tokenMatch(name, toks){ const w = name.split(" "); return toks.every(t => w.some(x => x.startsWith(t))); }
function searchStops(g, q, limit=8){
  const n = norm(STOP_ALIASES[String(q).trim()] || q); if(n.length < 2) return [];
  const toks = n.split(" "), seen = new Map();
  for(let i=0;i<g.sNorm.length;i++){ const s = g.sNorm[i]; if(!tokenMatch(s, toks)) continue;
    const key = s + "|" + g.slat[i].toFixed(2) + "," + g.slon[i].toFixed(2);
    if(!seen.has(key)) seen.set(key, {name:g.sname[i], ids:[], score:(s===n?-1:s.startsWith(n)?0:1)+s.length/100});
    seen.get(key).ids.push(i); if(seen.size > 500) break; }
  return [...seen.values()].sort((a,b)=>a.score-b.score).slice(0,limit);
}
/* Suggestions for a search box: matching cities first, then stops */
function suggest(g, q, slug){
  const t = String(q||"").toLowerCase().trim(); if(t.length < 2) return [];
  const cities = CITIES.filter(c => c.nets.includes(slug) && c.alias.some(a => a.startsWith(t) || (t.length>3 && a.includes(t))))
    .slice(0,3).map(c => ({name:c.name, kind:"city"}));
  const stops = g ? searchStops(g, q, 8-cities.length).map(s => ({name:s.name, kind:"stop", ids:s.ids})) : [];
  return [...cities, ...stops];
}
function didYouMean(g, q, slug){
  const n = norm(q); if(n.length < 3) return []; const pre = n.slice(0,3), out = new Set();
  for(const c of CITIES) if(c.name.toLowerCase().startsWith(pre) && (!slug || c.nets.includes(slug))) out.add(c.name);
  if(g) for(let i=0;i<g.sNorm.length && out.size<6;i++) if(g.sNorm[i].split(" ").some(w => w.startsWith(pre))) out.add(g.sname[i]);
  return [...out].slice(0,5);
}
/* Turn what the user typed (any language) into a place in network g */
function resolvePlace(g, text){
  if(!g || !text) return null;
  const c = findCity(text); if(c) return cityPlace(g, c);
  const s = searchStops(g, STOP_ALIASES[String(text).trim()] || text, 1)[0];
  return s ? widenStop(g, s.ids, s.name) : null;
}
/* Every network that serves both places (TGSRTC and APSRTC can both serve a trip) */
function networksFor(fromText, toText, current){
  const a = findCity(fromText), b = findCity(toText);
  if(!a && !b) return [current];
  if(a && b) return a.nets.filter(n => b.nets.includes(n));
  const c = a || b; return c.nets.includes(current) ? [current, ...c.nets.filter(n => n !== current)] : c.nets;
}
/* Which network should be used for a trip between two typed places (null if unknown) */
function pickNetwork(fromText, toText, current){
  const a = findCity(fromText), b = findCity(toText);
  if(!a && !b) return current;
  const nets = a && b ? a.nets.filter(n => b.nets.includes(n)) : (a||b).nets;
  if(!nets.length) return null;
  return nets.includes(current) ? current : nets[0];
}

/* ---------- live data ---------- */
const pick = (o,...k) => { for(const x of k) if(o && o[x] !== undefined) return o[x]; };
function parseLive(g, vp, tu){
  const V = (vp && vp.entity || []).filter(e=>e.vehicle && e.vehicle.position).map(e => { const v=e.vehicle, p=v.position;
    return {id:String(pick(v.vehicle,"id")||e.id), reg:pick(v.vehicle,"label","licensePlate")||"", trip:pick(v.trip,"tripId","trip_id")||null,
      route:pick(v.trip,"routeId","route_id")||null, lat:p.latitude, lon:p.longitude, bearing:p.bearing, speed:p.speed,
      ts:+(v.timestamp||pick(vp.header,"timestamp")||0)}; }).filter(v=>v.lat && v.lon);
  const byTrip = new Map(); for(const v of V) if(v.trip) byTrip.set(v.trip, v);
  const TU = new Map(), byStop = new Map(), canceled = new Set();
  for(const e of (tu && tu.entity || [])){ const u = e.tripUpdate || e.trip_update; if(!u) continue;
    const trip = pick(u.trip,"tripId","trip_id"); const arr = [];
    const rel = pick(u.trip,"scheduleRelationship","schedule_relationship"); if(rel === "CANCELED" || rel === 3) canceled.add(trip);
    for(const s of (u.stopTimeUpdate || u.stop_time_update || [])){ const ev = s.arrival || s.departure; if(!ev || !ev.time) continue;
      const si = g ? g.sIdx.get(pick(s,"stopId","stop_id")) : undefined; if(si === undefined) continue;
      const x = {si, t:+ev.time, d:ev.delay!=null?+ev.delay:null}; arr.push(x);
      if(!byStop.has(si)) byStop.set(si, []); byStop.get(si).push({trip, t:x.t, d:x.d}); }
    arr.sort((a,b)=>a.t-b.t); TU.set(trip, arr); }
  const headerTs = +(pick(vp && vp.header, "timestamp") || 0) || null;
  return {V, byTrip, TU, byStop, canceled, headerTs, at: Date.now()/1000};
}
/* What do we know live about one trip right now? */
function tripLive(L, tripId, now){
  const v = L && L.byTrip.get(tripId); const u = L && L.TU.get(tripId);
  const vAge = v ? now - v.ts : null;
  const vehicle = v && vAge <= HIDE_S ? v : null;
  const nextU = u ? u.find(x => x.t >= now - 60) : null;
  const delay = nextU ? nextU.d : null;
  let status = "none";
  if(vehicle) status = vAge <= LIVE_S ? "live" : "gpsDelayed"; else if(u && u.length) status = "liveEta";
  if(L && L.canceled && L.canceled.has(tripId)) status = "canceled";
  return {vehicle, vAge, updates:u||[], delay, status};
}

/* ---------- Find Bus: all trips from place A to place B in a time window ---------- */
const STATION = /bus station|bus stand|bus complex|\bmgbs\b|\bjbs\b|\bcbs\b|\bpnbs\b|\bbus stn\b|\bdepot\b|terminal/i;
function findBuses(g, A, B, opts, L){
  const now = opts.now, bSet = new Set(B.ids), aSet = new Set(A.ids.filter(i => !bSet.has(i)));
  const cand = new Map();               // pattern -> [boarding position, dropping position]
  for(const a of aSet) for(const [pid,pos] of g.atStop[a]){
    if(cand.has(pid) && cand.get(pid)[0] <= pos) continue;
    const p = g.pat[pid]; let j = -1;
    for(let k=p.s.length-1;k>pos;k--) if(bSet.has(p.s[k])){ j = k; break; }   // furthest stop inside B (usually the terminal)
    if(j < 0) continue;
    // board at the first stop of A on this pattern
    let first = pos; for(let k=0;k<pos;k++) if(aSet.has(p.s[k])){ first = k; break; }
    // for a whole city, prefer its main bus station when the bus stops at one
    if(A.kind === "city"){ for(let k=first;k<j;k++) if(aSet.has(p.s[k]) && STATION.test(g.sname[p.s[k]])){ first = k; break; } }
    if(B.kind === "city"){ for(let k=j;k>first;k--) if(bSet.has(p.s[k]) && STATION.test(g.sname[p.s[k]])){ j = k; break; } }
    cand.set(pid, [first, j]);
  }
  const out = []; let rejected = 0;
  const days = [-1,0,1,2].map(o => istDay(now, o));      // the time window decides which trips count
  for(const [pid,[pos,j]] of cand) for(const tid of g.patTrips[pid]){
    const tr = g.trip[tid];
    for(const day of days){
      if(!svcActive(g, tr[4], day)) continue;
      const dep = day.mid + g.tt[tr[5]+pos], arr = day.mid + g.tt[tr[5]+j];
      if(dep < opts.from || dep > opts.to || arr <= dep) continue;
      const r = makeResult(g, tid, pos, j, dep, arr, L, now);
      if(!plausible(r)){ rejected++; continue; }
      out.push(r);
    }
  }
  out.sort((a,b)=>a.dep-b.dep);
  return {results: out, patterns: cand.size, rejected};
}
function routeExists(g, A, B){
  const bSet = new Set(B.ids);
  for(const a of A.ids) if(!bSet.has(a)) for(const [pid,pos] of g.atStop[a]){ const p = g.pat[pid]; for(let k=pos+1;k<p.s.length;k++) if(bSet.has(p.s[k])) return true; }
  return false;
}
/* Published timetables sometimes have a stop in the wrong place or a wrong time.
   A bus averaging over 100 km/h, or under 4 km/h on a trip longer than 30 min, is a data error: hide it and say so. */
function plausible(r){ const h = r.dur/3600; if(h <= 0) return false; const v = r.km / h; return v <= 100 && !(v < 4 && r.dur > 1800 && r.km > 2) && !(r.km > 50 && v < 15); }
function makeResult(g, tid, pos, j, dep, arr, L, now){
  const tr = g.trip[tid], ri = tr[0], p = g.pat[tr[1]];
  let dist = 0; for(let k=pos;k<j;k++){ const a=p.s[k], b=p.s[k+1]; dist += km(g.slat[a],g.slon[a],g.slat[b],g.slon[b]); }
  const live = tripLive(L, tid, now);
  const uA = live.updates.find(x => x.si === p.s[pos]), uB = live.updates.find(x => x.si === p.s[j]);
  return {trip:tid, pid:tr[1], ri, pos, j, dep, arr, dur:arr-dep, stops:j-pos, km:dist,
    route:routeName(g,ri), type:busType(g,ri), ac:isAC(g,ri), operator:g.ragency[ri]||"", gov:true,
    board:g.sname[p.s[pos]], drop:g.sname[p.s[j]], dest:tr[2] || lastStopName(g,tr[1]),
    wheel:tr[3]===1?true:tr[3]===2?false:null,
    liveStatus:live.status, delay:live.delay, liveDep:uA?uA.t:null, liveArr:uB?uB.t:null, vehicle:live.vehicle};
}

/* ---------- Bus Stop: departures (timetable + live) ---------- */
function stopDepartures(g, ids, now, L, windowS=5400){
  const days = [istDay(now,-1), istDay(now,0)], rows = [], seen = new Set();
  for(const si of ids) for(const [pid,pos] of g.atStop[si]){
    const p = g.pat[pid]; if(pos === p.s.length-1) continue;          // bus ends here: not a departure
    for(const tid of g.patTrips[pid]){ const tr = g.trip[tid];
      for(const day of days){ if(!svcActive(g, tr[4], day)) continue;
        const t = day.mid + g.tt[tr[5]+pos]; if(t < now-120 || t > now+windowS) continue;
        const live = tripLive(L, tid, now), u = live.updates.find(x => x.si === si);
        const k = tid+"|"+day.date; if(seen.has(k)) continue; seen.add(k);
        rows.push({trip:tid, pid, pos, j:p.s.length-1, sched:t, time:u?u.t:t, isLive:!!u, delay:u?u.d:live.delay,
          route:routeName(g,tr[0]), ri:tr[0], dest:tr[2]||lastStopName(g,pid), type:busType(g,tr[0]), vehicle:live.vehicle, liveStatus:live.status});
      }
    }
  }
  // live predictions for trips not in today's timetable window (e.g. running very late)
  for(const si of ids) for(const a of (L && L.byStop.get(si) || [])){
    if(a.t < now-60 || a.t > now+windowS || [...seen].some(k=>k.startsWith(a.trip+"|"))) continue;
    const tr = g.trip[a.trip]; if(!tr) continue; const p = g.pat[tr[1]], pos = p.s.indexOf(si); if(pos < 0) continue;
    seen.add(a.trip+"|live"); const live = tripLive(L, a.trip, now);
    rows.push({trip:a.trip, pid:tr[1], pos, j:p.s.length-1, sched:null, time:a.t, isLive:true, delay:a.d,
      route:routeName(g,tr[0]), ri:tr[0], dest:tr[2]||lastStopName(g,tr[1]), type:busType(g,tr[0]), vehicle:live.vehicle, liveStatus:live.status});
  }
  return rows.sort((a,b)=>a.time-b.time);
}
function stopRoutes(g, ids){
  const m = new Map();
  for(const si of ids) for(const [pid,pos] of g.atStop[si]){ const p = g.pat[pid]; if(pos === p.s.length-1) continue;
    const k = p.r+"|"+p.s[p.s.length-1]; if(!m.has(k)) m.set(k, {ri:p.r, route:routeName(g,p.r), dest:g.sname[p.s[p.s.length-1]], type:busType(g,p.r)}); }
  return [...m.values()].sort((a,b)=>String(a.route).localeCompare(String(b.route), undefined, {numeric:true}));
}

/* ---------- Track Bus: trips of a route running now ---------- */
function searchRoutes(g, q, limit=8){
  const n = norm(q); if(!n) return [];
  const out = []; for(let i=0;i<g.rid.length;i++){ if(g.rNorm[i] === n || g.rNorm[i].startsWith(n)) out.push(i); if(out.length > 200) break; }
  const byName = new Map(); for(const ri of out){ const k = g.rshort[ri]; if(!byName.has(k)) byName.set(k, []); byName.get(k).push(ri); }
  return [...byName.entries()].sort((a,b)=>(norm(a[0])===n?-1:0)-(norm(b[0])===n?-1:0) || a[0].length-b[0].length).slice(0,limit)
    .map(([name, ris]) => ({name, ris, long:g.rlong[ris[0]]}));
}
function runningTrips(g, ris, now, L){
  const set = new Set(ris), days = [istDay(now,-1), istDay(now,0)], out = [];
  g.pat.forEach((p,pid) => { if(!set.has(p.r)) return;
    for(const tid of g.patTrips[pid]){ const tr = g.trip[tid];
      for(const day of days){ if(!svcActive(g, tr[4], day)) continue;
        const start = day.mid + g.tt[tr[5]], end = day.mid + g.tt[tr[5]+p.s.length-1];
        const live = tripLive(L, tid, now);
        if(!(live.vehicle || (now >= start - 300 && now <= end + 120))) continue;
        out.push({trip:tid, pid, pos:0, j:p.s.length-1, dep:start, arr:end, route:routeName(g,p.r), ri:p.r,
          board:g.sname[p.s[0]], drop:g.sname[p.s[p.s.length-1]], dest:tr[2]||lastStopName(g,pid), type:busType(g,p.r),
          liveStatus:live.status, delay:live.delay, vehicle:live.vehicle});
        break;
      } } });
  return out.sort((a,b)=>(b.vehicle?1:0)-(a.vehicle?1:0) || b.dep-a.dep);
}

/* ---------- one trip in detail: where is it, progress, remaining distance, ETA ---------- */
function tripDetail(g, tid, pos, j, dayMid, L, now){
  const tr = g.trip[tid], p = g.pat[tr[1]], live = tripLive(L, tid, now);
  const sched = k => dayMid + g.tt[tr[5]+k];
  const uAt = new Map(live.updates.map(u => [u.si, u]));
  // where is the bus along the stop list?
  let at = -1;                                    // index of the last stop the bus has passed
  const firstFuture = p.s.findIndex(si => { const u = uAt.get(si); return u && u.t >= now - 30; });
  if(live.updates.length && firstFuture >= 0) at = firstFuture - 1;
  else if(live.vehicle){ let best = 1e9; p.s.forEach((si,k) => { const d = km(live.vehicle.lat,live.vehicle.lon,g.slat[si],g.slon[si]); if(d < best){ best = d; at = k; } }); }
  const stops = p.s.map((si,k) => { const u = uAt.get(si);
    return {k, si, name:g.sname[si], lat:g.slat[si], lon:g.slon[si], sched:sched(k), live:u?u.t:null, delay:u?u.d:null, passed: at >= 0 && k <= at, inTrip:k>=pos && k<=j}; });
  let remainKm = null;
  if(at >= 0 && at < j){ remainKm = 0; for(let k=Math.max(at,pos);k<j;k++){ const a=p.s[k], b=p.s[k+1]; remainKm += km(g.slat[a],g.slon[a],g.slat[b],g.slon[b]); }
    if(live.vehicle && at+1 <= j){ const n1=p.s[at+1], n0=p.s[Math.max(at,pos)]; remainKm += km(live.vehicle.lat,live.vehicle.lon,g.slat[n1],g.slon[n1]) - km(g.slat[n0],g.slon[n0],g.slat[n1],g.slon[n1]); }
    remainKm = Math.max(0, remainKm); }
  const etaB = stops[j].live ?? (live.delay != null ? stops[j].sched + live.delay : null);
  const etaKind = stops[j].live != null ? "live" : live.delay != null ? "fromDelay" : "timetable";
  let state;
  if(at >= j || (stops[j].live != null && stops[j].live < now - 60)) state = "arrived";
  else if(live.status === "none") state = now < sched(pos) ? "scheduled" : "noLive";
  else state = live.delay == null ? "live" : live.delay >= LATE_S ? "delayed" : live.delay <= -120 ? "early" : "onTime";
  const progress = Math.max(0, Math.min(1, (at - pos) / Math.max(1, j - pos)));
  return {trip:tid, ri:tr[0], route:routeName(g,tr[0]), type:busType(g,tr[0]), ac:isAC(g,tr[0]), operator:g.ragency[tr[0]],
    dest:tr[2]||lastStopName(g,tr[1]), wheel:tr[3]===1?true:tr[3]===2?false:null, pos, j, at, stops, progress,
    remainKm, etaB: etaB ?? stops[j].sched, etaKind, state, delay:live.delay, vehicle:live.vehicle, vAge:live.vAge, liveStatus:live.status};
}

/* ---------- crowd: only from passenger reports ---------- */
function crowdLevel(reports, tripId, now){
  const r = reports.filter(x => x.trip === tripId && now - x.ts < 1800); if(!r.length) return null;
  const score = r.reduce((s,x)=>s+({low:0,moderate:1,high:2}[x.level]),0) / r.length;
  return {level: score < 0.67 ? "low" : score < 1.34 ? "moderate" : "high", n:r.length};
}

/* ---------- chatbot language understanding (rule-based, no data leaves the device) ---------- */
function detectLang(text, fallback){ if(/[ఀ-౿]/.test(text)) return "te"; if(/[ऀ-ॿ]/.test(text)) return "hi"; return fallback || "en"; }
const FILLER = new Set(("bus buses stop please show me find any which what the is are there a i want need go get next timing timings time times schedule from today now tomorrow available of for in fare ticket tickets price cost where track " +
  "బస్సు బస్సులు బస్ ఉన్నాయా ఉందా ఏవి ఏ కావాలి వెళ్ళాలి వెళ్లాలి వెళ్ళే వెళ్లే చూపించు చెప్పు ఈరోజు ఇప్పుడు రేపు టైమింగ్స్ సమయం కి కు లో కోసం ఛార్జీ ఛార్జి టికెట్ ధర ఎంత " +
  "बस बसें बसे कौन सी सा है हैं चाहिए जाना जाने के की का को लिए दिखाओ बताओ आज अभी कल समय वाली वाला कोई में किराया टिकट दाम कितना live लाइव లైవ్").split(" "));
function clean(s){ return String(s||"").replace(/[?.!,।]/g," ").split(/\s+/).filter(w => w && !FILLER.has(w.toLowerCase())).join(" ").trim(); }
function parseIntent(text){
  const raw = String(text||"").trim(), low = raw.toLowerCase();
  const lang = detectLang(raw);
  const tomorrow = /tomorrow|రేపు|कल/.test(low);
  const isFare = /fare|ticket|price|cost|ఛార్జీ|ఛార్జి|టికెట్|ధర|किराया|टिकट|दाम/.test(low);
  const isTrack = /where is|where's|track|location|ఎక్కడ|ట్రాక్|कहाँ|कहां|ट्रैक|लोकेशन/.test(low);
  const isStop = /\bat\b|arriving|stop\b|స్టాప్|స్టేషన్|లో బస్సులు|వద్ద|దగ్గర|स्टॉप|पर कौन|पर बस|स्टेशन/.test(low);
  const isHelp = /^(hi|hello|hey|help|namaste|నమస్తే|నమస్కారం|హలో|సహాయం|नमस्ते|हैलो|मदद)\b/.test(low);
  const isClosest = /closest|nearest|near me|nearby bus|దగ్గర(లో)? (ఉన్న )?బస్సు|దగ్గరి బస్సు|దగ్గర ఉన్న|सबसे (नज़दीक|नजदीक|पास)|पास (की|वाली) बस|नज़दीकी|नजदीकी/.test(low);
  const isWhen = /when will|when does|reach|arrive|arrival|\beta\b|ఎప్పుడు|చేరు|कब|पहुँच|पहुंच/.test(low);
  const wantsLive = /\blive\b|లైవ్|लाइव/.test(low);
  // from / to
  let from = null, to = null, m;
  if((m = /from\s+(.+?)\s+to\s+(.+)/i.exec(raw))) { from = m[1]; to = m[2]; }
  else if((m = /(.+?)\s*(?:నుండి|నుంచి)\s*(.+)/.exec(raw))) { from = m[1]; to = m[2].replace(/(కి|కు|వరకు)(\s|$).*/,""); }
  else if((m = /(.+?)\s+से\s+(.+)/.exec(raw))) { from = m[1]; to = m[2].replace(/\s(तक|को|के लिए|जाने|जाना).*$/,""); }
  else if((m = /(.+?)\s+to\s+(.+)/i.exec(raw))) { from = m[1]; to = m[2]; }
  if(from) from = clean(from).replace(/^(to|from)\s+/i,""); if(to) to = clean(to).replace(/\s+(to|from)$/i,"");
  // route number or registration number
  const reg = (/\b([A-Z]{2}\s?\d{1,2}\s?[A-Z]{1,3}\s?\d{3,4})\b/i.exec(raw)||[])[1];
  const routeTok = (/\b(\d{1,4}[A-Z]{0,3}(?:\/[A-Z0-9]+)?|[A-Z]{1,3}-?\d{1,4}[A-Z]?)\b/i.exec(raw.replace(reg||"\u0000",""))||[])[1];
  if(from && to) return {intent: isFare ? "fare" : "find", from:from.replace(/^live\s+/i,""), to, tomorrow, live:wantsLive, lang};
  if(isClosest) return {intent:"closest", lang};
  if(isTrack && (reg || routeTok)) return {intent:"track", reg: reg ? reg.replace(/\s/g,"").toUpperCase() : null, route: reg ? null : routeTok, lang};
  if(isWhen && !reg && !routeTok) return {intent:"when", lang};
  if(isWhen && (reg || routeTok)) return {intent:"track", reg: reg ? reg.replace(/\s/g,"").toUpperCase() : null, route: reg ? null : routeTok, when:true, lang};
  if(isHelp) return {intent:"help", lang};
  const place = clean(raw.replace(/\bat\b|arriving|stop/gi," ").split(/\s+/).filter(w => !["స్టాప్","వద్ద","దగ్గర","स्टॉप","पर"].includes(w)).join(" "));
  if(place) return {intent: isStop ? "stop" : "stop", place, lang};
  return {intent:"help", lang};
}


/* ---------- journeys with one change of bus ---------- */
function findTransfers(g, A, B, opts, L, maxResults=12){
  const now = opts.now, bSet = new Set(B.ids), aSet = new Set(A.ids.filter(i => !bSet.has(i)));
  const days = [-1,0,1,2].map(o => istDay(now, o)), MINCHG = 180, MAXWAIT = 3600;
  // stops reachable from A (first bus) -> [pid, boardPos, alightPos]
  const fromA = new Map();
  for(const a of aSet) for(const [pid,pos] of g.atStop[a]){ const p = g.pat[pid];
    for(let k=pos+1;k<p.s.length && k<pos+60;k++){ const x = p.s[k]; if(aSet.has(x)) continue;
      if(!fromA.has(x)) fromA.set(x, []); const L1 = fromA.get(x); if(!L1.some(e => e[0]===pid)) L1.push([pid,pos,k]); } }
  // stops from which B can be reached (second bus) -> [pid, boardPos, alightPos]
  const toB = new Map();
  for(const b of bSet) for(const [pid,j] of g.atStop[b]){ const p = g.pat[pid];
    for(let k=Math.max(0,j-60);k<j;k++){ const x = p.s[k]; if(!toB.has(x)) toB.set(x, []); const L2 = toB.get(x); if(!L2.some(e => e[0]===pid)) L2.push([pid,k,j]); } }
  const depTimes = new Map();   // pid|pos -> sorted [time, trip]
  const deps = (pid, pos) => { const key = pid+"|"+pos; if(depTimes.has(key)) return depTimes.get(key); const out = [];
    for(const tid of g.patTrips[pid]){ const tr = g.trip[tid]; for(const d of days) if(svcActive(g, tr[4], d)) out.push([d.mid + g.tt[tr[5]+pos], tid, d.mid]); }
    out.sort((a,b)=>a[0]-b[0]); depTimes.set(key, out); return out; };
  const best = new Map();
  for(const [x, legs1] of fromA){ const legs2 = toB.get(x); if(!legs2) continue;
    for(const [p1,b1,a1] of legs1) for(const [p2,b2,a2] of legs2){ if(g.pat[p1].r === g.pat[p2].r) continue;
      for(const [d1, t1, m1] of deps(p1, b1)){ if(d1 < opts.from || d1 > opts.to) continue;
        const arrX = m1 + g.tt[g.trip[t1][5]+a1];
        const list2 = deps(p2, b2); let lo = 0, hi = list2.length;
        while(lo < hi){ const mid = (lo+hi)>>1; if(list2[mid][0] < arrX + MINCHG) lo = mid+1; else hi = mid; }
        if(lo >= list2.length || list2[lo][0] > arrX + MAXWAIT) continue;
        const [d2, t2, m2] = list2[lo], arrB = m2 + g.tt[g.trip[t2][5]+a2];
        const key = t1; const cur = best.get(key);
        const l1 = makeResult(g,t1,b1,a1,d1,arrX,L,now), l2 = makeResult(g,t2,b2,a2,d2,arrB,L,now);
        if(!plausible(l1) || !plausible(l2)) continue;
        if(!cur || arrB < cur.arr) best.set(key, {legs:[l1, l2], dep:d1, arr:arrB, change:g.sname[x], wait:d2-arrX});
      } } }
  // keep the best few: earliest arrival for each departure, no journey that is strictly worse than another
  const all = [...best.values()].sort((a,b)=>a.arr-b.arr || b.dep-a.dep);
  const out = []; let lastDep = -1;
  for(const j of all.sort((a,b)=>a.dep-b.dep)){ if(out.some(o => o.arr <= j.arr && o.dep >= j.dep)) continue; out.push(j); if(out.length >= maxResults) break; }
  return out.map(j => ({...j, dur:j.arr-j.dep, km:j.legs[0].km + j.legs[1].km, transfer:true}));
}
/* Will a delay on the first bus make you miss the second? */
function connectionRisk(j){ const d = j.legs[0].delay; if(d == null) return null; const slack = j.wait - d; return slack < 60 ? "missed" : slack < 300 ? "tight" : "ok"; }

/* ---------- recommendations among results ---------- */
function recommend(list, fareOf){
  const tags = new Map(); if(!list.length) return tags;
  const by = (f, name) => { let b = null; for(const x of list){ const v = f(x); if(v == null) continue; if(!b || v < b.v) b = {x, v}; } if(b) (tags.get(b.x) || tags.set(b.x, []).get(b.x)).push(name); };
  by(x => x.arr, "earliestArr"); by(x => x.dur, "fastest"); if(fareOf) by(x => fareOf(x), "cheapest");
  return tags;
}

/* ---------- carbon: grams of CO2 per passenger-km (TERI, Delhi per-passenger emission study) ---------- */
const CO2_G_PER_PKM = {bus:29.48, car:87.73, twoWheeler:41.29, auto:64.10};
const co2Saved = km => ({car: km*(CO2_G_PER_PKM.car-CO2_G_PER_PKM.bus)/1000, twoWheeler: km*(CO2_G_PER_PKM.twoWheeler-CO2_G_PER_PKM.bus)/1000, bus: km*CO2_G_PER_PKM.bus/1000});

/* ---------- nearby live buses ---------- */
function nearbyVehicles(L, lat, lon, rKm=2, now=Date.now()/1000){
  if(!L) return []; return L.V.filter(v => now - v.ts <= HIDE_S).map(v => ({...v, d:km(lat,lon,v.lat,v.lon)})).filter(v => v.d <= rKm).sort((a,b)=>a.d-b.d);
}
const compass = deg => deg == null || isNaN(deg) ? null : ["N","NE","E","SE","S","SW","W","NW"][Math.round(((deg%360)+360)%360/45)%8];
/* A "place" around a GPS position: stops within walking distance */
function gpsPlace(g, lat, lon, rKm=0.8){
  const ids = []; for(let i=0;i<g.sid.length;i++) if(Math.abs(g.slat[i]-lat) < 0.012 && km(lat,lon,g.slat[i],g.slon[i]) <= rKm) ids.push(i);
  return {name:"My location", kind:"gps", ids, lat, lon};
}

if(typeof module !== "undefined") module.exports = {mergeGTFS, toSnapshot, fromSnapshot, NETS, CITIES, PROVIDERS, STOP_ALIASES, norm, km, istDay, zipEntries, eachRow, parseGTFS, indexGTFS, svcActive,
  busType, isAC, routeName, cityPlace, widenStop, findCity, searchStops, suggest, resolvePlace, pickNetwork, parseLive, tripLive,
  findBuses, plausible, routeExists, networksFor, didYouMean, tokenMatch, findTransfers, connectionRisk, recommend, co2Saved, CO2_G_PER_PKM, nearbyVehicles, compass, gpsPlace, placeName, stopDepartures, stopRoutes, searchRoutes, runningTrips, tripDetail, crowdLevel, detectLang, parseIntent, LIVE_S, HIDE_S, LATE_S};
