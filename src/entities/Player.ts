import Phaser, { Physics, Input } from "phaser";
import type { Scene } from "phaser";
import { TileType, WORLD_CONFIG, layerOf } from "../types/index.ts";
import type { TileGenerator } from "../world/TileGenerator.ts";
import { tweaks } from "../tweaks.ts";

interface Drill {
  dx: number;
  dy: number;
  tileX: number;
  tileY: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  elapsed: number;
  duration: number;
}

export class Player {
  private sprite: Physics.Arcade.Sprite;
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private wasd: {
    W: Input.Keyboard.Key;
    A: Input.Keyboard.Key;
    S: Input.Keyboard.Key;
    D: Input.Keyboard.Key;
  } | null = null;
  private interactKey: Input.Keyboard.Key | null = null;
  private tileGenerator: TileGenerator;
  private onTileMined: ((x: number, y: number, type: TileType) => void) | null = null;
  private onInteract: (() => void) | null = null;

  private drill: Drill | null = null;
  /** True during a frame in which the vehicle drove, flew or drilled. Only then does the battery drain. */
  private working = false;
  private flying = false;
  private driving = false;

  private battery = 100;
  private readonly MAX_BATTERY = 100;

  private coal = 6;
  private iron = 0;
  private drillLevel = 0;

  constructor(scene: Scene, x: number, y: number, tileGenerator: TileGenerator) {
    this.tileGenerator = tileGenerator;

    this.sprite = scene.physics.add.sprite(x, y, "player");
    this.sprite.setCollideWorldBounds(false);
    this.sprite.setBounce(0);
    this.sprite.setDragX(800);
    this.sprite.setDepth(10);

    // Small hitbox for easy movement through 1-tile gaps
    const hitboxSize = 20;
    const offset = (48 - hitboxSize) / 2;
    this.sprite.body?.setSize(hitboxSize, hitboxSize);
    this.sprite.body?.setOffset(offset, offset);

    if (scene.input.keyboard) {
      this.cursors = scene.input.keyboard.createCursorKeys();
      this.wasd = {
        W: scene.input.keyboard.addKey(Input.Keyboard.KeyCodes.W),
        A: scene.input.keyboard.addKey(Input.Keyboard.KeyCodes.A),
        S: scene.input.keyboard.addKey(Input.Keyboard.KeyCodes.S),
        D: scene.input.keyboard.addKey(Input.Keyboard.KeyCodes.D),
      };
      this.interactKey = scene.input.keyboard.addKey(Input.Keyboard.KeyCodes.E);
    }
  }

  setTileMinedCallback(callback: (x: number, y: number, type: TileType) => void): void {
    this.onTileMined = callback;
  }

  setInteractCallback(callback: () => void): void {
    this.onInteract = callback;
  }

  update(_time: number, delta: number): void {
    if (!this.cursors || !this.wasd) return;

    const movingLeft = this.cursors.left.isDown || this.wasd.A.isDown;
    const movingRight = this.cursors.right.isDown || this.wasd.D.isDown;
    const movingUp = this.cursors.up.isDown || this.wasd.W.isDown;
    const movingDown = this.cursors.down.isDown || this.wasd.S.isDown;
    this.flying = false;
    this.driving = false;

    if (this.drill) {
      const { dx, dy } = this.drill;
      const held = dy === 1 ? movingDown : dx === -1 ? movingLeft : movingRight;
      this.working = held;
      if (held && this.battery > 0) this.advanceDrill(delta);
      else this.cancelDrill();
      return;
    }

    const body = this.sprite.body as Physics.Arcade.Body;
    const deltaSeconds = delta / 1000;
    const grounded = body.blocked.down;
    this.working = movingLeft || movingRight;
    this.driving = this.working && grounded;

    if (movingLeft) body.setVelocityX(-tweaks.moveSpeed);
    else if (movingRight) body.setVelocityX(tweaks.moveSpeed);

    // Thrust builds up speed instead of setting it, so lift-off feels heavy.
    if (movingUp && this.battery > 0) {
      body.setVelocityY(Math.max(-tweaks.flyMaxSpeed, body.velocity.y - tweaks.flyAcceleration * deltaSeconds));
      this.working = true;
      this.flying = true;
    }

    // Drilling, as in Motherload: only from the ground, down or into a wall you push against.
    if (grounded && this.battery > 0 && !movingUp) {
      if (movingDown && !movingLeft && !movingRight) this.startDrill(0, 1);
      else if (movingLeft && body.blocked.left) this.startDrill(-1, 0);
      else if (movingRight && body.blocked.right) this.startDrill(1, 0);
    }

    if (this.interactKey && Phaser.Input.Keyboard.JustDown(this.interactKey)) {
      this.onInteract?.();
    }
  }

  private startDrill(dx: number, dy: number): void {
    const tileSize = WORLD_CONFIG.tileSize;
    const tileX = Math.floor(this.sprite.x / tileSize) + dx;
    const tileY = Math.floor(this.sprite.y / tileSize) + dy;
    if (this.tileGenerator.getTile(tileX, tileY) === TileType.AIR) return;

    const body = this.sprite.body as Physics.Arcade.Body;
    body.setVelocity(0, 0);
    body.enable = false;
    this.drill = {
      dx,
      dy,
      tileX,
      tileY,
      fromX: this.sprite.x,
      fromY: this.sprite.y,
      toX: (tileX + 0.5) * tileSize,
      // Sideways the vehicle keeps its height; down it sinks into the block.
      toY: dy === 0 ? this.sprite.y : (tileY + 0.5) * tileSize,
      elapsed: 0,
      duration: this.drillSecondsFor(tileY) * 1000,
    };
  }

  /**
   * Each layer harder than the drill multiplies the time by the hardness factor, so two layers
   * ahead is a wall. Each level the drill is ahead of the rock cuts a quarter off.
   */
  drillSecondsFor(tileY: number): number {
    const lead = layerOf(tileY) - this.drillLevel;
    const factor = lead > 0 ? Math.pow(tweaks.hardnessFactor, lead) : Math.pow(0.75, -lead);
    return tweaks.drillSeconds * factor;
  }

  getDrillLevel(): number {
    return this.drillLevel;
  }

  upgradeDrill(): void {
    this.drillLevel++;
  }

  /** Letting go of the key backs the vehicle out; the block stays whole. */
  private cancelDrill(): void {
    const drill = this.drill;
    if (!drill) return;
    this.drill = null;
    const body = this.sprite.body as Physics.Arcade.Body;
    body.enable = true;
    body.reset(drill.fromX, drill.fromY);
  }

  private advanceDrill(delta: number): void {
    const drill = this.drill;
    if (!drill) return;
    drill.elapsed += delta;
    const progress = Math.min(1, drill.elapsed / drill.duration);
    // The vehicle bites in slowly, then breaks through.
    const eased = progress * progress;
    const shake = progress < 1 ? (Math.random() - 0.5) * 3 : 0;
    this.sprite.setPosition(
      drill.fromX + (drill.toX - drill.fromX) * eased + shake,
      drill.fromY + (drill.toY - drill.fromY) * eased,
    );
    if (progress < 1) return;

    const type = this.tileGenerator.getTile(drill.tileX, drill.tileY);
    this.tileGenerator.setTile(drill.tileX, drill.tileY, TileType.AIR);
    this.drill = null;
    const body = this.sprite.body as Physics.Arcade.Body;
    body.enable = true;
    body.reset(drill.toX, drill.toY);
    this.onTileMined?.(drill.tileX, drill.tileY, type);
  }

  /** Puts the vehicle at a point, standing still, keeping its cargo. */
  teleport(x: number, y: number): void {
    this.drill = null;
    const body = this.sprite.body as Physics.Arcade.Body;
    body.enable = true;
    body.reset(x, y);
  }

  /** The block being drilled and how far along, for the scene's effects. */
  getDrill(): { tileX: number; tileY: number; progress: number } | null {
    if (!this.drill) return null;
    const { tileX, tileY, elapsed, duration } = this.drill;
    return { tileX, tileY, progress: Math.min(1, elapsed / duration) };
  }

  getSprite(): Physics.Arcade.Sprite {
    return this.sprite;
  }

  getPosition(): { x: number; y: number } {
    return { x: this.sprite.x, y: this.sprite.y };
  }

  isWorking(): boolean {
    return this.working;
  }

  isFlying(): boolean {
    return this.flying;
  }

  isDriving(): boolean {
    return this.driving;
  }

  getBattery(): number {
    return this.battery;
  }

  getMaxBattery(): number {
    return this.MAX_BATTERY;
  }

  chargeBattery(amount: number): void {
    this.battery = Math.min(this.MAX_BATTERY, this.battery + amount);
  }

  drainBattery(amount: number): void {
    this.battery = Math.max(0, this.battery - amount);
  }

  addCoal(): void {
    this.coal++;
  }

  addIron(): void {
    this.iron++;
  }

  getIron(): number {
    return this.iron;
  }

  spendIron(amount: number): void {
    this.iron -= amount;
  }

  getCoal(): number {
    return this.coal;
  }

  depositAllCoal(): number {
    const deposited = this.coal;
    this.coal = 0;
    return deposited;
  }

  hasCoal(): boolean {
    return this.coal > 0;
  }
}
