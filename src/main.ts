import './style.css';
import bodyUrl from '../assets/snake/body-straight.png';
import cornerUrl from '../assets/snake/body-corner.png';
import tailUrl from '../assets/snake/tail.png';
import head0Url from '../assets/snake/head/head-0.png';
import head1Url from '../assets/snake/head/head-1.png';
import head2Url from '../assets/snake/head/head-2.png';
import head3Url from '../assets/snake/head/head-3.png';
import eatUrl from '../assets/audio/eat.wav';
import comboUrl from '../assets/audio/combo-up.wav';
import deathUrl from '../assets/audio/death.wav';
import musicUrl from '../assets/audio/coil-loop.wav';

type Dir = 'up' | 'down' | 'left' | 'right';
type Screen = 'title' | 'howto' | 'playing' | 'paused' | 'gameover' | 'cleared';
type Cell = { col: number; row: number };

const W = 1280;
const H = 720;
const BOARD_X = 160;
const BOARD_Y = 120;
const COLS = 30;
const ROWS = 18;
const CELL = 32;
const TICK = 0.125;
const COMBO_SECONDS = 3.5;
const BEST_KEY = 'coil.best';
const P = {
  bg: '#0b0e14',
  field: '#0f1420',
  grid: '#161c28',
  wall: '#2a3550',
  head: '#5ef38c',
  body: '#2fd07a',
  pellet: '#ff5c8a',
  combo: '#ffd23f',
  text: '#e6edf3',
  sub: '#8a94a6',
  faint: '#4a5567',
};

const DIRS: Record<Dir, Cell> = {
  up: { col: 0, row: -1 },
  down: { col: 0, row: 1 },
  left: { col: -1, row: 0 },
  right: { col: 1, row: 0 },
};
const ANGLE: Record<Dir, number> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };

class Rng {
  seed: number;
  constructor(seed = 0xdecafbad) {
    this.seed = seed >>> 0;
  }
  next() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 0x100000000;
  }
}

class AudioBus {
  muted = false;
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private music: AudioBufferSourceNode | null = null;
  private loaded = false;

  async unlock() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
    if (!this.loaded) {
      this.loaded = true;
      await Promise.all([
        this.load('eat', eatUrl),
        this.load('combo', comboUrl),
        this.load('death', deathUrl),
        this.load('music', musicUrl),
      ]).catch(() => undefined);
    }
  }

  toggle() {
    this.muted = !this.muted;
    if (this.muted) this.stopMusic();
    else void this.startMusic();
  }

  async startMusic() {
    if (this.muted) return;
    await this.unlock().catch(() => undefined);
    if (!this.ctx || this.music || !this.buffers.has('music')) return;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = 0.28;
    src.buffer = this.buffers.get('music')!;
    src.loop = true;
    src.connect(gain).connect(this.ctx.destination);
    src.start();
    this.music = src;
    src.onended = () => {
      if (this.music === src) this.music = null;
    };
  }

  stopMusic() {
    this.music?.stop();
    this.music = null;
  }

  play(name: 'eat' | 'combo' | 'death') {
    if (this.muted || !this.ctx || !this.buffers.has(name)) return;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = name === 'death' ? 0.65 : 0.5;
    src.buffer = this.buffers.get(name)!;
    src.connect(gain).connect(this.ctx.destination);
    src.start();
  }

  private async load(name: string, url: string) {
    if (!this.ctx || this.buffers.has(name)) return;
    const res = await fetch(url);
    const arr = await res.arrayBuffer();
    this.buffers.set(name, await this.ctx.decodeAudioData(arr));
  }
}

class Game {
  canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  ctx = this.canvas.getContext('2d')!;
  rng = new Rng(0xc011);
  audio = new AudioBus();
  images = new Map<string, HTMLImageElement>();
  screen: Screen = 'title';
  menuIndex = 0;
  pauseIndex = 0;
  overIndex = 0;
  score = 0;
  best = Number(localStorage.getItem(BEST_KEY) || 0);
  combo = 1;
  comboWindow = 0;
  ticks = 0;
  simTime = 0;
  dir: Dir = 'right';
  turnQueue: Dir[] = [];
  snake: Cell[] = [];
  pellet: Cell | null = null;
  ended = false;
  endReason: 'dead' | 'cleared' | null = null;
  autoStep = true;
  debug = false;
  accumulator = 0;
  lastFrame = 0;
  headAnim = 0;
  keys = new Set<string>();

  constructor() {
    this.ctx.imageSmoothingEnabled = false;
    this.bindInput();
    this.installApi();
    void this.loadImages().then(() => this.loop(0));
  }

  reset(seed?: number) {
    this.rng = new Rng(seed ?? 0xc011);
    this.screen = 'title';
    this.menuIndex = 0;
    this.score = 0;
    this.combo = 1;
    this.comboWindow = 0;
    this.ticks = 0;
    this.simTime = 0;
    this.dir = 'right';
    this.turnQueue = [];
    this.snake = [];
    this.pellet = null;
    this.ended = false;
    this.endReason = null;
    this.autoStep = false;
  }

  startRound() {
    this.screen = 'playing';
    this.score = 0;
    this.combo = 1;
    this.comboWindow = 0;
    this.ticks = 0;
    this.simTime = 0;
    this.dir = 'right';
    this.turnQueue = [];
    this.snake = [
      { col: 15, row: 8 },
      { col: 14, row: 8 },
      { col: 13, row: 8 },
    ];
    this.ended = false;
    this.endReason = null;
    this.pellet = this.spawnPellet();
    void this.audio.startMusic();
  }

  setSnake(cells: Cell[], dir: Dir) {
    this.snake = cells.map((c) => ({ col: c.col, row: c.row }));
    this.dir = dir;
    this.turnQueue = [];
  }

  setPellet(cell: Cell) {
    this.pellet = { col: cell.col, row: cell.row };
  }

  setCombo(multiplier: number, windowSeconds: number) {
    this.combo = Math.max(1, Math.min(5, Math.trunc(multiplier)));
    this.comboWindow = Math.max(0, windowSeconds);
  }

  setScore(points: number) {
    this.score = Math.max(0, Math.trunc(points));
    this.updateBest();
  }

  snapshot() {
    return {
      version: 1,
      screen: this.screen,
      mode: 'classic',
      score: this.score,
      best: this.best,
      combo: this.combo,
      comboWindow: this.comboWindow,
      comboFraction: this.comboWindow / COMBO_SECONDS,
      muted: this.audio.muted,
      ticks: this.ticks,
      simTime: this.simTime,
      dir: this.dir,
      snake: this.snake.map((c) => ({ ...c })),
      length: this.snake.length,
      pellet: this.pellet ? { ...this.pellet } : null,
      obstacles: [],
      menuIndex: this.activeMenuIndex(),
      ended: this.ended,
      endReason: this.endReason,
    };
  }

  step(ticks: number) {
    if (!Number.isInteger(ticks) || ticks < 0) throw new Error('step(ticks) requires a non-negative whole number');
    this.autoStep = false;
    for (let i = 0; i < ticks; i++) this.tick();
  }

  setAutoStep(enabled: boolean) {
    this.autoStep = !!enabled;
    this.accumulator = 0;
  }

  press(code: string) {
    this.keyDown(code);
    this.keyUp(code);
  }

  keyDown(code: string) {
    if (this.keys.has(code)) return;
    this.keys.add(code);
    void this.audio.unlock();
    this.handleKey(code);
  }

  keyUp(code: string) {
    this.keys.delete(code);
  }

  private tick() {
    if (this.screen !== 'playing' || this.ended || this.snake.length === 0) return;
    const nextTurn = this.turnQueue.shift();
    if (nextTurn && this.isPerpendicular(this.dir, nextTurn)) this.dir = nextTurn;
    const d = DIRS[this.dir];
    const next = { col: this.snake[0].col + d.col, row: this.snake[0].row + d.row };
    const willEat = !!this.pellet && same(next, this.pellet);
    const solid = willEat ? this.snake : this.snake.slice(0, -1);
    if (this.isWall(next) || solid.some((c) => same(c, next))) {
      this.end('dead');
      return;
    }
    this.snake.unshift(next);
    if (!willEat) this.snake.pop();
    if (willEat) {
      this.onEat();
      this.pellet = this.spawnPellet();
      if (!this.pellet) {
        this.end('cleared');
        return;
      }
    }
    this.ticks++;
    this.simTime += TICK;
    if (this.comboWindow > 0) {
      this.comboWindow = Math.max(0, this.comboWindow - TICK);
      if (this.comboWindow === 0) this.combo = 1;
    }
  }

  private onEat() {
    const rose = this.comboWindow > 0 && this.combo < 5;
    this.combo = this.comboWindow > 0 ? Math.min(5, this.combo + 1) : 1;
    this.score += 10 * this.combo;
    this.comboWindow = COMBO_SECONDS;
    this.headAnim = 1;
    this.updateBest();
    this.audio.play('eat');
    if (rose || this.combo > 1) this.audio.play('combo');
  }

  private end(reason: 'dead' | 'cleared') {
    this.ended = true;
    this.endReason = reason;
    this.screen = reason === 'dead' ? 'gameover' : 'cleared';
    this.overIndex = 0;
    this.updateBest();
    this.audio.play('death');
    this.audio.stopMusic();
  }

  private spawnPellet() {
    const occupied = new Set(this.snake.map(key));
    const valid: Cell[] = [];
    for (let row = 1; row < ROWS - 1; row++) {
      for (let col = 1; col < COLS - 1; col++) {
        if (!occupied.has(`${col},${row}`)) valid.push({ col, row });
      }
    }
    if (!valid.length) return null;
    return valid[Math.floor(this.rng.next() * valid.length)];
  }

  private updateBest() {
    if (this.score > this.best) {
      this.best = this.score;
      localStorage.setItem(BEST_KEY, String(this.best));
    }
  }

  private bindInput() {
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keyDown(e.code);
    });
    addEventListener('keyup', (e) => this.keyUp(e.code));
  }

  private handleKey(code: string) {
    if (code === 'Backquote') {
      this.debug = !this.debug;
      return;
    }
    if (code === 'KeyM') {
      this.audio.toggle();
      return;
    }
    if (this.screen === 'playing') {
      if (code === 'Escape' || code === 'KeyP') {
        this.screen = 'paused';
        this.pauseIndex = 0;
        return;
      }
      const dir = codeToDir(code);
      if (dir) this.queueTurn(dir);
      return;
    }
    if (this.screen === 'title') this.handleMenu(code, ['CLASSIC', 'HOW TO PLAY'], (i) => (i === 0 ? this.startRound() : (this.screen = 'howto')));
    else if (this.screen === 'howto' && (code === 'Escape' || code === 'Enter' || code === 'Space')) this.screen = 'title';
    else if (this.screen === 'paused') this.handlePause(code);
    else if (this.screen === 'gameover' || this.screen === 'cleared') this.handleOver(code);
  }

  private handleMenu(code: string, items: string[], confirm: (index: number) => void) {
    if (isUp(code)) this.menuIndex = (this.menuIndex + items.length - 1) % items.length;
    else if (isDown(code)) this.menuIndex = (this.menuIndex + 1) % items.length;
    else if (code === 'Enter' || code === 'Space') confirm(this.menuIndex);
  }

  private handlePause(code: string) {
    const n = 3;
    if (isUp(code)) this.pauseIndex = (this.pauseIndex + n - 1) % n;
    else if (isDown(code)) this.pauseIndex = (this.pauseIndex + 1) % n;
    else if (code === 'Escape') this.screen = 'playing';
    else if (code === 'Enter' || code === 'Space') {
      if (this.pauseIndex === 0) this.screen = 'playing';
      if (this.pauseIndex === 1) this.startRound();
      if (this.pauseIndex === 2) this.resetToMenu();
    }
  }

  private handleOver(code: string) {
    const n = 2;
    if (isUp(code)) this.overIndex = (this.overIndex + n - 1) % n;
    else if (isDown(code)) this.overIndex = (this.overIndex + 1) % n;
    else if (code === 'Escape') this.resetToMenu();
    else if (code === 'Enter' || code === 'Space') {
      if (this.overIndex === 0) this.startRound();
      else this.resetToMenu();
    }
  }

  private resetToMenu() {
    this.screen = 'title';
    this.menuIndex = 0;
    this.audio.stopMusic();
  }

  private queueTurn(dir: Dir) {
    if (this.turnQueue.length >= 2) return;
    const basis = this.turnQueue.at(-1) ?? this.dir;
    if (dir !== basis && this.isPerpendicular(basis, dir)) this.turnQueue.push(dir);
  }

  private isPerpendicular(a: Dir, b: Dir) {
    return (a === 'left' || a === 'right') !== (b === 'left' || b === 'right');
  }

  private isWall(c: Cell) {
    return c.col <= 0 || c.col >= COLS - 1 || c.row <= 0 || c.row >= ROWS - 1;
  }

  private activeMenuIndex() {
    if (this.screen === 'paused') return this.pauseIndex;
    if (this.screen === 'gameover' || this.screen === 'cleared') return this.overIndex;
    return this.menuIndex;
  }

  private async loadImages() {
    await Promise.all(
      [
        ['body', bodyUrl],
        ['corner', cornerUrl],
        ['tail', tailUrl],
        ['h0', head0Url],
        ['h1', head1Url],
        ['h2', head2Url],
        ['h3', head3Url],
      ].map(([name, url]) => loadImage(url).then((img) => this.images.set(name, img))),
    );
  }

  private loop = (time: number) => {
    const dt = Math.min(0.25, (time - this.lastFrame) / 1000 || 0);
    this.lastFrame = time;
    if (this.autoStep && this.screen === 'playing') {
      this.accumulator += dt;
      while (this.accumulator >= TICK) {
        this.tick();
        this.accumulator -= TICK;
      }
    }
    if (this.headAnim > 0) this.headAnim = Math.min(3.99, this.headAnim + dt * 12);
    if (this.headAnim >= 3.99) this.headAnim = 0;
    this.render();
    requestAnimationFrame(this.loop);
  };

  private render() {
    const c = this.ctx;
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, W, H);
    c.fillStyle = P.bg;
    c.fillRect(0, 0, W, H);
    if (this.screen === 'title') this.drawTitle();
    else if (this.screen === 'howto') this.drawHowTo();
    else {
      this.drawHud();
      this.drawBoard();
      if (this.screen === 'paused' || this.screen === 'gameover' || this.screen === 'cleared') {
        c.fillStyle = 'rgba(5,8,13,0.62)';
        c.fillRect(0, 0, W, H);
        this.drawHud(0.35);
        this.drawBoard(0.45);
      }
      if (this.screen === 'paused') this.drawPanel('PAUSED', ['RESUME', 'RESTART', 'QUIT TO MENU'], this.pauseIndex, 'ROUND FROZEN');
      if (this.screen === 'gameover') this.drawPanel('GAME OVER', ['PLAY AGAIN', 'MENU'], this.overIndex, `SCORE ${pad(this.score)}`, `BEST ${pad(this.best)}`, 'ROUND ENDED');
      if (this.screen === 'cleared') this.drawPanel('BOARD CLEARED', ['PLAY AGAIN', 'MENU'], this.overIndex, `SCORE ${pad(this.score)}`, `BEST ${pad(this.best)}`, 'PERFECT COIL');
    }
    if (this.debug) this.drawDebug();
  }

  private drawTitle() {
    const c = this.ctx;
    c.save();
    c.strokeStyle = '#182033';
    c.lineWidth = 2;
    roundRect(c, 160, 118, 960, 580, 14);
    c.stroke();
    this.drawGhostBoard();
    c.shadowColor = P.head;
    c.shadowBlur = 32;
    c.fillStyle = P.head;
    c.font = 'bold 148px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.textAlign = 'center';
    c.fillText('COIL', 640, 262);
    c.shadowBlur = 0;
    c.fillStyle = P.sub;
    c.font = '30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText('G R I D   S E R P E N T', 640, 358);
    c.fillStyle = P.faint;
    c.font = '18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(`B E S T   ${pad(this.best)}`, 640, 398);
    this.drawMenu(['CLASSIC', 'HOW TO PLAY'], this.menuIndex, 640, 485);
    c.fillStyle = P.faint;
    c.font = '16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText('▲ ▼ MOVE        ENTER SELECT        M SOUND', 640, 686);
    c.restore();
  }

  private drawHowTo() {
    const c = this.ctx;
    c.save();
    c.fillStyle = P.text;
    c.textAlign = 'center';
    c.shadowColor = P.head;
    c.shadowBlur = 18;
    c.font = 'bold 70px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText('HOW TO PLAY', 640, 170);
    c.shadowBlur = 0;
    c.font = '24px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const lines = [
      'ARROWS OR WASD TURN ON THE GRID.',
      'EAT PELLETS TO GROW AND SCORE.',
      'EAT AGAIN WITHIN 3.5 SECONDS TO RAISE COMBO.',
      'THE MULTIPLIER CAPS AT x5.',
      'ESC OR P PAUSES.  M TOGGLES SOUND.',
      'ENTER, SPACE, OR ESC RETURNS.',
    ];
    lines.forEach((line, i) => {
      c.fillStyle = i === 2 || i === 3 ? P.combo : P.sub;
      c.fillText(line, 640, 270 + i * 46);
    });
    c.restore();
  }

  private drawGhostBoard() {
    const c = this.ctx;
    c.save();
    c.globalAlpha = 0.35;
    c.fillStyle = P.head;
    c.fillRect(598, 357, 56, 24);
    c.fillRect(630, 325, 24, 56);
    c.beginPath();
    c.fillStyle = P.pellet;
    c.shadowColor = P.pellet;
    c.shadowBlur = 16;
    c.arc(878, 296, 7, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  private drawHud(alpha = 1) {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.textAlign = 'left';
    c.fillStyle = P.faint;
    c.font = '18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText('C L A S S I C', 40, 66);
    c.fillStyle = P.sub;
    c.fillText('S C O R E', 200, 44);
    c.fillStyle = P.text;
    c.font = 'bold 48px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(pad(this.score), 200, 90);
    c.textAlign = 'right';
    c.fillStyle = P.sub;
    c.font = '18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText('B E S T', 1080, 44);
    c.fillStyle = P.text;
    c.font = 'bold 48px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(pad(this.best), 1080, 90);
    c.fillStyle = P.faint;
    c.font = '16px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(this.audio.muted ? 'MUTED [M]' : 'SOUND [M]', 1235, 105);
    if (this.combo >= 2) {
      c.textAlign = 'center';
      c.shadowColor = P.combo;
      c.shadowBlur = 16;
      c.fillStyle = P.combo;
      c.font = 'bold 34px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      c.fillText(`x${this.combo}`, 640, 70);
      c.shadowBlur = 0;
      c.fillStyle = '#40391b';
      c.fillRect(565, 86, 150, 4);
      c.fillStyle = P.combo;
      c.fillRect(565, 86, 150 * (this.comboWindow / COMBO_SECONDS), 4);
    }
    c.restore();
  }

  private drawBoard(alpha = 1) {
    const c = this.ctx;
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = P.field;
    c.fillRect(BOARD_X, BOARD_Y, COLS * CELL, ROWS * CELL);
    c.strokeStyle = P.grid;
    c.lineWidth = 1;
    for (let col = 1; col < COLS; col++) line(c, BOARD_X + col * CELL, BOARD_Y, BOARD_X + col * CELL, BOARD_Y + ROWS * CELL);
    for (let row = 1; row < ROWS; row++) line(c, BOARD_X, BOARD_Y + row * CELL, BOARD_X + COLS * CELL, BOARD_Y + row * CELL);
    c.fillStyle = P.wall;
    c.fillRect(BOARD_X, BOARD_Y, COLS * CELL, CELL);
    c.fillRect(BOARD_X, BOARD_Y + (ROWS - 1) * CELL, COLS * CELL, CELL);
    c.fillRect(BOARD_X, BOARD_Y, CELL, ROWS * CELL);
    c.fillRect(BOARD_X + (COLS - 1) * CELL, BOARD_Y, CELL, ROWS * CELL);
    if (this.pellet) this.drawPellet(this.pellet);
    this.drawSnake();
    c.restore();
  }

  private drawPellet(cell: Cell) {
    const c = this.ctx;
    const x = BOARD_X + cell.col * CELL + CELL / 2;
    const y = BOARD_Y + cell.row * CELL + CELL / 2;
    c.save();
    c.shadowColor = P.pellet;
    c.shadowBlur = 18;
    c.fillStyle = P.pellet;
    c.beginPath();
    c.arc(x, y, 7, 0, Math.PI * 2);
    c.fill();
    c.shadowBlur = 0;
    c.fillStyle = '#ffc0d0';
    c.beginPath();
    c.arc(x - 2, y - 2, 2, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  private drawSnake() {
    if (!this.snake.length) return;
    for (let i = this.snake.length - 1; i >= 0; i--) {
      const cell = this.snake[i];
      if (i === 0) this.drawSprite(this.images.get(`h${Math.floor(this.headAnim)}`)!, cell, this.dir, P.head);
      else if (i === this.snake.length - 1) this.drawSprite(this.images.get('tail')!, cell, dirBetween(cell, this.snake[i - 1]), P.body);
      else {
        const toHead = dirBetween(cell, this.snake[i - 1]);
        const toTail = dirBetween(cell, this.snake[i + 1]);
        if (opposite(toHead, toTail)) this.drawSprite(this.images.get('body')!, cell, toHead === 'left' || toHead === 'right' ? 'right' : 'down', P.body);
        else this.drawCorner(cell, toHead, toTail);
      }
    }
  }

  private drawCorner(cell: Cell, a: Dir, b: Dir) {
    const dirs = new Set([a, b]);
    let rot: Dir = 'up';
    let flip = false;
    if (dirs.has('left') && dirs.has('up')) rot = 'right';
    if (dirs.has('up') && dirs.has('right')) rot = 'down';
    if (dirs.has('right') && dirs.has('down')) rot = 'left';
    if (dirs.has('down') && dirs.has('left')) {
      rot = 'right';
      flip = true;
    }
    this.drawSprite(this.images.get('corner')!, cell, rot, P.body, flip);
  }

  private drawSprite(img: HTMLImageElement, cell: Cell, dir: Dir, glow: string, flip = false) {
    const c = this.ctx;
    const x = BOARD_X + cell.col * CELL;
    const y = BOARD_Y + cell.row * CELL;
    c.save();
    c.shadowColor = glow;
    c.shadowBlur = 12;
    c.translate(x + CELL / 2, y + CELL / 2);
    c.rotate(ANGLE[dir]);
    if (flip) c.scale(1, -1);
    c.drawImage(img, -CELL / 2, -CELL / 2, CELL, CELL);
    c.restore();
  }

  private drawPanel(title: string, items: string[], selected: number, line1?: string, line2?: string, eyebrow?: string) {
    const c = this.ctx;
    c.save();
    roundRect(c, 360, 148, 560, 420, 18);
    c.fillStyle = 'rgba(15,20,32,0.96)';
    c.fill();
    c.strokeStyle = '#22304b';
    c.stroke();
    c.textAlign = 'center';
    c.fillStyle = P.sub;
    c.font = '20px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(eyebrow ?? '', 640, 210);
    c.fillStyle = P.head;
    c.shadowColor = P.head;
    c.shadowBlur = 22;
    c.font = title.length > 10 ? 'bold 44px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : 'bold 56px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.fillText(title, 640, 264);
    c.shadowBlur = 0;
    if (line1) {
      c.fillStyle = P.text;
      c.font = 'bold 32px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      c.fillText(line1, 640, 328);
    }
    if (line2) {
      c.fillStyle = P.sub;
      c.font = '22px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      c.fillText(line2, 640, 374);
    }
    this.drawMenu(items, selected, 640, line2 ? 442 : 354);
    c.restore();
  }

  private drawMenu(items: string[], selected: number, x: number, y: number) {
    const c = this.ctx;
    c.save();
    c.textAlign = 'center';
    items.forEach((item, i) => {
      const yy = y + i * 58;
      const on = i === selected;
      c.font = `${on ? 'bold ' : ''}30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      c.shadowColor = on ? P.head : 'transparent';
      c.shadowBlur = on ? 16 : 0;
      c.fillStyle = on ? P.text : P.sub;
      c.fillText(`${on ? '▸ ' : '  '}${spaced(item)}${on ? ' ◂' : '  '}`, x, yy);
    });
    c.restore();
  }

  private drawDebug() {
    const s = this.snapshot();
    const c = this.ctx;
    c.save();
    c.fillStyle = 'rgba(0,0,0,0.72)';
    c.fillRect(18, 120, 320, 180);
    c.fillStyle = P.text;
    c.font = '14px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    c.textAlign = 'left';
    [
      `screen ${s.screen} mode ${s.mode}`,
      `score ${s.score} best ${s.best}`,
      `combo x${s.combo} ${s.comboWindow.toFixed(2)}s`,
      `dir ${s.dir} len ${s.length}`,
      `head ${s.snake[0]?.col},${s.snake[0]?.row}`,
      `pellet ${s.pellet ? `${s.pellet.col},${s.pellet.row}` : 'none'}`,
      `ticks ${s.ticks} auto ${this.autoStep}`,
    ].forEach((lineText, i) => c.fillText(lineText, 30, 145 + i * 22));
    c.restore();
  }

  private installApi() {
    Object.assign(window, {
      __coil: {
        version: 1,
        reset: (options?: { seed?: number }) => this.reset(options?.seed),
        step: (ticks: number) => this.step(ticks),
        snapshot: () => this.snapshot(),
        setAutoStep: (enabled: boolean) => this.setAutoStep(enabled),
        startRound: () => this.startRound(),
        setSnake: (cells: Cell[], dir: Dir) => this.setSnake(cells, dir),
        setPellet: (cell: Cell) => this.setPellet(cell),
        setCombo: (multiplier: number, windowSeconds: number) => this.setCombo(multiplier, windowSeconds),
        setScore: (points: number) => this.setScore(points),
        keyDown: (code: string) => this.keyDown(code),
        keyUp: (code: string) => this.keyUp(code),
        press: (code: string) => this.press(code),
      },
    });
  }
}

function same(a: Cell, b: Cell) {
  return a.col === b.col && a.row === b.row;
}

function key(c: Cell) {
  return `${c.col},${c.row}`;
}

function codeToDir(code: string): Dir | null {
  if (code === 'ArrowUp' || code === 'KeyW') return 'up';
  if (code === 'ArrowDown' || code === 'KeyS') return 'down';
  if (code === 'ArrowLeft' || code === 'KeyA') return 'left';
  if (code === 'ArrowRight' || code === 'KeyD') return 'right';
  return null;
}

function isUp(code: string) {
  return code === 'ArrowUp' || code === 'KeyW';
}

function isDown(code: string) {
  return code === 'ArrowDown' || code === 'KeyS';
}

function pad(n: number) {
  return String(n).padStart(4, '0');
}

function spaced(s: string) {
  return s.split('').join(' ');
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function dirBetween(from: Cell, to: Cell): Dir {
  if (to.col > from.col) return 'right';
  if (to.col < from.col) return 'left';
  if (to.row > from.row) return 'down';
  return 'up';
}

function opposite(a: Dir, b: Dir) {
  return (a === 'left' && b === 'right') || (a === 'right' && b === 'left') || (a === 'up' && b === 'down') || (a === 'down' && b === 'up');
}

function line(c: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  c.beginPath();
  c.moveTo(x1 + 0.5, y1 + 0.5);
  c.lineTo(x2 + 0.5, y2 + 0.5);
  c.stroke();
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

declare global {
  interface Window {
    __coil: unknown;
  }
}

new Game();
