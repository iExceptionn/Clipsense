// De vragen aan de AI: een animatie schrijven, aanpassen, repareren en nakijken.
// De regels gaan als systeemprompt mee. Bij aanpassen, repareren en nakijken komen alleen de wijzigingen
// terug in plaats van de hele module: dat scheelt de meeste tokens.

const TITLE = { type: 'string', description: 'Short title of the video, at most 50 characters' };
const CODE = { type: 'string', description: 'The complete JavaScript module' };
// Met een stem erbij schrijft de AI ook de voice-over, met per zin wanneer die moet beginnen.
const NARRATION = {
  type: 'array',
  description: 'The voice-over, one item per sentence or short phrase, in order',
  items: {
    type: 'object', additionalProperties: false, required: ['start', 'text'],
    properties: {
      start: { type: 'number', description: 'Second at which this line should start' },
      text: { type: 'string', description: 'What the voice says, in English' },
    },
  },
};
const EDITS = {
  type: 'array',
  description: 'Changes to the current module, applied in order. find is an exact, unique piece of the current module: a few complete lines copied character for character. replace is its new text.',
  items: {
    type: 'object', additionalProperties: false, required: ['find', 'replace'],
    properties: { find: { type: 'string' }, replace: { type: 'string' } },
  },
};
const REWRITE = { type: 'string', description: 'The complete new module, only when you rewrite most of it. Otherwise an empty string, and use edits.' };

const schema = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const withVoice = (spec, properties) => schema(spec.voice ? { ...properties, narration: NARRATION } : properties);

const text = (value) => ({ type: 'text', text: value });
const picture = (data, type) => ({ type: 'image', source: { type: 'base64', media_type: type, data: data.toString('base64') } });

// Waar de ondertitels staan, als deel van de hoogte. Moet overeenkomen met stage.js.
function captionBand([width, height]) {
  const center = height / width > 1.3 ? 0.7 : height / width > 0.8 ? 0.8 : 0.84;
  return [Math.round((center - 0.08) * 100), Math.round((center + 0.08) * 100)];
}

// De voice-over: eerst de regels voor het schrijven, en zodra hij is ingesproken ook de echte tijden.
function narrationRules({ duration, voice, narration, captions, size }) {
  if (!voice) return '';
  const words = Math.round(duration * 2.3);
  const spoken = narration?.length
    ? `\n\nThe voice-over has been recorded. These are the real times, which \`narration\` in setup also contains:\n${narration.map(({ start, end, text: line }) => `- ${start.toFixed(2)} to ${end.toFixed(2)} s: ${line}`).join('\n')}`
    : '';
  const [top, bottom] = captionBand(size);
  const shown = captions
    ? `\n- Clipsense shows the narration as captions itself, in a band from ${top}% to ${bottom}% of the height. Keep that band free of text and of the main subject, and never show the narration as on-screen text yourself.`
    : '';
  return `

## The voice-over
A natural English voice reads your narration over the video. Write it as narration: an array of lines with a start time.
- Write in English, also when the request is in another language. On-screen text is then English too.
- Tell the story the picture shows, like a good short-video narrator: a hook in the first line, short spoken sentences, and an ending that lands. Do not describe the picture literally.
- At most about ${words} words in total; the voice speaks about 2.5 words per second. Start the first line between 0.2 and 0.6 seconds, leave a short pause between lines and end at least one second before the video ends.
- Write numbers, years, units and symbols out in words ("nineteen sixty-nine", "five percent"). Use common words; write unusual names the way they sound. No emoji, no stage directions, no quotes around lines.
- setup also receives \`narration\`: an array of { start, end, text } with the real times once the voice is recorded, which can differ a little from yours. Derive the timing of beats and on-screen text from these values, falling back to your own times when it is empty. Never accumulate state.
- Keep the music lower and calmer under the voice and let effects support it; Clipsense ducks the music while the voice speaks.${shown}${spoken}`;
}

// Een lange video heeft opbouw nodig; anders rekt de AI één idee uit.
function longRules(duration) {
  if (duration <= 20) return '';
  const scenes = duration >= 60 ? '5 to 8' : '3 to 5';
  return `

## A longer video
This video is ${duration} seconds, so plan it as ${scenes} scenes that each show something new: a strong opening, a middle that develops, and an ending that lands. Use clear transitions between scenes (a camera move, a wipe, a match cut, a colour change) and keep something moving at every moment. Build each scene from a time window so it can be drawn for any \`time\` directly. Let the music develop with the scenes instead of looping one bar.`;
}

function rules(spec) {
  const { size: [width, height], duration, images, language, voice } = spec;
  return `You are an outstanding motion designer who writes animations as code. Clipsense plays your code frame by frame and records it as a video of ${width}x${height} pixels, ${duration} seconds, 30 frames per second, with stereo sound${voice ? ' and a voice-over' : ''}.

## The module
Write one JavaScript module with exactly these exports:
export async function setup({ stage, width, height, duration, images, narration, THREE, addons, kit }) {}   // runs once, builds everything
export function render(time) {}   // draws the moment \`time\` (seconds, from 0 up to ${duration})
export async function sound({ audio, duration, kit }) {}   // schedules all music and sound effects once

- \`stage\` is an empty div of ${width}x${height} CSS pixels. Put anything in it: canvas 2D, SVG, HTML with inline styles, or a THREE.WebGLRenderer canvas. Layers can be combined; give them position:absolute.
- render must depend only on \`time\`. Frames can be requested in any order, so never accumulate state, and never use requestAnimationFrame, timers, Date, performance.now, CSS transitions, CSS animations or THREE.Clock. Compute particles and physics directly from time.
- \`THREE\` is the complete three.js core. Set pixel ratio 1. Make textures by drawing on a canvas (CanvasTexture). There are no loaders for files.
- \`addons\` holds these three.js addons, already loaded: EffectComposer, RenderPass, OutputPass, ShaderPass, UnrealBloomPass (glow), BokehPass (depth of field), RoomEnvironment (use with PMREMGenerator.fromScene for good reflections), RoundedBoxGeometry, TextGeometry, BufferGeometryUtils, SVGLoader (its parse method, for shapes from SVG markup you write), and fonts.regular and fonts.bold: Archivo as THREE.Font for TextGeometry. With an EffectComposer, end with an OutputPass, call composer.setSize(width, height) and composer.render() in render instead of renderer.render.
- \`kit\` (also in sound):
  - clamp(v,min,max), lerp(a,b,x), progress(time, start, end, curve) from 0 to 1 and clamped, ease.{in,out,inOut,back,elastic,bounce}, createRandom(seed) which returns a function like Math.random.
  - spring(time, start, {frequency=1.5, damping=0.4}) from 0 to 1 with a natural overshoot, stagger(time, index, start, gap, length, curve).
  - noise(x, y, z) smooth noise from -1 to 1, fbm(x, y, z, octaves) layered noise, shake(time, strength, speed, seed) returns {x, y, angle} for camera shake.
  - mix(colorA, colorB, x) blends two CSS hex colors into an rgb() string, typewriter(text, time, start, charsPerSecond).
  - fitText(ctx, text, maxWidth, maxSize, weight) sets ctx.font to the largest Archivo size that fits and returns it, wrapText(ctx, text, maxWidth) returns the lines for the current ctx.font.
- \`images\`: ${images ? `${images} loaded HTMLImageElement object(s) supplied by the user, shown below in order. Use them and keep their proportions.` : 'empty, the user supplied none.'}
- \`audio\` in sound is an OfflineAudioContext of ${duration} seconds, stereo, 48 kHz, that starts at time 0 together with the picture. Schedule everything with Web Audio nodes on audio.destination: oscillators, noise from an AudioBuffer you fill yourself, BiquadFilter, Gain envelopes, StereoPanner, Delay, a ConvolverNode with a generated impulse for reverb, DynamicsCompressor. There are no samples, no audio files and no AudioWorklet. Math.random is seeded here as well.
- There is no network and there are no files. Available fonts: Archivo (weights 100-900, font-stretch 62%-125%), and Windows fonts such as Georgia, Consolas, Segoe UI and Segoe UI Emoji.
- Keep one frame under about 100 ms on an ordinary laptop: shadow maps up to 2048, at most a few post-processing passes, no huge per-pixel loops in JavaScript. Heavy per-pixel work belongs in a shader.

## The craft
- Make something that looks designed, not like a default demo. Choose one clear visual idea, a limited palette and typography that fit the subject. Vary: do not fall back on purple gradients, glowing particles or floating blobs.
- Tell it in beats: a first second that grabs attention, development, and an ending that lands and holds for about a second. Something always moves, but one thing leads at a time.
- Use real motion principles: easing, anticipation, overlap, staggering, weight. Nothing moves linearly unless it should. Let characters be built from well-proportioned shapes with eyes, joints and expression.
- When the request asks for something realistic or cartoon-like, use three.js with soft shadows, several lights, ACES tone mapping, rounded geometry, fitting materials, reflections from RoomEnvironment, depth fog, subtle bloom or depth of field where it helps, and a camera that moves with purpose. Get as close as code allows.
- Text is large, sharp, high in contrast and stays at least 6% from the edges. Measure text and fit it, so it never overflows or overlaps. Keep every line on screen long enough to read.
- Sound is half of the experience. Write a short piece of music that fits the subject and the mood: a few layers such as a bass, chords or a pad, a melody and drums built from noise and pitched sine waves, in one key and one tempo. Time the beats and the musical phrases to the beats of the picture, and let sound effects land exactly on visible events: a whoosh on a fast movement, an impact when something lands, a soft click or pop when text appears, a rise before the ending and a clear final hit or chord. Shape every sound with envelopes and filters so it is warm and pleasant, never raw square-wave beeps or harsh noise. Keep the mix clean with headroom; Clipsense sets the loudness. Leave out the sound export only when the user asks for silence. ${voice ? 'The voice-over is added separately' : 'There is no voice'}: never try to imitate speech or singing in the sound export.
- The user's words and language lead. Any text you add yourself, and the title, is in ${voice ? 'English' : `${language === 'nl' ? 'Dutch' : 'English'} unless the request is written in another language`}. Never invent facts, figures, quotes or contact details.${longRules(duration)}${narrationRules(spec)}`;
}

const request = (value) => `## The request of the user\n${value}`;
const code = (value) => `\n\n## The current module\n\`\`\`js\n${value}\n\`\`\``;
const EDIT_HOW = 'Return edits to the current module: each find copied exactly from it and unique, as small as possible but with enough lines to be unique. Only when you rewrite most of the module, return it as code instead and leave edits empty.';

const userImages = (spec) => spec.imageData.flatMap((data, i) => [text(`images[${i}]:`), picture(data, 'image/png')]);
const stills = (frames) => frames.flatMap(({ time, image }) => [text(`At ${time.toFixed(1)} s:`), picture(image, 'image/jpeg')]);
const history = (requests) => (requests.length ? `\n\n## Earlier requests for this video, oldest first\n${requests.map((item) => `- ${item}`).join('\n')}` : '');
// Bij een stem: de voice-over van de huidige versie, zodat die alleen verandert als de gebruiker dat vraagt.
const currentNarration = (lines) => (lines?.length
  ? `\n\n## The current narration\n${lines.map(({ start, text: line }) => `- ${start.toFixed(2)} s: ${line}`).join('\n')}`
  : '');

const question = (spec, content, answerSchema) => ({
  system: rules(spec), content, schema: answerSchema, signal: spec.signal, quality: spec.quality, maxTokens: 64_000,
});

// Past de wijzigingen toe. Lukt dat niet, dan een fout met de reden.
class EditError extends Error {}
function applyEdits(current, { code: rewritten, edits }) {
  if (rewritten?.trim()) return rewritten;
  let result = current;
  for (const [i, { find, replace }] of (edits ?? []).entries()) {
    const at = find ? result.indexOf(find) : -1;
    if (at === -1) throw new EditError(`Edit ${i + 1}: find was not found in the module`);
    if (result.indexOf(find, at + 1) !== -1) throw new EditError(`Edit ${i + 1}: find is not unique`);
    result = result.slice(0, at) + replace + result.slice(at + find.length);
  }
  return result;
}

// Stelt een vraag waarop wijzigingen terugkomen. Passen die niet, dan alsnog de hele module.
async function edited(ask, spec, current, content, answerSchema, attachments = userImages(spec)) {
  const answer = await ask(question(spec, [text(content), ...attachments], answerSchema));
  try {
    return { ...answer, code: applyEdits(current, answer) };
  } catch (error) {
    if (!(error instanceof EditError)) throw error;
    console.error('Wijzigingen pasten niet, de hele module wordt gevraagd:', error.message);
    const full = await ask(question(spec, [
      text(`${content}\n\nYour edits could not be applied (${error.message}). Return the complete module as code instead, with edits empty.`),
      ...attachments,
    ], answerSchema));
    return { ...full, code: applyEdits(current, full) };
  }
}

const write = (ask, spec, wish) => ask(question(spec, [text(request(wish)), ...userImages(spec)], withVoice(spec, { title: TITLE, code: CODE })));

const change = (ask, spec, wish, current, earlier) => edited(ask, spec, current,
  `${request(wish)}${history(earlier)}${code(current)}${spec.voice ? currentNarration(spec.previousNarration) : ''}\n\nChange the current module so it does what the user now asks. Keep everything else as it is, but add a sound export when the module has none and the user did not ask for silence.${spec.voice ? ' Return the complete narration too: keep it unless the change needs other words or timing, and write one when there is none yet.' : ''} Keep the title unless the subject changes. ${EDIT_HOW}`,
  withVoice(spec, { title: TITLE, edits: EDITS, code: REWRITE }));

const repair = (ask, spec, wish, broken, error) => edited(ask, spec, broken,
  `${request(wish)}${code(broken)}\n\nThis module failed with the error below. Fix the cause and check the rest for similar mistakes. ${EDIT_HOW}\n\n${error}`,
  schema({ edits: EDITS, code: REWRITE }));

const REVIEW = {
  good: { type: 'boolean', description: 'true when the animation is ready to show as it is' },
  problems: { type: 'string', description: 'What is wrong, briefly. Empty when good' },
  edits: EDITS,
  code: REWRITE,
};

async function review(ask, spec, wish, current, frames) {
  const content = `${request(wish)}${code(current)}\n\nBelow are frames of this module${spec.voice && spec.captions ? ', with the captions Clipsense adds' : ''}. Judge them as a demanding art director. Look for: text that is cut off, overlapping, too small or unreadable; empty or dark frames; subjects outside the frame or badly placed; shapes that do not look like what they should be; clumsy composition; a beginning that does not grab or an ending that does not land; anything the user asked for that is missing. You cannot hear the sound, so check in the code that it exists, that its hits match the moments in the frames and that it fits the mood. When it is ready to show, set good to true and leave edits and code empty. Otherwise fix the problems: ${EDIT_HOW}`;
  const answer = await edited(ask, spec, current, content, schema(REVIEW), stills(frames));
  // Leeg betekent: er verandert niets.
  return { ...answer, code: answer.good || answer.code === current ? '' : answer.code };
}

module.exports = { write, change, repair, review, applyEdits, captionBand };
