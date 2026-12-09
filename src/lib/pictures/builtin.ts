import type { PictureItem, RevealStyle } from './types';

export const BUILTIN_DECKS = [
  { id: 'landmarks', name: 'Landmarks' },
  { id: 'objects', name: 'Objects' },
  { id: 'nature', name: 'Nature' },
] as const;

type Deck = typeof BUILTIN_DECKS[number]['id'];
export interface BuiltinPicture {
  id: string;
  deck: Deck;
  answer: string;
  also: string[];
  hint: string;
  defaultStyle: RevealStyle;
  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void;
}

type Art = ReturnType<typeof tools>;
type Point = [number, number];

function tools(c: CanvasRenderingContext2D) {
  function path(points: Point[]) {
    c.beginPath();
    c.moveTo(...points[0]);
    for (const point of points.slice(1)) c.lineTo(...point);
  }
  return {
    box(color: string, x: number, y: number, w: number, h: number) {
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
    },
    oval(color: string, x: number, y: number, rx: number, ry = rx, angle = 0) {
      c.fillStyle = color;
      c.beginPath();
      c.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
      c.fill();
    },
    poly(color: string, ...points: Point[]) {
      path(points);
      c.closePath();
      c.fillStyle = color;
      c.fill();
    },
    line(color: string, width: number, ...points: Point[]) {
      path(points);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    },
    arc(color: string, width: number, x: number, y: number, r: number, start: number, end: number) {
      c.beginPath();
      c.arc(x, y, r, start, end);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    },
  };
}

type Palette = [sky: string, horizon: string, ground: string, sun?: string];
const meadow: Palette = ['#50a7df', '#c1edf5', '#77a857', '#fff1b9'];
const desert: Palette = ['#d06962', '#ffd594', '#d99b56', '#fff0b3'];
const coast: Palette = ['#248cc6', '#bceef0', '#287ca3', '#ffdf8b'];
const night: Palette = ['#141a43', '#534981', '#292745'];
const snow: Palette = ['#5498c7', '#d5f4fc', '#effbff', '#fff8d9'];
const ink = '#20263e', cream = '#fff1cc', gold = '#ffc146', red = '#e64d56', white = '#fffaf0';

function scene(deck: Deck, id: string, answer: string, also: string[], hint: string,
  palette: Palette, paint: (a: Art) => void, defaultStyle: RevealStyle = 'tiles'): BuiltinPicture {
  return {
    id, deck, answer, also, hint, defaultStyle,
    draw(c, w, h) {
      c.save();
      try {
        c.scale(w / 512, h / 384);
        c.lineCap = c.lineJoin = 'round';
        const a = tools(c);
        const [sky, horizon, ground, sun] = palette;
        const gradient = c.createLinearGradient(0, 0, 0, 322);
        gradient.addColorStop(0, sky);
        gradient.addColorStop(1, horizon);
        c.fillStyle = gradient;
        c.fillRect(0, 0, 512, 384);
        if (sun) a.oval(sun, 407, 82, 37);
        a.oval('#ffffff35', 108, 106, 57, 10);
        a.oval('#ffffff35', 92, 100, 26, 15);
        a.poly(ground, [0, 308], [110, 281], [260, 301], [402, 278], [512, 300], [512, 384], [0, 384]);
        a.oval('#16253b26', 258, 340, 161, 15);
        paint(a);
      } finally { c.restore(); }
    },
  };
}

export const BUILTIN_PICTURES: readonly BuiltinPicture[] = [
  scene('landmarks', 'eiffel-tower', 'Eiffel Tower', ['Tour Eiffel'], 'Landmark', meadow, (a) => {
    a.line(ink, 5, [256, 31], [256, 79]);
    a.poly(ink, [247, 66], [265, 66], [278, 182], [301, 254], [362, 334], [307, 334], [282, 298], [256, 286], [230, 298], [205, 334], [150, 334], [211, 254], [234, 182]);
    a.poly('#a6dcdf', [256, 116], [275, 241], [237, 241]);
    a.line('#ad7965', 5, [228, 246], [272, 196], [240, 168], [264, 130]);
    for (const [x, y, w] of [[234, 153, 44], [213, 217, 86], [187, 265, 138]]) a.box('#e6ae77', x, y, w, 9);
  }),
  scene('landmarks', 'lighthouse', 'Lighthouse', ['Light tower'], 'Coast', coast, (a) => {
    a.poly(cream, [249, 120], [320, 120], [347, 330], [223, 330]);
    a.poly(red, [242, 174], [327, 174], [334, 221], [236, 221]);
    a.poly(red, [230, 267], [339, 267], [345, 307], [225, 307]);
    a.poly('#ffe38c9c', [265, 103], [30, 47], [30, 154]);
    a.box(ink, 243, 80, 82, 47);
    a.box(gold, 255, 89, 57, 24);
    a.poly(red, [233, 80], [284, 47], [335, 80]);
    a.box(ink, 274, 283, 24, 47);
  }),
  scene('landmarks', 'pyramid', 'Pyramid', ['Pyramids', 'Great Pyramid'], 'Landmark', desert, (a) => {
    a.poly('#bd7845', [294, 292], [392, 149], [486, 279], [433, 306]);
    a.poly('#ffcd73', [39, 313], [238, 70], [353, 310]);
    a.poly('#b16c47', [238, 70], [353, 310], [424, 287]);
    a.line('#dba158', 5, [103, 234], [315, 234]);
    a.line('#dba158', 5, [73, 272], [332, 272]);
    a.line('#dba158', 5, [152, 175], [285, 175]);
    a.poly('#704536', [216, 315], [221, 267], [249, 267], [254, 314]);
  }),
  scene('landmarks', 'castle', 'Castle', ['Fortress'], 'Landmark', meadow, (a) => {
    a.box('#827b9f', 124, 196, 266, 135);
    for (const x of [107, 218, 337]) {
      const y = x === 218 ? 103 : 157;
      a.box('#ded0e4', x, y, 68, 331 - y);
      for (let i = 0; i < 3; i++) a.box('#ded0e4', x + i * 25, y - 19, 18, 19);
      a.box(ink, x + 28, y + 25, 11, 30);
    }
    a.oval(ink, 252, 283, 26);
    a.box(ink, 226, 282, 52, 49);
    a.line(ink, 5, [251, 86], [251, 43]);
    a.poly(red, [253, 43], [305, 58], [253, 72]);
  }),
  scene('landmarks', 'windmill', 'Windmill', ['Wind mill sails'], 'Landmark', meadow, (a) => {
    a.poly('#efd6ab', [219, 123], [288, 123], [321, 335], [187, 335]);
    a.poly('#a04e4c', [197, 128], [254, 80], [310, 128]);
    a.box('#614842', 240, 278, 32, 57);
    const x = 254, y = 154;
    for (let i = 0; i < 4; i++) {
      const angle = Math.PI * (i / 2 - 0.32);
      const p = (r: number, t: number): Point => [x + r * Math.cos(angle) - t * Math.sin(angle), y + r * Math.sin(angle) + t * Math.cos(angle)];
      a.line(ink, 7, p(0, 0), p(138, 0));
      a.poly(cream, p(40, 0), p(138, 0), p(132, 27), p(45, 21));
      for (const r of [60, 82, 104, 126]) a.line('#9d7057', 3, p(r, 0), p(r, 21));
    }
    a.oval(ink, x, y, 14);
  }),
  scene('landmarks', 'ferris-wheel', 'Ferris Wheel', ['Observation wheel', 'Big wheel'], 'Fairground', night, (a) => {
    const x = 257, y = 169, r = 107;
    a.line('#aebce0', 13, [193, 332], [x, y], [322, 332]);
    a.arc(gold, 9, x, y, r, 0, 2 * Math.PI);
    for (let i = 0; i < 10; i++) {
      const angle = i * Math.PI / 5;
      const xx = x + r * Math.cos(angle), yy = y + r * Math.sin(angle);
      a.line('#dbd3fc', 3, [x, y], [xx, yy]);
      a.box(i % 2 ? '#fa6789' : '#6bdacb', xx - 14, yy - 6, 28, 19);
      a.box(cream, xx - 9, yy - 2, 18, 7);
    }
    a.oval(gold, x, y, 14);
  }),
  scene('landmarks', 'volcano', 'Volcano', ['Volcanic mountain'], 'Geology', desert, (a) => {
    a.oval('#a36673', 240, 85, 56, 21);
    a.oval('#ab7180', 288, 66, 48, 25);
    a.poly('#4f3a50', [47, 334], [157, 252], [211, 142], [280, 142], [344, 248], [457, 336]);
    a.poly('#b4574e', [280, 142], [344, 248], [457, 336], [304, 324]);
    a.poly('#ff7538', [211, 142], [221, 106], [233, 129], [259, 83], [262, 133], [280, 142], [299, 177], [278, 169], [265, 202], [249, 168], [234, 181], [227, 160], [195, 181]);
    for (const [x, y] of [[205, 91], [295, 114], [274, 99]]) a.oval(gold, x, y, 5);
  }),
  scene('landmarks', 'igloo', 'Igloo', ['Snow house'], 'Shelter', snow, (a) => {
    a.oval('#93c5dc', 253, 287, 148, 143);
    a.oval(white, 244, 284, 137, 139);
    a.box('#effbff', 95, 284, 313, 55);
    for (const [x, y, xx] of [[140, 197, 347], [111, 240, 376], [106, 284, 391]]) a.line('#8ebbd6', 5, [x, y], [xx, y]);
    for (const [x, y] of [[222, 155], [192, 199], [285, 199], [162, 242], [244, 242], [331, 242]]) a.line('#8ebbd6', 5, [x, y], [x, y + 39]);
    a.oval('#b7d9ec', 309, 291, 58, 64);
    a.box('#b7d9ec', 251, 291, 116, 39);
    a.oval('#416085', 324, 294, 35, 42);
    a.box('#416085', 289, 294, 70, 36);
  }),
  scene('objects', 'rocket', 'Rocket', ['Spaceship', 'Space rocket'], 'Space', night, (a) => {
    for (const [x, y] of [[52, 67], [114, 198], [423, 129], [380, 44], [467, 215], [127, 94]]) a.oval(cream, x, y, 4);
    a.poly('#ff833b', [225, 248], [289, 248], [286, 299], [252, 352], [225, 301]);
    a.poly(gold, [241, 256], [275, 256], [254, 319]);
    a.poly(red, [223, 181], [194, 218], [187, 274], [233, 244]);
    a.poly(red, [288, 181], [317, 218], [324, 274], [278, 244]);
    a.oval(white, 256, 160, 42, 95);
    a.poly(red, [222, 111], [256, 47], [290, 111]);
    a.oval(ink, 256, 151, 24);
    a.oval('#65cce3', 256, 151, 17);
    a.box('#a4a6bd', 228, 236, 56, 15);
  }, 'zoom'),
  scene('objects', 'sailboat', 'Sailboat', ['Sailing boat', 'Sailing yacht'], 'Boat', coast, (a) => {
    a.poly(cream, [236, 68], [236, 253], [95, 253]);
    a.poly('#fd685f', [253, 100], [253, 253], [387, 253]);
    a.line(ink, 7, [245, 61], [245, 283]);
    a.poly(ink, [83, 272], [425, 272], [376, 318], [140, 318]);
    a.line(gold, 6, [119, 286], [405, 286]);
    for (const [x, y] of [[56, 335], [357, 344], [191, 355]]) a.line('#9bdeec', 4, [x, y], [x + 90, y]);
  }),
  scene('objects', 'guitar', 'Guitar', ['Acoustic guitar'], 'Music', desert, (a) => {
    a.oval('#733e38', 240, 264, 77, 70);
    a.oval('#733e38', 240, 199, 58, 54);
    a.oval('#ec9b4d', 234, 259, 68, 64);
    a.oval('#ec9b4d', 234, 197, 51, 46);
    a.box('#613b39', 222, 72, 24, 126);
    a.box('#733e38', 214, 46, 40, 40);
    for (const y of [52, 63, 75]) for (const x of [210, 258]) a.oval(cream, x, y, 5);
    a.oval(cream, 234, 211, 29);
    a.oval(ink, 234, 211, 23);
    a.box('#603b39', 207, 276, 54, 13);
    for (const x of [225, 231, 237, 243]) a.line(white, 1.3, [x, 54], [x, 282]);
  }, 'zoom'),
  scene('objects', 'hot-air-balloon', 'Hot Air Balloon', ['Balloon', 'Aerostat'], 'Flight', meadow, (a) => {
    a.oval(red, 256, 136, 108, 99);
    a.poly(red, [154, 162], [358, 162], [283, 267], [229, 267]);
    a.oval(gold, 256, 137, 72, 99);
    a.poly(gold, [189, 162], [323, 162], [273, 267], [239, 267]);
    a.oval('#ff8050', 256, 138, 34, 100);
    a.poly('#ff8050', [224, 162], [288, 162], [266, 267], [246, 267]);
    a.line(ink, 4, [230, 262], [238, 296], [275, 296], [282, 262]);
    a.box('#774942', 228, 292, 56, 35);
    a.line('#e8a566', 5, [233, 305], [279, 305]);
  }),
  scene('objects', 'submarine', 'Submarine', ['Sub', 'Undersea boat'], 'Vehicle', ['#17678d', '#127788', '#156075'], (a) => {
    a.oval('#47abb0', 430, 73, 8);
    a.oval('#47abb0', 453, 107, 13);
    a.oval('#47abb0', 430, 141, 6);
    a.line(gold, 12, [253, 169], [253, 100], [284, 100]);
    a.box('#e79c3f', 208, 153, 91, 49);
    a.line('#ec9450', 11, [390, 224], [442, 224]);
    a.oval('#ffb744', 445, 224, 9, 36, 0.25);
    a.oval(gold, 245, 226, 159, 64);
    a.line('#d57c3a', 7, [125, 252], [365, 252]);
    for (const x of [171, 242, 313]) { a.oval(ink, x, 219, 23); a.oval('#8be0e5', x, 219, 16); }
  }),
  scene('objects', 'umbrella', 'Umbrella', ['Parasol', 'Brolly'], 'Weather gear', ['#536587', '#b8ccd7', '#658196'], (a) => {
    for (let i = 0; i < 13; i++) {
      const x = 24 + i * 39, y = 45 + i % 3 * 79;
      a.line('#e2edf2', 3, [x, y], [x - 11, y + 28]);
    }
    a.line(ink, 8, [256, 88], [256, 303]);
    a.arc(ink, 8, 279, 301, 23, 0, Math.PI);
    a.oval(red, 256, 201, 154, 100);
    a.oval('#ff8f75', 256, 201, 91, 100);
    a.oval(red, 256, 201, 34, 100);
    a.box('#9caebf', 97, 201, 318, 110);
    a.line(ink, 8, [256, 201], [256, 303]);
    a.arc(ink, 8, 279, 301, 23, 0, Math.PI);
    for (const x of [138, 216, 295, 373]) a.oval(red, x, 201, 37, 10);
  }),
  scene('objects', 'crown', 'Crown', ['Royal crown'], 'Royalty', night, (a) => {
    a.poly(gold, [126, 109], [201, 174], [256, 84], [311, 174], [386, 109], [353, 271], [159, 271]);
    a.poly('#f59539', [152, 239], [360, 239], [353, 271], [159, 271]);
    for (const [x, y] of [[126, 109], [256, 84], [386, 109]]) a.oval(cream, x, y, 13);
    for (const [x, color] of [[188, '#7971d2'], [256, red], [324, '#40b59c']] as const) {
      a.poly(color, [x, 194], [x + 17, 214], [x, 234], [x - 17, 214]);
    }
    for (const [x, y] of [[109, 62], [363, 60], [416, 201]]) a.line(cream, 4, [x - 8, y], [x + 8, y]);
  }, 'zoom'),
  scene('objects', 'telescope', 'Telescope', ['Spyglass'], 'Astronomy', night, (a) => {
    for (const [x, y] of [[100, 52], [187, 92], [348, 36], [417, 154], [75, 159]]) a.oval(cream, x, y, 4);
    a.line('#d19a70', 13, [172, 335], [254, 203], [336, 335]);
    a.line('#a86d65', 10, [254, 207], [254, 337]);
    a.line(ink, 26, [122, 238], [216, 184]);
    a.line('#799cc5', 47, [165, 214], [342, 110]);
    a.line('#c4ccea', 10, [172, 202], [336, 105]);
    a.oval(cream, 348, 107, 15, 32, -0.54);
    a.oval('#3e668e', 352, 105, 10, 25, -0.54);
  }),
  scene('nature', 'cactus', 'Cactus', ['Saguaro', 'Cacti'], 'Plant', desert, (a) => {
    a.line('#25634c', 51, [251, 325], [251, 109]);
    a.line('#34865b', 32, [248, 227], [172, 227], [154, 205], [154, 154]);
    a.line('#34865b', 32, [259, 260], [335, 260], [355, 239], [355, 178]);
    a.line('#67ad70', 6, [242, 310], [242, 115]);
    for (const [x, y] of [[264, 132], [224, 168], [266, 206], [223, 276], [154, 176], [353, 208], [329, 257]]) {
      a.line(cream, 3, [x - 5, y - 6], [x, y], [x + 5, y - 6]);
    }
    a.oval('#ed686a', 252, 86, 17, 8);
  }),
  scene('nature', 'snowman', 'Snowman', ['Snow person'], 'Winter', snow, (a) => {
    a.line('#725051', 9, [180, 234], [117, 190], [84, 171]);
    a.line('#725051', 9, [324, 230], [387, 186], [414, 154]);
    a.oval('#c4e6ee', 253, 279, 86, 66);
    a.oval(white, 250, 273, 79, 62);
    a.oval(white, 250, 183, 60);
    a.box(ink, 213, 81, 75, 60);
    a.box(ink, 190, 126, 122, 17);
    a.box(red, 213, 117, 75, 9);
    a.line(red, 15, [197, 223], [292, 229], [309, 270]);
    a.oval(ink, 230, 171, 6); a.oval(ink, 269, 171, 6);
    a.poly('#f68c39', [250, 179], [307, 189], [249, 196]);
    for (const y of [252, 276, 300]) a.oval(ink, 249, y, 5);
  }),
  scene('nature', 'rainbow', 'Rainbow', ['Color arc'], 'Sky', meadow, (a) => {
    const colors = ['#e5445b', '#ff8c40', '#ffd051', '#69ba72', '#469fdb', '#7863b9'];
    colors.forEach((color, i) => a.arc(color, 12, 256, 287, 176 - i * 11, Math.PI, 2 * Math.PI));
    for (const x of [96, 417]) {
      a.oval(white, x, 293, 65, 22);
      a.oval(white, x - 21, 280, 24);
      a.oval(white, x + 16, 274, 30);
    }
  }),
  scene('nature', 'campfire', 'Campfire', ['Bonfire', 'Fire pit'], 'Outdoors', night, (a) => {
    a.oval('#75496a', 255, 222, 160, 123);
    a.line('#945d52', 23, [172, 326], [337, 295]);
    a.line('#b37659', 24, [176, 296], [334, 329]);
    a.poly('#ee6143', [200, 296], [176, 247], [200, 176], [223, 214], [246, 99], [286, 161], [296, 212], [324, 177], [338, 255], [312, 302]);
    a.poly(gold, [228, 289], [217, 249], [243, 263], [263, 178], [287, 233], [309, 260], [289, 297]);
    a.poly(cream, [248, 294], [259, 243], [281, 289]);
    for (const [x, y] of [[221, 141], [280, 100], [319, 132], [235, 76]]) a.oval(gold, x, y, 4);
  }, 'zoom'),
  scene('nature', 'sunflower', 'Sunflower', ['Sunflowers'], 'Flower', meadow, (a) => {
    a.line('#387547', 18, [249, 334], [258, 175]);
    a.oval('#438d50', 210, 269, 44, 18, 0.43);
    a.oval('#438d50', 300, 258, 49, 18, -0.52);
    for (let i = 0; i < 15; i++) {
      const t = i * 2 * Math.PI / 15;
      a.oval(i % 2 ? '#ffcf49' : '#ffaa39', 255 + 69 * Math.cos(t), 148 + 69 * Math.sin(t), 33, 14, t);
    }
    a.oval('#6d473d', 255, 148, 56);
    for (let i = 0; i < 32; i++) {
      const r = 47 * Math.sqrt(i / 32), t = i * 2.4;
      a.oval('#ba8251', 255 + r * Math.cos(t), 148 + r * Math.sin(t), 3);
    }
  }),
  scene('nature', 'penguin', 'Penguin', ['Penguins'], 'Bird', snow, (a) => {
    a.oval(ink, 187, 226, 24, 72, 0.36);
    a.oval(ink, 323, 226, 24, 72, -0.36);
    a.oval('#f5a437', 226, 322, 37, 15); a.oval('#f5a437', 285, 322, 37, 15);
    a.oval(ink, 256, 212, 72, 108);
    a.oval(ink, 256, 131, 59);
    a.oval(white, 256, 228, 56, 76);
    a.oval(white, 236, 130, 23, 28); a.oval(white, 276, 130, 23, 28);
    a.oval(ink, 237, 129, 6); a.oval(ink, 275, 129, 6);
    a.poly('#f5a437', [234, 149], [278, 149], [256, 172]);
  }),
  scene('nature', 'crescent-moon', 'Crescent Moon', ['Moon', 'Lunar crescent'], 'Sky', night, (a) => {
    for (const [x, y] of [[96, 67], [120, 202], [368, 185], [423, 82], [395, 243], [331, 56], [70, 258]]) {
      a.poly(cream, [x, y - 9], [x + 3, y - 3], [x + 9, y], [x + 3, y + 3], [x, y + 9], [x - 3, y + 3], [x - 9, y], [x - 3, y - 3]);
    }
    // Trace both arcs as a single silhouette so the sky remains visible through the crescent.
    const points: Point[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = (-52 - i * 254 / 48) * Math.PI / 180;
      points.push([254 + 111 * Math.cos(t), 163 + 111 * Math.sin(t)]);
    }
    const top = points[0], bottom = points[points.length - 1];
    for (let i = 1; i < 30; i++) {
      const u = i / 30;
      points.push([bottom[0] + (top[0] - bottom[0]) * u - 109 * Math.sin(Math.PI * u), bottom[1] + (top[1] - bottom[1]) * u]);
    }
    a.poly('#ffdc81', ...points);
    a.oval('#edb867', 206, 198, 12);
    a.oval('#edb867', 229, 231, 8);
  }),
  scene('nature', 'palm-island', 'Palm Island', ['Tropical island', 'Desert island', 'Palm tree'], 'Tropics', coast, (a) => {
    a.oval('#69d1c6', 257, 314, 164, 28);
    a.oval('#efbf6b', 260, 302, 117, 26);
    a.line('#8d5646', 17, [251, 294], [265, 223], [271, 176], [256, 132]);
    for (const [tx, ty, mx, my] of [[129, 121, 191, 89], [140, 187, 174, 141], [186, 221, 211, 158], [350, 229, 320, 164], [404, 167, 337, 111], [330, 77, 286, 89]]) {
      a.poly('#22715c', [256, 133], [mx, my], [tx, ty], [(tx + mx) / 2, (ty + my) / 2 + 20]);
    }
    a.oval('#845344', 248, 141, 11); a.oval('#845344', 267, 145, 10);
    a.line(cream, 3, [51, 333], [122, 333]);
    a.line(cream, 3, [375, 349], [443, 349]);
  }),
];

const byId = new Map(BUILTIN_PICTURES.map((picture) => [picture.id, picture]));
export const builtinById = (id: string): BuiltinPicture | undefined => byId.get(id);
export const builtinDeck = (id: string): BuiltinPicture[] => BUILTIN_PICTURES.filter((picture) => picture.deck === id);

export function drawBuiltin(id: string, ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const picture = builtinById(id);
  if (!picture) return false;
  picture.draw(ctx, w, h);
  return true;
}

/** Host-side adapter from selected built-in decks to the shared picture contract. */
export function builtinItems(decks: readonly string[]): PictureItem[] {
  return BUILTIN_PICTURES.filter((p) => decks.includes(p.deck)).map(({ id, answer, also, hint }) =>
    ({ id, answer, also: [...also], hint, ref: { kind: 'builtin', id } }));
}
