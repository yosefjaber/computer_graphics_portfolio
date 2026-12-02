#version 300 es
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;
in vec3 vWorldPosition;

uniform sampler2D uTexture;
uniform bool uHasTexture;
uniform vec3 uFallbackColor;
uniform float uTime;
uniform vec3 uCameraPosition;

uniform sampler2D uTextureNight;
uniform bool uUseNight;

#define MAX_LIGHTS 8
#define DIRECTIONAL 0
#define POINT 1
#define SPOT 2

struct Light {
  int type;
  vec3 position;    // point and spot
  vec3 direction;   // way the light travels (directional and spot)
  vec3 color;
  float intensity;
  float innerCos;   // spot: full brightness inside this cone
  float outerCos;   // spot: dark outside this cone
};

uniform Light uLights[MAX_LIGHTS];
uniform int uLightCount;
uniform float uAmbient;
uniform vec3 uSpecularColor;
uniform float uShininess;
uniform sampler2D uTextureClouds;

out vec4 fragColor;

vec3 shadeLight(Light light, vec3 N, vec3 V) {
  vec3 L;
  float strength = light.intensity;

  if (light.type == DIRECTIONAL) {
    L = normalize(-light.direction);
  } else {
    vec3 toLight = light.position - vWorldPosition;
    float d = length(toLight);
    L = normalize(toLight);
    strength /= 1.0 + 0.1 * d + 0.15 * d * d;  // distance falloff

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

  return (diffuse + uSpecularColor * specular) * light.color * strength;
}

void main() {
  vec3 baseColor = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCameraPosition - vWorldPosition);

  vec3 brightness = vec3(0.0);
  for (int i = 0; i < uLightCount && i < MAX_LIGHTS; i++) {
    brightness += shadeLight(uLights[i], N, V);   // light only
  }

  float cloud = 0.0;
  vec3 dayBase = baseColor;
  if (uUseNight) {
    cloud = texture(uTextureClouds, vTexCoord).r;   // white = cloud, black = clear
    dayBase = mix(baseColor, vec3(1.0), cloud);     // paint clouds over the ground
  }
  vec3 dayColor = dayBase * (uAmbient + brightness);
  
  float amount = max(max(brightness.r, brightness.g), brightness.b);

  vec3 color = dayColor;
  if (uUseNight) {             // only for the earth
    // get this pixel's color from the night image
    vec3 night = texture(uTextureNight, vTexCoord).rgb;

    // how much day should show? 0 = none, 1 = all
    float dayAmount = smoothstep(0.0, 0.3, amount);

    // blend the two colors
    color = mix(night, dayColor, dayAmount);
  }

  fragColor = vec4(color, 1.0);
}