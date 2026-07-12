const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

const COLORS = ['#d9b15b', '#89b7ff', '#86c38d', '#bb9df2', '#ff8db3', '#6ee7ff', '#ffb86a', '#c2ff72'];
const BADGES = ['🦁', '🛡️', '🌲', '🐉', '🦊', '🦅', '🐗', '🦄'];
const TITLES = ['House Amber', 'House Azure', 'House Pine', 'House Violet', 'House Rose', 'House Gale', 'House Ember', 'House Star'];

const towerTypes = {
  archer: { name: 'Archer Keep', cost: 90, damage: 13, range: 185, rate: 2.35, projectileSpeed: 640, color: '#e9c46a', trait: 'Long range' },
  ballista: { name: 'Ballista Post', cost: 155, damage: 44, range: 160, rate: 0.72, projectileSpeed: 500, color: '#cf8a54', trait: 'Heavy bolts' },
  frostMage: { name: 'Frost Mage', cost: 165, damage: 14, range: 165, rate: 1.18, projectileSpeed: 520, slow: 0.5, slowDuration: 1.8, color: '#9eb4ff', trait: 'Slows foes' },
  cinder: { name: 'Cinder Forge', cost: 230, damage: 24, range: 150, rate: 0.82, projectileSpeed: 430, splash: 56, color: '#e4795a', trait: 'Splash fire' },
  storm: { name: 'Storm Spire', cost: 225, damage: 16, range: 165, rate: 1.22, projectileSpeed: 760, color: '#7cf0ff', trait: 'Chains lightning', chain: 1 },
  mortar: { name: 'Mortar Keep', cost: 265, damage: 52, range: 250, rate: 0.42, projectileSpeed: 300, color: '#c7ff7a', trait: 'Long splash', splash: 90 }
};

const COLS = 20;
const ROWS = 12;
const W = 1600;
const CELL = W / COLS;
const MAPS = [
  {
    id: 'forest_frontier',
    name: 'Forest Frontier',
    theme: 'forest',
    difficulty: 'Easy',
    difficultyRank: 1,
    maxWaves: 4,
    lanes: [
      [[-1,1],[4,1],[4,5],[9,5],[9,3],[14,3],[14,6],[17,6],[17,5],[20,5]],
      [[-1,9],[5,9],[5,7],[10,7],[10,8],[14,8],[14,6],[17,6],[17,5],[20,5]]
    ]
  },
  {
    id: 'riverbend',
    name: 'River Bend',
    theme: 'water',
    difficulty: 'Normal',
    difficultyRank: 2,
    maxWaves: 5,
    lanes: [
      [[-1,2],[3,2],[3,4],[8,4],[8,6],[12,6],[12,5],[16,5],[16,4],[20,4]],
      [[-1,10],[4,10],[4,8],[9,8],[9,6],[12,6],[12,5],[16,5],[16,4],[20,4]]
    ]
  },
  {
    id: 'highpass',
    name: 'High Pass',
    theme: 'mountain',
    difficulty: 'Hard',
    difficultyRank: 3,
    maxWaves: 6,
    lanes: [
      [[-1,1],[5,1],[5,3],[10,3],[10,5],[14,5],[14,4],[18,4],[18,5],[20,5]],
      [[-1,10],[6,10],[6,8],[11,8],[11,6],[14,6],[14,5],[18,5],[18,5],[20,5]]
    ]
  },
  {
    id: 'ember_falls',
    name: 'Ember Falls',
    theme: 'lava',
    difficulty: 'Brutal',
    difficultyRank: 4,
    maxWaves: 7,
    lanes: [
      [[-1,2],[4,2],[4,4],[8,4],[8,2],[13,2],[13,7],[17,7],[17,5],[20,5]],
      [[-1,9],[5,9],[5,7],[9,7],[9,9],[13,9],[13,7],[17,7],[17,5],[20,5]]
    ]
  }
];

function mapById(mapId) {
  return MAPS.find(map => map.id === mapId) || MAPS[0];
}

function buildLaneRuntime(gridPath) {
  const pathPoints = gridPath.map(([gx, gy]) => ({ x: gx * CELL + CELL / 2, y: gy * CELL + CELL / 2 }));
  const pathCells = new Set();
  for (let i = 0; i < gridPath.length - 1; i++) {
    const [x1, y1] = gridPath[i];
    const [x2, y2] = gridPath[i + 1];
    if (x1 === x2) {
      const start = Math.min(y1, y2);
      const end = Math.max(y1, y2);
      for (let y = start; y <= end; y++) if (x1 >= 0 && x1 < COLS && y >= 0 && y < ROWS) pathCells.add(`${x1},${y}`);
    } else {
      const start = Math.min(x1, x2);
      const end = Math.max(x1, x2);
      for (let x = start; x <= end; x++) if (x >= 0 && x < COLS && y1 >= 0 && y1 < ROWS) pathCells.add(`${x},${y1}`);
    }
  }
  return { gridPath, pathPoints, pathCells };
}

function buildMapRuntime(mapId) {
  const map = mapById(mapId);
  const lanes = map.lanes.map(buildLaneRuntime);
  const pathCells = new Set();
  for (const lane of lanes) for (const cell of lane.pathCells) pathCells.add(cell);
  return { map, lanes, pathCells };
}

function createBaseState(mapId = MAPS[0].id) {
  const map = mapById(mapId);
  return {
    kingdom: { lives: 28, wave: 0, score: 0, paused: false, speed: 1, waveActive: false, gameOver: false, result: null },
    mapId: map.id,
    mapName: map.name,
    mapTheme: map.theme,
    mapDifficulty: map.difficulty,
    maxWaves: map.maxWaves,
    players: [],
    towers: [],
    enemies: [],
    projectiles: [],
    particles: [],
    waveQueue: [],
    spawnTimer: 0,
    nextEnemyId: 1,
    nextTowerId: 1,
    message: 'Join the room, choose a level, and defend the frontier.',
    bestScore: 0
  };
}

function code() {
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

const rooms = new Map();

function getRoom(roomCode) {
  if (!rooms.has(roomCode)) {
    const mapId = MAPS[0].id;
    rooms.set(roomCode, { code: roomCode, state: createBaseState(mapId), mapRuntime: buildMapRuntime(mapId), sockets: new Set(), lastBroadcast: 0 });
  }
  return rooms.get(roomCode);
}

function makePlayer(name, index) {
  return {
    id: `p${index + 1}`,
    slot: index + 1,
    name: name || `Player ${index + 1}`,
    title: TITLES[index],
    badge: BADGES[index],
    color: COLORS[index],
    gold: 185 + index * 8,
    kills: 0,
    score: 0,
    built: 0,
    donated: 0,
    connected: true
  };
}

function serialize(room, ws) {
  const me = ws.playerId || null;
  return {
    type: 'snapshot',
    roomCode: room.code,
    me,
    state: room.state
  };
}

function send(ws, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

function broadcast(room) {
  for (const ws of room.sockets) send(ws, serialize(room, ws));
}

function setMessage(room, text) {
  room.state.message = text;
}

function activePlayers(room) {
  return room.state.players.filter(player => player.connected);
}

function resetMatch(room) {
  const prevPlayers = room.state.players;
  const bestScore = Math.max(room.state.bestScore || 0, room.state.kingdom.score || 0);
  const sameMapId = room.state.mapId;
  room.state = createBaseState(sameMapId);
  room.mapRuntime = buildMapRuntime(sameMapId);
  room.state.bestScore = bestScore;
  room.state.players = prevPlayers.map((player, index) => ({ ...makePlayer(player.name, index), connected: player.connected }));
  setMessage(room, `A new defense begins on ${room.state.mapName}. Survive ${room.state.maxWaves} waves to unlock the next frontier.`);
}

function getTowerStats(tower) {
  const base = towerTypes[tower.type];
  const level = tower.level;
  return {
    damage: Math.round(base.damage * Math.pow(1.34, level - 1)),
    range: Math.round(base.range * (1 + 0.1 * (level - 1))),
    rate: +(base.rate * Math.pow(1.14, level - 1)).toFixed(2),
    projectileSpeed: base.projectileSpeed,
    slow: base.slow,
    slowDuration: base.slowDuration,
    splash: base.splash
  };
}

function getUpgradeCost(tower) {
  return Math.round(towerTypes[tower.type].cost * (0.85 + tower.level * 0.4));
}

function getSellValue(tower) {
  return Math.floor(tower.spent * 0.72);
}

function makeWave(wave, playerCount, laneCount) {
  const count = 12 + wave * 4 + Math.max(0, playerCount - 1) * 3;
  const queue = [];
  for (let i = 0; i < count; i++) {
    let kind = 'raider';
    if (wave >= 2 && i % 4 === 3) kind = 'scout';
    if (wave >= 3 && i % 5 === 4) kind = 'rogue';
    if (wave >= 4 && i % 6 === 5) kind = 'brute';
    if (wave >= 5 && i % 7 === 6) kind = 'shaman';
    if (wave >= 6 && i % 8 === 7) kind = 'warlock';
    if (wave >= 7 && i % 9 === 8) kind = 'ram';
    if (wave % 5 === 0 && i === count - 1) kind = 'warlord';
    else if (wave % 5 === 0 && i === count - 2) kind = 'ram';
    queue.push({ kind, lane: i % laneCount });
  }
  return queue;
}

function createEnemy(room, payload) {
  const kind = payload.kind;
  const laneIndex = payload.lane || 0;
  const lane = room.mapRuntime.lanes[laneIndex] || room.mapRuntime.lanes[0];
  const wave = room.state.kingdom.wave;
  const playerCount = Math.max(1, activePlayers(room).length);
  const scale = Math.pow(1.17, wave - 1);
  const specs = {
    raider: { hp: 84, speed: 60, radius: 15, reward: 12, color: '#c76858' },
    scout: { hp: 52, speed: 118, radius: 12, reward: 13, color: '#d9a55d' },
    rogue: { hp: 64, speed: 132, radius: 12, reward: 15, color: '#ff8db3', armor: 0.02 },
    brute: { hp: 260, speed: 42, radius: 18, reward: 26, color: '#7f8e97', armor: 0.24 },
    shaman: { hp: 150, speed: 50, radius: 16, reward: 28, color: '#6ee7ff', regen: 4 },
    warlock: { hp: 170, speed: 56, radius: 16, reward: 34, color: '#8b69c8', armor: 0.12 },
    ram: { hp: 420, speed: 60, radius: 20, reward: 42, color: '#c2ff72', armor: 0.18 },
    warlord: { hp: 980, speed: 34, radius: 24, reward: 110, color: '#b2473a', armor: 0.18 }
  }[kind];
  const hp = Math.round(specs.hp * scale * (1 + (playerCount - 1) * 0.1));
  room.state.enemies.push({
    id: room.state.nextEnemyId++, kind, lane: laneIndex,
    x: lane.pathPoints[0].x, y: lane.pathPoints[0].y, segment: 1,
    hp, maxHp: hp,
    baseSpeed: specs.speed * (1 + Math.min(wave, 20) * 0.012),
    radius: specs.radius, reward: specs.reward + Math.floor(wave * 0.8),
    color: specs.color, armor: specs.armor || 0, slowTimer: 0, slowAmount: 1,
    burnTimer: 0, burnDamage: 0, burnTowerId: null, regen: specs.regen || 0, progress: 0, dead: false
  });
}

function playerById(room, id) {
  return room.state.players.find(player => player.id === id);
}

function towerById(room, id) {
  return room.state.towers.find(tower => tower.id === id);
}

function rewardTowerOwner(room, tower, enemy) {
  const owner = playerById(room, tower.ownerId);
  if (!owner) return;
  owner.gold += enemy.reward;
  owner.kills += 1;
  owner.score += Math.round(enemy.maxHp + enemy.reward * 3);
  tower.killValue += enemy.reward;
  room.state.kingdom.score += Math.round(enemy.maxHp + enemy.reward * 4);
}

function damageEnemy(room, enemy, damage, tower, effects = {}) {
  if (enemy.dead) return;
  const actualDamage = Math.max(1, Math.round(damage * (1 - enemy.armor)));
  enemy.hp -= actualDamage;
  if (effects.slow) {
    enemy.slowAmount = effects.slow;
    enemy.slowTimer = Math.max(enemy.slowTimer, effects.slowDuration || 0);
  }
  if (effects.burn) {
    enemy.burnTimer = Math.max(enemy.burnTimer, effects.burnDuration || 1.8);
    enemy.burnDamage = Math.max(enemy.burnDamage, effects.burn);
    enemy.burnTowerId = tower.id;
  }
  if (enemy.hp <= 0) {
    enemy.dead = true;
    rewardTowerOwner(room, tower, enemy);
  }
}

function hitEnemy(room, shot, enemy) {
  const splashTargets = [enemy];
  if (shot.chain) {
    const chained = room.state.enemies
      .filter(other => other !== enemy && !other.dead)
      .sort((a, b) => ((a.x - enemy.x) ** 2 + (a.y - enemy.y) ** 2) - ((b.x - enemy.x) ** 2 + (b.y - enemy.y) ** 2))
      .slice(0, shot.chain);
    splashTargets.push(...chained);
  }
  if (shot.splash) {
    for (const other of room.state.enemies) {
      if (other === enemy || other.dead) continue;
      const dx = other.x - enemy.x;
      const dy = other.y - enemy.y;
      if (dx * dx + dy * dy <= shot.splash * shot.splash) splashTargets.push(other);
    }
  }
  const tower = towerById(room, shot.towerId);
  if (!tower) return;
  for (const target of splashTargets) {
    damageEnemy(room, target, splashTargets.length > 1 && target !== enemy ? shot.damage * 0.55 : shot.damage, tower, {
      slow: shot.slow,
      slowDuration: shot.slowDuration,
      burn: shot.splash ? Math.max(2, Math.round(shot.damage * 0.09)) : 0,
      burnDuration: shot.splash ? 1.8 : 0
    });
  }
}

function chooseTarget(room, tower, range) {
  const rangeSq = range * range;
  let best = null;
  let bestProgress = -Infinity;
  for (const enemy of room.state.enemies) {
    const dx = enemy.x - tower.x;
    const dy = enemy.y - tower.y;
    if (!enemy.dead && dx * dx + dy * dy <= rangeSq && enemy.progress > bestProgress) {
      best = enemy;
      bestProgress = enemy.progress;
    }
  }
  return best;
}

function canBuild(room, col, row) {
  return col >= 0 && col < COLS && row >= 0 && row < ROWS && !room.mapRuntime.pathCells.has(`${col},${row}`) && !room.state.towers.find(t => t.col === col && t.row === row);
}

function startWave(room) {
  if (room.state.kingdom.gameOver || room.state.kingdom.waveActive || room.state.kingdom.wave >= room.state.maxWaves) return;
  room.state.kingdom.wave += 1;
  room.state.kingdom.waveActive = true;
  room.state.waveQueue = makeWave(room.state.kingdom.wave, Math.max(1, activePlayers(room).length), room.mapRuntime.lanes.length);
  room.state.spawnTimer = 0.15;
  setMessage(room, `Wave ${room.state.kingdom.wave}/${room.state.maxWaves} begins on ${room.state.mapName}. Hold the line.`);
}

function endGame(room) {
  room.state.kingdom.gameOver = true;
  room.state.kingdom.waveActive = false;
  room.state.kingdom.result = 'defeat';
  room.state.bestScore = Math.max(room.state.bestScore || 0, room.state.kingdom.score || 0);
  const mvp = [...room.state.players].sort((a, b) => (b.score + b.kills * 30) - (a.score + a.kills * 30))[0];
  setMessage(room, `The gate has fallen at wave ${room.state.kingdom.wave}. ${mvp ? `${mvp.name} led with ${mvp.kills} kills.` : ''}`);
}

function endVictory(room) {
  room.state.kingdom.gameOver = true;
  room.state.kingdom.waveActive = false;
  room.state.kingdom.result = 'victory';
  room.state.bestScore = Math.max(room.state.bestScore || 0, room.state.kingdom.score || 0);
  setMessage(room, `Victory! ${room.state.mapName} is secured. The next frontier is now within reach.`);
}

function updateRoom(room, dt) {
  const state = room.state;
  if (state.kingdom.paused || state.kingdom.gameOver) return;

  if (state.kingdom.waveActive && state.waveQueue.length) {
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      createEnemy(room, state.waveQueue.shift());
      state.spawnTimer = Math.max(0.32, 0.78 - state.kingdom.wave * 0.01);
    }
  }

  for (const enemy of state.enemies) {
    if (enemy.dead) continue;
    if (enemy.slowTimer > 0) enemy.slowTimer -= dt;
    if (enemy.regen > 0 && enemy.hp > 0 && enemy.hp < enemy.maxHp) enemy.hp = Math.min(enemy.maxHp, enemy.hp + enemy.regen * dt * 3);
    if (enemy.burnTimer > 0) {
      enemy.burnTimer -= dt;
      const burnTower = towerById(room, enemy.burnTowerId) || state.towers[0];
      if (burnTower) damageEnemy(room, enemy, enemy.burnDamage * dt * 4, burnTower);
      if (enemy.dead) continue;
    }
    const lane = room.mapRuntime.lanes[enemy.lane] || room.mapRuntime.lanes[0];
    const target = lane.pathPoints[enemy.segment];
    const dx = target.x - enemy.x;
    const dy = target.y - enemy.y;
    const distance = Math.hypot(dx, dy);
    const slowMultiplier = enemy.slowTimer > 0 ? enemy.slowAmount : 1;
    const move = enemy.baseSpeed * slowMultiplier * dt;
    if (distance <= move) {
      enemy.x = target.x;
      enemy.y = target.y;
      enemy.segment += 1;
      if (enemy.segment >= lane.pathPoints.length) {
        enemy.dead = true;
        state.kingdom.lives -= 1;
        if (state.kingdom.lives <= 0) endGame(room);
        continue;
      }
    } else {
      enemy.x += dx / distance * move;
      enemy.y += dy / distance * move;
    }
    enemy.progress = enemy.segment + (distance > 0 ? 1 / distance : 0);
  }

  for (const tower of state.towers) {
    tower.cooldown -= dt;
    const stats = getTowerStats(tower);
    const target = chooseTarget(room, tower, stats.range);
    if (target) {
      tower.angle = Math.atan2(target.y - tower.y, target.x - tower.x);
      if (tower.cooldown <= 0) {
        state.projectiles.push({
          x: tower.x + Math.cos(tower.angle) * 24,
          y: tower.y + Math.sin(tower.angle) * 24,
          targetId: target.id,
          towerId: tower.id,
          damage: stats.damage,
          speed: stats.projectileSpeed,
          color: towerTypes[tower.type].color,
          radius: tower.type === 'ballista' ? 5.5 : tower.type === 'mortar' ? 7 : 4,
          slow: stats.slow,
          slowDuration: stats.slowDuration,
          splash: stats.splash,
          chain: stats.chain,
          dead: false
        });
        tower.cooldown = 1 / stats.rate;
      }
    }
  }

  for (const shot of state.projectiles) {
    if (shot.dead) continue;
    const target = state.enemies.find(enemy => enemy.id === shot.targetId);
    if (!target || target.dead) {
      shot.dead = true;
      continue;
    }
    const dx = target.x - shot.x;
    const dy = target.y - shot.y;
    const distance = Math.hypot(dx, dy);
    const move = shot.speed * dt;
    if (distance <= move + target.radius) {
      hitEnemy(room, shot, target);
      shot.dead = true;
    } else {
      shot.x += dx / distance * move;
      shot.y += dy / distance * move;
    }
  }

  state.enemies = state.enemies.filter(enemy => !enemy.dead);
  state.projectiles = state.projectiles.filter(shot => !shot.dead);

  if (state.kingdom.waveActive && state.waveQueue.length === 0 && state.enemies.length === 0) {
    state.kingdom.waveActive = false;
    const bonus = 40 + state.kingdom.wave * 6 + Math.max(1, activePlayers(room).length) * 8;
    const receivers = activePlayers(room);
    const split = Math.floor(bonus / Math.max(1, receivers.length));
    receivers.forEach(player => { player.gold += split; });
    state.kingdom.score += bonus * 3;
    if (state.kingdom.wave >= state.maxWaves) {
      endVictory(room);
    } else {
      setMessage(room, `Wave ${state.kingdom.wave} repelled. Each defender receives ${split} crowns.`);
    }
  }
}

function handleAction(room, ws, msg) {
  const player = playerById(room, ws.playerId);
  if (!player) return;
  switch (msg.type) {
    case 'start_wave':
      startWave(room);
      break;
    case 'toggle_pause':
      room.state.kingdom.paused = !room.state.kingdom.paused;
      setMessage(room, room.state.kingdom.paused ? 'The kingdom pauses to regroup.' : 'The battle resumes.');
      break;
    case 'toggle_speed':
      room.state.kingdom.speed = room.state.kingdom.speed === 1 ? 2 : 1;
      break;
    case 'donate': {
      const others = room.state.players.filter(p => p.id !== player.id && p.connected);
      if (!others.length || player.gold < 50) break;
      const target = others[0];
      player.gold -= 50;
      player.donated += 50;
      target.gold += 50;
      setMessage(room, `${player.name} gifted 50 crowns to ${target.name}.`);
      break;
    }
    case 'place_tower': {
      const { towerType, col, row } = msg;
      const type = towerTypes[towerType];
      if (!type || !canBuild(room, col, row) || player.gold < type.cost) break;
      player.gold -= type.cost;
      player.built += 1;
      room.state.towers.push({
        id: `t${room.state.nextTowerId++}`,
        ownerId: player.id,
        type: towerType,
        col, row,
        x: col * CELL + CELL / 2,
        y: row * CELL + CELL / 2,
        level: 1,
        cooldown: 0,
        angle: -Math.PI / 2,
        spent: type.cost,
        killValue: 0
      });
      setMessage(room, `${player.name} raised a ${type.name}.`);
      break;
    }
    case 'upgrade_tower': {
      const tower = towerById(room, msg.towerId);
      if (!tower || tower.ownerId !== player.id || tower.level >= 3) break;
      const cost = getUpgradeCost(tower);
      if (player.gold < cost) break;
      player.gold -= cost;
      tower.spent += cost;
      tower.level += 1;
      setMessage(room, `${towerTypes[tower.type].name} upgraded to level ${tower.level}.`);
      break;
    }
    case 'sell_tower': {
      const tower = towerById(room, msg.towerId);
      if (!tower || tower.ownerId !== player.id) break;
      player.gold += getSellValue(tower);
      player.built = Math.max(0, player.built - 1);
      room.state.towers = room.state.towers.filter(t => t.id !== tower.id);
      setMessage(room, `${towerTypes[tower.type].name} sold for ${getSellValue(tower)} crowns.`);
      break;
    }
    case 'restart':
      resetMatch(room);
      break;
  }
}

function assignPlayer(room, ws, requestedName) {
  const existing = room.state.players.find(player => !player.connected);
  if (existing) {
    existing.connected = true;
    existing.name = requestedName || existing.name;
    ws.playerId = existing.id;
    return existing;
  }
  if (room.state.players.length >= 8) return null;
  const player = makePlayer(requestedName, room.state.players.length);
  room.state.players.push(player);
  ws.playerId = player.id;
  return player;
}

const server = http.createServer((req, res) => {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(ROOT, filePath.split('?')[0]);
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404); res.end('Not found'); return;
    }
    const ext = path.extname(filePath);
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.md': 'text/markdown', '.toml': 'text/plain', '.css': 'text/css' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', ws => {
  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === 'create_room') {
      const roomCode = code();
      const room = getRoom(roomCode);
      const chosenLevelId = mapById(msg.levelId || MAPS[0].id).id;
      room.state = createBaseState(chosenLevelId);
      room.mapRuntime = buildMapRuntime(chosenLevelId);
      room.sockets.add(ws);
      ws.roomCode = roomCode;
      const player = assignPlayer(room, ws, msg.name);
      if (!player) return send(ws, { type: 'error', message: 'Room is full.' });
      setMessage(room, `${player.name} founded room ${roomCode} on ${room.state.mapName} (${room.state.mapDifficulty}). Share the code with allies.`);
      broadcast(room);
      return;
    }
    if (msg.type === 'join_room') {
      const roomCode = String(msg.roomCode || '').trim().toUpperCase();
      if (!roomCode || !rooms.has(roomCode)) return send(ws, { type: 'error', message: 'Room not found.' });
      const room = getRoom(roomCode);
      const player = assignPlayer(room, ws, msg.name);
      if (!player) return send(ws, { type: 'error', message: 'Room is full (max 8 players).' });
      room.sockets.add(ws);
      ws.roomCode = roomCode;
      setMessage(room, `${player.name} joined the war council.`);
      broadcast(room);
      return;
    }
    if (!ws.roomCode || !rooms.has(ws.roomCode)) return;
    handleAction(getRoom(ws.roomCode), ws, msg);
    broadcast(getRoom(ws.roomCode));
  });

  ws.on('close', () => {
    if (!ws.roomCode || !rooms.has(ws.roomCode)) return;
    const room = getRoom(ws.roomCode);
    room.sockets.delete(ws);
    const player = playerById(room, ws.playerId);
    if (player) player.connected = false;
    if (room.sockets.size === 0) {
      room.emptySince = Date.now();
    } else {
      setMessage(room, `${player ? player.name : 'A player'} disconnected.`);
      broadcast(room);
    }
  });
});

setInterval(() => {
  for (const [roomCode, room] of rooms) {
    updateRoom(room, 0.05 * room.state.kingdom.speed);
    if (room.sockets.size) broadcast(room);
    if (room.sockets.size === 0 && room.emptySince && Date.now() - room.emptySince > 1000 * 60 * 30) rooms.delete(roomCode);
  }
}, 50);

server.listen(PORT, () => {
  console.log(`King's March server running on http://localhost:${PORT}`);
});
