# Project 3 - Za World

Video Demo - https://github.com/user-attachments/assets/e833677d-bca6-4661-b1de-2feb1192ee59

Project hosted online here - https://graphics.csquad.xyz/proj3/

# Texture Credit

I got the earth, cloud, moon and star textures from [Solar System Scope](https://www.solarsystemscope.com/textures/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Based on NASA imagery.

# Description

This project has 4 levels. 

Level 1 - Implements Lighting and the 3 different types of lighting used in the project (spot, directional, and point).

Level 2 - Gives you 3 of the different lights and controls to control them. Also allows you to control the shininess and specular strength of the material. 

Level 3 - Blends the cloud texture over the day time when the brightness is high enough, but shows the night time texture when the brightness is low enough. 

Level 4 - Press e to randomly turn on some of the 8 point lights with a random color. (I thought this was a cool effect).

# Explanation

## Level 1

Level 1 is pretty much just switching out the texture with the earth texture and throwing on a sphere texture that is created dynamically through the `createSphere` function. This function will take the amount of rings and segments you want and output a js object just like what `objParse` would output. This makes it so that you can use `createSphere` instead of `objParse` to create spheres. I could have also just uploaded a sphere obj file but this makes it so that I can play around with different ring and segment sizes. 

Level 1 also implements Blinn-Phong lighting. This stars in `main.js` where we define a js object that holds the values of all the lights we want to use for that specific level.

```js
const lights = {
  spot: [
    { type: 1, position: [4, 0, 4], color: [1, 1, 1], intensity: 3 },
  ],

  teapot: [
    { type: 1, position: [4, 0, 4], color: [1, 1, 1], intensity: 3 },
  ],

  earth: [
    { type: 2, position: [4, 8, -4], direction: [-4, -8, 4],
      color: [1, 2, 3], intensity: 5, inner: 0.01, outer: 4 },
  ],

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
```

These values are then uploaded every frame to be used in the fragment shader later in the `setLights` function that is called every frame:

```js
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
```

To make the lighting work in the fragment shader we get each light source and pass it through `shadeLight` and add it to our `color` (which is our base color times an ambient that repersents what the color should be when it is dark).

`shadeLight` gets a specific fragment and finds how much that fragment should be "lightened" for that specific light. Here is the code:

```glsl
vec3 shadeLight(Light light, vec3 N, vec3 V, vec3 baseColor) {
  vec3 L;
  float strength = light.intensity;

  if (light.type == DIRECTIONAL) {
    L = normalize(-light.direction);
  } else {
    vec3 toLight = light.position - vWorldPosition;
    float d = length(toLight);
    L = normalize(toLight);
    strength /= 1.0 + 0.1 * d + 0.05 * d * d;  // distance falloff

    if (light.type == SPOT) {
      float angleCos = dot(-L, normalize(light.direction));
      strength *= smoothstep(light.outerCos, light.innerCos, angleCos);
    }
  }

  // Blinn-Phong
  float diffuse = max(dot(N, L), 0.0);
  float specular = 0.0;
  if (diffuse > 0.0) {
    vec3 H = normalize(L + V);
    specular = pow(max(dot(N, H), 0.0), uShininess);
  }

  return (baseColor * diffuse + uSpecularColor * specular) * light.color * strength;
}
```

It works by inputting the specific light you want to calculate for (`light`), the normal of that fragment (`N`), the vector from the fragment to the camera (`V`), and the baseColor. It will then find `L` which is the unit vector from the fragment to the light. For a directional light this is just `-light.direction` but for spot and point this is `normalize(toLight)` (where `toLight` is the light's position minus the world position of the fragment). You recalculate strength as a fall off that qudratically decays the furthur you go out (`strength /= 1.0 + 0.1 * d + 0.05 * d * d;`).

![alt text](image.png)

For the spot light specifically we only want the strength to be higher if the spot light is pointed at the fragment. It should be full brightness when it is within `light.innerCos` and slowly taper off until `light.outerCos`. This is done by first getting the dot product of the light's direction (the vector the light is pointing at) and the direction from the light to the fragment (the vector from the light to the fragment).

`float angleCos = dot(-L, normalize(light.direction));`

We then multiply the strength by `smoothstep(light.outerCos, light.innerCos, angleCos)`. Here `angleCos` is the cosine of the angle between the light's aim direction (`light.direction`) and the vector from the light to the fragment (`-L`). The result is 1 when `angleCos` is at least `light.innerCos` since the fragment is inside the inner cone. The result is 0 when `angleCos` is at most `light.outerCos` since the fragment is outside the outer cone. In between it returns a smooth S-curve value from 0 to 1.

Next, we calculate the diffuse lighting, which is simply the dot product of the surface normal vector (N) and the normalized light direction vector (L). This determines how much light hits the surface based on the angle at which it faces the light. The more directly the surface faces the light, the higher the diffuse value. If the surface faces away from the light, the diffuse value will be zero, resulting in no direct illumination.

Lastly, we calculate the specular highlight. This is only calculated for pixels that receive light (`diffuse > 0.0`). First, we calculate `H`, the halfway vector between the light direction (L) and the view direction (V). We then take the dot product of this halfway vector and the surface normal (N) to determine how closely they align. Raising this value to the power of `uShininess` controls the sharpness of the highlight: a higher shininess value produces a smaller, sharper highlight.

The reason this works is similar to how a mirror reflects light. A specular highlight appears when the surface normal is approximately aligned with the halfway vector between the direction of the light and the direction of the viewer. In other words, the highlight is strongest when the surface is oriented in a way that allows light from the source to reflect toward our eyes.

![alt text](image-1.png)
![alt text](image-2.png)

We then return all of this information as a vector that represents the color at that fragment with the influence of this specific lighting:

```js
return (baseColor * diffuse + uSpecularColor * specular) * light.color * strength;
```

Then in our loop over all of the lights we can simply repeat this process for all of the lights and return the final color:

```js
  vec3 color = uAmbient * baseColor;
  
  for (int i = 0; i < uLightCount && i < MAX_LIGHTS; i++) {
    Light light = uLights[i];

    color += shadeLight(light, N, V, baseColor);
  }

  fragColor = vec4(color, 1.0);
```

That is how I have implemented lighting for Level 1.


## Level 2

Level 2 is not that special. All I have done is hook up inputs in the UI to the lights that are automatically uploaded in `render` with the `syncSliderLights` function.

```js
function syncSliderLights([dir, point, spot]) {
  dir.direction = [settings.dirX, settings.dirY, settings.dirZ];
  dir.intensity = settings.dirIntensity;
  dir.color = hexToRgb(settings.dirColor);

  point.position = [settings.pointX, settings.pointY, settings.pointZ];
  point.intensity = settings.pointIntensity;
  point.color = hexToRgb(settings.pointColor);

  spot.direction = [-settings.spotXAng, -settings.spotYAng, -settings.spotZAng];
  spot.intensity = settings.spotIntensity;
  spot.color = hexToRgb(settings.spotColor);
  spot.inner = settings.inner;
  spot.outer = settings.outer;
}
```

## Level 3

Level 3 uses a completely new shader `basic3.frag`. This is very similar to `basic.frag` but it has two major differences. 

### `shadeLight`

Instead of returning the color of one light influence we return just the light influence without the base color multiplication. This is so we can add all of the light influences together into a brightness variable.

```glsl
// return only the light influence without multiplying the base color
return (diffuse + uSpecularColor * specular) * light.color * strength;
```

Then in the fragment shader we sum up all of the light influences.

```glsl
vec3 brightness = vec3(0.0);
for (int i = 0; i < uLightCount && i < MAX_LIGHTS; i++) {
    brightness += shadeLight(uLights[i], N, V);   // light only
}
```

### Textures

We also paint the clouds over the base texture by sampling the cloud texture's red value (the green and blue values are the same, since it is a black and white image). We then linearly interpolate between the base color and all white (1, 1, 1), using the cloud's red value as `t`.

```glsl
if (uUseNight) {
  cloud = texture(uTextureClouds, vTexCoord).r;   // white = cloud, black = clear
  dayBase = mix(baseColor, vec3(1.0), cloud);     // paint clouds over the ground
}
```

Lastly, we incorporate the night texture. We sample it, then use `smoothstep` on `amount` (`amount` is just the brightness: the largest of the red, green, and blue values). Anything above 0.3 returns 1 and anything below 0 returns 0, while anything in between returns a smoothly interpolated value from 0 to 1 (an S-curve, not a straight line). We then use this value as `t` in a linear interpolation between the night and day colors, where a high `dayAmount` (high brightness) means the day color is used.

```glsl
float amount = max(max(brightness.r, brightness.g), brightness.b);

vec3 color = dayColor;
if (uUseNight) {             // only for the earth
    // get this pixel's color from the night image
    vec3 night = texture(uTextureNight, vTexCoord).rgb;

    // 0 = none, 1 = all
    float dayAmount = smoothstep(0.0, 0.3, amount);

    // blend the two colors
    color = mix(night, dayColor, dayAmount);
}

fragColor = vec4(color, 1.0);
```

## Level 4

Level 4 is nothing special I made 8 lights and had a check that decresed the intesnity by a certain value every frame:

```js
if (globalName === 'earth4') {
    const t = timeMs / 1000;
    lights.earth4.forEach((light, i) => {
        if(light.intensity > 0) {
            light.intensity -= 0.005;
        }
    });

}
```

Then when ever you press "e" each light has a certain change to "pulse" which will set the intensity to a random amount and give it a random color:

```js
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
```

# Future Work

If I was given more time I would probably refactor the code. I didn't think too hard when writing the code but there is no reason for me to have two different shaders. I also had an idea to make level 4 interactive based off mic volume instead of just pressing 'e'.

# AI Policy

I used AI to help me make the `createSphere` function. 

# Sketch

![alt text](image-3.png)