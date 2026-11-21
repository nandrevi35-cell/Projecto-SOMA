# Guion del tutorial de SOMA: genera la narración (edge-tts, voz ecuatoriana), la pista de audio
# completa, la envolvente de volumen por cuadro (para mover la boca) y timeline.json.
import asyncio, json, os, subprocess, sys
import numpy as np
import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
VOICE = 'es-EC-AndreaNeural'
FPS = 30
SR = 24000
LEAD, TAIL = 0.35, 0.75

# say = lo que pronuncia la voz; cap = el subtítulo que se ve (con la ortografía correcta).
SCENES = [
    ('intro', '¡Hola! Soy Soma, tu guía para ahorrar en grupo.', '¡Hola! Soy SOMA, tu guía para ahorrar en grupo.'),
    ('intro2', 'Hoy te enseño, paso a paso, cómo entrar a tu cuenta sin complicaciones.', 'Hoy te enseño, paso a paso, cómo entrar a tu cuenta sin complicaciones.'),
    ('paths', 'Hay dos caminos. Si ya eres socio de un grupo, vas a activar tu cuenta. Si eres nuevo, vas a registrarte. Empecemos por los socios.',
              'Hay dos caminos. Si ya eres socio de un grupo, vas a activar tu cuenta. Si eres nuevo, vas a registrarte. Empecemos por los socios.'),
    ('a_login', 'Abre bancasoma punto online en tu celular y entra a iniciar sesión. Si es tu primera vez con el nuevo sistema, toca donde dice: Activa tu cuenta.',
                'Abre bancasoma.online en tu celular y entra a iniciar sesión. Si es tu primera vez con el nuevo sistema, toca «Activa tu cuenta».'),
    ('a_cedula', 'Escribe tu número de cédula, los diez dígitos, y toca: Enviar código a mi WhatsApp.',
                 'Escribe tu número de cédula, los 10 dígitos, y toca «Enviar código a mi WhatsApp».'),
    ('a_chat', 'En unos segundos te llega un mensaje de Soma con un código de seis números, al WhatsApp que registraste en tu grupo.',
               'En unos segundos te llega un mensaje de SOMA con un código de 6 números, al WhatsApp que registraste en tu grupo.'),
    ('a_code', 'Escribe ese código en la página y toca Continuar. El código vence en quince minutos. Si no te llega, espera un minuto y toca: Reenviar código.',
               'Escribe ese código en la página y toca «Continuar». Vence en 15 minutos. Si no te llega, espera un minuto y toca «Reenviar código».'),
    ('a_safe', 'Y recuerda: nadie de Soma te va a pedir ese código. No lo compartas con nadie.',
               'Y recuerda: nadie de SOMA te va a pedir ese código. No lo compartas con nadie.'),
    ('a_pass', 'Ahora crea tu nueva contraseña. Debe tener al menos ocho caracteres y no puede ser tu número de cédula. Escríbela dos veces, hasta que los tres requisitos se pongan en verde, y toca: Guardar contraseña.',
               'Ahora crea tu nueva contraseña: al menos 8 caracteres y que no sea tu cédula. Escríbela dos veces, hasta que los 3 requisitos se pongan en verde, y toca «Guardar contraseña».'),
    ('a_done', '¡Listo! Tu cuenta quedó activa. Toca Iniciar sesión, y entra con tu cédula y tu nueva contraseña.',
               '¡Listo! Tu cuenta quedó activa. Toca «Iniciar sesión» y entra con tu cédula y tu nueva contraseña.'),
    ('a_forgot', 'Si algún día olvidas tu contraseña, es el mismo camino: toca, ¿Olvidaste tu contraseña?, y repite estos pasos.',
                 'Si algún día olvidas tu contraseña, es el mismo camino: toca «¿Olvidaste tu contraseña?» y repite estos pasos.'),
    ('b_start', 'Ahora, si eres nuevo en Soma. En la página de inicio de sesión, toca: Regístrate aquí.',
                'Ahora, si eres nuevo en SOMA: en la página de inicio de sesión, toca «Regístrate aquí».'),
    ('b_form', 'Llena tus nombres y apellidos tal como aparecen en tu cédula, tu fecha de nacimiento, y tu número de cédula.',
               'Llena tus nombres y apellidos tal como aparecen en tu cédula, tu fecha de nacimiento y tu número de cédula.'),
    ('b_pass', 'Crea tu contraseña y repítela, igual que antes. Luego escribe tu celular, el que tiene WhatsApp, empezando con cero nueve, y tu correo. Toca: Crear mi cuenta.',
               'Crea tu contraseña y repítela, igual que antes. Luego tu celular con WhatsApp, empezando con 09, y tu correo. Toca «Crear Mi Cuenta».'),
    ('b_verify', 'Ahora viene lo más importante: toca Verificar en WhatsApp. Se abre un chat con Soma, con un mensaje ya escrito con tu cédula. Envíalo tal cual.',
                 'Ahora lo más importante: toca «Verificar en WhatsApp». Se abre un chat con SOMA con un mensaje ya escrito con tu cédula. Envíalo tal cual.'),
    ('b_same', 'Envíalo desde el mismo número que registraste. Si lo mandas desde otro celular, Soma no podrá verificarte.',
               'Envíalo desde el mismo número que registraste. Si lo mandas desde otro celular, SOMA no podrá verificarte.'),
    ('b_done', 'No cierres la página. En cuanto llega tu mensaje, Soma lo detecta solito, y verás: Identidad verificada. Después, la administración aprueba tu cuenta y te avisamos por WhatsApp.',
               'No cierres la página: en cuanto llega tu mensaje, SOMA lo detecta solito y verás «¡Identidad Verificada!». Después, la administración aprueba tu cuenta y te avisamos por WhatsApp.'),
    ('tips', 'Para terminar, tres consejos: usa siempre tu WhatsApp registrado, nunca compartas tu código, y si cambias de número, avisa a la administración.',
             'Tres consejos: usa siempre tu WhatsApp registrado, nunca compartas tu código y, si cambias de número, avisa a la administración.'),
    ('outro', '¡Eso es todo! Ahorrar juntos es más fácil con Soma. ¡Nos vemos adentro!', '¡Eso es todo! Ahorrar juntos es más fácil con SOMA. ¡Nos vemos adentro!'),
]


async def tts(text, path):
    await edge_tts.Communicate(text, VOICE, rate='-4%').save(path)


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


def trim(a):
    idx = np.where(np.abs(a) > 0.01)[0]
    return a[max(0, idx[0] - 600): idx[-1] + 1200] if len(idx) else a


def chunks(cap):
    # Subtítulos de una o dos líneas: corta por oraciones y, si una es larga, por comas o dos puntos.
    import re
    out = []
    for sent in re.findall(r'.+?(?:[.!?](?=\s|$)|$)', cap):
        sent = sent.strip()
        if not sent:
            continue
        if len(sent) <= 70:
            out.append(sent)
            continue
        parts = re.split(r'(?<=[,:])\s+', sent)
        cur = ''
        for p in parts:
            if cur and len(cur) + len(p) > 66:
                out.append(cur)
                cur = p
            else:
                cur = (cur + ' ' + p).strip()
        if cur:
            out.append(cur)
    # Un fragmento muy corto ("Después,") se une al siguiente para no dejar una palabra sola en pantalla.
    merged = []
    for c in out:
        if merged and len(merged[-1]) < 22:
            merged[-1] = merged[-1] + ' ' + c
        else:
            merged.append(c)
    return merged


def main():
    os.makedirs(os.path.join(HERE, 'audio'), exist_ok=True)
    clips = []
    for sid, say, cap in SCENES:
        mp3 = os.path.join(HERE, 'audio', sid + '.mp3')
        if not os.path.exists(mp3) or '--fresh' in sys.argv:
            asyncio.run(tts(say, mp3))
        clips.append(trim(decode(mp3)))
    timeline, t, pieces = [], 0.0, []
    for (sid, say, cap), a in zip(SCENES, clips):
        speech = len(a) / SR
        dur = LEAD + speech + TAIL
        cs = chunks(cap)
        total = sum(len(c) for c in cs)
        acc, subs = 0.0, []
        for c in cs:
            share = len(c) / total * speech
            subs.append({'text': c, 'start': round(LEAD + acc, 3), 'end': round(LEAD + acc + share, 3)})
            acc += share
        timeline.append({'id': sid, 'start': round(t, 3), 'dur': round(dur, 3), 'speech': round(speech, 3), 'subs': subs})
        pieces += [np.zeros(int(LEAD * SR), np.float32), a, np.zeros(int(TAIL * SR), np.float32)]
        t += dur
    full = np.concatenate(pieces + [np.zeros(int(1.5 * SR), np.float32)])
    pcm = (np.clip(full, -1, 1) * 32767).astype(np.int16)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', os.path.join(HERE, 'narration.wav')], input=pcm.tobytes(), check=True)
    hop = SR // FPS
    n = len(full) // hop
    rms = np.array([np.sqrt(np.mean(full[i * hop:(i + 1) * hop] ** 2)) for i in range(n)])
    env = np.clip(rms / (np.percentile(rms[rms > 0.005], 90) if (rms > 0.005).any() else 1), 0, 1)
    json.dump({'fps': FPS, 'total': round(len(full) / SR, 3), 'scenes': timeline, 'mouth': [round(float(x), 2) for x in env]},
              open(os.path.join(HERE, 'timeline.json'), 'w', encoding='utf8'), ensure_ascii=False)
    print('escenas', len(timeline), 'duración total', round(len(full) / SR, 1), 's')
    for s in timeline:
        print(f"{s['id']:10} {s['start']:7.2f} {s['dur']:6.2f}")


main()
