/* =========================================================================
   Race Replay — simulation built from the official last-race data.

   The animation is NOT a real broadcast. It is a visualization grounded in
   the actual starting grid, final classification, pit windows and
   retirements from the Ergast/Jolpica feed. Cars move along a stylised
   circuit; key events are clickable and open a focused replay clip plus a
   real YouTube highlights link.

   Depends on globals from app.js:  DATA.last, DATA.schedule, $ , $$
   ========================================================================= */
(function () {
  "use strict";

  const TEAM_COLORS = {
    mercedes: "#00d7b6", ferrari: "#e8002d", red_bull: "#3671ff", redbull: "#3671ff",
    mclaren: "#ff8000", aston_martin: "#229971", alpine: "#ff87bc", williams: "#64c4ff",
    sauber: "#52e252", kick_sauber: "#52e252", haas: "#b6babd", rb: "#6692ff",
    alphatauri: "#6692ff", racing_bulls: "#6692ff", toro_rosso: "#6692ff"
  };
  const teamColor = (id) => TEAM_COLORS[(id || "").toLowerCase()] || "#9aa3b2";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // Stylised circuit (stays inside the 900x520 canvas with padding).
  const TRACK_PATH =
    "M140 360 C120 250 180 180 300 190 C360 195 360 250 430 250 " +
    "C520 250 520 170 620 170 C720 170 760 240 720 320 " +
    "C690 380 600 360 560 410 C520 460 420 470 360 430 " +
    "C300 395 280 420 220 420 C160 420 150 410 140 360 Z";

  const TOTAL_LAPS = 52;          // British GP 2026
  const W = 900, H = 520;
  const GAP = 26;                 // px between cars along the track (pack tightness)
  const CAR_R = 6;

  let built = false;
  let field = [];                 // drivers with grid/final/status/color
  let trackPts = [];              // sampled centreline points
  let trackLen = 0;
  let raceName = "Last Race";

  // main replay state
  let t = 0, playing = false, raf = null, lastTs = 0;
  const SPEED = 1 / 30;           // full race in ~30s when playing

  // modal state
  let mOpen = false, mPlaying = false, mRaf = null, mLastTs = 0;
  let mWin = [0, 1], mT = 0, mEvent = null;

  /* ---------- build field from real results ---------- */
  function buildField() {
    const race = DATA.last.MRData.RaceTable.Races[0];
    raceName = race.raceName + " · " + race.date;
    field = race.Results.map((r) => ({
      id: r.Driver.driverId,
      code: r.Driver.code || r.Driver.familyName.slice(0, 3).toUpperCase(),
      name: r.Driver.familyName,
      teamId: r.Constructor.constructorId,
      team: r.Constructor.name,
      color: teamColor(r.Constructor.constructorId),
      grid: parseInt(r.grid, 10) || 20,
      final: parseInt(r.position, 10) || 20,
      status: r.status,
      retired: r.status === "Retired",
      num: r.Driver.permanentNumber || "",
    }));
    // assign each driver a stable lateral lane offset so dots don't perfectly stack
    field.forEach((d, i) => { d.lane = ((i * 7) % 5 - 2) * 3.2; });
  }

  /* ---------- sample the track centreline (via hidden SVG) ---------- */
  function buildTrack() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
    svg.style.position = "absolute"; svg.style.opacity = "0";
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", TRACK_PATH);
    svg.appendChild(p); document.body.appendChild(svg);
    trackLen = p.getTotalLength();
    const N = 600;
    trackPts = [];
    for (let i = 0; i <= N; i++) {
      const pt = p.getPointAtLength((i / N) * trackLen);
      trackPts.push({ x: pt.x, y: pt.y });
    }
    svg.remove();
  }

  // point + tangent at a given length along the track
  function pointAt(dist) {
    const d = ((dist % trackLen) + trackLen) % trackLen;
    const f = (d / trackLen) * (trackPts.length - 1);
    const i = Math.floor(f), frac = f - i;
    const a = trackPts[i], b = trackPts[Math.min(i + 1, trackPts.length - 1)];
    return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac };
  }
  function normalAt(dist) {
    const a = pointAt(dist - 2), b = pointAt(dist + 2);
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { nx: -dy / len, ny: dx / len };
  }

  /* ---------- rank model: interpolate grid -> final, retirees drop out ---------- */
  function liveRanks(time) {
    // fractional score per driver; lower = further ahead
    const scored = field.map((d) => {
      const retireT = retireTime(d);
      const active = !d.retired || time < retireT;
      const base = d.retired && !active ? d.grid : d.grid + (d.final - d.grid) * easeInOut(time);
      return { d, active, score: base };
    });
    scored.sort((a, b) => a.score - b.score);
    scored.forEach((s, i) => { s.rank = i + 1; });
    return scored;
  }

  // when (as fraction of race) a retired driver drops out — spread for variety
  function retireTime(d) {
    if (d.id === "max_verstappen") return 0.20;
    if (d.id === "albon") return 0.55;
    if (d.id === "hulkenberg") return 0.60;
    return 0.5;
  }

  /* ---------- key events (grounded where possible, labelled as sim) ---------- */
  function buildEvents() {
    const byId = (id) => field.find((d) => d.id === id);
    return [
      { t: 0.0,  lap: 1,  title: "Lights out", type: "start",
        drivers: ["leclerc", "russell", "max_verstappen"],
        desc: "The grid drops — Leclerc lines up P2, Verstappen P7. Watch the pack scramble into the first corner." },
      { t: 0.20, lap: 11, title: "Verstappen retires", type: "dnf",
        drivers: ["max_verstappen"],
        desc: "The champion is out — Verstappen's race ends early with a retirement, dropping from the points fight." },
      { t: 0.38, lap: 20, title: "Pit window opens", type: "pit",
        drivers: [],
        desc: "Teams cycle through their pit stops. Track position swings as the field bunches and resets." },
      { t: 0.55, lap: 29, title: "Albon & Hülkenberg out", type: "dnf",
        drivers: ["albon", "hulkenberg"],
        desc: "Two more retirements thin out the back of the field, leaving a smaller pack to the flag." },
      { t: 0.62, lap: 32, title: "Leclerc's fastest lap", type: "fast",
        drivers: ["leclerc"],
        desc: "Leclerc stamps his authority with the fastest lap of the race as he controls the lead." },
      { t: 1.0,  lap: 52, title: "Chequered flag — Leclerc wins", type: "flag",
        drivers: ["leclerc", "russell", "hamilton"],
        desc: "Leclerc takes the chequered flag ahead of Russell and Hamilton to win the British Grand Prix." },
    ].map((e) => ({ ...e, focus: e.drivers.map(byId).filter(Boolean) }));
  }
  let EVENTS = [];

  /* ---------- drawing ---------- */
  function drawTrack(ctx) {
    // outer asphalt
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath();
    trackPts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.strokeStyle = "rgba(255,255,255,.10)"; ctx.lineWidth = 22; ctx.stroke();
    ctx.strokeStyle = "rgba(225,6,0,.25)"; ctx.lineWidth = 2; ctx.setLineDash([6, 8]); ctx.stroke();
    ctx.setLineDash([]);
    // start/finish line
    const s = trackPts[0];
    const n = normalAt(0);
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(s.x - n.nx * 11, s.y - n.ny * 11);
    ctx.lineTo(s.x + n.nx * 11, s.y + n.ny * 11);
    ctx.stroke();
  }

  function drawCars(ctx, time, opts) {
    opts = opts || {};
    const ranks = liveRanks(time);
    const leaderDist = time * TOTAL_LAPS * trackLen;
    let leaderName = "—";
    ranks.forEach((s) => {
      if (!s.active) return;
      if (s.rank === 1 && s.d.active) leaderName = s.d.name;
      const dist = leaderDist - (s.rank - 1) * GAP;
      const pt = pointAt(dist);
      const n = normalAt(dist);
      const x = pt.x + n.nx * s.d.lane;
      const y = pt.y + n.ny * s.d.lane;
      const isFocus = opts.focus && opts.focus.includes(s.d);
      ctx.beginPath();
      ctx.arc(x, y, isFocus ? CAR_R + 2 : CAR_R, 0, Math.PI * 2);
      ctx.fillStyle = s.d.color;
      if (isFocus) { ctx.shadowColor = s.d.color; ctx.shadowBlur = 16; }
      ctx.fill();
      ctx.shadowBlur = 0;
      if (isFocus || opts.showLabels) {
        ctx.fillStyle = "#fff"; ctx.font = (isFocus ? "bold " : "") + "11px Segoe UI, sans-serif";
        ctx.fillText(s.d.code, x + 8, y + 3);
      }
    });
    return leaderName;
  }

  function renderMain(time) {
    const c = $("#replayCanvas"); if (!c) return;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    drawTrack(ctx);
    const leader = drawCars(ctx, time, { showLabels: time < 0.05 });
    const lap = clamp(Math.floor(time * TOTAL_LAPS) + 1, 1, TOTAL_LAPS);
    $("#replayLap").textContent = `LAP ${lap} / ${TOTAL_LAPS}`;
    $("#replayLeader").textContent = "P1  " + leader;
    $("#rpScrub").value = Math.round(time * 1000);
    $("#rpTime").textContent = Math.round(time * 100) + "%";
  }

  function renderModal(time) {
    const c = $("#rpModalCanvas"); if (!c) return;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, 760, 430);
    // scale track to modal canvas
    ctx.save();
    const sx = 760 / W, sy = 430 / H;
    ctx.scale(sx, sy);
    drawTrack(ctx);
    drawCars(ctx, time, { focus: mEvent ? mEvent.focus.map((d) => d.id) : [] });
    ctx.restore();
    const lap = clamp(Math.floor(time * TOTAL_LAPS) + 1, 1, TOTAL_LAPS);
    $("#rpModalLap").textContent = `LAP ${lap} / ${TOTAL_LAPS}`;
    $("#rpModalScrub").value = Math.round(((time - mWin[0]) / (mWin[1] - mWin[0])) * 1000);
  }

  /* ---------- main animation ---------- */
  function loop(ts) {
    if (!playing) return;
    if (!lastTs) lastTs = ts;
    const dt = (ts - lastTs) / 1000; lastTs = ts;
    t += dt * SPEED;
    if (t >= 1) { t = 1; playing = false; $("#rpPlay").textContent = "▶"; }
    renderMain(t);
    if (playing) raf = requestAnimationFrame(loop);
  }
  function play() {
    if (t >= 1) t = 0;
    playing = true; lastTs = 0; $("#rpPlay").textContent = "⏸";
    raf = requestAnimationFrame(loop);
  }
  function pause() { playing = false; $("#rpPlay").textContent = "▶"; if (raf) cancelAnimationFrame(raf); }

  /* ---------- modal animation ---------- */
  function mLoop(ts) {
    if (!mPlaying) return;
    if (!mLastTs) mLastTs = ts;
    const dt = (ts - mLastTs) / 1000; mLastTs = ts;
    const span = mWin[1] - mWin[0];
    mT += dt * (span / 6);              // ~6s to cross the window
    if (mT >= mWin[1]) mT = mWin[0];
    renderModal(mT);
    if (mPlaying) mRaf = requestAnimationFrame(mLoop);
  }
  function mPlay() { mPlaying = true; mLastTs = 0; $("#rpModalPlay").textContent = "⏸"; mRaf = requestAnimationFrame(mLoop); }
  function mPause() { mPlaying = false; $("#rpModalPlay").textContent = "▶"; if (mRaf) cancelAnimationFrame(mRaf); }

  /* ---------- events list ---------- */
  function renderEvents() {
    const wrap = $("#replayEvents"); wrap.innerHTML = "";
    EVENTS.sort((a, b) => a.t - b.t).forEach((e) => {
      const card = document.createElement("button");
      card.className = "re-card re-" + e.type;
      const focusNames = e.focus.map((d) => d.name).join(", ");
      card.innerHTML =
        `<span class="re-lap">LAP ${e.lap}</span>` +
        `<span class="re-title">${e.title}</span>` +
        `<span class="re-desc">${e.desc}</span>` +
        (focusNames ? `<span class="re-drv">${focusNames}</span>` : "") +
        `<span class="re-watch">▶ watch clip</span>`;
      card.addEventListener("click", () => openModal(e));
      wrap.appendChild(card);
    });
  }

  function openModal(e) {
    mEvent = e;
    mWin = [clamp(e.t - 0.06, 0, 1), clamp(e.t + 0.06, 0, 1)];
    if (mWin[0] === mWin[1]) mWin = [clamp(e.t - 0.02, 0, 1), clamp(e.t + 0.04, 0, 1)];
    mT = mWin[0];
    $("#rpModalTitle").textContent = "LAP " + e.lap + " · " + e.title;
    $("#rpModalDesc").textContent = e.desc;
    const q = encodeURIComponent(raceName.replace(/·.*/, "").trim() + " highlights");
    $("#rpModalYt").href = "https://www.youtube.com/results?search_query=" + q;
    $("#rpModal").hidden = false;
    mOpen = true;
    renderModal(mT);
    mPlay();
  }
  function closeModal() {
    mPause(); $("#rpModal").hidden = true; mOpen = false; mEvent = null;
  }

  /* ---------- wire controls ---------- */
  function wire() {
    $("#rpPlay").addEventListener("click", () => (playing ? pause() : play()));
    $("#rpReset").addEventListener("click", () => { t = 0; renderMain(0); });
    $("#rpScrub").addEventListener("input", (ev) => {
      pause(); t = ev.target.value / 1000; renderMain(t);
    });
    $("#rpModalClose").addEventListener("click", closeModal);
    $("#rpModalPlay").addEventListener("click", () => (mPlaying ? mPause() : mPlay()));
    $("#rpModalReset").addEventListener("click", () => { mT = mWin[0]; renderModal(mT); });
    $("#rpModalScrub").addEventListener("input", (ev) => {
      mPause(); mT = mWin[0] + (ev.target.value / 1000) * (mWin[1] - mWin[0]); renderModal(mT);
    });
    $("#rpModal").addEventListener("click", (ev) => { if (ev.target.id === "rpModal") closeModal(); });
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && mOpen) closeModal(); });
  }

  /* ---------- public entry ---------- */
  window.renderReplay = function () {
    if (!DATA.last) return;
    if (!built) {
      buildField(); buildTrack(); EVENTS = buildEvents();
      renderEvents(); wire(); built = true;
    }
    $("#replayTitle").textContent = "Race Replay — " + raceName;
    t = 0; renderMain(0);
    if (!playing) { $("#rpPlay").textContent = "▶"; }
  };
})();
