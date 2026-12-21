# Spreekt tekst in met Qwen3-TTS op de videokaart. Clipsense start dit in een eigen Python-omgeving
# en praat ermee via regels JSON: een opdracht per regel op stdin, het antwoord op stdout na "@@".
# Andere uitvoer (waarschuwingen van pakketten) negeert Clipsense.
import json
import os
import sys
import traceback

import soundfile as sf
import torch
from qwen_tts import Qwen3TTSModel

MODELS_DIR = sys.argv[1]
loaded = {}  # naam -> model; er staat er steeds hooguit een op de videokaart
prompts = {}  # (model, referentie) -> stemkenmerken, zodat die maar een keer worden berekend


def model(name):
    if name in loaded:
        return loaded[name]
    loaded.clear()
    prompts.clear()
    torch.cuda.empty_cache()
    loaded[name] = Qwen3TTSModel.from_pretrained(
        os.path.join(MODELS_DIR, name), device_map='cuda:0', dtype=torch.bfloat16, attn_implementation='sdpa',
    )
    return loaded[name]


def speak(request):
    tts = model(request['model'])
    key = (request['model'], request['ref'])
    if key not in prompts:
        audio, rate = sf.read(request['ref'])
        prompts[key] = tts.create_voice_clone_prompt(ref_audio=(audio, rate), ref_text=request['refText'], x_vector_only_mode=False)
    # Steeds dezelfde uitkomst voor dezelfde tekst.
    torch.manual_seed(request.get('seed', 1))
    texts = request['texts']
    wavs, rate = tts.generate_voice_clone(text=texts, language=['English'] * len(texts), voice_clone_prompt=prompts[key])
    files = []
    for i, wav in enumerate(wavs):
        target = os.path.join(request['outDir'], f'{i}.wav')
        sf.write(target, wav, rate, subtype='PCM_16')
        files.append(target)
    return {'files': files}


def design(request):
    tts = model(request['model'])
    torch.manual_seed(request.get('seed', 1))
    wavs, rate = tts.generate_voice_design(text=request['text'], language='English', instruct=request['description'])
    sf.write(request['out'], wavs[0], rate, subtype='PCM_16')
    return {'file': request['out']}


ACTIONS = {'speak': speak, 'design': design}


def answer(message):
    sys.stdout.write('@@' + json.dumps(message) + '\n')
    sys.stdout.flush()


answer({'ready': True, 'cuda': torch.cuda.is_available()})
for line in sys.stdin:
    if not line.strip():
        continue
    request = json.loads(line)
    try:
        answer({'id': request['id'], 'result': ACTIONS[request['action']](request)})
    except Exception as error:  # noqa: BLE001 - elke fout gaat terug naar Clipsense
        traceback.print_exc(file=sys.stderr)
        message = 'outOfMemory' if isinstance(error, torch.cuda.OutOfMemoryError) else f'{type(error).__name__}: {error}'
        answer({'id': request['id'], 'error': message[:500]})
