import { createStage, type Stage } from "@/vendor/openpiano/stage";
import type { Crop } from "./geometry";
import { HandPlan } from "./hands";

/** The WebGL piano and hands. Loaded on demand: this is the only module that needs three.js. */
export class Keys3D {
  private constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly stage: Stage,
  ) {}

  static async create(): Promise<Keys3D> {
    // A new canvas each time: a canvas can never get a second WebGL context after losing one.
    const canvas = document.createElement("canvas");
    const stage = await createStage(canvas, {
      quality: "mobile",
      maxPlateWidth: 3840,
      restScale: 1.5,
      firstAngle: "intimate",
      prefetch: [],
    });
    return new Keys3D(canvas, stage);
  }

  setPlan(plan: HandPlan, glideMs: number) {
    this.stage.setNotes(plan.notes, glideMs);
  }
  /** Blend from the hands on screen to wherever they are drawn next. */
  glide(ms: number) {
    this.stage.transition(ms);
  }
  get gliding() {
    return this.stage.transitioning;
  }
  showHands(visible: boolean) {
    this.stage.showHands(visible);
  }
  resize(width: number, height: number) {
    this.stage.size(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  }
  setCrop(crop: Crop) {
    this.stage.setCrop(crop);
  }
  /** Note names, on a picture that covers the keys. Drawn into the scene, so hands pass over them. */
  setNames(names: HTMLCanvasElement) {
    this.stage.setNames(names);
  }
  setPaint(paint: Float32Array) {
    this.stage.setMarks(paint);
  }
  setTravel(travel: Float32Array) {
    this.stage.setLiveTravel(travel);
  }
  draw(time: number) {
    this.stage.frame(time, "intimate");
  }
  dispose() {
    this.stage.dispose();
    this.canvas.remove();
  }
}

export { HandPlan };
