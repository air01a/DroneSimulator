// Chargement des ressources : textures de sol (regroupées en tableaux de textures) et ciel HDRI.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { map } from './maps.js';

// Ordre = indice de couche utilisé par terrain.js et le shader du sol
export const GROUND_LAYERS = ['sparse_grass', 'withered_grass', 'farm_soil', 'brown_mud_02', 'burned_ground_01', 'gravel_road'];
const SIZE = 1024;

async function loadBitmap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Ressource introuvable : ${url}`);
  return createImageBitmap(await res.blob());
}

const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function makeArray(bitmaps, srgb) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(SIZE * SIZE * 4 * bitmaps.length);
  const means = [];
  bitmaps.forEach((bmp, i) => {
    ctx.drawImage(bmp, 0, 0, SIZE, SIZE);
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    data.set(px, i * SIZE * SIZE * 4);
    // couleur moyenne (linéaire), sert à teinter la texture par la couleur des parcelles
    let r = 0, g = 0, b = 0, n = 0;
    for (let k = 0; k < px.length; k += 64) {
      r += srgbToLinear(px[k] / 255); g += srgbToLinear(px[k + 1] / 255); b += srgbToLinear(px[k + 2] / 255); n++;
    }
    means.push(new THREE.Vector3(r / n, g / n, b / n));
  });
  const tex = new THREE.DataArrayTexture(data, SIZE, SIZE, bitmaps.length);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return { tex, means };
}

// Charge une liste de textures (couleur + normales) en deux tableaux de textures
export async function loadTextureSet(names) {
  const [diff, nor] = await Promise.all([
    Promise.all(names.map((n) => loadBitmap(`assets/textures/${n}_diff.jpg`))),
    Promise.all(names.map((n) => loadBitmap(`assets/textures/${n}_nor.jpg`))),
  ]);
  const albedo = makeArray(diff, true);
  const normal = makeArray(nor, false);
  return { albedo: albedo.tex, normal: normal.tex, means: albedo.means };
}

export const loadGroundTextures = () => loadTextureSet(GROUND_LAYERS);

// Matériaux des bâtiments, épaves, poteaux, troncs (ordre = indice utilisé dans props.js)
export const PROP_LAYERS = [
  { name: 'damaged_plaster', scale: 2.5, tint: 0.85 },   // 0 crépi
  { name: 'red_brick_03', scale: 2.0, tint: 0.2 },       // 1 brique
  { name: 'asbestos_sheet', scale: 2.2, tint: 0.3 },     // 2 toiture fibrociment
  { name: 'concrete_wall_003', scale: 3.0, tint: 0.4 },  // 3 béton
  { name: 'wood_planks_grey', scale: 2.0, tint: 0.5 },   // 4 bois
  { name: 'green_metal_rust', scale: 1.6, tint: 0.95 },   // 5 métal peint militaire
  { name: 'rusty_metal_02', scale: 1.6, tint: 0.97 },    // 6 métal brûlé / rouillé
  { name: 'bark_brown_02', scale: 1.2, tint: 0.5 },      // 7 écorce
  { name: 'corrugated_iron', scale: 2.0, tint: 0.5 },    // 8 tôle ondulée
];
// 9 enduit et enrobé propres du bourg : le béton, entièrement teinté
if (map.peaceful) PROP_LAYERS.push({ name: 'concrete_wall_003', scale: 4, tint: 1 });
export async function loadPropTextures() {
  const set = await loadTextureSet(PROP_LAYERS.map((l) => l.name));
  if (map.peaceful) calm(set.albedo, 9, 0.22);
  return set;
}
// efface l'essentiel des salissures d'une couche : contraste réduit autour de sa couleur moyenne
function calm({ image: { data } }, layer, k) {
  const n = SIZE * SIZE * 4, a = layer * n, mean = [0, 0, 0];
  for (let i = a; i < a + n; i += 4) for (let c = 0; c < 3; c++) mean[c] += data[i + c];
  for (let i = a; i < a + n; i += 4) for (let c = 0; c < 3; c++) data[i + c] = mean[c] / (n / 4) * (1 - k) + data[i + c] * k;
}

function turnSky(tex, sunU, az) {
  const { data, width, height } = tex.image, n = data.length / height, stride = n / width;
  const k = ((Math.round((sunU - 0.5 - az / (2 * Math.PI)) * width) % width) + width) % width * stride;
  const half = tex.type === THREE.HalfFloatType, max = half ? THREE.DataUtils.toHalfFloat(30) : 30;
  const row = data.slice(0, n);
  for (let y = 0; y < height; y++) {
    row.set(data.subarray(y * n, (y + 1) * n));
    for (let i = 0; i < n; i++) {
      const v = row[(i + k) % n];
      data[y * n + i] = stride === 4 && i % 4 === 3 ? v : Math.min(v, max); // demi-flottants positifs : même ordre que les entiers
    }
  }
  tex.needsUpdate = true;
}

// Ciel HDRI + couleur moyenne juste au-dessus de l'horizon (pour accorder le brouillard)
// az : direction du soleil (rad) sur laquelle tourner l'image, dont le soleil est à la colonne `sunU` (0 à 1) ; le disque
// solaire est écrêté : la lumière directe vient du soleil de la scène, pas de l'image
export async function loadSky(file = 'sky', sunU = null, az = 0) {
  const tex = await new RGBELoader().loadAsync(`assets/hdri/${file}.hdr`);
  if (sunU !== null) turnSky(tex, sunU, az);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const { data, width, height } = tex.image;
  const read = tex.type === THREE.HalfFloatType ? (v) => THREE.DataUtils.fromHalfFloat(v) : (v) => v;
  const stride = data.length / (width * height);
  const sample = (y0, y1) => {
    const c = [0, 0, 0];
    let n = 0;
    for (let y = Math.floor(height * y0); y < Math.floor(height * y1); y++) {
      for (let x = 0; x < width; x += 4) {
        const o = (y * width + x) * stride;
        c[0] += read(data[o]); c[1] += read(data[o + 1]); c[2] += read(data[o + 2]); n++;
      }
    }
    return new THREE.Color(c[0] / n, c[1] / n, c[2] / n);
  };
  // l'orientation des lignes dépend du chargeur : on prend la bande la plus claire des deux (le ciel)
  const a = sample(0.44, 0.49), b = sample(0.51, 0.56);
  const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return { tex, horizon: lum(a) >= lum(b) ? a : b };
}
