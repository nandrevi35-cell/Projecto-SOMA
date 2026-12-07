# Guiones de los dos tutoriales de SOMA (uno por camino, cada uno completo por sí solo):
#   activar  → "Activa tu cuenta" (socios de un grupo que entran por primera vez al nuevo sistema)
#   registro → "Regístrate" (personas nuevas)
#   instalar → "Instala SOMA en tu celular" (la app web en Android y iPhone)
#   prestamo → "Pide un préstamo" (la solicitud del socio desde la sección Préstamo)
# Genera por video la narración (edge-tts, voz ecuatoriana), la envolvente de volumen por cuadro, el tiempo
# de cada palabra y sílaba (para la boca y los gestos de SOMA): narration-<video>.wav y timeline-<video>.json.
# Uso: python -I scenes.py [activar|registro|instalar|prestamo] [--fresh]   (sin nombre, los dos)
#
# Voz natural: cada oración se genera por separado (conserva su entonación) con ritmo y tono según si es
# explicación, pregunta o exclamación, y entre oraciones queda una pausa de respiración variable.
import asyncio, json, os, random, re, subprocess, sys
import numpy as np
import edge_tts

HERE = os.path.dirname(os.path.abspath(__file__))
VOICE = 'es-EC-AndreaNeural'
FPS = 30
SR = 24000
LEAD, TAIL = 0.35, 0.75

# say = lo que pronuncia la voz; cap = el subtítulo que se ve (con la ortografía correcta). El audio de cada
# oración se guarda como audio/<id>-<n>.mp3: si cambias el texto de una escena, cámbiale también el id
# (o usa --fresh).
ESCENAS = [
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
    # Solo del video "activar"
    ('intro_act', 'Si ya eres socio de un grupo, hoy te enseño, paso a paso, cómo activar tu cuenta en el nuevo sistema.',
                  'Si ya eres socio de un grupo, hoy te enseño, paso a paso, cómo activar tu cuenta en el nuevo sistema.'),
    ('tips_act', 'Para terminar, dos consejos: nunca compartas tu código, y si cambias de número de WhatsApp, avisa a la administración.',
                 'Dos consejos: nunca compartas tu código y, si cambias de número de WhatsApp, avisa a la administración.'),
    # Solo del video "registro"
    ('intro_reg', 'Si eres nuevo en Soma, hoy te enseño, paso a paso, cómo crear tu cuenta y verificar tu WhatsApp.',
                  'Si eres nuevo en SOMA, hoy te enseño, paso a paso, cómo crear tu cuenta y verificar tu WhatsApp.'),
    ('b_open', 'Abre bancasoma punto online en tu celular. En la página de inicio de sesión, toca: Regístrate aquí.',
               'Abre bancasoma.online en tu celular. En la página de inicio de sesión, toca «Regístrate aquí».'),
    ('b_pass_reg', 'Crea tu contraseña, de al menos ocho caracteres, y repítela. Luego escribe tu celular, el que tiene WhatsApp, empezando con cero nueve, y tu correo. Toca: Crear mi cuenta.',
                   'Crea tu contraseña, de al menos 8 caracteres, y repítela. Luego tu celular con WhatsApp, empezando con 09, y tu correo. Toca «Crear Mi Cuenta».'),
    ('tips_reg', 'Para terminar, dos consejos: usa siempre el WhatsApp que registraste, y si cambias de número, avisa a la administración.',
                 'Dos consejos: usa siempre el WhatsApp que registraste y, si cambias de número, avisa a la administración.'),
    # Solo del video "instalar"
    ('intro_inst', 'Hoy te enseño a instalar Soma en tu celular, para abrirla como una app, sin descargar archivos.',
                   'Hoy te enseño a instalar SOMA en tu celular, para abrirla como una app, sin descargar archivos.'),
    ('i_open', 'Abre bancasoma punto online en tu celular. Abajo, toca: Instalar Soma en tu celular.',
               'Abre bancasoma.online en tu celular. Abajo, toca «Instalar SOMA en tu celular».'),
    ('i_android', 'Si tu celular es Android, toca el botón verde: Instalar Soma. Aparece un aviso: toca Instalar, y listo.',
                  'Si tu celular es Android, toca el botón verde «Instalar SOMA». Aparece un aviso: toca «Instalar» y listo.'),
    ('i_menu', 'Si no ves el botón, toca los tres puntitos de Chrome, arriba a la derecha, y elige: Instalar aplicación.',
               'Si no ves el botón, toca los tres puntitos de Chrome, arriba a la derecha, y elige «Instalar aplicación».'),
    ('i_ios', 'Si tienes iPhone, abre la página en Safari y toca el botón Compartir, abajo. Luego toca: Agregar a pantalla de inicio, y después: Agregar.',
              'Si tienes iPhone, abre la página en Safari y toca el botón «Compartir», abajo. Luego toca «Agregar a pantalla de inicio» y después «Agregar».'),
    ('i_home', '¡Listo! Soma aparece en tu pantalla de inicio, con su ícono. Tócala, y se abre como una app.',
               '¡Listo! SOMA aparece en tu pantalla de inicio, con su ícono. Tócala y se abre como una app.'),
    ('i_tip', 'No tienes que actualizar nada: cada vez que la abres, ya está al día. Y si tenías la aplicación anterior de Soma, ya puedes desinstalarla.',
              'No tienes que actualizar nada: cada vez que la abres, ya está al día. Y si tenías la app anterior de SOMA, ya puedes desinstalarla.'),
    # Solo del video "prestamo"
    ('intro_pre', 'Hoy te enseño a pedir un préstamo a tu grupo desde Soma, en pocos pasos.',
                  'Hoy te enseño a pedir un préstamo a tu grupo desde SOMA, en pocos pasos.'),
    ('p_enter', 'Entra a Soma con tu cédula y tu contraseña, y toca: Entrar al grupo.',
                'Entra a SOMA con tu cédula y tu contraseña, y toca «Entrar al Grupo».'),
    ('p_go', 'En Inicio, toca: ¿Necesitas un préstamo? También puedes tocar Préstamo, en la barra de abajo.',
             'En Inicio, toca «¿Necesitas un préstamo?». También puedes tocar «Préstamo», en la barra de abajo.'),
    ('p_new', 'Aquí ves tus préstamos y tus solicitudes. Toca: Nueva solicitud.',
              'Aquí ves tus préstamos y tus solicitudes. Toca «Nueva solicitud».'),
    ('p_amount', 'Escribe cuánto necesitas. Debajo te dice el mínimo y el máximo que permite tu grupo.',
                 'Escribe cuánto necesitas. Debajo te dice el mínimo y el máximo que permite tu grupo.'),
    ('p_term', 'Elige en cuántos meses lo vas a pagar. Las cuotas empiezan el próximo mes y, como máximo, terminan en diciembre, cuando cierra el grupo.',
               'Elige en cuántos meses lo vas a pagar. Las cuotas empiezan el próximo mes y, como máximo, terminan en diciembre, cuando cierra el grupo.'),
    ('p_reason', 'Si quieres, cuenta para qué es. Es opcional.',
                 'Si quieres, cuenta para qué es. Es opcional.'),
    ('p_plan', 'Abajo ves cómo pagarías si te lo aprueban: la cuota de cada mes, lo prestado, el interés, y el total.',
               'Abajo ves cómo pagarías si te lo aprueban: la cuota de cada mes, lo prestado, el interés y el total.'),
    ('p_send', 'Revisa que todo esté bien, y toca: Enviar solicitud. Tu solicitud queda: En revisión.',
               'Revisa que todo esté bien y toca «Enviar solicitud». Tu solicitud queda «En revisión».'),
    ('p_answer', 'La administración la revisa, y te responde por WhatsApp. Si la aprueba, te llega tu plan de pago, con cada cuota y su fecha.',
                 'La administración la revisa y te responde por WhatsApp. Si la aprueba, te llega tu plan de pago, con cada cuota y su fecha.'),
    ('p_tips', 'Dos cosas más. Mientras esté en revisión, puedes cancelarla. Y si hoy no puedes pedir un préstamo, ahí mismo te dice por qué.',
               'Dos cosas más: mientras esté en revisión, puedes cancelarla. Y si hoy no puedes pedir un préstamo, ahí mismo te dice por qué.'),
]
ESC = {e[0]: e for e in ESCENAS}
VIDEOS = {
    'activar': ['intro', 'intro_act', 'a_login', 'a_cedula', 'a_chat', 'a_code', 'a_safe', 'a_pass', 'a_done', 'a_forgot', 'tips_act', 'outro'],
    'instalar': ['intro', 'intro_inst', 'i_open', 'i_android', 'i_menu', 'i_ios', 'i_home', 'i_tip', 'outro'],
    'prestamo': ['intro', 'intro_pre', 'p_enter', 'p_go', 'p_new', 'p_amount', 'p_term', 'p_reason', 'p_plan', 'p_send', 'p_answer', 'p_tips', 'outro'],
    'registro': ['intro', 'intro_reg', 'b_open', 'b_form', 'b_pass_reg', 'b_verify', 'b_same', 'b_done', 'tips_reg', 'outro'],
}


# Ritmo y tono por tipo de oración (base de la voz: -4 %).
STYLE = {'.': ('-6%', '+0Hz'), '?': ('+0%', '+4Hz'), '!': ('+4%', '+6Hz')}
BREATH = (0.32, 0.55)   # pausa entre oraciones, en segundos


def sentences(text):
    return [x.strip() for x in re.findall(r'[^.!?]+[.!?]+|[^.!?]+$', text) if x.strip()]


async def tts(text, path, rate, pitch):
    # Audio y, en el mismo pedido, el inicio y la duración de cada palabra.
    words = []
    comm = edge_tts.Communicate(text, VOICE, rate=rate, pitch=pitch, boundary='WordBoundary')
    with open(path, 'wb') as f:
        async for ch in comm.stream():
            if ch['type'] == 'audio': f.write(ch['data'])
            elif ch['type'] == 'WordBoundary': words.append([ch['text'], ch['offset'] / 1e7, ch['duration'] / 1e7])
    json.dump(words, open(path[:-4] + '.json', 'w', encoding='utf8'), ensure_ascii=False)
    return words


def decode(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768


def trim(a):
    # Devuelve el audio sin silencio a los lados y cuántas muestras se cortaron al inicio.
    idx = np.where(np.abs(a) > 0.01)[0]
    if not len(idx): return a, 0
    i0 = max(0, idx[0] - 600)
    return a[i0: idx[-1] + 1200], i0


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


VOC = re.compile(r'[aeiouáéíóúü]+y?|y$')   # grupos vocálicos, igual que visemesOf (soma-rig.js): la h no separa


def nuclei(full, words, sents):
    """Centro de cada sílaba, medido en el audio real. Los tiempos de palabra del sintetizador se corren hasta
    ±0,15 s (más en las palabras largas); la boca se sincroniza con estas sílabas, no con un reparto parejo.
    Agrega a cada palabra 'n' = [tiempo del núcleo de cada sílaba]."""
    import re as _re
    hop = SR // 100
    F = np.fft.rfft(full); f = np.fft.rfftfreq(len(full), 1 / SR)
    F[(f < 150) | (f > 1100)] = 0                       # banda de las vocales
    lo = np.fft.irfft(F, len(full))
    m = len(lo) // hop
    env = np.sqrt(np.convolve(lo[:m * hop] ** 2, np.ones(480) / 480, 'same')[::hop])
    env /= np.percentile(env[env > 1e-4], 95)
    # Picos: máximos locales con prominencia, separados al menos 70 ms.
    pk = [i for i in range(2, m - 2) if env[i] >= env[i - 1] and env[i] > env[i + 1] and env[i] > .12]
    keep = []
    for i in sorted(pk, key=lambda i: -env[i]):
        lo_l = env[max(0, i - 8):i].min() if i > 0 else 0; lo_r = env[i + 1:i + 9].min()
        if env[i] - max(lo_l, lo_r) < .06: continue
        if all(abs(i - j) >= 7 for j in keep): keep.append(i)
    peaks = np.array(sorted(keep)) / 100
    for st in sents:
        ws = words[st['w'][0]:st['w'][1]]
        exp, owner = [], []
        for k, w in enumerate(ws):
            n = max(1, len(VOC.findall(w['w'].lower().replace('h', ''))))
            for j in range(n): exp.append(w['s'] + (w['e'] - w['s']) * (j + .5) / n); owner.append(k)
        P = peaks[(peaks >= st['s'] - .05) & (peaks <= st['e'] + .05)]
        E = np.array(exp); ne, npk = len(E), len(P)
        # Alineación monótona (programación dinámica): emparejar, saltar una sílaba esperada o un pico.
        INF = 1e9; D = np.full((ne + 1, npk + 1), INF); D[0, :] = np.arange(npk + 1) * .05; D[:, 0] = np.arange(ne + 1) * .14
        B = np.zeros((ne + 1, npk + 1), int)
        for i in range(1, ne + 1):
            for j in range(1, npk + 1):
                c = [D[i - 1, j - 1] + min(abs(E[i - 1] - P[j - 1]), .25) * (1 if abs(E[i - 1] - P[j - 1]) < .25 else 4), D[i - 1, j] + .14, D[i, j - 1] + .05]
                B[i, j] = int(np.argmin(c)); D[i, j] = c[B[i, j]]
        match = [None] * ne; i, j = ne, npk
        while i > 0 and j > 0:
            if B[i, j] == 0: match[i - 1] = P[j - 1]; i -= 1; j -= 1
            elif B[i, j] == 1: i -= 1
            else: j -= 1
        # Sílabas sin pico: corrimiento de las vecinas emparejadas.
        off = [None if x is None else x - e for x, e in zip(match, E)]
        for k in range(ne):
            if off[k] is None:
                prev = next((off[q] for q in range(k - 1, -1, -1) if off[q] is not None), None)
                nxt = next((off[q] for q in range(k + 1, ne) if off[q] is not None), None)
                c = [v for v in (prev, nxt) if v is not None]
                match[k] = E[k] + (sum(c) / len(c) if c else 0)
        for k, w in enumerate(ws):
            w['n'] = [round(float(x), 3) for x, o in zip(match, owner) if o == k]
            for q in range(1, len(w['n'])): w['n'][q] = max(w['n'][q], w['n'][q - 1] + .06)


def build(video):
    os.makedirs(os.path.join(HERE, 'audio'), exist_ok=True)
    timeline, t, pieces, all_words, all_sents = [], 0.0, [], [], []
    for n, sid in enumerate(VIDEOS[video]):
        sid, say, cap = ESC[sid]
        rnd = random.Random(sid)
        audio, words, sents, cur = [], [], [], 0.0
        for k, sent in enumerate(sentences(say)):
            rate, pitch = STYLE.get(sent[-1], STYLE['.'])
            mp3 = os.path.join(HERE, 'audio', f'{sid}-{k}.mp3')
            if not os.path.exists(mp3) or not os.path.exists(mp3[:-4] + '.json') or '--fresh' in sys.argv:
                asyncio.run(tts(sent, mp3, rate, pitch))
            a, i0 = trim(decode(mp3))
            if k:
                gap = rnd.uniform(*BREATH); audio.append(np.zeros(int(gap * SR), np.float32)); cur += gap
            w0 = len(words)
            for w, off, dur in json.load(open(mp3[:-4] + '.json', encoding='utf8')):
                s0 = off - i0 / SR
                words.append({'w': w, 's': round(cur + s0, 3), 'e': round(cur + s0 + dur, 3)})
            sents.append({'s': round(cur, 3), 'e': round(cur + len(a) / SR, 3), 'kind': sent[-1] if sent[-1] in '.?!' else '.', 'w': [w0, len(words)]})
            audio.append(a); cur += len(a) / SR
        speech = cur
        dur = LEAD + speech + TAIL
        # Subtítulos: el corte de cada trozo cae en la palabra dicha que le corresponde (no en un reparto parejo).
        cs = chunks(cap)
        total = sum(len(c) for c in cs)
        say_chars = np.cumsum([len(w['w']) + 1 for w in words]) if words else np.array([1])
        def at(frac):
            if not words: return frac * speech
            pos = frac * say_chars[-1]; i = int(np.searchsorted(say_chars, pos))
            return words[min(i, len(words) - 1)]['s']
        acc, subs = 0, []
        for c in cs:
            a0 = at(acc / total); acc += len(c); a1 = at(acc / total) if acc < total else speech
            subs.append({'text': c, 'start': round(LEAD + a0, 3), 'end': round(LEAD + a1, 3)})
        timeline.append({'id': sid, 'start': round(t, 3), 'dur': round(dur, 3), 'speech': round(speech, 3), 'subs': subs})
        base = t + LEAD
        for sn in sents:
            all_sents.append({'s': round(base + sn['s'], 3), 'e': round(base + sn['e'], 3), 'kind': sn['kind'],
                              'w': [len(all_words) + sn['w'][0], len(all_words) + sn['w'][1]]})
        for w in words: all_words.append({'w': w['w'], 's': round(base + w['s'], 3), 'e': round(base + w['e'], 3)})
        pieces += [np.zeros(int(LEAD * SR), np.float32), *audio, np.zeros(int(TAIL * SR), np.float32)]
        t += dur
    full = np.concatenate(pieces + [np.zeros(int(1.5 * SR), np.float32)])
    pcm = (np.clip(full, -1, 1) * 32767).astype(np.int16)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', os.path.join(HERE, f'narration-{video}.wav')], input=pcm.tobytes(), check=True)
    nuclei(full, all_words, all_sents)
    hop = SR // FPS
    n = len(full) // hop
    rms = np.array([np.sqrt(np.mean(full[i * hop:(i + 1) * hop] ** 2)) for i in range(n)])
    env = np.clip(rms / (np.percentile(rms[rms > 0.005], 90) if (rms > 0.005).any() else 1), 0, 1)
    json.dump({'video': video, 'fps': FPS, 'total': round(len(full) / SR, 3), 'scenes': timeline, 'mouth': [round(float(x), 2) for x in env],
               'words': all_words, 'sentences': all_sents},
              open(os.path.join(HERE, f'timeline-{video}.json'), 'w', encoding='utf8'), ensure_ascii=False)
    print(video, 'escenas', len(timeline), 'palabras', len(all_words), 'oraciones', len(all_sents), 'duración total', round(len(full) / SR, 1), 's')
    for s in timeline:
        print(f"{s['id']:10} {s['start']:7.2f} {s['dur']:6.2f}")


pedidos = [a for a in sys.argv[1:] if not a.startswith('--')] or list(VIDEOS)
for v in pedidos: build(v)
