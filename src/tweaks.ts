import GUI from "lil-gui";

/** Live-tunable numbers and mechanic switches. Saved in this browser, so a reload keeps them. */
export const tweaks = {
  deeperIsFaster: true,
  timeFactorPerTile: 1.1,
  zoom: 1,
  drillSeconds: 0.5,
  stationSecondsPerCoal: 20,
  stationCostInCoal: 3,
  powerRadiusTiles: 5,
  batteryChargePerSecond: 30,
  batteryDrainPerSecond: 4,
  batteryPerDrill: 2,
  batteryPerSecondFlying: 12,
  moveSpeed: 220,
  flyThrust: 400,
};

const defaults = { ...tweaks };
const storageKey = "event-miner-tweaks-v2";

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
  gui.add(tweaks, "drillSeconds", 0.05, 3, 0.05).name("drill s / block");
  gui.add(tweaks, "stationSecondsPerCoal", 1, 120, 1).name("station s / coal");
  gui.add(tweaks, "stationCostInCoal", 0, 20, 1).name("station cost");
  gui.add(tweaks, "powerRadiusTiles", 1, 15, 0.5).name("power radius");
  gui.add(tweaks, "batteryChargePerSecond", 0, 100, 1).name("charge / s");
  gui.add(tweaks, "batteryDrainPerSecond", 0, 30, 0.5).name("drain / s outside");
  gui.add(tweaks, "batteryPerDrill", 0, 20, 0.5).name("battery / block");
  gui.add(tweaks, "batteryPerSecondFlying", 0, 50, 1).name("battery / s flying");
  gui.add(tweaks, "moveSpeed", 50, 600, 10).name("move speed");
  gui.add(tweaks, "flyThrust", 100, 1000, 10).name("fly thrust");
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
