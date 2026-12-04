export enum TileType {
  AIR = 0,
  DIRT = 1,
  COAL = 2,
  IRON = 3,
}

export interface TileData {
  type: TileType;
  x: number;
  y: number;
}

export interface WorldConfig {
  width: number;
  height: number;
  tileSize: number;
  surfaceLevel: number;
}

export const TILE_COLORS: Record<TileType, number> = {
  [TileType.AIR]: 0x87ceeb, // Light blue sky
  [TileType.DIRT]: 0x8b4513, // Brown
  [TileType.COAL]: 0x2c2c2c, // Dark gray
  [TileType.IRON]: 0x6e5a4e, // Grey-brown rock with rust speckles
};

export const WORLD_CONFIG: WorldConfig = {
  width: 40, // tiles wide
  height: 150, // tiles deep
  tileSize: 48, // pixels per tile
  surfaceLevel: 4, // sky tiles before ground starts
};
