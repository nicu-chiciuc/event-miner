import { TileType, WORLD_CONFIG } from "../types/index.ts";
import type { TileData, WorldConfig } from "../types/index.ts";

export class TileGenerator {
  private config: WorldConfig;
  private tiles: TileType[][];

  constructor(config: WorldConfig = WORLD_CONFIG) {
    this.config = config;
    this.tiles = [];
    this.generate();
  }

  private generate(): void {
    for (let y = 0; y < this.config.height; y++) {
      this.tiles[y] = [];
      for (let x = 0; x < this.config.width; x++) {
        this.tiles[y][x] = this.getTileTypeForPosition(x, y);
      }
    }
  }

  private getTileTypeForPosition(_x: number, y: number): TileType {
    // Above surface = air
    if (y < this.config.surfaceLevel) {
      return TileType.AIR;
    }

    // Calculate depth below surface
    const depth = y - this.config.surfaceLevel;

    // Coal probability increases with depth
    const coalChance = Math.min(0.15, 0.05 + depth * 0.002);

    if (Math.random() < coalChance) {
      return TileType.COAL;
    }

    // Iron starts a few blocks down, so building further means digging for it first
    const ironChance = depth < 5 ? 0 : Math.min(0.1, 0.03 + (depth - 5) * 0.003);
    if (Math.random() < ironChance) {
      return TileType.IRON;
    }

    // Default to dirt
    return TileType.DIRT;
  }

  getTile(x: number, y: number): TileType {
    if (y < 0 || y >= this.config.height || x < 0 || x >= this.config.width) {
      return TileType.AIR;
    }
    return this.tiles[y][x];
  }

  setTile(x: number, y: number, type: TileType): void {
    if (y >= 0 && y < this.config.height && x >= 0 && x < this.config.width) {
      this.tiles[y][x] = type;
    }
  }

  getAllTiles(): TileData[] {
    const result: TileData[] = [];
    for (let y = 0; y < this.config.height; y++) {
      for (let x = 0; x < this.config.width; x++) {
        result.push({
          type: this.tiles[y][x],
          x,
          y,
        });
      }
    }
    return result;
  }

  getConfig(): WorldConfig {
    return this.config;
  }
}
