const AU_KM = 149_597_870.7;
const LIGHT_SPEED_KM_S = 299_792.458;
const LIGHT_MINUTES_PER_AU = AU_KM / LIGHT_SPEED_KM_S / 60;
const EARTH_RADIUS_AU = 1.0;
const MARS_RADIUS_AU = 1.52;
const EARTH_YEAR_DAYS = 365.25;
const SYNODIC_PERIOD_DAYS = 780;
const MARS_YEAR_DAYS = 1 / (1 / EARTH_YEAR_DAYS - 1 / SYNODIC_PERIOD_DAYS);
const L4_LEAD_RAD = Math.PI / 3;
const SOLAR_EXCLUSION_DEG = 7;
const SOLAR_WARNING_DEG = 15;
const TCP_TIMEOUT_RTT_MIN = 10;
const RELAY_PENALTY_MIN = 6;
const END_DAY = 780;

const state = {
  day: 0,
  playing: false,
  timerId: null,
  data: []
};

const els = {
  orbitCanvas: document.querySelector("#orbitCanvas"),
  latencyCanvas: document.querySelector("#latencyCanvas"),
  successCanvas: document.querySelector("#successCanvas"),
  daySlider: document.querySelector("#daySlider"),
  dayOutput: document.querySelector("#dayOutput"),
  currentDay: document.querySelector("#currentDay"),
  routeName: document.querySelector("#routeName"),
  blackoutState: document.querySelector("#blackoutState"),
  routeStatus: document.querySelector("#routeStatus"),
  latencyValue: document.querySelector("#latencyValue"),
  rttValue: document.querySelector("#rttValue"),
  tcpValue: document.querySelector("#tcpValue"),
  dtnValue: document.querySelector("#dtnValue"),
  prevBtn: document.querySelector("#prevBtn"),
  playBtn: document.querySelector("#playBtn"),
  nextBtn: document.querySelector("#nextBtn"),
  resetBtn: document.querySelector("#resetBtn")
};

function wrapAngle(angle) {
  return ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
}

function polar(radius, angle, name) {
  return {
    name,
    radius,
    angle: wrapAngle(angle),
    x: radius * Math.cos(angle),
    y: radius * Math.sin(angle)
  };
}

function positionsForDay(day) {
  const earthAngle = (Math.PI * 2 * day) / EARTH_YEAR_DAYS;
  const marsAngle = (Math.PI * 2 * day) / MARS_YEAR_DAYS;
  return {
    Earth: polar(EARTH_RADIUS_AU, earthAngle, "Earth"),
    Mars: polar(MARS_RADIUS_AU, marsAngle, "Mars"),
    L4: polar(EARTH_RADIUS_AU, earthAngle + L4_LEAD_RAD, "L4")
  };
}

function distanceAu(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function lightTimeMinutes(distanceAuValue) {
  return distanceAuValue * LIGHT_MINUTES_PER_AU;
}

function angleBetweenDeg(ax, ay, bx, by) {
  const dot = ax * bx + ay * by;
  const aLen = Math.hypot(ax, ay);
  const bLen = Math.hypot(bx, by);
  if (aLen === 0 || bLen === 0) {
    return 180;
  }
  const cosine = Math.max(-1, Math.min(1, dot / (aLen * bLen)));
  return (Math.acos(cosine) * 180) / Math.PI;
}

function solarElongationDeg(observer, target) {
  return angleBetweenDeg(
    -observer.x,
    -observer.y,
    target.x - observer.x,
    target.y - observer.y
  );
}

function isSolarBlocked(observer, target) {
  return solarElongationDeg(observer, target) <= SOLAR_EXCLUSION_DEG;
}

function solarLossRate(observer, target) {
  const elongation = solarElongationDeg(observer, target);
  if (elongation <= SOLAR_EXCLUSION_DEG) {
    return 1;
  }
  if (elongation >= SOLAR_WARNING_DEG) {
    return 0;
  }
  return (SOLAR_WARNING_DEG - elongation) / (SOLAR_WARNING_DEG - SOLAR_EXCLUSION_DEG);
}

function routeLatencyMinutes(route, positions) {
  let total = 0;
  for (let index = 0; index < route.length - 1; index += 1) {
    total += lightTimeMinutes(distanceAu(positions[route[index]], positions[route[index + 1]]));
  }
  return total;
}

function simulateTcp(directLatency, lossRate, directBlackout) {
  const rtt = directLatency * 2;
  if (directBlackout || rtt > TCP_TIMEOUT_RTT_MIN) {
    return 0;
  }
  return Math.max(0, 100 * (1 - lossRate));
}

function edgeAvailable(positions, start, end) {
  return !isSolarBlocked(positions[start], positions[end]);
}

function simulateDtn(positions) {
  const directAvailable = edgeAvailable(positions, "Earth", "Mars");
  const relayAvailable =
    edgeAvailable(positions, "Earth", "L4") && edgeAvailable(positions, "L4", "Mars");

  const directLatency = routeLatencyMinutes(["Earth", "Mars"], positions);
  const relayLatency = routeLatencyMinutes(["Earth", "L4", "Mars"], positions);
  const relayCost = relayLatency + RELAY_PENALTY_MIN * 2;

  if (directAvailable) {
    return {
      route: ["Earth", "Mars"],
      latency: directLatency,
      success: 100,
      cost: directLatency
    };
  }

  if (relayAvailable) {
    return {
      route: ["Earth", "L4", "Mars"],
      latency: relayLatency,
      success: 100,
      cost: relayCost
    };
  }

  return {
    route: ["Buffer"],
    latency: relayLatency,
    success: 0,
    cost: Infinity
  };
}

function simulateDay(day) {
  const positions = positionsForDay(day);
  const directDistance = distanceAu(positions.Earth, positions.Mars);
  const directLatency = lightTimeMinutes(directDistance);
  const directBlackout = isSolarBlocked(positions.Earth, positions.Mars);
  const lossRate = solarLossRate(positions.Earth, positions.Mars);
  const tcpSuccess = simulateTcp(directLatency, lossRate, directBlackout);
  const dtn = simulateDtn(positions);

  return {
    day,
    positions,
    directDistance,
    directLatency,
    directRtt: directLatency * 2,
    directBlackout,
    lossRate,
    tcpSuccess,
    dtnSuccess: dtn.success,
    dtnLatency: dtn.latency,
    route: dtn.route,
    routeName: dtn.route.join(" -> ")
  };
}

function buildData() {
  state.data = [];
  for (let day = 0; day <= END_DAY; day += 1) {
    state.data.push(simulateDay(day));
  }
}

function resizeCanvasToDisplaySize(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.round(rect.width * dpr));
  const height = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}

function clearCanvas(ctx, width, height) {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fbfcff";
  ctx.fillRect(0, 0, width, height);
}

function orbitToScreen(pos, centerX, centerY, scale) {
  return {
    x: centerX + pos.x * scale,
    y: centerY - pos.y * scale
  };
}

function drawOrbitCanvas(row) {
  const { ctx, width, height } = resizeCanvasToDisplaySize(els.orbitCanvas);
  clearCanvas(ctx, width, height);

  const centerX = width * 0.5;
  const centerY = height * 0.52;
  const scale = Math.min(width, height) / 4.1;

  ctx.lineWidth = 1;
  ctx.strokeStyle = "#d7dfea";
  drawCircle(ctx, centerX, centerY, EARTH_RADIUS_AU * scale);
  ctx.strokeStyle = "#e3d6d0";
  drawCircle(ctx, centerX, centerY, MARS_RADIUS_AU * scale);

  drawSun(ctx, centerX, centerY, scale);

  const route = row.route;
  if (row.directBlackout) {
    drawRouteLine(ctx, row.positions, ["Earth", "Mars"], centerX, centerY, scale, "#b00020", true);
  }
  if (route.length > 1) {
    drawRouteLine(ctx, row.positions, route, centerX, centerY, scale, "#1b1f28", false);
  }

  drawBody(ctx, row.positions.Earth, centerX, centerY, scale, "#2f80ed", 8);
  drawBody(ctx, row.positions.Mars, centerX, centerY, scale, "#c94f35", 8);
  drawBody(ctx, row.positions.L4, centerX, centerY, scale, "#219653", 7);

  drawBodyLabel(ctx, row.positions.Earth, centerX, centerY, scale, "Earth");
  drawBodyLabel(ctx, row.positions.Mars, centerX, centerY, scale, "Mars");
  drawBodyLabel(ctx, row.positions.L4, centerX, centerY, scale, "L4");

  drawDayMarker(ctx, width, height, row);
}

function drawCircle(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
}

function drawSun(ctx, x, y, scale) {
  const radius = Math.max(12, scale * 0.08);
  ctx.beginPath();
  ctx.fillStyle = "#e6a700";
  ctx.strokeStyle = "#8a6400";
  ctx.lineWidth = 2;
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawBody(ctx, pos, centerX, centerY, scale, color, radius) {
  const screen = orbitToScreen(pos, centerX, centerY, scale);
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawBodyLabel(ctx, pos, centerX, centerY, scale, label) {
  const screen = orbitToScreen(pos, centerX, centerY, scale);
  ctx.fillStyle = "#19202a";
  ctx.font = "700 13px Segoe UI, Arial, sans-serif";
  ctx.fillText(label, screen.x + 12, screen.y - 10);
}

function drawRouteLine(ctx, positions, route, centerX, centerY, scale, color, dashed) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = dashed ? 2 : 3;
  ctx.setLineDash(dashed ? [8, 7] : []);
  ctx.beginPath();
  route.forEach((name, index) => {
    const screen = orbitToScreen(positions[name], centerX, centerY, scale);
    if (index === 0) {
      ctx.moveTo(screen.x, screen.y);
    } else {
      ctx.lineTo(screen.x, screen.y);
    }
  });
  ctx.stroke();
  ctx.restore();
}

function drawDayMarker(ctx, width, height, row) {
  const x = 18;
  const y = height - 54;
  ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
  ctx.strokeStyle = "#d9dee7";
  ctx.lineWidth = 1;
  roundRect(ctx, x, y, 210, 36, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = row.directBlackout ? "#b00020" : "#219653";
  ctx.font = "800 13px Segoe UI, Arial, sans-serif";
  ctx.fillText(row.directBlackout ? "Solar blackout active" : "Direct path clear", x + 12, y + 23);
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function drawLatencyChart(row) {
  const { ctx, width, height } = resizeCanvasToDisplaySize(els.latencyCanvas);
  drawChartFrame(ctx, width, height);
  const values = state.data.map((item) => item.directLatency);
  const max = Math.ceil(Math.max(...values) + 2);
  const min = 0;
  const box = chartBox(width, height);

  drawBlackoutBands(ctx, box, height, "rgba(176, 0, 32, 0.10)");
  drawGrid(ctx, box, min, max, "min");
  drawLineSeries(ctx, box, values, min, max, "#2f80ed", 2.4);
  drawCursor(ctx, box, row.day, "#19202a");
  drawAxisLabels(ctx, box, "Mission day", "minutes");
}

function drawSuccessChart(row) {
  const { ctx, width, height } = resizeCanvasToDisplaySize(els.successCanvas);
  drawChartFrame(ctx, width, height);
  const tcpValues = state.data.map((item) => item.tcpSuccess);
  const dtnValues = state.data.map((item) => item.dtnSuccess);
  const box = chartBox(width, height);

  drawBlackoutBands(ctx, box, height, "rgba(176, 0, 32, 0.10)");
  drawGrid(ctx, box, 0, 100, "%");
  drawLineSeries(ctx, box, tcpValues, 0, 100, "#b00020", 2.2);
  drawLineSeries(ctx, box, dtnValues, 0, 100, "#219653", 2.2);
  drawCursor(ctx, box, row.day, "#19202a");
  drawSeriesLegend(ctx, box);
  drawAxisLabels(ctx, box, "Mission day", "success");
}

function chartBox(width, height) {
  return {
    left: 58,
    top: 22,
    right: width - 24,
    bottom: height - 42,
    width: width - 82,
    height: height - 64
  };
}

function drawChartFrame(ctx, width, height) {
  clearCanvas(ctx, width, height);
}

function drawGrid(ctx, box, min, max, suffix) {
  ctx.strokeStyle = "#e4e8ef";
  ctx.fillStyle = "#687385";
  ctx.lineWidth = 1;
  ctx.font = "12px Segoe UI, Arial, sans-serif";

  for (let index = 0; index <= 4; index += 1) {
    const ratio = index / 4;
    const y = box.bottom - ratio * box.height;
    const value = min + ratio * (max - min);
    ctx.beginPath();
    ctx.moveTo(box.left, y);
    ctx.lineTo(box.right, y);
    ctx.stroke();
    ctx.fillText(`${Math.round(value)} ${suffix}`, 10, y + 4);
  }

  for (let day = 0; day <= END_DAY; day += 130) {
    const x = box.left + (day / END_DAY) * box.width;
    ctx.beginPath();
    ctx.moveTo(x, box.top);
    ctx.lineTo(x, box.bottom);
    ctx.stroke();
    ctx.fillText(String(day), x - 10, box.bottom + 22);
  }
}

function drawLineSeries(ctx, box, values, min, max, color, lineWidth) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  values.forEach((value, day) => {
    const x = box.left + (day / END_DAY) * box.width;
    const y = box.bottom - ((value - min) / (max - min)) * box.height;
    if (day === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.stroke();
  ctx.restore();
}

function drawBlackoutBands(ctx, box, height, color) {
  ctx.fillStyle = color;
  let start = null;
  state.data.forEach((item, index) => {
    if (item.directBlackout && start === null) {
      start = index;
    }
    if ((!item.directBlackout || index === state.data.length - 1) && start !== null) {
      const end = item.directBlackout ? index : index - 1;
      const x1 = box.left + (start / END_DAY) * box.width;
      const x2 = box.left + (end / END_DAY) * box.width;
      ctx.fillRect(x1, box.top, Math.max(2, x2 - x1), box.height);
      start = null;
    }
  });
}

function drawCursor(ctx, box, day, color) {
  const x = box.left + (day / END_DAY) * box.width;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, box.top);
  ctx.lineTo(x, box.bottom);
  ctx.stroke();
}

function drawSeriesLegend(ctx, box) {
  const y = box.top + 14;
  ctx.font = "700 12px Segoe UI, Arial, sans-serif";
  ctx.fillStyle = "#b00020";
  ctx.fillText("TCP", box.right - 120, y);
  ctx.fillStyle = "#219653";
  ctx.fillText("DTN + L4", box.right - 72, y);
}

function drawAxisLabels(ctx, box, xLabel, yLabel) {
  ctx.fillStyle = "#687385";
  ctx.font = "700 12px Segoe UI, Arial, sans-serif";
  ctx.fillText(xLabel, box.right - 76, box.bottom + 24);
  ctx.save();
  ctx.translate(18, box.top + 12);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(yLabel, 0, 0);
  ctx.restore();
}

function updateText(row) {
  els.currentDay.textContent = String(row.day);
  els.dayOutput.textContent = `${row.day} / ${END_DAY}`;
  els.routeName.textContent = row.routeName;
  els.blackoutState.textContent = row.directBlackout ? "Yes" : "No";
  els.routeStatus.textContent = row.routeName.includes("L4")
    ? "DTN relay route selected"
    : "Direct link selected";
  els.latencyValue.textContent = `${row.directLatency.toFixed(2)} min`;
  els.rttValue.textContent = `${row.directRtt.toFixed(2)} min`;
  els.tcpValue.textContent = `${Math.round(row.tcpSuccess)}%`;
  els.dtnValue.textContent = `${Math.round(row.dtnSuccess)}%`;
  els.daySlider.value = String(row.day);
  els.playBtn.textContent = state.playing ? "||" : ">";
}

function render() {
  const row = state.data[state.day];
  updateText(row);
  drawOrbitCanvas(row);
  drawLatencyChart(row);
  drawSuccessChart(row);
}

function setDay(day) {
  state.day = Math.max(0, Math.min(END_DAY, Number(day)));
  render();
}

function stepDay(delta) {
  const next = state.day + delta;
  if (next > END_DAY) {
    setDay(0);
    return;
  }
  if (next < 0) {
    setDay(END_DAY);
    return;
  }
  setDay(next);
}

function play() {
  if (state.playing) {
    return;
  }
  state.playing = true;
  els.playBtn.textContent = "||";
  state.timerId = window.setInterval(() => stepDay(1), 45);
}

function pause() {
  state.playing = false;
  els.playBtn.textContent = ">";
  if (state.timerId !== null) {
    window.clearInterval(state.timerId);
    state.timerId = null;
  }
}

function togglePlay() {
  if (state.playing) {
    pause();
  } else {
    play();
  }
}

function bindEvents() {
  els.daySlider.addEventListener("input", (event) => setDay(event.target.value));
  els.prevBtn.addEventListener("click", () => stepDay(-1));
  els.nextBtn.addEventListener("click", () => stepDay(1));
  els.playBtn.addEventListener("click", togglePlay);
  els.resetBtn.addEventListener("click", () => {
    pause();
    setDay(0);
  });
  window.addEventListener("resize", render);
}

buildData();
bindEvents();
render();
