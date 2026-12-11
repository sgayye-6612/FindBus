/* Makes the fast-loading timetable the server sends: server/static/data/<network>.json.gz
   Usage (Node 18+):  node frontend/tools/snapshot.cjs tgsrtc
   Downloads the official GTFS (and Hyderabad Metro for Telangana) from the reclaim.city mirror, parses it with
   the same code the app uses, and writes a gzip file about 6x smaller than the original zip. */
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const src = ["core.js", "planner.js"].map(f => fs.readFileSync(path.join(__dirname, "..", f), "utf8")).join("\n");
const mod = {exports:{}}; new Function("module", "require", src)(mod, require); const C = mod.exports;
const EXTRAS = {tgsrtc:[{tag:"hmr", mode:"metro", url:"https://maps.reclaim.city/gtfs/hyderabad-india-metro.zip", local:"telangana/hyderabad/metro.zip"}]};
const MAIN = {tgsrtc:{url:"https://maps.reclaim.city/gtfs/tgsrtc.zip", local:"telangana/tgsrtc.zip"}, apsrtc:{url:"https://maps.reclaim.city/gtfs/apsrtc.zip", local:"andhra-pradesh/apsrtc.zip"}};
async function get(src){ const dir = process.env.GTFS_DIR;
  if(dir && fs.existsSync(path.join(dir, src.local))){ const b = fs.readFileSync(path.join(dir, src.local)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  const r = await fetch(src.url); if(!r.ok) throw new Error(`${src.url}: HTTP ${r.status}`); return await r.arrayBuffer(); }
(async () => {
  const net = process.argv[2] || "tgsrtc"; if(!MAIN[net]) throw new Error("unknown network " + net);
  const g = await C.parseGTFS(await get(MAIN[net]));
  for(const x of EXTRAS[net] || []) C.mergeGTFS(g, await C.parseGTFS(await get(x)), x.tag, x.mode);
  g.saved = Date.now();
  const out = path.join(__dirname, "..", "..", "server", "static", "data"); fs.mkdirSync(out, {recursive:true});
  const gz = zlib.gzipSync(JSON.stringify(C.toSnapshot(g)), {level:9}); fs.writeFileSync(path.join(out, net + ".json.gz"), gz);
  console.log(`${net}: ${g.sid.length} stops, ${Object.keys(g.trip).length} trips → ${(gz.length/1e6).toFixed(1)} MB`);
})().catch(e => { console.error(e.message); process.exit(1); });
