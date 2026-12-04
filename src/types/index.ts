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
  /** Blocks per rock layer. Each layer down is one hardness level harder. */
  layerTiles: number;
}

/** Plain dirt colour of each rock layer, from the surface down. */
export const LAYER_COLORS = [
  0x8b4513, 0x7a3f2a, 0x6b4a3a, 0x5c5048, 0x4d4d52, 0x3f4a5c, 0x3a3f66, 0x40336b, 0x4a2b5e, 0x3d2240,
];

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
  layerTiles: 15,
};

/** The rock layer of a tile row, which is also its hardness level. */
export function layerOf(tileY: number): number {
  const depth = Math.max(0, tileY - WORLD_CONFIG.surfaceLevel);
  return Math.min(LAYER_COLORS.length - 1, Math.floor(depth / WORLD_CONFIG.layerTiles));
}

/** Texture of a tile: dirt takes its layer's colour, ores look the same at every depth. */
export function tileTexture(type: TileType, tileY: number): string {
  return type === TileType.DIRT ? `tile_dirt_${layerOf(tileY)}` : `tile_${type}`;
}
