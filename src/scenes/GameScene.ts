import { Scene, GameObjects, Physics, Input, Scenes } from "phaser";
import { TileGenerator } from "../world/TileGenerator.ts";
import { Player } from "../entities/Player.ts";
import { Station } from "../entities/Station.ts";
import { Antenna } from "../entities/Antenna.ts";
import { TileType, TILE_COLORS, WORLD_CONFIG, layerOf, tileTexture } from "../types/index.ts";
import { tweaks } from "../tweaks.ts";
import { sounds } from "../audio.ts";

const BATTERY_BAR_WIDTH = 150;

type Building = Station | Antenna;

declare global {
  interface Window {
    /** Read-only view of the running game, for the browser console and tests. */
    eventMiner?: { state: () => unknown };
  }
}

const round = (value: number) => Math.round(value * 100) / 100;

/** True when any part of `building` lies inside the circle of `source`. */
function touchesCircle(source: Building, building: Building): boolean {
  const { left, top, right, bottom } = building.bounds();
  const nearestX = Math.max(left, Math.min(source.x, right));
  const nearestY = Math.max(top, Math.min(source.y, bottom));
  return Math.hypot(source.x - nearestX, source.y - nearestY) < tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
}

/** Two buildings connect when any part of one is inside the other's circle. */
function linked(a: Building, b: Building): boolean {
  return touchesCircle(a, b) || touchesCircle(b, a);
}

/** Linked buildings. Their station tanks act as one pool. */
interface Network {
  members: Building[];
  stations: Station[];
  energy: number;
}

export class GameScene extends Scene {
  private tileGenerator!: TileGenerator;
  private player!: Player;
  private stations: Station[] = [];
  private antennas: Antenna[] = [];
  private networkLines!: GameObjects.Graphics;
  private buildKey: Input.Keyboard.Key | null = null;
  private antennaKey: Input.Keyboard.Key | null = null;
  private upgradeKey: Input.Keyboard.Key | null = null;
  private restartKey: Input.Keyboard.Key | null = null;
  private spawn = { x: 0, y: 0 };
  private tileSprites: Map<string, Physics.Arcade.Sprite> = new Map();
  private tileGroup!: Physics.Arcade.StaticGroup;
  private drillDust!: GameObjects.Particles.ParticleEmitter;
  private drilledTile: Physics.Arcade.Sprite | null = null;
  private revealed: Set<string> = new Set();

  private uiCamera!: Phaser.Cameras.Scene2D.Camera;
  private creatingUi = false;
  private inventoryText!: GameObjects.Text;
  private batteryFill!: GameObjects.Rectangle;
  private dilationText!: GameObjects.Text;
  private strandedText!: GameObjects.Text;
  private hintText!: GameObjects.Text;

  constructor() {
    super({ key: "GameScene" });
  }

  create(): void {
    this.stations = [];
    this.antennas = [];
    this.tileSprites = new Map();
    this.revealed = new Set();
    this.drilledTile = null;

    // The HUD has its own camera, so zooming the world does not scale it. Every world object
    // is hidden from that camera as it is added, and the HUD is hidden from the main one.
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height);
    const hideFromHud = (object: GameObjects.GameObject) => {
      if (!this.creatingUi) this.uiCamera.ignore(object);
    };
    this.events.on(Scenes.Events.ADDED_TO_SCENE, hideFromHud);
    this.events.once(Scenes.Events.SHUTDOWN, () => {
      this.events.off(Scenes.Events.ADDED_TO_SCENE, hideFromHud);
    });

    const worldWidth = WORLD_CONFIG.width * WORLD_CONFIG.tileSize;
    const worldHeight = WORLD_CONFIG.height * WORLD_CONFIG.tileSize;
    this.physics.world.setBounds(0, 0, worldWidth, worldHeight);
    this.cameras.main.setBackgroundColor(0x1a0a2a);
    this.createParallaxBackground(worldWidth);

    this.tileGenerator = new TileGenerator();
    this.tileGroup = this.physics.add.staticGroup();
    this.renderTiles();

    const tileSize = WORLD_CONFIG.tileSize;
    const surfaceY = WORLD_CONFIG.surfaceLevel * tileSize;
    this.spawn = { x: (WORLD_CONFIG.width / 2) * tileSize, y: surfaceY - tileSize };
    this.player = new Player(this, this.spawn.x, this.spawn.y, this.tileGenerator);
    this.physics.add.collider(this.player.getSprite(), this.tileGroup);
    this.player.setTileMinedCallback(this.onTileMined.bind(this));
    this.player.setInteractCallback(this.onPlayerInteract.bind(this));

    this.networkLines = this.add.graphics().setDepth(3);
    this.stations.push(
      new Station(this, (Math.floor(WORLD_CONFIG.width / 2) + 3) * tileSize + tileSize / 2, surfaceY - 20, 0, 5, tweaks.stationTank),
    );

    for (const color of Object.values(TILE_COLORS)) this.makeParticleTexture(color);
    this.drillDust = this.add
      .particles(0, 0, this.particleKey(TILE_COLORS[TileType.DIRT]), {
        speed: { min: 40, max: 140 },
        angle: { min: 200, max: 340 },
        gravityY: 400,
        scale: { start: 0.6, end: 0 },
        lifespan: 400,
        frequency: 30,
        emitting: false,
      })
      .setDepth(8);

    this.buildKey = this.input.keyboard?.addKey(Input.Keyboard.KeyCodes.B) ?? null;
    this.antennaKey = this.input.keyboard?.addKey(Input.Keyboard.KeyCodes.N) ?? null;
    this.upgradeKey = this.input.keyboard?.addKey(Input.Keyboard.KeyCodes.U) ?? null;
    this.input.keyboard?.on("keydown", () => sounds.unlock());
    this.restartKey = this.input.keyboard?.addKey(Input.Keyboard.KeyCodes.R) ?? null;

    this.cameras.main.startFollow(this.player.getSprite(), true, 0.1, 0.1);
    this.cameras.main.setZoom(tweaks.zoom);
    const skyHeight = 400;
    this.cameras.main.setBounds(0, -skyHeight, worldWidth, worldHeight + skyHeight);

    this.creatingUi = true;
    this.createUI();
    this.creatingUi = false;

    window.eventMiner = { state: () => this.snapshot() };
  }

  /** Everything that decides what happens next, in tiles and plain numbers. */
  private snapshot() {
    const tileSize = WORLD_CONFIG.tileSize;
    const pos = this.player.getPosition();
    const playerDepth = this.getPlayerDepthTiles();
    const networks = this.networks();
    const networkOf = (building: Building) => networks.findIndex((network) => network.members.includes(building));
    const tile = (x: number, y: number) => ({ tileX: round(x / tileSize), tileY: round(y / tileSize) });
    return {
      player: {
        ...tile(pos.x, pos.y),
        depthTiles: round(playerDepth),
        battery: round(this.player.getBattery()),
        coal: this.player.getCoal(),
        iron: this.player.getIron(),
        drillLevel: this.player.getDrillLevel(),
        layer: layerOf(Math.floor(pos.y / tileSize)),
        secondsPerBlockBelow: round(this.player.drillSecondsFor(Math.floor(pos.y / tileSize) + 1)),
        drilling: this.player.getDrill(),
        inReachOfNetworks: networks.flatMap((network, i) =>
          network.members.some((member) => member.reaches(pos.x, pos.y)) ? [i] : [],
        ),
      },
      surfaceTimeRate: round(1 / this.clockRate(0, playerDepth)),
      networks: networks.map((network, i) => ({
        id: i,
        energy: round(network.energy),
        stations: network.stations.length,
        antennas: network.members.length - network.stations.length,
      })),
      stations: this.stations.map((station) => ({
        ...tile(station.x, station.y),
        depthTiles: round(station.depthTiles),
        network: networkOf(station),
        coal: station.getCoal(),
        tank: round(station.getEnergy()),
        burning: station.isBurning(),
        clockRate: round(this.clockRate(station.depthTiles, playerDepth)),
      })),
      antennas: this.antennas.map((antenna) => ({ ...tile(antenna.x, antenna.y), network: networkOf(antenna) })),
      tweaks: { ...tweaks },
    };
  }

  private createParallaxBackground(worldWidth: number): void {
    const surfaceY = WORLD_CONFIG.surfaceLevel * WORLD_CONFIG.tileSize;
    this.createMountainLayer(worldWidth, surfaceY + 20, 0x2a1a3a, 0.1, -10, [
      0.4, 0.7, 0.5, 0.85, 0.6, 0.9, 0.45, 0.75, 0.55, 0.8,
    ]);
    this.createMountainLayer(worldWidth, surfaceY + 30, 0x3d2852, 0.25, -9, [
      0.5, 0.85, 0.65, 0.95, 0.55, 0.8, 0.7, 0.9,
    ]);
    this.createMountainLayer(worldWidth, surfaceY + 40, 0x4f3666, 0.4, -8, [0.6, 0.95, 0.75, 1.0, 0.7, 0.9, 0.8]);

    this.add.circle(worldWidth * 0.75, -80, 50, 0xff6644, 0.9).setScrollFactor(0.05).setDepth(-11);
    this.add.circle(worldWidth * 0.75, -80, 90, 0xff4422, 0.3).setScrollFactor(0.05).setDepth(-12);
  }

  private createMountainLayer(
    worldWidth: number,
    baseY: number,
    color: number,
    scrollFactor: number,
    depth: number,
    peaks: number[],
  ): void {
    const graphics = this.add.graphics();
    graphics.fillStyle(color, 1);
    const totalWidth = worldWidth * 2;
    const startX = -worldWidth * 0.5;
    const segmentWidth = totalWidth / (peaks.length - 1);
    const maxHeight = 180;
    graphics.beginPath();
    graphics.moveTo(startX, baseY + 300);
    peaks.forEach((peak, i) => graphics.lineTo(startX + i * segmentWidth, baseY - peak * maxHeight));
    graphics.lineTo(startX + totalWidth, baseY + 300);
    graphics.closePath();
    graphics.fill();
    graphics.setScrollFactor(scrollFactor);
    graphics.setDepth(depth);
  }

  private renderTiles(): void {
    const tileSize = WORLD_CONFIG.tileSize;
    for (const tile of this.tileGenerator.getAllTiles()) {
      if (tile.type === TileType.AIR) continue;
      const sprite: Physics.Arcade.Sprite = this.tileGroup.create(
        tile.x * tileSize + tileSize / 2,
        tile.y * tileSize + tileSize / 2,
        "tile_hidden",
      );
      sprite.setImmovable(true);
      sprite.refreshBody();
      this.tileSprites.set(`${tile.x},${tile.y}`, sprite);
    }
    // The top row lies open to the sky.
    for (let x = 0; x < WORLD_CONFIG.width; x++) this.reveal(x, WORLD_CONFIG.surfaceLevel);
  }

  private particleKey(color: number): string {
    return `particle_${color}`;
  }

  private makeParticleTexture(color: number): void {
    const key = this.particleKey(color);
    if (this.textures.exists(key)) return;
    const graphics = this.add.graphics();
    graphics.fillStyle(color, 1);
    graphics.fillRect(0, 0, 6, 6);
    graphics.generateTexture(key, 6, 6);
    graphics.destroy();
  }

  private onTileMined(x: number, y: number, type: TileType): void {
    const posKey = `${x},${y}`;
    const sprite = this.tileSprites.get(posKey);
    if (!sprite) return;
    this.tileGroup.remove(sprite, true, true);
    this.tileSprites.delete(posKey);
    this.drilledTile = null;
    sounds.breakBlock();
    if (type === TileType.COAL) {
      this.player.addCoal();
      this.showFloatingText("+1 coal", 0xffcc66);
      sounds.pickup(660);
    } else if (type === TileType.IRON) {
      this.player.addIron();
      this.showFloatingText("+1 iron", 0xd9824a);
      sounds.pickup(880);
    }
    this.showMineEffect(x, y, TILE_COLORS[type]);
    this.cameras.main.shake(70, 0.004);
  }

  /** Spends iron for a building where the vehicle stands, if there is room and enough iron. */
  private canBuild(cost: number): boolean {
    const pos = this.player.getPosition();
    if (this.buildings().some((building) => building.isPlayerInRange(pos.x, pos.y, 60))) return false;
    if (this.player.getIron() < cost) {
      this.showFloatingText(`need ${cost} iron`, 0xff4444);
      return false;
    }
    this.player.spendIron(cost);
    return true;
  }

  private tryBuildStation(): void {
    if (!this.canBuild(tweaks.stationCostInIron)) return;
    const pos = this.player.getPosition();
    this.stations.push(new Station(this, pos.x, pos.y - 10, this.getPlayerDepthTiles(), 0, 0));
  }

  private tryBuildAntenna(): void {
    if (!this.canBuild(tweaks.antennaCostInIron)) return;
    const pos = this.player.getPosition();
    this.antennas.push(new Antenna(this, pos.x, pos.y));
  }

  /** At a station, U spends iron for the next drill level; each level costs more. */
  private tryUpgradeDrill(): void {
    const pos = this.player.getPosition();
    if (!this.stations.some((station) => station.isPlayerInRange(pos.x, pos.y))) return;
    const cost = tweaks.upgradeIronPerLevel * (this.player.getDrillLevel() + 1);
    if (this.player.getIron() < cost) {
      this.showFloatingText(`need ${cost} iron`, 0xff4444);
      return;
    }
    this.player.spendIron(cost);
    this.player.upgradeDrill();
    this.showFloatingText(`drill ${this.player.getDrillLevel() + 1}`, 0x66ddff);
    sounds.pickup(440);
  }

  private buildings(): Building[] {
    return [...this.stations, ...this.antennas];
  }

  /** Groups linked buildings, through any chain of links. */
  private networks(): Network[] {
    const all = this.buildings();
    const seen = new Set<Building>();
    const result: Network[] = [];
    for (const start of all) {
      if (seen.has(start)) continue;
      seen.add(start);
      const members: Building[] = [start];
      for (let i = 0; i < members.length; i++) {
        const current = members[i];
        for (const other of all) {
          if (!seen.has(other) && linked(current, other)) {
            seen.add(other);
            members.push(other);
          }
        }
      }
      const stations = members.filter((member) => member instanceof Station);
      const energy = stations.reduce((sum, station) => sum + station.getEnergy(), 0);
      result.push({ members, stations, energy });
    }
    return result;
  }

  /** A faint circle around each building, bright when its network holds energy, and a line per link. */
  private drawNetworks(networks: Network[]): void {
    const radius = tweaks.powerRadiusTiles * WORLD_CONFIG.tileSize;
    this.networkLines.clear();
    for (const network of networks) {
      const alpha = network.energy > 0 ? 0.35 : 0.1;
      this.networkLines.lineStyle(2, 0x66ddff, alpha);
      for (const member of network.members) this.networkLines.strokeCircle(member.x, member.y, radius);
      this.networkLines.lineStyle(2, 0x66ddff, alpha * 2);
      network.members.forEach((a, i) => {
        for (const b of network.members.slice(i + 1)) {
          if (linked(a, b)) this.networkLines.lineBetween(a.x, a.y, b.x, b.y);
        }
      });
    }
  }

  private onPlayerInteract(): void {
    const pos = this.player.getPosition();
    const station = this.stations.find((s) => s.isPlayerInRange(pos.x, pos.y));
    if (!station || !this.player.hasCoal()) return;
    const coal = this.player.depositAllCoal();
    station.depositCoal(coal);
    this.showFloatingText(`-${coal} coal`, 0xffaa00);
  }

  private showFloatingText(message: string, color: number): void {
    const pos = this.player.getPosition();
    const text = this.add
      .text(pos.x, pos.y - 30, message, {
        fontSize: "14px",
        color: "#" + color.toString(16).padStart(6, "0"),
        fontStyle: "bold",
      })
      .setOrigin(0.5)
      .setDepth(200);
    this.tweens.add({
      targets: text,
      y: pos.y - 70,
      alpha: 0,
      duration: 900,
      ease: "Power2",
      onComplete: () => text.destroy(),
    });
  }

  private showMineEffect(tileX: number, tileY: number, color: number): void {
    const tileSize = WORLD_CONFIG.tileSize;
    const particles = this.add.particles(
      tileX * tileSize + tileSize / 2,
      tileY * tileSize + tileSize / 2,
      this.particleKey(color),
      {
        speed: { min: 60, max: 200 },
        angle: { min: 0, max: 360 },
        gravityY: 500,
        scale: { start: 1, end: 0 },
        lifespan: 450,
        emitting: false,
      },
    );
    particles.setDepth(8);
    particles.explode(14);
    this.time.delayedCall(600, () => particles.destroy());
  }

  /** Shakes and darkens the block being drilled, and sprays its dust from where the drill bites. */
  private updateDrillEffects(): void {
    const drill = this.player.getDrill();
    if (!drill) {
      this.drillDust.stop();
      this.restoreDrilledTile();
      return;
    }
    const tileSize = WORLD_CONFIG.tileSize;
    const centreX = drill.tileX * tileSize + tileSize / 2;
    const centreY = drill.tileY * tileSize + tileSize / 2;
    const sprite = this.tileSprites.get(`${drill.tileX},${drill.tileY}`) ?? null;
    if (sprite && sprite !== this.drilledTile) {
      this.restoreDrilledTile();
      this.drilledTile = sprite;
      const type = this.tileGenerator.getTile(drill.tileX, drill.tileY);
      this.drillDust.setTexture(this.particleKey(TILE_COLORS[type]));
    }
    if (sprite) {
      const jitter = 1 + drill.progress * 3;
      sprite.setPosition(centreX + (Math.random() - 0.5) * jitter, centreY + (Math.random() - 0.5) * jitter);
      const shade = Math.round(255 - drill.progress * 110);
      sprite.setTint((shade << 16) | (shade << 8) | shade);
    }
    const pos = this.player.getPosition();
    this.drillDust.setPosition((pos.x + centreX) / 2, (pos.y + centreY) / 2);
    if (!this.drillDust.emitting) this.drillDust.start();
  }

  /** Puts a block back in place and colour after the drill let go of it. */
  private restoreDrilledTile(): void {
    const sprite = this.drilledTile;
    this.drilledTile = null;
    if (!sprite?.active) return;
    const tileSize = WORLD_CONFIG.tileSize;
    sprite.setPosition(
      Math.floor(sprite.x / tileSize) * tileSize + tileSize / 2,
      Math.floor(sprite.y / tileSize) * tileSize + tileSize / 2,
    );
    sprite.clearTint();
  }

  /** The blocks touching the vehicle's cell show what they are, and stay shown. */
  private revealAround(x: number, y: number): void {
    const tileX = Math.floor(x / WORLD_CONFIG.tileSize);
    const tileY = Math.floor(y / WORLD_CONFIG.tileSize);
    this.reveal(tileX, tileY - 1);
    this.reveal(tileX, tileY + 1);
    this.reveal(tileX - 1, tileY);
    this.reveal(tileX + 1, tileY);
  }

  private reveal(tx: number, ty: number): void {
    const key = `${tx},${ty}`;
    if (this.revealed.has(key)) return;
    this.revealed.add(key);
    this.tileSprites.get(key)?.setTexture(tileTexture(this.tileGenerator.getTile(tx, ty), ty));
  }

  private createUI(): void {
    const panel = { fontSize: "16px", color: "#ffffff", backgroundColor: "#000000aa", padding: { x: 10, y: 6 } };

    const batteryBack = this.add.rectangle(16, 16, BATTERY_BAR_WIDTH + 4, 18, 0x222222).setOrigin(0, 0);
    this.batteryFill = this.add.rectangle(18, 18, BATTERY_BAR_WIDTH, 14, 0x00ff00).setOrigin(0, 0);
    this.inventoryText = this.add.text(16, 42, "", panel);
    this.dilationText = this.add.text(16, 78, "", { ...panel, color: "#00ffff", fontStyle: "bold" });
    this.strandedText = this.add
      .text(this.scale.width / 2, this.scale.height / 2, "battery empty  R returns to base", { ...panel, color: "#ff6666" })
      .setOrigin(0.5)
      .setVisible(false);
    this.hintText = this.add
      .text(this.scale.width / 2, this.scale.height - 24, "", { ...panel, fontSize: "14px", color: "#dddddd" })
      .setOrigin(0.5);

    this.cameras.main.ignore([batteryBack, this.batteryFill, this.inventoryText, this.dilationText, this.strandedText, this.hintText]);
  }

  update(time: number, delta: number): void {
    // Stranded, R tows the vehicle home with its cargo; otherwise R starts a new world.
    if (this.restartKey && Input.Keyboard.JustDown(this.restartKey)) {
      if (this.strandedText.visible) {
        this.player.teleport(this.spawn.x, this.spawn.y);
      } else {
        this.scene.restart();
        return;
      }
    }
    this.cameras.main.setZoom(tweaks.zoom);
    this.player.update(time, delta);
    if (this.buildKey && Input.Keyboard.JustDown(this.buildKey)) this.tryBuildStation();
    if (this.antennaKey && Input.Keyboard.JustDown(this.antennaKey)) this.tryBuildAntenna();
    if (this.upgradeKey && Input.Keyboard.JustDown(this.upgradeKey)) this.tryUpgradeDrill();

    // Each station runs on the clock of its own depth, seen from the player's depth.
    const playerDepth = this.getPlayerDepthTiles();
    for (const station of this.stations) {
      station.update(delta * this.clockRate(station.depthTiles, playerDepth));
    }

    const pos = this.player.getPosition();
    const seconds = delta / 1000;
    const networks = this.networks();
    const inReach = networks.filter(
      (network) => network.energy > 0 && network.members.some((member) => member.reaches(pos.x, pos.y)),
    );
    const powered = inReach.length > 0;
    if (powered) {
      // Any building of a network charges the vehicle, and the energy comes from the network's tanks.
      let wanted = Math.min(
        tweaks.batteryChargePerSecond * seconds,
        this.player.getMaxBattery() - this.player.getBattery(),
      );
      for (const station of inReach.flatMap((network) => network.stations)) {
        if (wanted <= 0) break;
        const given = station.draw(wanted);
        this.player.chargeBattery(given);
        wanted -= given;
      }
    } else if (this.player.isWorking()) {
      const flying = this.player.isFlying() ? tweaks.batteryPerSecondFlying : 0;
      this.player.drainBattery((tweaks.batteryDrainPerSecond + flying) * seconds);
    }

    // Mid-drill the vehicle is partly inside the block, so sight waits until it breaks through.
    if (!this.player.getDrill()) this.revealAround(pos.x, pos.y);
    this.updateDrillEffects();
    this.drawNetworks(networks);
    sounds.update({
      driving: this.player.isDriving(),
      flying: this.player.isFlying(),
      drilling: this.player.getDrill()?.progress ?? null,
    });
    this.updateHud(powered, 1 / this.clockRate(0, playerDepth));
  }

  /** The keys that do something right now, with their cost. */
  private hints(): string[] {
    const pos = this.player.getPosition();
    const iron = this.player.getIron();
    if (this.stations.some((station) => station.isPlayerInRange(pos.x, pos.y))) {
      const nextLevel = this.player.getDrillLevel() + 2;
      const cost = tweaks.upgradeIronPerLevel * (nextLevel - 1);
      return [
        ...(this.player.hasCoal() ? ["E load coal"] : []),
        `U drill ${nextLevel}: ${cost} iron${iron < cost ? ` (have ${iron})` : ""}`,
      ];
    }
    if (this.buildings().some((building) => building.isPlayerInRange(pos.x, pos.y, 60))) return [];
    return [
      ...(iron >= tweaks.antennaCostInIron ? [`N antenna: ${tweaks.antennaCostInIron} iron`] : []),
      ...(iron >= tweaks.stationCostInIron ? [`B station: ${tweaks.stationCostInIron} iron`] : []),
    ];
  }

  private updateHud(powered: boolean, dilation: number): void {
    const level = this.player.getBattery() / this.player.getMaxBattery();
    this.batteryFill.width = BATTERY_BAR_WIDTH * level;
    this.batteryFill.fillColor = powered ? 0x44ddff : level > 0.5 ? 0x00ff00 : level > 0.25 ? 0xffff00 : 0xff3333;
    this.strandedText.setVisible(level === 0 && !powered);
    const hint = this.hints().join("    ");
    this.hintText.setText(hint).setVisible(hint !== "");
    this.inventoryText.setText(
      `Coal ${this.player.getCoal()}  Iron ${this.player.getIron()}  Drill ${this.player.getDrillLevel() + 1}`,
    );
    this.dilationText.setText(`Time x${dilation.toFixed(2)}`);
  }

  private getPlayerDepthTiles(): number {
    // Adjusted for where the player rests when standing on the ground
    const groundLevel = WORLD_CONFIG.surfaceLevel - 0.2;
    return this.player.getPosition().y / WORLD_CONFIG.tileSize - groundLevel;
  }

  /** Milliseconds that pass at `targetDepth` during one millisecond of the player at `playerDepth`. */
  private clockRate(targetDepth: number, playerDepth: number): number {
    const tilesDeeper = targetDepth - playerDepth;
    return Math.pow(tweaks.timeFactorPerTile, tweaks.deeperIsFaster ? tilesDeeper : -tilesDeeper);
  }
}
