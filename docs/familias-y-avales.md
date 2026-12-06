# Familias, avisos y avales (diseño, dic 2026)

Estado: **implementado** (dic 2026). Dónde está:
- Migración `1789160000000_family-and-guarantors`.
- Backend: `backend/src/families/` (reglas puras en `family-relations.ts`, servicio, rutas y mensajes al aval).
- Frontend:
  - `components/admin/families/FamiliesPanel.tsx` (Miembros);
  - pestaña `responsables` (`components/admin/groups/[slug]/responsibilities/`);
  - `suspension/GuarantorChargeCard.tsx`;
  - aval al agregar en `AddMembersModal`;
  - reglas puras en `lib/families.ts`.
- Pruebas: `family-relations.spec.ts`, `test/families-db.e2e-spec.ts` y `lib/families.test.ts`.

## Decisiones del usuario (2026-12-05)

1. **Antigüedad para avalar**: completó un ciclo anterior, es decir, fue socio de un grupo con `cycle_year` menor al del grupo actual. Quien entra por primera vez no puede avalar. Además debe ser adulto (≥18 años por `users.fecha_nacimiento`, varchar `YYYY-MM-DD`), estar activo, no estar suspendido y no ser SOMA.
2. **Quién registra al avalado**: el admin, al agregar a la persona (AddMembersModal) o después desde el panel del grupo. El sistema solo ofrece socios que cumplen el punto 1.
3. **Descuento**: lo aprueba el admin. En Suspensión aparece «Cobrar al aval» con la cifra calculada: primero el ahorro del avalado y luego el del aval. Se puede deshacer y se avisa por WhatsApp.
4. **Límite**: el aval responde por toda la deuda (cuotas, préstamo y multas), con tope en su ahorro (cuota + agasajo; en grupos con bolsas, solo la parte libre).
   Solo por lo **vencido** (día de Ecuador posterior al vencimiento) y sus multas: lo que aún no vence no se cobra (`settleMemberSavings` con `onlyOverdue`). Sin eso, con los valores de todo el año creados en enero, el ahorro del aval adelantaba las cuotas futuras del avalado.

## Dos paneles y dos cosas distintas

- **Fuera de los grupos (Miembros, `admin/page.tsx`)**: parentescos globales. Tabla `family_relationships (user_a, user_b, kind, a_role, b_role)` con una fila por par. Se elige el rol en los dos sentidos, por ejemplo «Sofía es *madre* de Juan; Juan es su *hijo*». El rol inverso se filtra por tipo:
  - madre/padre ↔ hijo/hija
  - esposo/esposa
  - hermano/hermana
  - abuelo/abuela ↔ nieto/nieta
  - tío/tía ↔ sobrino/sobrina
  - primo/prima
  - suegro/suegra ↔ yerno/nuera
  - cuñado/cuñada
  - otro

  Las familias se muestran como componentes conexos del grafo.
- **Dentro de cada grupo (tarjeta «Responsables y avales» en Configuración → Avisos y atrasos; abre una ventana amplia, `ResponsibilitiesSetting.tsx`)**:
  - **Avisos**: hogares. Se sigue usando `group_members.family_head_id` + `notification_mode`. Hay sugerencias automáticas a partir de los parentescos, por ejemplo «Sofía es madre de Juan y Ana, ambos en el grupo: ¿enviar sus avisos a Sofía?», con un botón Aplicar. Reemplaza a `AssignFamilyHeadModal`.
  - **Avales**: columna nueva `group_members.guarantor_id` (con `guarantor_set_at`/`_by`), que solo puede apuntar a un socio del mismo grupo. Se marcan los socios nuevos sin aval y, para cada aval, la lista de sus avalados.

## Cobro al aval (backend)

Se reusa `ChargesSuspensionService.settleMemberSavings` con `linkedUserIds = [avalado, aval]` y opciones nuevas:
- solo son destino las deudas **vencidas** del avalado (`onlyOverdue`);
- las fuentes se ordenan con el avalado primero;
- `dryRun` hace ROLLBACK para la vista previa.

El snapshot lleva `guarantorId`, así que el undo actual (`undoSettleSavings`) sirve sin cambios. Mensajes nuevos (constructores puros más ejemplos en `message-previews.ts`):
- al aval cuando queda asignado;
- al aval cuando se le descuenta.

Pendiente (no hecho): avisar al aval cuando su avalado falla un mes (`FailedMonthsService`).

## Árbol familiar (dic 2026)

- **Sexo de cada persona:** `users.sexo` (F/M, migración `1789180000000`).
  - Se pide al registrarse y se edita en Editar usuario.
  - El formulario de parentesco elige el **tipo** («Madre o padre de…») y el rol exacto sale del sexo de cada persona; solo pregunta si falta.
  - A los usuarios existentes se les asignó por el nombre; los nombres ambiguos quedaron sin sexo.
- **Parentescos nuevos:** `half_sibling` (medio hermano/a) y `step_parent` (padrastro/madrastra ↔ hijastro/a), en la migración `1789170000000`.
- **Dibujo del árbol:** `lib/familyTree.ts` (puro, probado) y `FamilyTree.tsx`. Va por generaciones, con la pareja lado a lado y centrada sobre sus hijos.
- **Medio hermanos:** salen solos de los padres registrados.
  - Los hijos de los dos bajan del centro de la pareja (línea verde).
  - Los hijos de una sola persona bajan desde ella (línea dorada).
  - El panel lo dice en texto: «Luis es medio hermano de Jeniffer…, por parte de Edith».
- **Sugerencias «Por confirmar»:**
  - la pareja de un padre o madre también lo es de sus hijos, o es su padrastro/madrastra;
  - quien es hermano de alguien comparte sus padres.

  Nada se guarda solo. «No» se recuerda en ese navegador.
- **Nombre de la familia:** sale de la pareja con más hijos registrados («Familia Andrade Vélez»).

## Asistente «Agregar familiar» (dic 2026)

Se parte de una persona, desde el botón o tocándola en el árbol, y se elige qué se le agrega: pareja, hijo o hija, hermano o hermana, madre o padre, u otro familiar (`lib/familyWizard.ts`, puro y probado; `AddRelativeDialog.tsx`). Cada acción guarda parentescos en lote (`POST /families/relationships/batch`, en una transacción):

- **Hijo:** pregunta «¿con quién lo tuvo?» entre las parejas registradas, o «con otra persona», y registra a los dos padres.
- **Hermano:** si la persona tiene padres registrados, pregunta cuáles comparten y lo conecta a ellos. Ser hermanos o medio hermanos se deduce de los padres; sin padres registrados, se guarda como hermano o medio hermano.
- **Madre o padre:** si el nuevo padre tiene pareja, pregunta si esa pareja es también su madre/padre, su madrastra/padrastro o nada.
- **Varias parejas:** una persona puede tener varias, y se dibuja en el centro con una a cada lado; los hijos de cada pareja bajan desde su centro.
- **Hermanastros:** se deducen (hijos de dos personas que son pareja, cada uno de solo una).
- **Sugerencias:** ya no proponen un tercer padre o madre a quien tiene los dos registrados.

## Pagos por otros (índice)

En `phone-resolution.service.ts`, los parientes en el mismo grupo y los avalados o el aval se agregan a `dependents` **solo como candidatos por mención** (no a `formalDependentUserIds`). Nunca se reparte dinero sin una mención en el texto; el residual familiar sigue usando solo los vínculos formales.

## Datos de producción al diseñar

- 2026: 26 socios, 10 con jefe de familia (8 `head_only`, 3 `own`).
- 2027: 24 socios (ingresaron entre el 3 y el 5 de diciembre de 2026), 1 con jefe.
- 32 de 33 usuarios tienen fecha de nacimiento.
