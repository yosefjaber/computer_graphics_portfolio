// main.js — STUDENT FILE. Loads a model and its texture, then draws it every frame.
//
// Read this file top to bottom: main() runs the startup steps in order,
// loadModel() shows how we wait for files, and render() draws one frame.

import { parseOBJ } from './obj-loader.js';
import {
  loadText, loadImage, showError, getWebGL2Context, resizeCanvasToDisplaySize,
  createProgram, getUniforms, createAttributeBuffer, createIndexBuffer, createTexture,
  OrbitCamera, hexToRgb
} from './helpers.js';

const { mat3, mat4 } = glMatrix;
let globalName;

const settings = {};

document.querySelectorAll("input, select").forEach(control => {
  function update() {
    settings[control.id] =
      control.type === "range" ? Number(control.value) : control.value;

    // show the number next to each slider
    const output = control.parentElement.querySelector("output");
    if (output) output.value = control.value;
  }

  control.addEventListener("input", update); // runs while dragging
  update(); // set starting values
});

document.addEventListener("keydown", (event) => {
  if (globalName === "earth4" && event.key.toLowerCase() === "e") randomPulse();
});


function randomPulse() {
      lights.earth4.forEach((light, i) => {
        if(0.25 > Math.random()) {
          light.intensity = 4*Math.random() + 1;
          console.log(light.intensity);
          light.color = [
            Math.random(),
            Math.random(),
            Math.random()
          ]
        }
      });
}


console.log(settings)

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------

// Each entry in the model dropdown (index.html) must have a matching key here.
const MODELS = {
  spot:   { obj: 'models/spot.obj',   texture: 'models/spot_texture.png' },
  teapot: { obj: 'models/teapot.obj', texture: 'models/bricks.png' },
  earth: { sphere: true, texture: 'models/8k_earth_daymap.jpg' },
  earth2: { sphere: true, texture: 'models/8k_earth_daymap.jpg' },
  earth3: { sphere: true, texture: 'models/8k_earth_daymap.jpg' },
  earth4: { sphere: true, texture: 'models/8k_earth_daymap.jpg' }
};

// Must match the layout(location = N) numbers in shaders/basic.vert.
const ATTRIB = { position: 0, normal: 1, texCoord: 2 };

const BACKGROUND_COLOR = [0.15, 0.15, 0.17, 1.0];
const FALLBACK_COLOR = [1.0, 0.0, 1.0]; // magenta = "no texture coordinates"
const FIELD_OF_VIEW = (45 * Math.PI) / 180;

// A float has about 7 significant digits. If time grew forever, animations in
// the shader would get choppy after a few hours, so we wrap it around instead.
const TIME_WRAP_SECONDS = 1000;

// -----------------------------------------------------------------------------
// State shared between the functions below
// -----------------------------------------------------------------------------
let gl;              // the WebGL2 context
let program;         // the compiled shader program
let program3;         // the compiled shader program for level 3
let uniforms;        // uniform locations, by name
let camera;          // OrbitCamera from helpers.js
let currentModel = null; // what render() draws: { vao, indexCount, texture, hasUVs, buffers }
let latestLoadId = 0;    // see loadModel()
let nightTexture;
let basicProgram, basicUniforms, uniforms3;
let skyModel;
let cloudTexture;

// -----------------------------------------------------------------------------
// Startup
// -----------------------------------------------------------------------------

// main() is async, so any error inside it becomes a rejected Promise.
// .catch(showError) puts that error on the page instead of failing silently.
main().catch(showError);

const inputDiv = document.getElementById("inputs");
inputDiv.hidden = true;

async function main() {
  const canvas = document.getElementById('canvas');
  gl = getWebGL2Context(canvas);
  gl.enable(gl.DEPTH_TEST);
  // Back-face culling stays OFF: the teapot has open edges (around the lid and
  // spout), and culling would make the inside of those openings disappear.

  // Step 1: load both shader files *at the same time*, then wait for both.
  // Promise.all resolves when every promise in the list has resolved.
  const [vertexSource, fragmentSource, fragmentSourceLevel3] = await Promise.all([
    loadText('shaders/basic.vert'),
    loadText('shaders/basic.frag'),
    loadText('shaders/basic3.frag')
  ]);

  basicProgram = createProgram(gl, vertexSource, fragmentSource);
  program3 = createProgram(gl, vertexSource, fragmentSourceLevel3);
  skyModel = uploadModel(createSphere(), await loadImage("models/8k_stars_milky_way.jpg"));

  const names = [
    'uModel', 'uView', 'uProjection', 'uNormalMatrix',
    'uTexture', 'uHasTexture', 'uFallbackColor', 'uTime', 'uUseNight', 'uTextureNight', 'uTextureClouds'
  ];

  basicUniforms = getUniforms(gl, basicProgram, names);
  uniforms3 = getUniforms(gl, program3, names);

  camera = new OrbitCamera(canvas);

  // Step 2: load the first model. `await` pauses main() here until the OBJ
  // file AND its texture image have both arrived, so render() never runs
  // with a missing texture (the classic "black model" bug).
  const modelSelect = document.getElementById('model-select');
  await loadModel(modelSelect.value);

  // Step 3: hook up the page controls.
  modelSelect.addEventListener('change', () => {
    loadModel(modelSelect.value).catch(showError);
  });
  document.getElementById('reset-view').addEventListener('click', () => camera.reset());

  // TODO (UI controls): connect your light controls in index.html here.

  // Step 4: everything is ready, so start drawing.
  nightTexture = createTexture(gl, await loadImage("models/8k_earth_nightmap.jpg"));
  cloudTexture = createTexture(gl, await loadImage("models/8k_earth_clouds.jpg"));

  requestAnimationFrame(render);
}

// -----------------------------------------------------------------------------
// Loading a model
// -----------------------------------------------------------------------------

async function loadModel(name) {
  globalName = name
  if (globalName == "earth2" || globalName == "earth3") {
    inputDiv.hidden = false;
  } else {
    inputDiv.hidden = true;
  }

  const files = MODELS[name];
  if (!files) throw new Error(`No model named "${name}" in MODELS (main.js).`);

  // If the user picks another model before this one finishes loading, the
  // newer request should win. Each call takes a ticket number; when the files
  // arrive we check that our ticket is still the latest.
  const loadId = ++latestLoadId;
  setStatus(`Loading ${name}…`);

  // Start both downloads at once and wait for both to finish.
  const [objText, image] = await Promise.all([
    files.sphere ? null : loadText(files.obj),  // spheres have no file to load
    loadImage(files.texture),
  ]);
  if (loadId !== latestLoadId) return; // a newer loadModel() call took over

  const mesh = files.sphere ? createSphere() : parseOBJ(objText);
  const newModel = uploadModel(mesh, image);

  // Swap in the new model only now that it is complete. Until this line,
  // render() keeps drawing the previous one.
  if (currentModel) deleteModel(currentModel);
  currentModel = newModel;
  camera.reset();

  const triangles = mesh.indices.length / 3;
  const vertices = mesh.positions.length / 3;
  setStatus(`${name}: ${triangles.toLocaleString()} triangles, ${vertices.toLocaleString()} vertices`);
}

/** Copy mesh data and the texture image into GPU memory. */
function uploadModel(mesh, image) {
  // A vertex array object (VAO) records which buffers feed which attributes,
  // so drawing later only needs gl.bindVertexArray(vao).
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [
    createAttributeBuffer(gl, ATTRIB.position, mesh.positions, 3),
    createAttributeBuffer(gl, ATTRIB.normal, mesh.normals, 3),
    createAttributeBuffer(gl, ATTRIB.texCoord, mesh.uvs, 2),
    createIndexBuffer(gl, mesh.indices),
  ];
  gl.bindVertexArray(null);

  return {
    vao,
    buffers,
    indexCount: mesh.indices.length,
    texture: createTexture(gl, image),
    hasUVs: mesh.hasUVs,
  };
}

/** Free the GPU memory of a model we no longer draw. */
function deleteModel(model) {
  gl.deleteVertexArray(model.vao);
  model.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
  gl.deleteTexture(model.texture);
}

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

// -----------------------------------------------------------------------------
// Drawing
// -----------------------------------------------------------------------------

// The browser calls render() once per screen refresh (usually 60 times a
// second) and passes the time in milliseconds since the page loaded.
function render(timeMs) {
  resizeCanvasToDisplaySize(gl.canvas);
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(...BACKGROUND_COLOR);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // --- Matrices ---
  // The loader already centered the model and scaled it to fit in [-1, 1],
  // so the model matrix starts as the identity.
  const model = mat4.create();
  const view = camera.getViewMatrix();
  const aspect = gl.canvas.width / gl.canvas.height;
  const projection = mat4.perspective(mat4.create(), FIELD_OF_VIEW, aspect, 0.05, 100);
  // Normals need the inverse transpose of the model matrix so they stay
  // perpendicular to the surface under non-uniform scaling.
  const normalMatrix = mat3.normalFromMat4(mat3.create(), model);

  const isLevelAbove3 = globalName === 'earth3' || globalName === "earth4";
  program = isLevelAbove3 ? program3 : basicProgram;
  uniforms = isLevelAbove3 ? uniforms3 : basicUniforms;
  gl.useProgram(program);
  drawSky(view, projection);

  if (lights[globalName]) {
    // Directional Light
    lights.earth2[0].direction = [settings.dirX, settings.dirY, settings.dirZ];
    lights.earth2[0].intensity = settings.dirIntensity;
    lights.earth2[0].color = hexToRgb(settings.dirColor);

    // Point Light
    lights.earth2[1].position = [settings.pointX, settings.pointY, settings.pointZ];
    lights.earth2[1].intensity = settings.pointIntensity;
    lights.earth2[1].color = hexToRgb(settings.pointColor);

    // Spot Light
    lights.earth3[2].direction = [-settings.spotXAng, -settings.spotYAng, -settings.spotZAng]; // aim at the sphere
    lights.earth3[2].intensity = settings.spotIntensity;
    lights.earth3[2].color = hexToRgb(settings.spotColor);
    lights.earth3[2].inner = settings.inner;
    lights.earth3[2].outer = settings.outer;

    // Directional Light
    lights.earth3[0].direction = [settings.dirX, settings.dirY, settings.dirZ];
    lights.earth3[0].intensity = settings.dirIntensity;
    lights.earth3[0].color = hexToRgb(settings.dirColor);

    // Point Light
    lights.earth3[1].position = [settings.pointX, settings.pointY, settings.pointZ];
    lights.earth3[1].intensity = settings.pointIntensity;
    lights.earth3[1].color = hexToRgb(settings.pointColor);

    // Spot Light
    lights.earth3[2].direction = [-settings.spotXAng, -settings.spotYAng, -settings.spotZAng]; // aim at the sphere
    lights.earth3[2].intensity = settings.spotIntensity;
    lights.earth3[2].color = hexToRgb(settings.spotColor);
    lights.earth3[2].inner = settings.inner;
    lights.earth3[2].outer = settings.outer;

    // // Level 4 Lights are all spot
    // lights.earth4[2].direction = [-settings.spotXAng, -settings.spotYAng, -settings.spotZAng]; // aim at the sphere
    // lights.earth4[2].intensity = settings.spotIntensity;
    // lights.earth4[2].color = hexToRgb(settings.spotColor);
    // lights.earth4[2].inner = settings.inner;
    // lights.earth4[2].outer = settings.outer;

    // // Directional Light
    // lights.earth4[0].direction = [settings.dirX, settings.dirY, settings.dirZ];
    // lights.earth4[0].intensity = settings.dirIntensity;
    // lights.earth4[0].color = hexToRgb(settings.dirColor);

    // // Point Light
    // lights.earth4[1].position = [settings.pointX, settings.pointY, settings.pointZ];
    // lights.earth4[1].intensity = settings.pointIntensity;
    // lights.earth4[1].color = hexToRgb(settings.pointColor);

    // // Spot Light
    // lights.earth4[2].direction = [-settings.spotXAng, -settings.spotYAng, -settings.spotZAng]; // aim at the sphere
    // lights.earth4[2].intensity = settings.spotIntensity;
    // lights.earth4[2].color = hexToRgb(settings.spotColor);
    // lights.earth4[2].inner = settings.inner;
    // lights.earth4[2].outer = settings.outer;
    if (globalName === 'earth4') {
      // const t = timeMs / 1000;
      // lights.earth4.forEach((light, i) => {
      //   // sin goes -1..1; max(0, ...) clips negatives so the light is fully off half the time
      //   light.intensity = 0.5 * Math.max(0, Math.sin(t * 8 + i) + 0.5);
      //   const p = t * 0.5 + i * 0.8;   // slow speed + an offset per light
      //   light.color = [
      //     0.5 + 0.5 * Math.sin(p),
      //     0.5 + 0.5 * Math.sin(p + 2.094),   // 120 degrees later
      //     0.5 + 0.5 * Math.sin(p + 4.188),   // 240 degrees later
      //   ];
      // });

      const t = timeMs / 1000;
      lights.earth4.forEach((light, i) => {
        // sin goes -1..1; max(0, ...) clips negatives so the light is fully off half the time
        if(light.intensity > 0) {
          light.intensity -= 0.005;
        }
      });

    }
  }
  
  setLights(gl, program, lights[globalName]);
  const u = (name) => gl.getUniformLocation(program, name);
  gl.uniform3fv(u('uCameraPosition'), camera.getPosition());  // use your camera's variable
  gl.uniform1f(u('uAmbient'), 0.15);

  if (globalName == "earth2" || globalName == "earth3") {
    gl.uniform3f(u('uSpecularColor'), settings.specular, settings.specular, settings.specular);
    gl.uniform1f(u('uShininess'), settings.shininess);
  } else {
    gl.uniform3f(u('uSpecularColor'), 0.3, 0.3, 0.3);
    gl.uniform1f(u('uShininess'), 45);
  }

  gl.uniformMatrix4fv(uniforms.uModel, false, model);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, normalMatrix);
  gl.uniform1f(uniforms.uTime, (timeMs / 1000) % TIME_WRAP_SECONDS);

  // --- Texture ---
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, currentModel.texture);
  gl.uniform1i(uniforms.uTexture, 0); // the sampler reads from texture unit 0

  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, nightTexture);
  gl.uniform1i(uniforms.uTextureNight, 1);
  gl.uniform1i(uniforms.uUseNight, globalName.startsWith('earth') ? 1 : 0);

  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, cloudTexture);
  gl.uniform1i(uniforms.uTextureClouds, 2);

  gl.uniform1i(uniforms.uHasTexture, currentModel.hasUVs ? 1 : 0);
  gl.uniform3fv(uniforms.uFallbackColor, FALLBACK_COLOR);

  // TODO (lighting): send light and material values to the shaders here,
  // e.g. the camera position from camera.getPosition().

  // TODO (artistic): update any values that change over time here.

  // --- Draw ---
  gl.bindVertexArray(currentModel.vao);
  gl.drawElements(gl.TRIANGLES, currentModel.indexCount, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);

  requestAnimationFrame(render);
}

const lights = {
  spot: [
    { type: 1, position: [4, 0, 4], color: [1, 1, 1], intensity: 3 },
  ],

  teapot: [
    { type: 1, position: [4, 0, 4], color: [1, 1, 1], intensity: 3 },
  ],

  // Level 1: fixed values
  earth: [
    // { type: 0, direction: [-1, -4, -1], color: [1, 1, 1], intensity: 0.5 },
    // { type: 1, position: [-4, -4, -4], color: [1, 2, 3], intensity: 3 },
    { type: 2, position: [4, 8, -4], direction: [-4, -8, 4],
      color: [1, 2, 3], intensity: 5, inner: 0.01, outer: 4 },
  ],

  // Level 2: starting values, replaced by value sliders in render()
  earth2: [
    { type: 0, direction: [-1, -1, -1], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [2, 2, 2], color: [1, 1, 1], intensity: 1 },
    { type: 2, position: [2, 2, 2], direction: [-2, -2, -2],
      color: [1, 1, 1], intensity: 1, inner: 15, outer: 250 },
  ],

  earth3: [
    { type: 0, direction: [-1, -1, -1], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [2, 2, 2], color: [1, 1, 1], intensity: 1 },
    { type: 2, position: [2, 2, 2], direction: [-2, -2, -2],
      color: [1, 1, 1], intensity: 1, inner: 15, outer: 250 },
  ],

  earth4: [
    { type: 1, position: [2, 2, 2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [-2, 2, 2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [2, -2, 2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [-2, -2, 2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [2, 2, -2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [-2, 2, -2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [2, -2, -2], color: [1, 1, 1], intensity: 1 },
    { type: 1, position: [-2, -2, -2], color: [1, 1, 1], intensity: 1 },
  ],
};

function setLights(gl, program, lights) {
  const loc = (name) => gl.getUniformLocation(program, name);
  const cosDeg = (deg) => Math.cos(deg * Math.PI / 180);

  gl.uniform1i(loc('uLightCount'), lights.length);
  lights.forEach((light, i) => {
    const p = `uLights[${i}].`;
    gl.uniform1i(loc(p + 'type'), light.type);
    gl.uniform3fv(loc(p + 'position'), light.position ?? [0, 0, 0]);
    gl.uniform3fv(loc(p + 'direction'), light.direction ?? [0, -1, 0]);
    gl.uniform3fv(loc(p + 'color'), light.color);
    gl.uniform1f(loc(p + 'intensity'), light.intensity);
    gl.uniform1f(loc(p + 'innerCos'), cosDeg(light.inner ?? 15));
    gl.uniform1f(loc(p + 'outerCos'), cosDeg(light.outer ?? 25));
  });
}

function createSphere(segments = 128, rings = 64) {
  const positions = [], uvs = [], indices = [];

  for (let r = 0; r <= rings; r++) {
    const v = r / rings;
    const phi = v * Math.PI;              // south pole to north pole
    for (let s = 0; s <= segments; s++) {
      const u = s / segments;
      const theta = u * 2 * Math.PI;      // around the equator
      positions.push(Math.sin(phi) * Math.sin(theta),
                     -Math.cos(phi),
                     Math.sin(phi) * Math.cos(theta));
      uvs.push(u, 1 - v);
    }
  }

  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * (segments + 1) + s;
      const c = a + segments + 1;
      indices.push(a, a + 1, c,   a + 1, c + 1, c);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(positions),  // same as positions on a unit sphere
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
    hasUVs: true,
  };
}

function drawSky(view, projection) {
  const u = (name) => gl.getUniformLocation(program, name);
  const m = mat4.fromScaling(mat4.create(), [-50, 50, 50]); // negative x un-mirrors the image from inside

  gl.uniformMatrix4fv(uniforms.uModel, false, m);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);

  setLights(gl, program, []);                 // no lights
  gl.uniform1i(uniforms.uUseNight, 0);        // add this line
  gl.uniform1f(u('uAmbient'), 1.0);       // full-brightness texture
  gl.uniform3f(u('uSpecularColor'), 0, 0, 0); // no highlights
  gl.uniform1i(uniforms.uHasTexture, 1);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, skyModel.texture);
  gl.uniform1i(uniforms.uTexture, 0);

  gl.depthMask(false);                        // don't write depth, so the model draws over it
  gl.bindVertexArray(skyModel.vao);
  gl.drawElements(gl.TRIANGLES, skyModel.indexCount, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);
  gl.depthMask(true);
}