import GUI from "lil-gui";

/** Live-tunable numbers and mechanic switches. Saved in this browser, so a reload keeps them. */
export const tweaks = {
  deeperIsFaster: false,
  timeFactorPerTile: 1.1,
  zoom: 1,
  volume: 0.5,
  drillSeconds: 0.5,
  hardnessFactor: 4,
  upgradeIronPerLevel: 3,
  stationSecondsPerCoal: 5,
  energyPerCoal: 25,
  stationTank: 100,
  stationCostInIron: 3,
  antennaCostInIron: 1,
  powerRadiusTiles: 5,
  batteryChargePerSecond: 30,
  batteryDrainPerSecond: 4,
  batteryPerSecondFlying: 8,
  moveSpeed: 220,
  flyAcceleration: 1300,
  flyMaxSpeed: 200,
};

const defaults = { ...tweaks };
const storageKey = "event-miner-tweaks-v6";

try {
  Object.assign(tweaks, JSON.parse(localStorage.getItem(storageKey) ?? "{}"));
} catch {
  // Blocked or broken storage: keep the defaults.
}

function save(): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(tweaks));
  } catch {
    // Blocked storage: the values still apply until reload.
  }
}

export function createTweaksPanel(): void {
  const gui = new GUI({ title: "Tweaks" });
  gui.add(tweaks, "deeperIsFaster").name("deeper is faster");
  gui.add(tweaks, "timeFactorPerTile", 1, 1.5, 0.01).name("time x per tile");
  gui.add(tweaks, "zoom", 0.4, 2, 0.05).name("zoom");
  gui.add(tweaks, "volume", 0, 1, 0.05).name("volume");
  gui.add(tweaks, "drillSeconds", 0.05, 3, 0.05).name("drill s / block");
  gui.add(tweaks, "hardnessFactor", 1, 10, 0.5).name("x time / layer above");
  gui.add(tweaks, "upgradeIronPerLevel", 0, 20, 1).name("upgrade iron / level");
  gui.add(tweaks, "stationSecondsPerCoal", 0.5, 60, 0.5).name("station s / coal");
  gui.add(tweaks, "energyPerCoal", 1, 100, 1).name("energy / coal");
  gui.add(tweaks, "stationTank", 10, 500, 10).name("station tank");
  gui.add(tweaks, "stationCostInIron", 0, 20, 1).name("station iron");
  gui.add(tweaks, "antennaCostInIron", 0, 20, 1).name("antenna iron");
  gui.add(tweaks, "powerRadiusTiles", 1, 15, 0.5).name("power radius");
  gui.add(tweaks, "batteryChargePerSecond", 0, 100, 1).name("charge / s");
  gui.add(tweaks, "batteryDrainPerSecond", 0, 30, 0.5).name("drain / s working");
  gui.add(tweaks, "batteryPerSecondFlying", 0, 50, 1).name("extra / s flying");
  gui.add(tweaks, "moveSpeed", 50, 600, 10).name("move speed");
  gui.add(tweaks, "flyAcceleration", 800, 4000, 50).name("fly acceleration");
  gui.add(tweaks, "flyMaxSpeed", 50, 600, 10).name("fly max speed");
  gui.add(
    {
      reset: () => {
        Object.assign(tweaks, defaults);
        gui.controllersRecursive().forEach((controller) => controller.updateDisplay());
        save();
      },
    },
    "reset",
  );
  gui.onChange(save);
  gui.close();
}
