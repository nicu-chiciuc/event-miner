import type { Scene, GameObjects } from "phaser";
import { tweaks } from "../tweaks.ts";
import { WORLD_CONFIG } from "../types/index.ts";

const TANK_BAR_WIDTH = 40;

/**
 * Burns coal into its energy tank on the clock of its own depth, and stops when the tank is full.
 * A vehicle inside its radius charges from the tank.
 */
export class Station {
  private sprite: GameObjects.Sprite;
  private rings: GameObjects.Graphics;
  private coalText: GameObjects.Text;
  private tankBar: GameObjects.Graphics;
  private smoke: GameObjects.Particles.ParticleEmitter;

  private coal: number;
  private tank: number;
  /** Milliseconds of burning left from the coal already in the furnace. */
  private burnLeft = 0;
  /** Milliseconds this station has burned on its own clock, used for the pulse. */
  private burnTime = 0;

  public readonly x: number;
  public readonly y: number;
  public readonly depthTiles: number;

  constructor(scene: Scene, x: number, y: number, depthTiles: number, coal: number, tank: number) {
    this.x = x;
    this.y = y;
    this.depthTiles = depthTiles;
    this.coal = coal;
    this.tank = tank;

    this.rings = scene.add.graphics().setDepth(4);
    this.sprite = scene.add.sprite(x, y, "refinery").setScale(0.5).setDepth(5);
    this.tankBar = scene.add.graphics().setDepth(7);
    this.coalText = scene.add
      .text(x, y - 40, "", { fontSize: "16px", color: "#ffffff", fontStyle: "bold" })
      .setOrigin(0.5)
      .setDepth(7);

    if (!scene.textures.exists("smoke")) {
      const graphics = scene.add.graphics();
      graphics.fillStyle(0x666666, 0.6);
      graphics.fillCircle(4, 4, 4);
      graphics.generateTexture("smoke", 8, 8);
      graphics.destroy();
    }
    this.smoke = scene.add
      .particles(x + 15, y - 18, "smoke", {
        speed: { min: 20, max: 40 },
        angle: { min: -100, max: -80 },
        scale: { start: 0.5, end: 1.5 },
        alpha: { start: 0.6, end: 0 },
        lifespan: 1500,
        frequency: 200,
        emitting: false,
      })
      .setDepth(6);
  }

  /** Advances the station by `delta` milliseconds of its own clock. */
  update(delta: number): void {
    const msPerCoal = tweaks.stationSecondsPerCoal * 1000;
    const energyPerMs = tweaks.energyPerCoal / msPerCoal;
    let remaining = delta;
    while (remaining > 0 && this.tank < tweaks.stationTank) {
      if (this.burnLeft <= 0) {
        if (this.coal === 0) break;
        this.coal--;
        this.burnLeft += msPerCoal;
      }
      const untilFull = (tweaks.stationTank - this.tank) / energyPerMs;
      const step = Math.min(remaining, this.burnLeft, untilFull);
      this.burnLeft -= step;
      this.tank = Math.min(tweaks.stationTank, this.tank + step * energyPerMs);
      this.burnTime += step;
      remaining -= step;
    }

    const burning = this.isBurning();
    if (this.smoke.emitting !== burning) {
      if (burning) this.smoke.start();
      else this.smoke.stop();
    }
    this.coalText.setText(String(this.coal));
    this.drawTank();
    this.drawRings(burning);
  }

  /** Burning while there is coal to burn and room in the tank. */
  isBurning(): boolean {
    return this.tank < tweaks.stationTank && (this.burnLeft > 0 || this.coal > 0);
  }

  private drawTank(): void {
    const left = this.x - TANK_BAR_WIDTH / 2;
    const top = this.y - 30;
    const level = Math.min(1, this.tank / tweaks.stationTank);
    this.tankBar.clear();
    this.tankBar.fillStyle(0x222222, 1);
    this.tankBar.fillRect(left - 1, top - 1, TANK_BAR_WIDTH + 2, 6);
    this.tankBar.fillStyle(0x44ddff, 1);
    this.tankBar.fillRect(left, top, TANK_BAR_WIDTH * level, 4);
  }

  /** One ring per second of this station's own clock while it burns. */
  private drawRings(burning: boolean): void {
    const radius = tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
    this.rings.clear();
    if (!burning) return;
    const phase = (this.burnTime % 1000) / 1000;
    this.rings.lineStyle(3, 0xffaa44, 0.6 * (1 - phase));
    this.rings.strokeCircle(this.x, this.y, radius * phase);
  }

  /** The area the drawn building covers. */
  bounds(): { left: number; top: number; right: number; bottom: number } {
    const { x, y, width, height } = this.sprite.getBounds();
    return { left: x, top: y, right: x + width, bottom: y + height };
  }

  reaches(px: number, py: number): boolean {
    return Math.hypot(px - this.x, py - this.y) < tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
  }

  /** Takes up to `amount` energy from the tank and returns what it gave. */
  draw(amount: number): number {
    const given = Math.min(amount, this.tank);
    this.tank -= given;
    return given;
  }

  getCoal(): number {
    return this.coal;
  }

  getEnergy(): number {
    return this.tank;
  }

  isPlayerInRange(px: number, py: number, range = 80): boolean {
    return Math.hypot(px - this.x, py - this.y) < range;
  }

  depositCoal(amount: number): void {
    this.coal += amount;
  }

  getGameObjects(): GameObjects.GameObject[] {
    return [this.rings, this.sprite, this.tankBar, this.coalText, this.smoke];
  }
}
