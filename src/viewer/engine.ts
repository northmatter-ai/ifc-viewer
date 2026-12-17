/**
 * That Open Engine setup: one world (scene, camera, renderer), the Fragments
 * manager, grid, selection, section planes and the length measure tool.
 */
import * as THREE from "three";
import * as OBC from "@thatopen/components";
import * as OBF from "@thatopen/components-front";
import fragmentsWorkerUrl from "@thatopen/fragments/worker?url";

export type World = OBC.SimpleWorld<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBF.RendererWith2D>;
export type Tool = "select" | "section" | "measure";

export interface ThemeColors {
  background: string;
  grid: string;
  selection: string;
  measure: string;
}

export const SELECT = "select";

export class Engine {
  readonly components = new OBC.Components();
  readonly world: World;
  readonly fragments: OBC.FragmentsManager;
  readonly highlighter: OBF.Highlighter;
  readonly clipper: OBC.Clipper;
  readonly measurer: OBF.LengthMeasurement;
  readonly hider: OBC.Hider;
  readonly grid: OBC.SimpleGrid;
  private _tool: Tool = "select";
  readonly onToolChange = new OBC.Event<Tool>();

  constructor(private container: HTMLElement) {
    const worlds = this.components.get(OBC.Worlds);
    this.world = worlds.create<OBC.SimpleScene, OBC.OrthoPerspectiveCamera, OBF.RendererWith2D>();
    this.world.scene = new OBC.SimpleScene(this.components);
    this.world.scene.setup();
    // RendererWith2D also draws CSS2D overlays (measurement labels).
    this.world.renderer = new OBF.RendererWith2D(this.components, container, {
      antialias: true,
      alpha: false,
    });
    this.world.renderer.showLogo = false;
    this.world.camera = new OBC.OrthoPerspectiveCamera(this.components);
    this.world.camera.controls.setLookAt(24, 18, 24, 0, 0, 0, false);

    this.components.init();

    this.grid = this.components.get(OBC.Grids).create(this.world);
    this.components.get(OBC.Raycasters).get(this.world);

    // Fragments: geometry streaming runs in That Open's own worker, served
    // from our origin (bundled by Vite), never from a CDN.
    this.fragments = this.components.get(OBC.FragmentsManager);
    this.fragments.init(fragmentsWorkerUrl);
    this.fragments.core.settings.autoCoordinate = true;

    this.world.camera.controls.addEventListener("rest", () => {
      this.fragments.core.update(true);
    });
    this.world.onCameraChanged.add((camera) => {
      for (const [, model] of this.fragments.list) model.useCamera(camera.three);
      this.fragments.core.update(true);
    });
    this.fragments.list.onItemSet.add(({ value: model }) => {
      model.useCamera(this.world.camera.three);
      this.world.scene.three.add(model.object);
      this.fragments.core.update(true);
    });
    // Avoid z-fighting between coplanar faces (as in the That Open tutorials).
    this.fragments.core.models.materials.list.onItemSet.add(({ value: material }) => {
      if (!("isLodMaterial" in material && material.isLodMaterial)) {
        material.polygonOffset = true;
        material.polygonOffsetUnits = 1;
        material.polygonOffsetFactor = Math.random();
      }
    });

    this.hider = this.components.get(OBC.Hider);

    this.highlighter = this.components.get(OBF.Highlighter);
    this.highlighter.setup({
      world: this.world,
      selectName: SELECT,
      selectMaterialDefinition: {
        color: new THREE.Color("#3468bd"),
        opacity: 1,
        transparent: false,
        renderedFaces: 0,
      },
    });
    this.highlighter.zoomToSelection = false;

    this.clipper = this.components.get(OBC.Clipper);
    this.clipper.setup({ color: new THREE.Color("#3468bd"), opacity: 0.12, size: 6 });
    this.clipper.enabled = false;

    this.measurer = this.components.get(OBF.LengthMeasurement);
    this.measurer.world = this.world;
    this.measurer.enabled = false;
    this.measurer.units = "m";
    this.measurer.rounding = 2;

    container.addEventListener("dblclick", this.onDoubleClick);
    window.addEventListener("keydown", this.onKeyDown);
  }

  get tool() {
    return this._tool;
  }

  setTool(tool: Tool) {
    if (this._tool === tool) tool = "select";
    this._tool = tool;
    this.clipper.enabled = tool === "section";
    this.measurer.enabled = tool === "measure";
    this.highlighter.enabled = tool === "select";
    this.onToolChange.trigger(tool);
  }

  private onDoubleClick = async () => {
    if (this._tool === "section") await this.clipper.create(this.world);
    else if (this._tool === "measure") await this.measurer.create();
  };

  private onKeyDown = async (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    if (e.key === "Escape") {
      if (this._tool === "measure") this.measurer.cancelCreation();
      else if (this._tool !== "select") this.setTool("select");
      else await this.highlighter.clear(SELECT);
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      if (this._tool === "section") await this.clipper.delete(this.world);
      else if (this._tool === "measure") this.measurer.delete();
    }
  };

  clearSections() {
    this.clipper.deleteAll();
  }

  clearMeasurements() {
    this.measurer.list.clear();
  }

  get hasModels() {
    return this.fragments.list.size > 0;
  }

  async fit() {
    if (!this.hasModels) {
      await this.world.camera.controls.setLookAt(24, 18, 24, 0, 0, 0, true);
      return;
    }
    const box = new THREE.Box3();
    for (const [, model] of this.fragments.list) box.union(model.box);
    if (box.isEmpty()) {
      await this.world.camera.fitToItems();
      return;
    }
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    sphere.radius = Math.max(sphere.radius, 1) * 1.1;
    await this.world.camera.controls.fitToSphere(sphere, true);
  }

  /** Renders a frame and returns it as a PNG blob. */
  async screenshot(): Promise<Blob> {
    const renderer = this.world.renderer!.three;
    renderer.render(this.world.scene.three, this.world.camera.three);
    return new Promise((resolve, reject) => {
      renderer.domElement.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Screenshot failed"))),
        "image/png",
      );
    });
  }

  applyTheme(colors: ThemeColors) {
    const scene = this.world.scene.three;
    scene.background = new THREE.Color(colors.background);
    this.grid.config.color = new THREE.Color(colors.grid);
    const style = this.highlighter.styles.get(SELECT);
    if (style) {
      style.color = new THREE.Color(colors.selection);
      void this.highlighter.updateColors();
    }
    this.measurer.color = new THREE.Color(colors.measure);
    this.clipper.config.color = new THREE.Color(colors.selection);
  }

  async removeModel(modelId: string) {
    await this.highlighter.clear(SELECT);
    await this.fragments.core.disposeModel(modelId);
    await this.fragments.core.update(true);
  }

  dispose() {
    this.container.removeEventListener("dblclick", this.onDoubleClick);
    window.removeEventListener("keydown", this.onKeyDown);
    this.components.dispose();
  }
}
