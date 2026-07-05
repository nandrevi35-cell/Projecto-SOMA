// COMPONENTES PARA GENERACIÓN DINÁMICA DE RESPUESTAS
// Versión Profesional - Sin referencias a bots/automático/humano

// --- 1. VERIFICACIÓN EXITOSA (YA VERIFICADO - Usuario repite validación) ---
export const ALREADY_VERIFIED_COMPONENTS = {
    structures: [
        // Estructura A: Saludo + Confirmación + Instrucción
        "{greeting}, {confirmation}. {instruction}",
        // Estructura B: Confirmación directa + Instrucción
        "{confirmation}. {instruction}",
        // Estructura C: Instrucción primero + Confirmación
        "{instruction}. {confirmation}.",
        // Estructura D: Todo junto fluido
        "{greeting}, {confirmation}, {instruction}.",
        // Estructura E: Corta
        "{confirmation}. {closing}"
    ],
    greetings: [
        "Hola {name}",
        "Qué tal {name}",
        "{name}",
        "Buenas tardes {name}",
        "Buenas {name}",
        "Saludos {name}",
        "Atención {name}",
        "Nota para {name}"
    ],
    confirmations: [
        "tu cuenta ya se encuentra verificada",
        "ya habías completado la verificación anteriormente",
        "tu número ya consta como validado en nuestros registros",
        "la verificación de tu cuenta ya fue procesada",
        "tu identidad ya estaba confirmada",
        "este número ya había sido validado",
        "ya tenemos tu verificación registrada",
        "tu perfil ya cuenta con la validación de WhatsApp",
        "no es necesario repetir el proceso de verificación",
        "ya constaba tu validación en el sistema"
    ],
    instructions: [
        "solo resta esperar la aprobación del administrador",
        "el administrador ya tiene tu solicitud en revisión",
        "tu solicitud está pendiente de aprobación",
        "pronto recibirás confirmación de activación",
        "el proceso de activación está en curso",
        "aguarda la confirmación de tu cuenta",
        "la activación de tu perfil está siendo procesada",
        "solo falta la aprobación final para acceder",
        "tu cuenta será activada en breve",
        "estamos procesando la activación de tu usuario"
    ],
    closings: [
        "Gracias.",
        "Saludos.",
        "Cordialmente.",
        "SOMA.",
        "Atentamente.",
        "Quedamos atentos.",
        "",
        "",
        ""
    ]
};

// --- 2. VERIFICACIÓN NUEVA (Primera vez validando) ---
export const SUCCESS_COMPONENTS = {
    structures: [
        "{greeting}. {confirmation}. {nextstep}. {closing}",
        "{greeting}, {confirmation}. {nextstep}",
        "{confirmation}. {nextstep}. {closing}",
        "{greeting}. {nextstep}. {confirmation}.",
        "{confirmation}. {closing}"
    ],
    greetings: [
        "Hola {name}",
        "Qué tal {name}",
        "{name}",
        "Te damos la bienvenida {name}",
        "Saludos {name}",
        "Buenas {name}",
        "Gracias por registrarte {name}",
        "Recibido {name}"
    ],
    confirmations: [
        "tu verificación ha sido exitosa",
        "hemos confirmado tu identidad correctamente",
        "tu número de WhatsApp ha sido validado",
        "la verificación de tu cuenta se completó",
        "tu identidad fue confirmada satisfactoriamente",
        "hemos registrado tu número correctamente",
        "validación completada con éxito",
        "tu perfil ha sido verificado",
        "confirmamos la recepción de tus datos",
        "el proceso de verificación finalizó correctamente"
    ],
    nextsteps: [
        "tu cuenta está ahora pendiente de aprobación",
        "el siguiente paso es la revisión por parte del administrador",
        "tu solicitud ha sido enviada para aprobación",
        "el administrador revisará tu perfil pronto",
        "aguarda la confirmación de activación de tu cuenta",
        "la activación de tu usuario está en proceso",
        "tu acceso será habilitado tras la revisión correspondiente",
        "pronto recibirás confirmación para iniciar sesión",
        "tu cuenta será activada una vez aprobada",
        "el equipo administrativo procesará tu solicitud"
    ],
    closings: [
        "Gracias por tu paciencia.",
        "Saludos cordiales.",
        "SOMA.",
        "Atentamente.",
        "Quedamos atentos.",
        "Gracias.",
        "",
        "",
        ""
    ]
};

// --- 3. USUARIO NO ENCONTRADO ---
export const NOT_FOUND_COMPONENTS = {
    structures: [
        "{greeting}. {problem}. {solution}",
        "{problem}. {solution}. {closing}",
        "{greeting}, {problem}. {solution}",
        "{problem}. {solution}"
    ],
    greetings: [
        "Hola",
        "Estimado/a usuario",
        "Atención",
        "Aviso",
        "Información importante"
    ],
    problems: [
        "no encontramos una cuenta asociada a este número",
        "no existe un registro con los datos proporcionados",
        "este número no está vinculado a ninguna cuenta",
        "no pudimos localizar tu perfil en nuestros registros",
        "la cédula indicada no coincide con ningún usuario registrado",
        "no tenemos registro de una cuenta con estos datos",
        "el número desde el que escribes no está registrado"
    ],
    solutions: [
        "por favor regístrate primero en nuestra plataforma web",
        "debes crear tu cuenta en bancasoma.site antes de verificar",
        "ingresa a la web y completa el formulario de registro",
        "el registro previo en la plataforma es necesario",
        "visita bancasoma.site para crear tu cuenta",
        "primero debes registrarte en el portal web",
        "crea tu perfil en la página web para continuar"
    ],
    closings: [
        "Gracias.",
        "Saludos.",
        "SOMA.",
        "",
        ""
    ]
};

// --- 4. BIENVENIDA (Administrador aprueba al usuario) ---
export const APPROVAL_WELCOME_COMPONENTS = {
    structures: [
        "{greeting}. {announcement}. {access}. {closing}",
        "{greeting}, {announcement}. {access}",
        "{announcement}. {access}. {closing}",
        "{greeting}. {announcement}. {invitation}",
        "{announcement}. {invitation}. {closing}",
        "{greeting}, {announcement}. {closing}"
    ],
    greetings: [
        "Hola {name}",
        "Qué tal {name}",
        "{name}",
        "Te damos la bienvenida {name}",
        "Felicidades {name}",
        "Buenas noticias {name}",
        "Saludos {name}",
        "Excelentes noticias {name}",
        "Cordial saludo {name}",
        "Buenas tardes {name}"
    ],
    announcements: [
        "tu cuenta ha sido aprobada",
        "tu solicitud de ingreso fue aceptada",
        "tu perfil ha sido activado exitosamente",
        "el administrador ha aprobado tu cuenta",
        "tu registro ha sido confirmado",
        "tu acceso ha sido autorizado",
        "tu cuenta ya está activa",
        "hemos activado tu usuario",
        "tu membresía ha sido aprobada",
        "tu perfil está ahora habilitado",
        "tu solicitud fue procesada correctamente",
        "la activación de tu cuenta está lista"
    ],
    access: [
        "ya puedes iniciar sesión en bancasoma.site",
        "ahora tienes acceso completo a la plataforma",
        "puedes ingresar a tu cuenta desde la web",
        "tu usuario ya está disponible para acceder",
        "el acceso a SOMA está habilitado para ti",
        "ya puedes entrar a la plataforma",
        "ingresa a bancasoma.site para comenzar",
        "tu sesión está lista para ser iniciada",
        "accede a la plataforma cuando lo desees",
        "el portal ya está disponible para ti"
    ],
    invitations: [
        "te esperamos en la plataforma",
        "cualquier duda estamos a tu disposición",
        "bienvenido a la comunidad SOMA",
        "gracias por unirte a nosotros",
        "esperamos que disfrutes de nuestros servicios",
        "es un gusto tenerte con nosotros",
        "agradecemos tu confianza",
        "contamos contigo",
        "nos alegra que formes parte de SOMA"
    ],
    closings: [
        "Te damos la bienvenida a SOMA.",
        "Gracias por tu confianza.",
        "Saludos cordiales.",
        "SOMA.",
        "Atentamente.",
        "Gracias.",
        "Saludos.",
        "Cordialmente.",
        "",
        ""
    ]
};

// --- 5. RECUPERACIÓN DE CONTRASEÑA (Código OTP) ---
export const PASSWORD_RECOVERY_COMPONENTS = {
    structures: [
        "{greeting}. {context}. {code}. {warning}",
        "{greeting}, {context}. {code}. {validity}",
        "{context}. {code}. {warning}. {validity}",
        "{greeting}. {code}. {warning}",
        "{context}. {code}. {validity}. {closing}"
    ],
    greetings: [
        "Hola {name}",
        "Qué tal {name}",
        "{name}",
        "Saludos {name}",
        "Buenas {name}",
        "Atención {name}"
    ],
    contexts: [
        "recibimos tu solicitud de recuperación de contraseña",
        "has solicitado restablecer tu contraseña",
        "estamos procesando tu solicitud de acceso",
        "se ha generado un código de recuperación para tu cuenta",
        "recibimos tu petición para recuperar acceso",
        "atendemos tu solicitud de restablecimiento"
    ],
    codeTemplates: [
        "tu código de verificación es: *{otp}*",
        "el código para restablecer tu contraseña es: *{otp}*",
        "utiliza el siguiente código: *{otp}*",
        "ingresa este código en la plataforma: *{otp}*",
        "tu código de seguridad es: *{otp}*",
        "código de recuperación: *{otp}*"
    ],
    warnings: [
        "No compartas este código con nadie",
        "Este código es personal e intransferible",
        "Por seguridad no lo compartas",
        "Mantén este código en privado",
        "No reveles este código a terceros"
    ],
    validities: [
        "Válido por 15 minutos.",
        "Expira en 15 minutos.",
        "Tienes 15 minutos para usarlo.",
        "Caduca en 15 minutos.",
        "Disponible por los próximos 15 minutos."
    ],
    closings: [
        "SOMA.",
        "Saludos.",
        "Atentamente.",
        "",
        ""
    ]
};
