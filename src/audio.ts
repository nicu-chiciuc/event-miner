import { tweaks } from "./tweaks.ts";

/** What the vehicle is doing this frame, which sets the looping sounds. */
export interface SoundState {
  driving: boolean;
  flying: boolean;
  /** Drill progress from 0 to 1, or null when not drilling. */
  drilling: number | null;
}

interface Loops {
  master: GainNode;
  engine: OscillatorNode;
  engineGain: GainNode;
  thrustGain: GainNode;
  drillFilter: BiquadFilterNode;
  drillTone: OscillatorNode;
  drillGain: GainNode;
}

/** Sounds made from oscillators and noise, so the game needs no audio files. */
class Sounds {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private loops: Loops | null = null;

  /** Browsers only allow audio after the first key press, so this runs on every key. */
  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.noise = this.makeNoise(this.ctx);
      this.loops = this.makeLoops(this.ctx, this.noise);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private noiseSource(ctx: AudioContext, noise: AudioBuffer, loop: boolean): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = loop;
    return source;
  }

  private makeLoops(ctx: AudioContext, noise: AudioBuffer): Loops {
    const master = ctx.createGain();
    master.connect(ctx.destination);

    // Engine: a low sawtooth through a lowpass, a hum that rises while driving.
    const engine = ctx.createOscillator();
    engine.type = "sawtooth";
    engine.frequency.value = 45;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 260;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engine.connect(engineFilter).connect(engineGain).connect(master);
    engine.start();

    // Thruster: band-passed noise.
    const thrust = this.noiseSource(ctx, noise, true);
    const thrustFilter = ctx.createBiquadFilter();
    thrustFilter.type = "bandpass";
    thrustFilter.frequency.value = 700;
    thrustFilter.Q.value = 0.8;
    const thrustGain = ctx.createGain();
    thrustGain.gain.value = 0;
    thrust.connect(thrustFilter).connect(thrustGain).connect(master);
    thrust.start();

    // Drill: grinding noise plus a buzzing square tone, both rising as the block gives way.
    const drillNoise = this.noiseSource(ctx, noise, true);
    const drillFilter = ctx.createBiquadFilter();
    drillFilter.type = "bandpass";
    drillFilter.Q.value = 2.5;
    const drillTone = ctx.createOscillator();
    drillTone.type = "square";
    const drillToneGain = ctx.createGain();
    drillToneGain.gain.value = 0.25;
    const drillGain = ctx.createGain();
    drillGain.gain.value = 0;
    drillNoise.connect(drillFilter).connect(drillGain);
    drillTone.connect(drillToneGain).connect(drillGain);
    drillGain.connect(master);
    drillNoise.start();
    drillTone.start();

    return { master, engine, engineGain, thrustGain, drillFilter, drillTone, drillGain };
  }

  /** Called every frame. */
  update(state: SoundState): void {
    const ctx = this.ctx;
    const loops = this.loops;
    if (!ctx || !loops) return;
    const now = ctx.currentTime;
    const ease = 0.04;
    loops.master.gain.setTargetAtTime(tweaks.volume, now, ease);

    loops.engineGain.gain.setTargetAtTime(state.driving ? 0.18 : 0.05, now, ease);
    loops.engine.frequency.setTargetAtTime(state.driving ? 62 : 45, now, 0.15);

    loops.thrustGain.gain.setTargetAtTime(state.flying ? 0.35 : 0, now, ease);

    const progress = state.drilling;
    // A little random flutter makes the grind sound like it is catching on rock.
    const flutter = 0.75 + Math.random() * 0.25;
    loops.drillGain.gain.setTargetAtTime(progress === null ? 0 : 0.3 * flutter, now, 0.02);
    if (progress !== null) {
      loops.drillFilter.frequency.setTargetAtTime(500 + progress * 1400, now, 0.03);
      loops.drillTone.frequency.setTargetAtTime(70 + progress * 70, now, 0.03);
    }
  }

  /** Crunch and thump when a block breaks. */
  breakBlock(): void {
    const ctx = this.ctx;
    const loops = this.loops;
    if (!ctx || !loops || !this.noise) return;
    const now = ctx.currentTime;

    const crunch = this.noiseSource(ctx, this.noise, false);
    const crunchFilter = ctx.createBiquadFilter();
    crunchFilter.type = "lowpass";
    crunchFilter.frequency.setValueAtTime(2500, now);
    crunchFilter.frequency.exponentialRampToValueAtTime(300, now + 0.25);
    const crunchGain = ctx.createGain();
    crunchGain.gain.setValueAtTime(0.6, now);
    crunchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    crunch.connect(crunchFilter).connect(crunchGain).connect(loops.master);
    crunch.start(now, Math.random() * 0.5);
    crunch.stop(now + 0.3);

    const thump = ctx.createOscillator();
    thump.type = "sine";
    thump.frequency.setValueAtTime(140, now);
    thump.frequency.exponentialRampToValueAtTime(45, now + 0.2);
    const thumpGain = ctx.createGain();
    thumpGain.gain.setValueAtTime(0.5, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    thump.connect(thumpGain).connect(loops.master);
    thump.start(now);
    thump.stop(now + 0.25);
  }

  /** Two rising notes when ore goes into the cargo; `pitch` tells coal from iron. */
  pickup(pitch: number): void {
    const ctx = this.ctx;
    const loops = this.loops;
    if (!ctx || !loops) return;
    const now = ctx.currentTime;
    [pitch, pitch * 1.5].forEach((frequency, i) => {
      const start = now + i * 0.07;
      const note = ctx.createOscillator();
      note.type = "triangle";
      note.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.25, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      note.connect(gain).connect(loops.master);
      note.start(start);
      note.stop(start + 0.12);
    });
  }
}

/** One instance for the page, so restarting the scene keeps the same audio context. */
export const sounds = new Sounds();
