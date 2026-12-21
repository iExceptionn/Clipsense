// De vragen aan Claude: een animatie schrijven, aanpassen en nakijken.

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['title', 'code'],
  properties: {
    title: { type: 'string', description: 'Short title of the video, at most 50 characters' },
    code: { type: 'string', description: 'The complete JavaScript module' },
  },
};
const REVIEW_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['good', 'problems', 'code'],
  properties: {
    good: { type: 'boolean', description: 'true when the animation is ready to show as it is' },
    problems: { type: 'string', description: 'What is wrong, briefly. Empty when good' },
    code: { type: 'string', description: 'The complete improved module, or an empty string when good' },
  },
};

const text = (value) => ({ type: 'text', text: value });
const picture = (data, type) => ({ type: 'image', source: { type: 'base64', media_type: type, data: data.toString('base64') } });

function rules({ size: [width, height], duration, images, language }) {
  return `You are an outstanding motion designer who writes animations as code. Clipsense plays your code frame by frame and records it as a video of ${width}x${height} pixels, ${duration} seconds, 30 frames per second, with stereo sound.

## The module
Write one JavaScript module with exactly these exports:
export async function setup({ stage, width, height, duration, images, THREE, kit }) {}   // runs once, builds everything
export function render(time) {}   // draws the moment \`time\` (seconds, from 0 up to ${duration})
export async function sound({ audio, duration, kit }) {}   // schedules all music and sound effects once

- \`stage\` is an empty div of ${width}x${height} CSS pixels. Put anything in it: canvas 2D, SVG, HTML with inline styles, or a THREE.WebGLRenderer canvas. Layers can be combined; give them position:absolute.
- render must depend only on \`time\`. Frames can be requested in any order, so never accumulate state, and never use requestAnimationFrame, timers, Date, performance.now, CSS transitions, CSS animations or THREE.Clock. Compute particles and physics directly from time.
- \`THREE\` is the complete three.js core, without examples or addons: no loaders, no OrbitControls, no postprocessing, no RoomEnvironment. Set pixel ratio 1. Make textures by drawing on a canvas (CanvasTexture). For reflections, build a small scene of bright panels and use THREE.PMREMGenerator.fromScene.
- \`kit\`: clamp(v,min,max), lerp(a,b,x), progress(time, start, end, curve) from 0 to 1 and clamped, ease.{in,out,inOut,back,elastic,bounce}, createRandom(seed) which returns a function like Math.random.
- \`images\`: ${images ? `${images} loaded HTMLImageElement object(s) supplied by the user, shown below in order. Use them and keep their proportions.` : 'empty, the user supplied none.'}
- \`audio\` in sound is an OfflineAudioContext of ${duration} seconds, stereo, 48 kHz, that starts at time 0 together with the picture. Schedule everything with Web Audio nodes on audio.destination: oscillators, noise from an AudioBuffer you fill yourself, BiquadFilter, Gain envelopes, StereoPanner, Delay, a ConvolverNode with a generated impulse for reverb, DynamicsCompressor. There are no samples, no audio files and no AudioWorklet. Math.random is seeded here as well.
- There is no network and there are no files. Available fonts: Archivo (weights 100-900, font-stretch 62%-125%), and Windows fonts such as Georgia, Consolas, Segoe UI and Segoe UI Emoji.
- Keep one frame under about 100 ms on an ordinary laptop: shadow maps up to 2048, no huge per-pixel loops in JavaScript. Heavy per-pixel work belongs in a shader.

## The craft
- Make something that looks designed, not like a default demo. Choose one clear visual idea, a limited palette and typography that fit the subject. Vary: do not fall back on purple gradients, glowing particles or floating blobs.
- Tell it in beats: a first second that grabs attention, development, and an ending that lands and holds for about a second. Something always moves, but one thing leads at a time.
- Use real motion principles: easing, anticipation, overlap, staggering, weight. Nothing moves linearly unless it should. Let characters be built from well-proportioned shapes with eyes, joints and expression.
- When the request asks for something realistic or cartoon-like, use three.js with soft shadows, several lights, ACES tone mapping, rounded geometry, fitting materials, depth fog and a camera that moves with purpose. Get as close as code allows.
- Text is large, sharp, high in contrast and stays at least 6% from the edges. Measure text and fit it, so it never overflows or overlaps. Keep every line on screen long enough to read.
- Sound is half of the experience. Write a short piece of music that fits the subject and the mood: a few layers such as a bass, chords or a pad, a melody and drums built from noise and pitched sine waves, in one key and one tempo. Time the beats and the musical phrases to the beats of the picture, and let sound effects land exactly on visible events: a whoosh on a fast movement, an impact when something lands, a soft click or pop when text appears, a rise before the ending and a clear final hit or chord. Shape every sound with envelopes and filters so it is warm and pleasant, never raw square-wave beeps or harsh noise. Keep the mix clean with headroom; Clipsense sets the loudness. Leave out the sound export only when the user asks for silence. There is no voice: never try to imitate speech or singing.
- The user's words and language lead. Any text you add yourself, and the title, is in ${language === 'nl' ? 'Dutch' : 'English'} unless the request is written in another language. Never invent facts, figures, quotes or contact details.`;
}

const request = (value) => `\n\n## The request of the user\n${value}`;
const code = (value) => `\n\n## The current module\n\`\`\`js\n${value}\n\`\`\``;

const userImages = (spec) => spec.imageData.flatMap((data, i) => [text(`images[${i}]:`), picture(data, 'image/png')]);
const stills = (frames) => frames.flatMap(({ time, image }) => [text(`At ${time.toFixed(1)} s:`), picture(image, 'image/jpeg')]);
const history = (requests) => (requests.length ? `\n\n## Earlier requests for this video, oldest first\n${requests.map((item) => `- ${item}`).join('\n')}` : '');

const write = (ask, spec, wish) => ask({
  content: [text(rules(spec) + request(wish)), ...userImages(spec)], schema: SCHEMA, signal: spec.signal, quality: spec.quality, maxTokens: 64_000,
});

const change = (ask, spec, wish, current, earlier) => ask({
  content: [
    text(`${rules(spec)}${history(earlier)}${code(current)}${request(wish)}\n\nChange the current module so it does what the user now asks. Keep everything else as it is, but add a sound export when the module has none and the user did not ask for silence. Return the complete module and keep the title unless the subject changes.`),
    ...userImages(spec),
  ],
  schema: SCHEMA, signal: spec.signal, quality: spec.quality, maxTokens: 64_000,
});

const repair = (ask, spec, wish, broken, error) => ask({
  content: [text(`${rules(spec)}${request(wish)}${code(broken)}\n\nThis module failed with the error below. Fix the cause, check the rest for similar mistakes and return the complete module.\n\n${error}`), ...userImages(spec)],
  schema: SCHEMA, signal: spec.signal, quality: spec.quality, maxTokens: 64_000,
});

const review = (ask, spec, wish, current, frames) => ask({
  content: [
    text(`${rules(spec)}${request(wish)}${code(current)}\n\nBelow are frames of this module. Judge them as a demanding art director. Look for: text that is cut off, overlapping, too small or unreadable; empty or dark frames; subjects outside the frame or badly placed; shapes that do not look like what they should be; clumsy composition; a beginning that does not grab or an ending that does not land; anything the user asked for that is missing. You cannot hear the sound, so check in the code that it exists, that its hits match the moments in the frames and that it fits the mood. When it is ready to show, set good to true and leave code empty. Otherwise fix the problems and return the complete improved module.`),
    ...stills(frames),
  ],
  schema: REVIEW_SCHEMA, signal: spec.signal, quality: spec.quality, maxTokens: 64_000,
});

module.exports = { write, change, repair, review };
