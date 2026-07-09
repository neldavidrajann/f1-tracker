/* =========================================================================
   F1 2026 Season Tracker — front-end
   All data comes from this VM's proxy (same-origin), so no CORS / keys.
   Endpoints:
     /api/ergast/f1/current.json                        -> full schedule
     /api/ergast/f1/current/driverStandings.json       -> drivers
     /api/ergast/f1/current/constructorStandings.json  -> constructors
     /api/ergast/f1/current/last/results.json          -> last race results
     /api/news                                          -> BBC F1 RSS (XML)
     /api/wiki?q=...                                    -> Wikimedia images (JSON)
   ========================================================================= */
"use strict";

const TEAM_COLORS = {
  mercedes:"#00d7b6", ferrari:"#e8002d", red_bull:"#3671ff", redbull:"#3671ff",
  mclaren:"#ff8000", aston_martin:"#229971", alpine:"#ff87bc", williams:"#64c4ff",
  sauber:"#52e252", kick_sauber:"#52e252", haas:"#b6babd", rb:"#6692ff",
  alphatauri:"#6692ff", racing_bulls:"#6692ff", toro_rosso:"#6692ff"
};
const teamColor = (id) => TEAM_COLORS[(id||"").toLowerCase()] || "#9aa3b2";
const flag = (nat) => {
  const m = {British:"🇬🇧",German:"🇩🇪",Dutch:"🇳🇱",Monégasque:"🇲🇨",Monegasque:"🇲🇨",
    Spanish:"🇪🇸",French:"🇫🇷",Italian:"🇮🇹",Australian:"🇦🇺",Finnish:"🇫🇮",Mexican:"🇲🇽",
    Canadian:"🇨🇦",Japanese:"🇯🇵",Thai:"🇹🇭",Danish:"🇩🇰",American:"🇺🇸",Brazilian:"🇧🇷",
    Austrian:"🇦🇹","New Zealander":"🇳🇿",Argentine:"🇦🇷",Swiss:"🇨🇭",Belgian:"🇧🇪",Polish:"🇵🇱",
    Chinese:"🇨🇳",Russian:"🇷🇺",Swedish:"🇸🇪",Portuguese:"🇵🇹"};
  return m[nat] || "🏁";
};
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const e=document.createElement(tag); if(cls)e.className=cls; if(html!=null)e.innerHTML=html; return e; };
const fmtDate = (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
const toast = (msg) => { const t=$("#toast"); t.textContent=msg; t.classList.add("show");
  clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove("show"),2600); };

/* ---- data cache ---- */
const DATA = { schedule:null, drivers:null, constructors:null, last:null, news:null };

async function api(path){
  const r = await fetch(path, {cache:"no-store"});
  if(!r.ok) throw new Error(path+" -> "+r.status);
  const ct = r.headers.get("content-type") || "";
  return ct.includes("xml") ? r.text() : r.json();
}

/* =========================================================================
   Parsing helpers
   ========================================================================= */
function raceDateTime(race){
  // ergast: date "2026-03-08", time "04:00:00Z" (optional, UTC)
  const t = race.time ? race.time.replace("Z","") : "00:00:00";
  return new Date(race.date + "T" + t + "Z");
}
function seasonNow(schedule){
  // find index of "last completed" round = the round of the most recent past race
  const now = Date.now();
  const races = schedule.MRData.RaceTable.Races;
  let lastIdx = -1, nextIdx = -1;
  races.forEach((r,i)=>{
    if (raceDateTime(r).getTime() < now) lastIdx = i;
    else if (nextIdx === -1 && lastIdx !== -1) nextIdx = i;
  });
  if (nextIdx === -1) nextIdx = (lastIdx+1 < races.length) ? lastIdx+1 : -1;
  return { races, lastIdx, nextIdx };
}

/* =========================================================================
   HOME
   ========================================================================= */
function renderHome(){
  const {races, lastIdx, nextIdx} = seasonNow(DATA.schedule);
  // next race
  const next = nextIdx>=0 ? races[nextIdx] : races[races.length-1];
  $("#nextRaceName").textContent = next.raceName;
  $("#nextCircuit").textContent = next.Circuit.circuitName + " · " + next.Circuit.Location.locality + ", " + next.Circuit.Location.country;
  const d = raceDateTime(next);
  $("#nextMeta").innerHTML =
    `<span class="chip">📅 ${fmtDate(d)} ${d.getFullYear()}</span>`+
    `<span class="chip">🕒 ${d.toUTCString().slice(17,22)} UTC</span>`+
    `<span class="chip">🏁 Round ${next.round}/${races.length}</span>`;
  $("#nextWiki").href = next.url || "#";
  $("#cdFlag").textContent = (nextIdx>=0) ? "LIGHTS OUT IN" : "SEASON COMPLETE";

  // quick cards
  const ds = DATA.drivers.MRData.StandingsTable.StandingsLists[0];
  const cs = DATA.constructors.MRData.StandingsTable.StandingsLists[0];
  const lead = ds.DriverStandings[0], team = cs.ConstructorStandings[0];
  $("#qLeaderName").textContent = lead.Driver.givenName + " " + lead.Driver.familyName;
  $("#qLeaderPts").textContent = lead.points + " pts · " + lead.wins + " wins";
  $("#qTeamName").textContent = team.Constructor.name;
  $("#qTeamPts").textContent = team.points + " pts";
  $("#qRoundVal").textContent = (lastIdx+1) + " / " + races.length;
  $("#qRoundSub").textContent = "rounds done";
  if (DATA.last && DATA.last.MRData.RaceTable.Races[0]){
    const lr = DATA.last.MRData.RaceTable.Races[0];
    const w = lr.Results[0];
    $("#qLastName").textContent = w.Driver.givenName + " " + w.Driver.familyName;
    $("#qLastRace").textContent = lr.raceName + " (" + lr.date + ")";
  }

  // home news (top 4)
  const items = parseNews(DATA.news).slice(0,4);
  const wrap = $("#homeNews"); wrap.innerHTML="";
  items.forEach(it=> wrap.appendChild(newsCard(it)));

  startCountdown(raceDateTime(next));
}

let cdTimer=null;
function startCountdown(target){
  clearInterval(cdTimer);
  const tick = ()=>{
    let diff = Math.max(0, target.getTime() - Date.now());
    const d = Math.floor(diff/86400000); diff -= d*86400000;
    const h = Math.floor(diff/3600000); diff -= h*3600000;
    const m = Math.floor(diff/60000); diff -= m*60000;
    const s = Math.floor(diff/1000);
    $("#cdD").textContent = String(d).padStart(2,"0");
    $("#cdH").textContent = String(h).padStart(2,"0");
    $("#cdM").textContent = String(m).padStart(2,"0");
    $("#cdS").textContent = String(s).padStart(2,"0");
  };
  tick(); cdTimer = setInterval(tick, 1000);
}

/* =========================================================================
   STANDINGS
   ========================================================================= */
let standKind = "drivers";
function renderStandings(){
  const list = $("#standingsList"); list.innerHTML="";
  if (standKind==="drivers"){
    const arr = DATA.drivers.MRData.StandingsTable.StandingsLists[0].DriverStandings;
    arr.forEach(s=>{
      const li = el("li", "srow p"+s.position);
      const c = s.Constructors[0];
      li.innerHTML =
        `<div class="pos">${s.position}</div>`+
        `<div class="bar" style="background:${teamColor(c.constructorId)}"></div>`+
        `<div class="who"><span class="nm">${flag(s.Driver.nationality)} ${s.Driver.givenName} ${s.Driver.familyName}</span>`+
        `<span class="tm">${c.name} · #${s.Driver.permanentNumber||"–"}</span></div>`+
        `<div><div class="pts">${s.points}<small>PTS</small></div><div class="wins">${s.wins} wins</div></div>`;
      list.appendChild(li);
    });
  } else {
    const arr = DATA.constructors.MRData.StandingsTable.StandingsLists[0].ConstructorStandings;
    arr.forEach(s=>{
      const li = el("li", "srow p"+s.position);
      const c = s.Constructor;
      li.innerHTML =
        `<div class="pos">${s.position}</div>`+
        `<div class="bar" style="background:${teamColor(c.constructorId)}"></div>`+
        `<div class="who"><span class="nm">${c.name}</span><span class="tm">${c.nationality||""}</span></div>`+
        `<div><div class="pts">${s.points}<small>PTS</small></div><div class="wins">${s.wins} wins</div></div>`;
      list.appendChild(li);
    });
  }
}

/* =========================================================================
   SCHEDULE
   ========================================================================= */
function renderSchedule(){
  const {races, lastIdx, nextIdx} = seasonNow(DATA.schedule);
  const wrap = $("#scheduleList"); wrap.innerHTML="";
  const now = Date.now();
  races.forEach((r,i)=>{
    const d = raceDateTime(r);
    const isNext = i===nextIdx, isDone = i<=lastIdx;
    const div = el("div","race"+(isDone?" done":"")+(isNext?" next":""));
    let badge = "";
    if (isNext) badge = `<span class="badge">NEXT</span>`;
    else if (isDone) badge = `<span class="badge">DONE</span>`;
    div.innerHTML =
      `<div class="rnd">R${r.round}</div>`+
      `<div class="rname">${r.raceName}</div>`+
      `<div class="rcirc">${r.Circuit.circuitName}</div>`+
      `<div class="rdate">📅 ${fmtDate(d)} ${d.getFullYear()} ${badge}</div>`;
    wrap.appendChild(div);
  });
}

/* =========================================================================
   LAST RACE RESULTS
   ========================================================================= */
function renderResults(){
  const race = DATA.last.MRData.RaceTable.Races[0];
  if(!race){ $("#resultsTitle").textContent="No race data yet"; return; }
  $("#resultsTitle").textContent = race.raceName + " · " + race.date;
  const res = race.Results;
  // podium
  const pod = $("#podium"); pod.innerHTML="";
  const order = [1,0,2]; // display 2nd,1st,3rd
  order.forEach(k=>{
    const r = res[k]; if(!r) return;
    const box = el("div","pbox p"+(k+1));
    box.innerHTML = `<div class="pmedal">${["GOLD","SILVER","BRONZE"][k]} · P${k+1}</div>`+
      `<div class="pnm">${r.Driver.givenName} ${r.Driver.familyName}</div>`+
      `<div class="ptm">${r.Constructor.name}</div>`;
    pod.appendChild(box);
  });
  // table
  const tbl = $("#resultsTable");
  tbl.innerHTML = `<thead><tr><th>Pos</th><th>Driver</th><th>Team</th><th>Grid</th><th>Time / Status</th><th style="text-align:right">Pts</th></tr></thead><tbody></tbody>`;
  const tb = tbl.querySelector("tbody");
  res.forEach(r=>{
    const tr = el("tr");
    tr.innerHTML =
      `<td class="rp">${r.position}</td>`+
      `<td>${flag(r.Driver.nationality)} <b>${r.Driver.familyName}</b></td>`+
      `<td class="rtm">${r.Constructor.name}</td>`+
      `<td class="rtm">P${r.grid}</td>`+
      `<td class="rtm">${r.Time? r.Time.time : r.status}</td>`+
      `<td class="rpts">${r.points||0}</td>`;
    tb.appendChild(tr);
  });
}

/* =========================================================================
   NEWS (BBC RSS)
   ========================================================================= */
function parseNews(xmlText){
  const items = [...xmlText.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m=>m[1]);
  return items.map(it=>{
    const g = (re)=> (it.match(re)||[])[1]||"";
    let title = g(/<title>([\s\S]*?)<\/title>/).replace(/<!\[CDATA\[(.*?)\]\]>/s,"$1").trim();
    let link  = g(/<link>([\s\S]*?)<\/link>/).replace(/&amp;/g,"&").trim();
    let desc  = g(/<description>([\s\S]*?)<\/description>/).replace(/<!\[CDATA\[(.*?)\]\]>/s,"$1").trim();
    let img   = "";
    const thumb = it.match(/<media:thumbnail[^>]*url="([^"]+)"/) || it.match(/<enclosure[^>]*url="([^"]+)"[^>]*type="image/);
    if (thumb) img = thumb[1];
    const date = g(/<pubDate>([\s\S]*?)<\/pubDate>/);
    return {title, link, desc, img, date};
  }).filter(n=>n.title);
}
function newsCard(it){
  const c = el("a","ncard"+(it.img?"":" nocov"));
  c.href = it.link; c.target="_blank"; c.rel="noopener";
  c.innerHTML = (it.img?`<img src="${it.img}" loading="lazy" alt="" onerror="this.style.display='none'">`:"")+
    `<div class="nbody"><div class="ntitle">${it.title}</div>`+
    `<div class="nsrc">${it.date? new Date(it.date).toLocaleDateString() : "BBC Sport"}</div></div>`;
  return c;
}
function renderNews(){
  const items = parseNews(DATA.news);
  const grid = $("#newsGrid"); grid.innerHTML="";
  items.forEach(it=> grid.appendChild(newsCard(it)));
}

/* =========================================================================
   GALLERY (Wikimedia)
   ========================================================================= */
async function loadGallery(q){
  const gal = $("#gallery");
  gal.innerHTML = `<div class="skeleton" style="height:200px"></div>`.repeat(6);
  try{
    const j = await api("/api/wiki?q="+encodeURIComponent(q));
    const pages = j.query ? Object.values(j.query.pages) : [];
    gal.innerHTML="";
    let shown = 0;
    // Prefer real photos (jpg/png) over vector maps/diagrams (svg)
    const ranked = pages
      .filter(p => p.imageinfo && p.imageinfo[0])
      .sort((a,b)=> (a.title.toLowerCase().endsWith(".svg")?1:0) - (b.title.toLowerCase().endsWith(".svg")?1:0));
    ranked.forEach(p=>{
      if (p.title.toLowerCase().endsWith(".svg")) return; // skip world-map diagrams
      const ii = p.imageinfo[0];
      const url = ii.thumburl || ii.url;
      const a = el("a","gimg");
      a.href = url; a.target="_blank"; a.rel="noopener";
      a.innerHTML = `<img src="${url}" loading="lazy" alt="${p.title}" onerror="this.parentNode.style.display='none'">`+
        `<div class="gcap">${p.title.replace(/^(File|Image):/,"").replace(/\.(jpg|jpeg|png|JPG|PNG)$/,"")}</div>`;
      gal.appendChild(a); shown++;
    });
    if(!gal.children.length) gal.innerHTML = `<p style="color:var(--muted)">No images found. Try another search.</p>`;
  }catch(e){ gal.innerHTML = `<p style="color:var(--red2)">Gallery failed to load: ${e.message}</p>`; }
}

/* =========================================================================
   TABS + loading
   ========================================================================= */
function showTab(name){
  $$(".tabpane").forEach(p=>p.classList.remove("active"));
  $("#tab-"+name).classList.add("active");
  $$(".tab").forEach(t=>t.classList.toggle("active", t.dataset.tab===name));
  if (name==="gallery" && !$("#gallery").dataset.loaded){
    $("#gallery").dataset.loaded="1";
    loadGallery($("#wikiQ").value || "Formula One 2026");
  }
  if (name==="replay" && typeof window.renderReplay === "function"){
    window.renderReplay();
  }
  if (name==="news" && !DATA.news) {/* shouldn't happen, loaded upfront */}
}

async function loadAll(){
  const rb = $("#refreshBtn"); rb.classList.add("spin");
  try{
    const [schedule, drivers, constructors, last, news] = await Promise.all([
      api("/api/ergast/f1/current.json"),
      api("/api/ergast/f1/current/driverStandings.json"),
      api("/api/ergast/f1/current/constructorStandings.json"),
      api("/api/ergast/f1/current/last/results.json"),
      api("/api/news")
    ]);
    DATA.schedule=schedule; DATA.drivers=drivers; DATA.constructors=constructors;
    DATA.last=last; DATA.news=news;
    $("#seasonYear").textContent = schedule.MRData.RaceTable.season || "2026";
    renderHome(); renderStandings(); renderSchedule(); renderResults(); renderNews();
    $("#updated").textContent = "Updated " + new Date().toLocaleTimeString();
    toast("Data refreshed");
  }catch(e){
    toast("Couldn't load data: "+e.message);
    console.error(e);
  }finally{ rb.classList.remove("spin"); }
}

/* =========================================================================
   Init
   ========================================================================= */
function init(){
  $$(".tab").forEach(t=> t.addEventListener("click", ()=>showTab(t.dataset.tab)));
  $$("[data-jump]").forEach(b=> b.addEventListener("click", ()=>showTab(b.dataset.jump)));
  $("#standToggle").addEventListener("click", e=>{
    const b = e.target.closest(".tg"); if(!b) return;
    standKind = b.dataset.kind;
    $$("#standToggle .tg").forEach(x=>x.classList.toggle("active", x===b));
    renderStandings();
  });
  $("#refreshBtn").addEventListener("click", loadAll);
  $("#wikiForm").addEventListener("submit", e=>{
    e.preventDefault();
    delete $("#gallery").dataset.loaded;
    loadGallery($("#wikiQ").value || "Formula One");
    showTab("gallery");
  });
  loadAll();
}
document.addEventListener("DOMContentLoaded", init);
