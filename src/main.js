import * as THREE from 'three';
import './style.css';

const sceneHost = document.querySelector('#scene');
const fallback = document.querySelector('#scene-fallback');
const button = document.querySelector('#launch-button');
const buttonLabel = document.querySelector('#button-label');
const statusText = document.querySelector('#status-text');
const statusDetail = document.querySelector('#status-detail');
const phaseValue = document.querySelector('#phase-value');
const missionValue = document.querySelector('#mission-value');
const altitudeValue = document.querySelector('#altitude');
const velocityValue = document.querySelector('#velocity');
const horizontalValue = document.querySelector('#horizontal-speed');
const throttleValue = document.querySelector('#throttle-value');
const throttleBar = document.querySelector('#throttle-bar');
const panel = document.querySelector('.control-panel');
const touchControls = document.querySelector('#touch-controls');
const padGuidance = document.querySelector('#pad-guidance');
const modeSelector = document.querySelector('#mode-selector');
const hardObjectives = document.querySelector('#hard-objectives');
const targetObjectiveRow = document.querySelector('#objective-target-row');
const landingObjectiveRow = document.querySelector('#objective-landing-row');
const targetObjectiveStatus = document.querySelector('#objective-target-status');
const landingObjectiveStatus = document.querySelector('#objective-landing-status');
const scoreValue = document.querySelector('#score-value');
const mapRocket = document.querySelector('#map-rocket');
const mapTarget = document.querySelector('#map-target');
const mapTargetLegend = document.querySelector('#map-target-legend');
const mapRange = document.querySelector('#map-range');
const mapLeftLabel = document.querySelector('#map-left-label');
const mapRightLabel = document.querySelector('#map-right-label');
const globalMap = document.querySelector('#global-map');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const fixedStep = 1 / 120;
const physics = { gravity: 4.8, maxThrust: 12.5, throttleUp: 1.5, throttleDown: 1.4, maxAngle: 0.92, maxAngularSpeed: 1.05, angularResponse: 4, safeVerticalSpeed: 1.7, safeHorizontalSpeed: 1.25, safeAngle: 0.2, safeAngularSpeed: 0.36, padHalfWidth: 0.72, minimumMissionAltitude: 3, maxAltitude: 600, maxDistance: 200 };

let renderer;
let rocket;
let exhaust;
let exhaustCore;
let exhaustGlow;
let stars;
let targetGroup;
let particles = [];
let missionState = 'ready';
const rocketBaseY = 0.04;
const groundClearance = (angle) => 0.04 + 0.92 * Math.sin(Math.abs(angle));
let simulation;
let input;
let lastFrameAt = 0;
let accumulator = 0;
let particleAccumulator = 0;
let lastTelemetryAt = 0;

const hardMode = { targetX: 50, targetY: 100, targetRadius: 23, maxAltitude: 800, maxDistance: 280 };
const createSimulation = (mode = 'normal') => ({ mode, x: 0, y: 0, vx: 0, vy: 0, angle: 0, angularSpeed: 0, throttle: 0, hasLifted: false, reachedMissionAltitude: false, targetReached: false, peakAltitude: 0, maxLateralDisplacement: 0 });
const getFlightLimits = () => simulation.mode === 'hard' ? hardMode : physics;
const isHardModeSelected = () => modeSelector.querySelector('input:checked').value === 'hard';
const getHardScore = (state, landed = missionState === 'landed') => Math.min(100, Math.round(Math.min(state.peakAltitude / hardMode.targetY, 1) * 40 + Math.max(0, 1 - state.maxLateralDisplacement / hardMode.maxDistance) * 20 + (state.targetReached ? 20 : 0) + (landed ? 20 : 0)));
const updateObjectiveDisplay = (state, final = false) => {
  const hard = state.mode === 'hard';
  hardObjectives.hidden = !hard;
  if (!hard) return;
  targetObjectiveRow.classList.toggle('is-complete', state.targetReached);
  targetObjectiveStatus.textContent = state.targetReached ? '完成' : '待完成';
  const landingComplete = missionState === 'landed';
  landingObjectiveRow.classList.toggle('is-complete', landingComplete);
  landingObjectiveStatus.textContent = landingComplete ? '完成' : state.targetReached ? '進行中' : '待开始';
  scoreValue.textContent = String(getHardScore(state, landingComplete));
  if (final) landingObjectiveStatus.textContent = landingComplete ? '完成' : '失败';
};
const niceCeiling = (value) => {
  const power = 10 ** Math.floor(Math.log10(value));
  const fraction = value / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
};
const updateGlobalMap = (state) => {
  const hard = state.mode === 'hard';
  const xValues = [0, state.x];
  const yValues = [0, state.y];
  if (hard) {
    xValues.push(hardMode.targetX - hardMode.targetRadius, hardMode.targetX + hardMode.targetRadius);
    yValues.push(hardMode.targetY + hardMode.targetRadius);
  }
  const xCenter = hard ? (Math.min(...xValues) + Math.max(...xValues)) / 2 : state.x / 2;
  const xSpan = niceCeiling(Math.max((Math.max(...xValues) - Math.min(...xValues)) * 1.15, hard ? 80 : 36));
  const xMin = xCenter - xSpan / 2;
  const yTop = niceCeiling(Math.max(Math.max(...yValues) * 1.18, hard ? 120 : 10));
  const plot = { left: 20, right: 190, top: 18, bottom: 112 };
  const mapX = (x) => plot.left + (x - xMin) / xSpan * (plot.right - plot.left);
  const mapY = (y) => plot.bottom - y / yTop * (plot.bottom - plot.top);
  const point = { x: mapX(state.x), y: mapY(state.y) };
  mapRocket.setAttribute('transform', `translate(${point.x} ${point.y}) rotate(${state.angle * 57.2958})`);
  document.querySelector('#map-pad').setAttribute('transform', `translate(${mapX(0) - 100} ${mapY(0) - 101})`);
  document.querySelector('.map-ground').setAttribute('d', `M${plot.left} ${mapY(0)}H${plot.right}`);
  const leftDistance = Math.round(xMin / 10);
  const rightDistance = Math.round((xMin + xSpan) / 10);
  mapRange.textContent = `${leftDistance} to +${rightDistance} km`;
  mapLeftLabel.textContent = `${leftDistance} km`;
  mapRightLabel.textContent = `+${rightDistance} km`;
  mapRightLabel.setAttribute('x', String(plot.right - 34));

  const gridPath = [];
  const xStep = niceCeiling(xSpan / 4);
  const firstX = Math.ceil(xMin / xStep) * xStep;
  for (let x = firstX; x < xMin + xSpan; x += xStep) {
    const px = mapX(x);
    gridPath.push(`M${px} ${plot.top}V${plot.bottom}`);
  }
  const yStep = niceCeiling(yTop / 4);
  for (let y = yStep; y < yTop; y += yStep) {
    const py = mapY(y);
    gridPath.push(`M${plot.left} ${py}H${plot.right}`);
  }
  document.querySelector('.map-grid').setAttribute('d', gridPath.join(' '));

  mapTarget.toggleAttribute('hidden', !hard);
  mapTargetLegend.hidden = !hard;
  if (hard) {
    const targetPoint = { x: mapX(hardMode.targetX), y: mapY(hardMode.targetY) };
    const targetRange = document.querySelector('#map-target-range');
    targetRange.setAttribute('cx', targetPoint.x);
    targetRange.setAttribute('cy', targetPoint.y);
    targetRange.setAttribute('rx', hardMode.targetRadius / xSpan * (plot.right - plot.left));
    targetRange.setAttribute('ry', hardMode.targetRadius / yTop * (plot.bottom - plot.top));
    document.querySelector('#map-target-mark').setAttribute('d', `M${targetPoint.x} ${targetPoint.y - 4}v8m-4-4h8`);
  }
};
const createInput = () => ({ thrust: new Set(), left: new Set(), right: new Set() });
const approach = (value, target, amount) => value < target ? Math.min(value + amount, target) : Math.max(value - amount, target);

const setMissionState = (nextState, title, detail, mission, phase) => {
  missionState = nextState;
  statusText.textContent = title;
  statusDetail.textContent = detail;
  missionValue.textContent = mission;
  phaseValue.textContent = phase;
  panel.classList.toggle('is-active', nextState === 'flying');
  panel.classList.toggle('is-failed', nextState === 'crashed');
  panel.classList.toggle('is-landed', nextState === 'landed');
  button.disabled = nextState === 'flying';
  touchControls.hidden = nextState !== 'flying';
  modeSelector.querySelectorAll('input').forEach((option) => { option.disabled = nextState === 'flying'; });
  buttonLabel.textContent = nextState === 'ready' ? '开始发射' : nextState === 'flying' ? '飞行进行中' : '重新开始';
};

const clearInput = () => {
  input.thrust.clear();
  input.left.clear();
  input.right.clear();
};

const setControl = (control, source, pressed) => {
  const sources = input[control];
  if (pressed) sources.add(source);
  else sources.delete(source);
};

const makeRocket = () => {
  const group = new THREE.Group();
  const pearl = new THREE.MeshStandardMaterial({ color: 0xe8e4d7, metalness: 0.36, roughness: 0.31 });
  const graphite = new THREE.MeshStandardMaterial({ color: 0x252e2d, metalness: 0.72, roughness: 0.34 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xe88a56, metalness: 0.24, roughness: 0.38 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x89b4b8, metalness: 0.46, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.12 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 3.05, 32, 1), pearl);
  body.position.y = 2.08;
  body.castShadow = true;
  group.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.1, 32), pearl);
  nose.position.y = 4.16;
  nose.castShadow = true;
  group.add(nose);
  const noseBand = new THREE.Mesh(new THREE.CylinderGeometry(0.485, 0.485, 0.09, 32), orange);
  noseBand.position.y = 3.58;
  group.add(noseBand);

  for (const y of [0.84, 1.02]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.525, 0.525, 0.055, 32), y < 1 ? graphite : orange);
    band.position.y = y;
    group.add(band);
  }

  const windowRing = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.045, 12, 32), graphite);
  windowRing.position.set(0, 2.48, 0.49);
  group.add(windowRing);
  const windowGlass = new THREE.Mesh(new THREE.SphereGeometry(0.19, 24, 20), glass);
  windowGlass.position.set(0, 2.48, 0.51);
  windowGlass.scale.z = 0.32;
  group.add(windowGlass);
  const glint = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe3f5e8 }));
  glint.position.set(-0.07, 2.57, 0.565);
  group.add(glint);

  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 0.55, 24, 1, true), graphite);
  nozzle.position.y = 0.34;
  nozzle.castShadow = true;
  group.add(nozzle);
  const nozzleLip = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.055, 10, 24), orange);
  nozzleLip.rotation.x = Math.PI / 2;
  nozzleLip.position.y = 0.12;
  group.add(nozzleLip);

  for (let index = 0; index < 3; index += 1) {
    const finShape = new THREE.Shape();
    finShape.moveTo(0.43, 0.78);
    finShape.lineTo(0.91, 0.16);
    finShape.lineTo(0.79, 0.88);
    finShape.lineTo(0.48, 1.12);
    finShape.closePath();
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.12, bevelEnabled: true, bevelSegments: 1, bevelSize: 0.035, bevelThickness: 0.035 }), orange);
    fin.rotation.y = index * Math.PI * 2 / 3;
    fin.position.z = -0.06;
    fin.castShadow = true;
    group.add(fin);
  }

  exhaust = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.05, 20), new THREE.MeshBasicMaterial({ color: 0xffa15c, transparent: true, opacity: 0.88 }));
  exhaust.position.y = -0.39;
  exhaust.rotation.x = Math.PI;
  exhaust.visible = false;
  group.add(exhaust);
  exhaustCore = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.72, 16), new THREE.MeshBasicMaterial({ color: 0xffe1a3, transparent: true, opacity: 0.94 }));
  exhaustCore.position.y = -0.22;
  exhaustCore.rotation.x = Math.PI;
  exhaustCore.visible = false;
  group.add(exhaustCore);
  return group;
};

const setFallback = () => {
  fallback.hidden = false;
  button.disabled = true;
  touchControls.hidden = true;
  statusText.textContent = '场景不可用';
  statusDetail.textContent = '当前浏览器无法启动 3D 显示。';
  phaseValue.textContent = '无法连接';
  missionValue.textContent = '请启用 WebGL';
};

const updateCameraForSize = (camera, width, height) => {
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.position.z = width < 480 ? 17.2 : width < 760 ? 16.2 : 15.3;
  camera.position.y = 4.8;
  camera.lookAt(0, 3.05 + rocketBaseY, 0);
  camera.updateProjectionMatrix();
};

const setIdleTelemetry = () => {
  altitudeValue.textContent = '0';
  velocityValue.textContent = '0';
  horizontalValue.textContent = '0';
  throttleValue.textContent = '0%';
  throttleBar.style.transform = 'scaleX(0)';
};

const finishFlight = (landed, detail) => {
  clearInput();
  simulation.throttle = 0;
  simulation.angularSpeed = 0;
  exhaust.visible = false;
  exhaustCore.visible = false;
  exhaustGlow.intensity = 0;
  for (const particle of particles) particle.mesh.visible = false;
  const finalScore = simulation.mode === 'hard' ? getHardScore(simulation, landed) : 0;
  if (landed) {
    simulation.x = 0;
    simulation.y = 0;
    simulation.vx = 0;
    simulation.vy = 0;
    simulation.angle = 0;
    rocket.position.set(0, rocketBaseY, 0.08);
    rocket.rotation.set(0, 0, 0);
    setMissionState('landed', '着陆成功', detail, '任务完成', '安全着陆');
    setIdleTelemetry();
  } else {
    rocket.position.set(simulation.x, rocketBaseY + simulation.y, 0.08);
    rocket.rotation.z = -simulation.angle;
    altitudeValue.textContent = String(Math.max(0, Math.round(simulation.y * 100)));
    velocityValue.textContent = `${simulation.vy > 0.15 ? '+' : ''}${Math.round(simulation.vy * 8)}`;
    horizontalValue.textContent = `${simulation.vx > 0.15 ? '+' : ''}${Math.round(simulation.vx * 8)}`;
    throttleValue.textContent = '0%';
    throttleBar.style.transform = 'scaleX(0)';
    setMissionState('crashed', '任务失败', detail, '火箭坠毁', '等待重试');
  }
  if (simulation.mode === 'hard') {
    scoreValue.textContent = String(finalScore);
    updateObjectiveDisplay(simulation, true);
    scoreValue.textContent = String(finalScore);
  }
  updateGlobalMap(simulation);
};

const startMission = () => {
  clearInput();
  simulation = createSimulation(isHardModeSelected() ? 'hard' : 'normal');
  accumulator = 0;
  particleAccumulator = 0;
  rocket.position.set(0, rocketBaseY, 0.08);
  rocket.rotation.set(0, 0, 0);
  for (const particle of particles) particle.mesh.visible = false;
  targetGroup.visible = simulation.mode === 'hard';
  setIdleTelemetry();
  setMissionState('flying', '准备点火', '按住空格建立推力，升空后用方向键调整姿态。', '任务进行中', '地面待命');
  updateGlobalMap(simulation);
  updateObjectiveDisplay(simulation);
  button.blur();
};

const simulateStep = (delta) => {
  const state = simulation;
  state.throttle = approach(state.throttle, input.thrust.size ? 1 : 0, (input.thrust.size ? physics.throttleUp : physics.throttleDown) * delta);

  const steering = Number(input.right.size > 0) - Number(input.left.size > 0);
  const targetAngularSpeed = steering * physics.maxAngularSpeed;
  state.angularSpeed = approach(state.angularSpeed, targetAngularSpeed, physics.angularResponse * delta);
  state.angle += state.angularSpeed * delta;
  if (Math.abs(state.angle) >= physics.maxAngle) {
    state.angle = THREE.MathUtils.clamp(state.angle, -physics.maxAngle, physics.maxAngle);
    if (Math.sign(state.angularSpeed) === Math.sign(state.angle)) state.angularSpeed = 0;
  }

  const thrust = physics.maxThrust * state.throttle;
  const accelerationX = Math.sin(state.angle) * thrust - state.vx * 0.12;
  const accelerationY = Math.cos(state.angle) * thrust - physics.gravity - state.vy * 0.045;
  state.vx += accelerationX * delta;
  state.vy += accelerationY * delta;
  state.x += state.vx * delta;
  state.y += state.vy * delta;
  const clearance = groundClearance(state.angle);

  globalMap.dataset.flightX = String(state.x);
  globalMap.dataset.flightY = String(state.y);
  globalMap.dataset.flightAngle = String(state.angle);
  globalMap.dataset.flightVx = String(state.vx);
  globalMap.dataset.flightVy = String(state.vy);
  globalMap.dataset.flightThrottle = String(state.throttle);
  globalMap.dataset.flightOmega = String(state.angularSpeed);
  globalMap.dataset.targetReached = String(state.targetReached);
  if (state.y > 0.16) state.hasLifted = true;
  state.peakAltitude = Math.max(state.peakAltitude, state.y);
  state.maxLateralDisplacement = Math.max(state.maxLateralDisplacement, Math.abs(state.x));
  if (state.peakAltitude >= physics.minimumMissionAltitude) state.reachedMissionAltitude = true;
  if (state.mode === 'hard' && !state.targetReached && Math.hypot(state.x - hardMode.targetX, state.y - hardMode.targetY) <= hardMode.targetRadius) {
    state.targetReached = true;
    statusText.textContent = '目标已抵达';
    statusDetail.textContent = '任务一完成。继续调整姿态，返回发射台完成任务二。';
    phaseValue.textContent = '目标确认';
  }
  if (!state.hasLifted && state.y <= 0) {
    state.y = 0;
    state.vx = 0;
    state.vy = 0;
  } else if (state.hasLifted && state.y <= clearance) {
    state.y = clearance;
    const onPad = Math.abs(state.x) <= physics.padHalfWidth;
    const upright = Math.abs(state.angle) <= physics.safeAngle;
    const softLanding = state.vy >= -physics.safeVerticalSpeed && Math.abs(state.vx) <= physics.safeHorizontalSpeed && Math.abs(state.angularSpeed) <= physics.safeAngularSpeed;
    if (state.mode === 'hard' && !state.targetReached) finishFlight(false, '尚未抵达高空目标，任务一未完成。火箭触地坠毁。');
    else if (state.mode === 'normal' && !state.reachedMissionAltitude) finishFlight(false, '飞行高度不足，任务未完成，火箭返回地面。');
    else if (onPad && upright && softLanding) finishFlight(true, state.mode === 'hard' ? '任务一已完成，火箭安全返回发射台，任务二完成。' : '已达到任务高度，并稳稳降落在发射台上。');
    else if (!onPad) finishFlight(false, '火箭偏离发射台，已在地面坠毁。');
    else if (!upright) finishFlight(false, '着陆姿态过倾，火箭触地坠毁。');
    else finishFlight(false, '下降或横向速度过快，着陆冲击导致坠毁。');
    return;
  }

  const limits = getFlightLimits();
  if (state.y > limits.maxAltitude) {
    finishFlight(false, '火箭超过任务高度边界，任务终止。');
    return;
  }
  if (Math.abs(state.x) > limits.maxDistance) {
    finishFlight(false, '火箭偏离可控空域，已在陆地坠毁。');
  }
};

const updateParticles = (delta) => {
  for (const particle of particles) {
    if (!particle.mesh.visible) continue;
    particle.life += delta;
    particle.mesh.position.addScaledVector(particle.velocity, delta);
    particle.velocity.y -= delta * 0.55;
    particle.mesh.material.opacity = Math.max(0, 0.82 * (1 - particle.life / particle.maxLife));
    if (particle.life >= particle.maxLife) particle.mesh.visible = false;
  }
};

const emitParticle = () => {
  const particle = particles.find((item) => !item.mesh.visible);
  if (!particle || simulation.throttle < 0.04) return;
  rocket.updateMatrixWorld(true);
  const nozzle = rocket.localToWorld(new THREE.Vector3(0, -0.43, 0));
  particle.mesh.visible = true;
  particle.mesh.position.copy(nozzle);
  particle.velocity.set(simulation.vx - Math.sin(simulation.angle) * 1.25 + (Math.random() - 0.5) * 0.35, simulation.vy - Math.cos(simulation.angle) * (1.5 + simulation.throttle) + (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.45);
  particle.life = 0;
  particle.maxLife = 0.36 + Math.random() * 0.4;
  particle.mesh.scale.setScalar(0.55 + simulation.throttle * 0.6 + Math.random() * 0.35);
  particle.mesh.material.opacity = 0.9;
};

const updateFlightReadout = (now) => {
  if (now - lastTelemetryAt < 100) return;
  lastTelemetryAt = now;
  const state = simulation;
  const limits = getFlightLimits();
  updateGlobalMap(state);
  updateObjectiveDisplay(state);
  altitudeValue.textContent = String(Math.max(0, Math.round(state.y * 100)));
  velocityValue.textContent = `${state.vy > 0.15 ? '+' : ''}${Math.round(state.vy * 8)}`;
  horizontalValue.textContent = `${state.vx > 0.15 ? '+' : ''}${Math.round(state.vx * 8)}`;
  const throttle = Math.round(state.throttle * 100);
  throttleValue.textContent = `${throttle}%`;
  throttleBar.style.transform = `scaleX(${state.throttle})`;

  const phase = state.mode === 'hard' ? (state.targetReached ? (state.vy < -0.55 ? '返航着陆' : '任务二') : '任务一·目标') : (!state.hasLifted ? '点火升空' : !state.reachedMissionAltitude ? (state.vy > 0.55 ? '动力爬升' : '继续爬升') : state.vy < -0.55 ? '返航下降' : '姿态调整');
  phaseValue.textContent = phase;
  if (missionState !== 'flying') return;
  if (state.mode === 'hard' && !state.targetReached) {
    statusText.textContent = '任务一：抵达目标';
    const dx = hardMode.targetX - state.x;
    const dy = hardMode.targetY - state.y;
    statusDetail.textContent = `目标在${dx >= 0 ? '右' : '左'}${dy >= 0 ? '上方' : '下方'}，水平 ${Math.abs(Math.round(dx * 100))} m · 高度 ${Math.round(hardMode.targetY * 100)} m`;
  } else if (state.mode === 'hard' && state.targetReached) {
    statusText.textContent = '任务一完成：返航';
    statusDetail.textContent = `目标已确认。发射台在${state.x >= 0 ? '左' : '右'}侧，控制下降速度并安全着陆。`;
  } else if (!state.hasLifted) {
    statusText.textContent = '准备点火';
    statusDetail.textContent = state.throttle > 0.08 ? '推力正在建立，继续按住空格离开发射台。' : '按住空格建立推力，升空后用方向键调整姿态。';
  } else if (!state.reachedMissionAltitude) {
    statusText.textContent = '继续爬升';
    statusDetail.textContent = `任务最低高度 ${Math.round(physics.minimumMissionAltitude * 100)} m，已达 ${Math.round(state.peakAltitude * 100)} m。达到后再操控返航。`;
  } else if (state.vy < -1.6) {
    statusText.textContent = '下降速度过快';
    statusDetail.textContent = '按住空格反推减速，保持火箭接近竖直并对准发射台。';
  } else if (Math.abs(state.x) > 7) {
    statusText.textContent = '正在远离发射台';
    statusDetail.textContent = `目标发射台位于 ${state.x > 0 ? '左' : '右'}侧，反向倾斜并控制水平速度。`;
  } else if (state.y > limits.maxAltitude * 0.82) {
    statusText.textContent = '接近高度边界';
    statusDetail.textContent = `任务高度边界 ${Math.round(limits.maxAltitude * 100)} m，收小推力并准备返航。`;
  } else {
    statusText.textContent = state.vy > 0.55 ? '正在升空' : state.vy < -0.55 ? '正在返航' : '姿态调整中';
    statusDetail.textContent = `高度 ${Math.round(state.y * 100)} m · ${Math.abs(state.x) <= physics.padHalfWidth ? '保持在发射台上空' : `发射台在${state.x > 0 ? '左' : '右'}侧`}`;
  }
};

try {
  simulation = createSimulation();
  input = createInput();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#12191b');
  scene.fog = new THREE.FogExp2('#12191b', 0.025);

  const camera = new THREE.PerspectiveCamera(37, 1, 0.1, 160);
  camera.position.set(0, 4.8, 15.3);
  camera.lookAt(0, 3.15, 0);
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  renderer.domElement.setAttribute('tabindex', '-1');
  sceneHost.append(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xc7d8d4, 0x272422, 2.0));
  const keyLight = new THREE.DirectionalLight(0xffe1c5, 4.1);
  keyLight.position.set(-4, 9, 7);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -7;
  keyLight.shadow.camera.right = 7;
  keyLight.shadow.camera.top = 12;
  keyLight.shadow.camera.bottom = -3;
  keyLight.shadow.bias = -0.0004;
  scene.add(keyLight);
  const coolFill = new THREE.DirectionalLight(0x9abcc2, 1.2);
  coolFill.position.set(5, 5, -4);
  scene.add(coolFill);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: 0x1c2524, roughness: 0.93, metalness: 0.04 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.24;
  ground.receiveShadow = true;
  scene.add(ground);
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.55, 0.22, 64), new THREE.MeshStandardMaterial({ color: 0x353d38, metalness: 0.68, roughness: 0.49 }));
  pad.position.y = -0.12;
  pad.receiveShadow = true;
  pad.castShadow = true;
  scene.add(pad);
  const padTop = new THREE.Mesh(new THREE.CylinderGeometry(2.23, 2.35, 0.04, 64), new THREE.MeshStandardMaterial({ color: 0x55594d, metalness: 0.52, roughness: 0.55 }));
  padTop.position.y = 0.01;
  padTop.receiveShadow = true;
  scene.add(padTop);
  for (let index = 0; index < 8; index += 1) {
    const angle = index * Math.PI / 4;
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.012, 0.42), new THREE.MeshBasicMaterial({ color: 0xdda47a }));
    mark.position.set(Math.cos(angle) * 1.84, 0.039, Math.sin(angle) * 1.84);
    mark.rotation.y = -angle;
    scene.add(mark);
  }

  const starPositions = [];
  let seed = 29;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let index = 0; index < 360; index += 1) starPositions.push((random() - 0.5) * 31, random() * 15 + 1.5, -7 - random() * 17);
  const starsGeometry = new THREE.BufferGeometry();
  starsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  stars = new THREE.Points(starsGeometry, new THREE.PointsMaterial({ color: 0xc8d8d0, size: 0.035, transparent: true, opacity: 0.73, sizeAttenuation: true }));
  scene.add(stars);

  targetGroup = new THREE.Group();
  const targetRing = new THREE.Mesh(new THREE.TorusGeometry(hardMode.targetRadius, 0.09, 10, 64), new THREE.MeshBasicMaterial({ color: 0x9dd1a9, transparent: true, opacity: 0.48 }));
  const targetCore = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshBasicMaterial({ color: 0xa6d7b5, transparent: true, opacity: 0.7 }));
  const targetAxis = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, hardMode.targetY, 8), new THREE.MeshBasicMaterial({ color: 0x8abb9c, transparent: true, opacity: 0.22 }));
  targetGroup.position.set(hardMode.targetX, hardMode.targetY + rocketBaseY, 0.05);
  targetAxis.position.set(0, -hardMode.targetY / 2, -0.1);
  targetGroup.add(targetRing, targetCore, targetAxis);
  targetGroup.visible = false;
  scene.add(targetGroup);

  rocket = makeRocket();
  rocket.position.set(0, rocketBaseY, 0.08);
  scene.add(rocket);
  exhaustGlow = new THREE.PointLight(0xff874a, 0, 6, 2);
  exhaustGlow.position.set(0, 0.1, 0.4);
  rocket.add(exhaustGlow);
  for (let index = 0; index < 34; index += 1) {
    const particle = new THREE.Mesh(new THREE.SphereGeometry(0.04 + random() * 0.045, 7, 6), new THREE.MeshBasicMaterial({ color: index % 4 === 0 ? 0xffcf91 : 0xf18a53, transparent: true, opacity: 0.8 }));
    particle.visible = false;
    scene.add(particle);
    particles.push({ mesh: particle, velocity: new THREE.Vector3(), life: 0, maxLife: 1 });
  }

  const resizeObserver = new ResizeObserver(() => {
    updateCameraForSize(camera, sceneHost.clientWidth, sceneHost.clientHeight);
    renderer.setSize(sceneHost.clientWidth, sceneHost.clientHeight, false);
  });
  resizeObserver.observe(sceneHost);
  updateCameraForSize(camera, sceneHost.clientWidth, sceneHost.clientHeight);
  renderer.setSize(sceneHost.clientWidth, sceneHost.clientHeight, false);

  const isTypingTarget = (target) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  const keyControls = new Map([['Space', 'thrust'], ['ArrowLeft', 'left'], ['KeyA', 'left'], ['ArrowRight', 'right'], ['KeyD', 'right']]);
  window.addEventListener('keydown', (event) => {
    if (missionState !== 'flying' || isTypingTarget(event.target)) return;
    const control = keyControls.get(event.code);
    if (!control) return;
    event.preventDefault();
    setControl(control, `key:${event.code}`, true);
  });
  window.addEventListener('keyup', (event) => {
    const control = keyControls.get(event.code);
    if (control) setControl(control, `key:${event.code}`, false);
  });
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearInput();
      accumulator = 0;
    }
  });

  const touchButtons = [
    ['#touch-left', 'left'],
    ['#touch-thrust', 'thrust'],
    ['#touch-right', 'right'],
  ];
  for (const [selector, control] of touchButtons) {
    const controlButton = document.querySelector(selector);
    controlButton.addEventListener('pointerdown', (event) => {
      if (missionState !== 'flying') return;
      event.preventDefault();
      controlButton.setPointerCapture(event.pointerId);
      setControl(control, `pointer:${event.pointerId}`, true);
    });
    const releasePointer = (event) => setControl(control, `pointer:${event.pointerId}`, false);
    controlButton.addEventListener('pointerup', releasePointer);
    controlButton.addEventListener('pointercancel', releasePointer);
    controlButton.addEventListener('lostpointercapture', releasePointer);
    controlButton.addEventListener('keydown', (event) => {
      if (event.code !== 'Space' && event.code !== 'Enter') return;
      event.preventDefault();
      setControl(control, `kbd:${selector}`, true);
    });
    controlButton.addEventListener('keyup', (event) => {
      if (event.code === 'Space' || event.code === 'Enter') setControl(control, `kbd:${selector}`, false);
    });
    controlButton.addEventListener('blur', () => setControl(control, `kbd:${selector}`, false));
  }

  const updateModePreview = () => {
    const hard = isHardModeSelected();
    hardObjectives.hidden = !hard;
    mapTarget.toggleAttribute('hidden', !hard);
    mapTargetLegend.hidden = !hard;
    mapRange.textContent = hard ? '±28 km' : '±20 km';
    targetGroup.visible = hard && missionState === 'ready';
    updateGlobalMap({ ...simulation, mode: hard ? 'hard' : 'normal' });
    if (hard) {
      targetObjectiveStatus.textContent = '待完成';
      landingObjectiveStatus.textContent = '待开始';
      scoreValue.textContent = '0';
      targetObjectiveRow.classList.remove('is-complete');
      landingObjectiveRow.classList.remove('is-complete');
    }
  };
  modeSelector.addEventListener('change', updateModePreview);
  updateModePreview();
  updateGlobalMap(simulation);
  padGuidance.textContent = '· 目标发射台';
  button.addEventListener('click', () => {
    if (missionState === 'flying') return;
    startMission();
  });

  const animate = (now) => {
    requestAnimationFrame(animate);
    const frameDelta = lastFrameAt ? Math.min((now - lastFrameAt) / 1000, 0.05) : 1 / 60;
    lastFrameAt = now;
    updateParticles(frameDelta);

    if (missionState === 'flying') {
      accumulator += frameDelta;
      let steps = 0;
      while (accumulator >= fixedStep && steps < 8 && missionState === 'flying') {
        simulateStep(fixedStep);
        accumulator -= fixedStep;
        steps += 1;
      }
      if (steps === 8) accumulator = 0;

      rocket.position.set(simulation.x, rocketBaseY + simulation.y, 0.08);
      rocket.rotation.z = -simulation.angle;
      const throttle = simulation.throttle;
      exhaust.visible = throttle > 0.015;
      exhaustCore.visible = throttle > 0.04;
      exhaust.scale.set(0.55 + throttle * 0.7, 0.15 + throttle * 2.0, 0.55 + throttle * 0.7);
      exhaustCore.scale.set(0.5 + throttle * 0.35, 0.12 + throttle * 1.6, 0.5 + throttle * 0.35);
      exhaust.material.opacity = 0.22 + throttle * 0.72;
      exhaustCore.material.opacity = 0.2 + throttle * 0.76;
      exhaustGlow.intensity = throttle * 3.2;
      particleAccumulator += frameDelta * throttle * 24;
      while (particleAccumulator >= 1) {
        emitParticle();
        particleAccumulator -= 1;
      }
      updateFlightReadout(now);
    }

    const reduced = reducedMotion.matches;
    if (missionState === 'flying') {
      const targetZ = 15.3 + Math.min(simulation.y * 0.3, 23);
      const targetX = simulation.x;
      const targetY = 4.8 + simulation.y;
      const smoothing = reduced ? 1 : Math.min(frameDelta * 2.4, 1);
      camera.position.x += (targetX - camera.position.x) * smoothing;
      camera.position.y += (targetY - camera.position.y) * smoothing;
      camera.position.z += (targetZ - camera.position.z) * smoothing;
      camera.lookAt(simulation.x, Math.max(3.05, simulation.y + 2.35), 0);
      padGuidance.textContent = Math.abs(simulation.x) <= physics.padHalfWidth ? '· 目标发射台' : `· 发射台在${simulation.x > 0 ? '左' : '右'}侧`;
    } else {
      padGuidance.textContent = '· 目标发射台';
      const smoothing = reduced ? 1 : Math.min(frameDelta * 1.6, 1);
      camera.position.x += (0 - camera.position.x) * smoothing;
      camera.position.y += (4.8 - camera.position.y) * smoothing;
      camera.position.z += (15.3 - camera.position.z) * smoothing;
      camera.lookAt(0, 3.05 + rocketBaseY, 0);
      if (!reduced) {
        rocket.rotation.y = Math.sin(now * 0.00032) * 0.045;
        stars.rotation.y = Math.sin(now * 0.000025) * 0.018;
      }
    }
    renderer.render(scene, camera);
  };

  requestAnimationFrame(animate);
} catch (error) {
  console.error('Unable to initialize the 3D scene.', error);
  setFallback();
}
