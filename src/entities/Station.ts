import type { Scene, GameObjects } from "phaser";
import { tweaks } from "../tweaks.ts";
import { WORLD_CONFIG } from "../types/index.ts";

/** Burns coal on the clock of its own depth and powers everything within its radius while it burns. */
export class Station {
  private sprite: GameObjects.Sprite;
  private rings: GameObjects.Graphics;
  private coalText: GameObjects.Text;
  private smoke: GameObjects.Particles.ParticleEmitter;

  private coal: number;
  /** Milliseconds of burning left from the coal already in the furnace. */
  private burnLeft = 0;
  /** Milliseconds this station has lived on its own clock, used for the pulse. */
  private ownTime = 0;

  public readonly x: number;
  public readonly y: number;
  public readonly depthTiles: number;

  constructor(scene: Scene, x: number, y: number, depthTiles: number, coal: number) {
    this.x = x;
    this.y = y;
    this.depthTiles = depthTiles;
    this.coal = coal;

    this.rings = scene.add.graphics().setDepth(4);
    this.sprite = scene.add.sprite(x, y, "refinery").setScale(0.5).setDepth(5);
    this.coalText = scene.add
      .text(x, y - 34, "", { fontSize: "16px", color: "#ffffff", fontStyle: "bold" })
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
    let remaining = delta;
    while (remaining > 0) {
      if (this.burnLeft <= 0) {
        if (this.coal === 0) break;
        this.coal--;
        this.burnLeft += msPerCoal;
      }
      const step = Math.min(remaining, this.burnLeft);
      this.burnLeft -= step;
      remaining -= step;
      this.ownTime += step;
    }

    const powered = this.isPowered();
    if (this.smoke.emitting !== powered) {
      if (powered) this.smoke.start();
      else this.smoke.stop();
    }
    this.coalText.setText(String(this.coal + (powered ? 1 : 0)));
    this.coalText.setColor(powered ? "#ffffff" : "#ff5555");
    this.drawRings(powered);
  }

  /** A faint edge at the power radius, plus one ring per second of this station's own clock. */
  private drawRings(powered: boolean): void {
    const radius = tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
    this.rings.clear();
    this.rings.lineStyle(2, 0x66ddff, powered ? 0.35 : 0.1);
    this.rings.strokeCircle(this.x, this.y, radius);
    if (!powered) return;
    const phase = (this.ownTime % 1000) / 1000;
    this.rings.lineStyle(3, 0x66ddff, 0.6 * (1 - phase));
    this.rings.strokeCircle(this.x, this.y, radius * phase);
  }

  isPowered(): boolean {
    return this.burnLeft > 0 || this.coal > 0;
  }

  powers(px: number, py: number): boolean {
    const radius = tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
    return this.isPowered() && Math.hypot(px - this.x, py - this.y) < radius;
  }

  isPlayerInRange(px: number, py: number, range = 80): boolean {
    return Math.hypot(px - this.x, py - this.y) < range;
  }

  depositCoal(amount: number): void {
    this.coal += amount;
  }

  getGameObjects(): GameObjects.GameObject[] {
    return [this.rings, this.sprite, this.coalText, this.smoke];
  }
}
