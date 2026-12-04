import type { Scene, GameObjects } from "phaser";
import { tweaks } from "../tweaks.ts";
import { WORLD_CONFIG } from "../types/index.ts";

/** Carries power: it joins every building within its radius into one network and charges the vehicle nearby. */
export class Antenna {
  private sprite: GameObjects.Sprite;

  public readonly x: number;
  public readonly y: number;

  constructor(scene: Scene, x: number, y: number) {
    this.x = x;
    this.y = y;
    this.sprite = scene.add.sprite(x, y - 10, "antenna").setDepth(5);
  }

  /** The area the drawn mast covers. */
  bounds(): { left: number; top: number; right: number; bottom: number } {
    const { x, y, width, height } = this.sprite.getBounds();
    return { left: x, top: y, right: x + width, bottom: y + height };
  }

  reaches(px: number, py: number): boolean {
    return Math.hypot(px - this.x, py - this.y) < tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
  }

  isPlayerInRange(px: number, py: number, range = 80): boolean {
    return Math.hypot(px - this.x, py - this.y) < range;
  }

  getGameObjects(): GameObjects.GameObject[] {
    return [this.sprite];
  }
}
