import { es } from "@/bot/texts/es";

// Textos de la Mini App en español (D-112, D-117). `registrationPending` reutiliza `provider.pending` para que bot y Mini App
// digan lo mismo. Ninguno lleva número ni tipo de documento. `providerOptions` reemplaza el aviso provisional de F003 (D-204).
export const miniappTexts = {
  title: "Eje Turismo",
  providerOptions: "Desde aquí creas y editas tus fichas y las envías a revisión. Las solicitudes de los visitantes las atiendes en el bot, con el botón «Mis solicitudes».",
  adminOptions: "Eres administrador. Las opciones de administración se usan desde el bot de Telegram.",
  registerHint: "Para registrarte como prestador, escribe /start en el bot de Telegram y pulsa «Registrarme como prestador».",
  registrationPending: es.provider.pending,
  providerRevoked: "Tu rol de prestador fue revocado y ya no tienes acceso a las opciones de prestador. Si tienes dudas, comunícate con el administrador.",
  // F036 (D-141, D-142): M01 en la Mini App. Los botones y la frase de revocar se citan de `es` y no se copian.
  declined: "Sin tu autorización no podemos guardar ningún dato. Si cambias de opinión, pulsa «Volver a ver el aviso»",
  noticeError: "No pudimos mostrar el aviso de privacidad. Cierra la Mini App y ábrela de nuevo en unos minutos",
  acceptError: "No pudimos registrar tu aceptación. Inténtalo de nuevo en unos minutos",
  sessionExpired: "Tu sesión venció o no se pudo verificar. Cierra la Mini App y ábrela de nuevo desde el bot.",
  loading: "Cargando…",
  // F010 (D-129): enlace del inicio del administrador a M10 y textos de la pantalla de municipios.
  adminMunicipalitiesLink: "Administrar municipios",
} as const;

// Pantalla M10 (F010, D-129): clave `miniapp.municipalities.*` del contrato.
export const municipalityTexts = {
  title: "Municipios",
  empty: "Aún no hay municipios registrados.",
  newButton: "Nuevo municipio",
  createTitle: "Nuevo municipio",
  editTitle: "Editar municipio",
  nameLabel: "Nombre",
  departmentLabel: "Departamento",
  generalInfoLabel: "Información general",
  zoneLabel: "Zona (opcional)",
  save: "Guardar",
  confirmCreate: "¿Confirmas que quieres crear este municipio?",
  confirmUpdate: "¿Confirmas que quieres guardar los cambios de este municipio?",
  confirm: "Confirmar",
  cancel: "Cancelar",
  created: "Municipio creado.",
  updated: "Municipio actualizado.",
  duplicate: "Ya existe un municipio con ese nombre.",
  invalid: "Revisa los campos marcados.",
  error: "No pudimos completar la operación. Intenta de nuevo en unos minutos.",
  forbidden: "No tienes permiso para administrar municipios.",
} as const;

// M11 (F011): textos aprobados en D-130. Ninguno lleva identificadores de Telegram ni datos personales.
export const catalogTexts = {
  link: "Categorías y tipos",
  title: "Categorías y tipos",
  categories: "Categorías",
  experienceTypes: "Tipos de experiencia",
  establishmentTypes: "Tipos de establecimiento",
  nameLabel: "Nombre",
  save: "Guardar",
  confirmCreate: (name: string) => `Vas a crear «${name}». ¿Confirmas?`,
  confirmEdit: (name: string) => `Vas a cambiar el nombre a «${name}». El cambio se verá en las fichas que lo usan. ¿Confirmas?`,
  confirm: "Confirmar",
  cancel: "Cancelar",
  nameRequired: "Escribe un nombre.",
  duplicate: "Ya existe un elemento con ese nombre.",
  forbidden: "No tienes permiso para administrar estas listas.",
  genericError: "No pudimos guardar el cambio. Inténtalo de nuevo.",
} as const;

// M09 (F012): formulario del atractivo del administrador. Textos aprobados en D-147; el texto de los errores de campo
// que devuelve el servidor es el de `errors[].message` (los de cliente repiten los de `error.<campo>.required`).
export const attractionTexts = {
  link: "Registrar atractivo",
  title: "Registrar atractivo",
  nameLabel: "Nombre",
  municipalityLabel: "Municipio",
  categoryLabel: "Categoría",
  selectPlaceholder: "Elige una opción",
  descriptionLabel: "Descripción",
  scheduleLabel: "Horarios",
  contactLabel: "Contacto",
  mapsUrlLabel: "Enlace de Google Maps",
  save: "Guardar",
  confirmCreate: (name: string) => `Vas a publicar «${name}». Será visible para los visitantes de inmediato, sin revisión. ¿Confirmas?`,
  confirm: "Confirmar",
  cancel: "Cancelar",
  created: "Atractivo registrado y publicado.",
  duplicate: "Ya existe un atractivo con ese nombre en ese municipio.",
  invalid: "Revisa los campos marcados.",
  genericError: "No pudimos registrar el atractivo. Inténtalo de nuevo en unos minutos.",
  forbidden: "No tienes permiso para registrar atractivos.",
  listsError: "No pudimos cargar las listas. Inténtalo de nuevo.",
  required: {
    name: "El nombre es obligatorio.",
    municipalityId: "Elige un municipio.",
    categoryId: "Elige una categoría.",
    description: "La descripción es obligatoria.",
    schedule: "Los horarios son obligatorios.",
    contact: "El contacto es obligatorio.",
    mapsUrl: "El enlace de Google Maps es obligatorio.",
  },
} as const;

// F046: textos nuevos de las coordenadas en M05, M08, M09 y la pantalla de un atractivo (D-257, P6). Los mensajes de error
// de los campos viven en `@/lib/coordinate-rules`, compartidos con el servidor.
export const coordinateTexts = {
  labels: { latitude: "Latitud (opcional)", longitude: "Longitud (opcional)" },
  hint: "En grados decimales, por ejemplo 5.0689 y -75.5174. Llena las dos o deja ambas vacías.",
  detailLabel: "Coordenadas",
  none: "Sin coordenadas",
  list: {
    title: "Atractivos publicados",
    empty: "Todavía no hay atractivos publicados.",
    link: "Coordenadas",
    linkLabel: (name: string) => `Coordenadas de ${name}`,
    loadError: "No pudimos cargar los atractivos. Inténtalo de nuevo.",
  },
  screen: {
    title: "Coordenadas del atractivo",
    back: "Volver a atractivos",
    confirmSave: (name: string) => `Vas a guardar las coordenadas de «${name}». Los visitantes las verán de inmediato, sin revisión. ¿Confirmas?`,
    confirmRemove: (name: string) => `Vas a quitar las coordenadas de «${name}». El cambio se aplica de inmediato, sin revisión. ¿Confirmas?`,
    saved: "Coordenadas guardadas.",
    removed: "Coordenadas quitadas.",
    forbidden: "No tienes permiso para cambiar coordenadas.",
    loadError: "No pudimos cargar el atractivo. Inténtalo de nuevo.",
    gone: "El atractivo ya no existe.",
    saveError: "No pudimos guardar las coordenadas. Inténtalo de nuevo.",
  },
} as const;

// F043: recomendaciones en M05 y M08 (tabla "Textos nuevos" del contrato F043, D-262, P10). Los mensajes de error viven en
// `@/lib/recommendation-rules`, compartidos con el servidor.
export const recommendationTexts = {
  title: "Recomendaciones (opcional)",
  hint: "Elige hasta 10 lugares publicados para recomendar. Pasan por la revisión de la ficha.",
  placeLabel: "Lugar publicado",
  add: "Agregar recomendación",
  empty: "Todavía no hay recomendaciones.",
  choose: "Elige un lugar publicado.",
  noPlaces: "Todavía no hay otros lugares publicados para recomendar.",
  loadError: "No pudimos cargar los lugares publicados. Inténtalo de nuevo.",
  detailLabel: "Recomendaciones",
  none: "Sin recomendaciones",
} as const;

// M04, M05, M07 y M08 (F013): ficha de establecimiento del prestador. Textos de la tabla "Textos nuevos" del contrato F013
// (clave `miniapp.listing.*`); las etiquetas y los mensajes de campo repiten los ya aprobados de F012 (D-147).
export const listingTexts = {
  homeLink: "Mis fichas",
  list: {
    title: "Mis fichas",
    empty: "Todavía no tienes fichas.",
    new: "Nueva ficha",
  },
  status: {
    draft: "Borrador",
    pending: "Pendiente de revisión",
    published: "Publicada",
    rejected: "Rechazada",
  },
  form: {
    titleNew: "Nueva ficha de establecimiento",
    titleNewRoute: "Nueva ficha de ruta o experiencia",
    titleEdit: "Editar ficha",
    kindLegend: "¿Qué vas a registrar?",
    kindEstablishment: "Establecimiento",
    kindRoute: "Ruta o experiencia",
    experienceTypeLabel: "Tipo de experiencia",
    experienceTypePlaceholder: "Elige un tipo de experiencia",
    guidesInfoLabel: "Datos del guía (opcional)",
    guidesInfoHint: "Escribe el nombre y el contacto del guía, si lo hay.",
    nameLabel: attractionTexts.nameLabel,
    municipalityLabel: attractionTexts.municipalityLabel,
    categoryLabel: attractionTexts.categoryLabel,
    establishmentTypeLabel: "Tipo de establecimiento (opcional)",
    noType: "Sin tipo",
    descriptionLabel: attractionTexts.descriptionLabel,
    scheduleLabel: attractionTexts.scheduleLabel,
    contactLabel: attractionTexts.contactLabel,
    mapsUrlLabel: attractionTexts.mapsUrlLabel,
    selectPlaceholder: attractionTexts.selectPlaceholder,
    saveDraft: "Guardar borrador",
    submit: "Enviar a revisión",
    cancel: "Cancelar",
    confirm: attractionTexts.confirm,
  },
  confirmSave: (name: string) => `Vas a guardar «${name}» como borrador. No será visible para los visitantes. ¿Confirmas?`,
  saved: "Borrador guardado.",
  declaration: "Declaro que tengo la autorización de los guías y contactos cuyos datos incluyo en esta ficha.",
  confirmSubmit: (name: string) => `Vas a enviar «${name}» a revisión. Mientras esté pendiente no podrás editarla. ¿Confirmas?`,
  submitted: "Ficha enviada a revisión. El administrador la revisará.",
  locked: "Esta ficha está pendiente de revisión y no se puede editar hasta que el administrador decida.",
  detail: {
    title: "Detalle de la ficha",
    workingVersion: "Versión de trabajo",
    notPublished: "Todavía no está publicada.",
    edit: "Editar borrador",
    back: "Volver a mis fichas",
  },
  forbidden: "No tienes permiso para gestionar fichas.",
  listError: "No pudimos cargar tus fichas. Inténtalo de nuevo.",
  genericError: "No pudimos guardar la ficha. Inténtalo de nuevo en unos minutos.",
  submitGenericError: "No pudimos enviar la ficha a revisión. Inténtalo de nuevo en unos minutos.",
  duplicate: "Ya existe una ficha con ese nombre en ese municipio.",
  invalid: attractionTexts.invalid,
  listsError: attractionTexts.listsError,
  required: { ...attractionTexts.required, experienceTypeId: "Elige un tipo de experiencia." },
  declarationRequired: "Debes declarar que tienes la autorización de los guías y contactos.",
} as const;

// M08 (F014): ficha rechazada y pendiente. Textos de la tabla "Textos nuevos" del contrato F014 (`detail.*`); `detail.edit` es el de F013.
export const listingReviewTexts = {
  rejectionReason: "Motivo del rechazo",
  correct: "Corregir y reenviar",
  pendingNote: "Tu ficha está pendiente de revisión.",
  rejectedNote: "El administrador rechazó esta ficha. Corrige lo señalado y envíala de nuevo.",
} as const;

// M08 (F015, D-154): edición de una ficha ya publicada. Textos de la tabla "Textos nuevos" del contrato F015 (`detail.*`).
export const listingEditTexts = {
  editPublished: "Editar ficha",
  stillVisible: "Los visitantes siguen viendo la versión publicada hasta que el administrador apruebe tu cambio.",
  rejectedEditNote: "El administrador rechazó tu último cambio. Se conserva la versión publicada. Corrígelo y envíalo de nuevo.",
} as const;

// D-206: textos del prototipo interactivo aprobados tal como están en él (barra inferior, inicio por rol y pasos del formulario).
export const shellTexts = {
  goHome: "Volver al inicio",
  navLabel: "Navegación principal",
  nav: { home: "Inicio", listings: "Fichas", catalogs: "Catálogos", create: "Crear", map: "Mapa", travelLog: "Mi bitácora", account: "Cuenta" },
} as const;

export const providerHomeTexts = {
  kicker: "ESPACIO DEL PRESTADOR",
  hero: "Tus experiencias merecen ser descubiertas.",
  create: "Crear una ficha",
  published: "Publicadas",
  pending: "En revisión",
  drafts: "Borradores",
  myListings: "Mis fichas",
  seeAll: "Ver todas →",
  howTitle: "¿Cómo se publica una ficha?",
  howText: "Completa la información, guárdala como borrador y envíala a revisión. La aprobación se realiza en el bot de Telegram.",
} as const;

export const adminHomeTexts = {
  kicker: "ADMINISTRACIÓN DE CONTENIDOS",
  hero: "Organiza los paisajes y lugares de Caldas.",
  create: "Nuevo atractivo",
  section: "Gestión de contenidos",
  attraction: "Nuevo atractivo",
  attractionHint: "Publicación directa",
  municipalities: "Municipios",
  municipalitiesHint: (count: number) => `${count} disponibles`,
  categories: "Categorías",
  categoriesHint: "Listas cerradas",
  experienceTypes: "Tipos de experiencia",
  experienceTypesHint: "Incluye Sabores de Caldas",
  travelRoutes: "Rutas viajeras",
  travelRoutesHint: "Itinerarios con paradas en orden",
  telegramTitle: "Acciones en Telegram",
  telegramSubtitle: "Validaciones y permisos",
  telegramText: "La aprobación de fichas, la autorización de prestadores, la revocación de roles y la consulta de trazabilidad se realizan mediante el bot.",
} as const;

export const visitorHomeTexts = {
  kicker: "Exploración turística",
  hero: "Descubre Caldas desde Telegram.",
  map: "Ver el mapa",
} as const;

// M14 (F047): textos aprobados en D-268 y la atribución de D-238. "Ver ubicación", "Cargando…" y la sesión vencida ya existen.
export const mapTexts = {
  title: "Mapa",
  nearby: "Cerca de mí",
  nearbyLoading: "Esperando tu ubicación…",
  nearbyDenied: "No diste permiso para usar tu ubicación. Puedes seguir usando el mapa.",
  nearbyUnavailable: "No pudimos obtener tu ubicación. Puedes seguir usando el mapa.",
  label: "Mapa de lugares publicados",
  empty: "Todavía no hay lugares en el mapa.",
  loadError: "No pudimos cargar los lugares del mapa. Inténtalo de nuevo.",
  retry: "Reintentar",
  imagesError: "No pudimos cargar las imágenes del mapa. Inténtalo de nuevo en unos minutos.",
  zoomIn: "Acercar",
  zoomOut: "Alejar",
  close: "Cerrar",
  attribution: "© OpenStreetMap contributors",
} as const;

export const wizardTexts = {
  stepOf: (step: number, total: number) => `Paso ${step} de ${total}`,
  steps: ["Tipo de ficha", "Información", "Guardar borrador", "Fotografías", "Revisar"],
  next: "Continuar →",
  previous: "← Anterior",
} as const;

// D-206: pestaña Cuenta. Nombre de Telegram, rol, registro de prestador y aviso aceptado; sin ID de Telegram ni número de identidad.
export const accountTexts = {
  kicker: "Privacidad y acceso",
  title: "Mi autorización",
  name: "Nombre",
  role: "Rol",
  roles: { principal: "Administrador principal", admin: "Administrador", provider: "Prestador", none: "Sin rol" },
  registration: "Registro de prestador",
  registrationStatus: { none: "Sin registro", pending: "Pendiente de autorización", approved: "Aprobado", rejected: "Rechazado" },
  notice: "Aviso de privacidad aceptado",
  noticeValue: (version: string, date: string) => `Versión ${version}, ${date}`,
  showNotice: "Ver aviso de privacidad",
  hideNotice: "Ocultar aviso de privacidad",
  revokeTitle: "Revocar mi autorización",
} as const;

// M16 (F040): rutas viajeras del administrador. Textos de la tabla "Textos nuevos" del contrato F040 (D-249). Los errores de
// campo y de paradas son los del servidor y están en `src/lib/travel-route-rules.ts`.
export const travelRouteTexts = {
  title: "Rutas viajeras",
  newButton: "Nueva ruta",
  editTitle: "Editar ruta",
  empty: "Todavía no hay rutas viajeras.",
  summary: (municipality: string | undefined, count: number) => {
    const stops = count === 1 ? "1 parada" : `${count} paradas`;
    return municipality ? `${municipality} · ${stops}` : stops;
  },
  nameLabel: "Nombre",
  descriptionLabel: "Descripción",
  municipalityLabel: "Municipio (opcional)",
  noMunicipality: "Sin municipio",
  stopsLabel: "Paradas",
  placeLabel: "Ficha publicada",
  selectPlaceholder: attractionTexts.selectPlaceholder,
  noStops: "Todavía no hay paradas.",
  choosePlace: "Elige una ficha publicada.",
  addStop: "Agregar parada",
  up: "Subir",
  down: "Bajar",
  remove: "Quitar",
  upLabel: (place: string) => `Subir ${place}`,
  downLabel: (place: string) => `Bajar ${place}`,
  removeLabel: (place: string) => `Quitar ${place}`,
  save: "Guardar",
  confirm: "Confirmar",
  cancel: "Cancelar",
  confirmCreate: (name: string) => `Vas a publicar la ruta «${name}». Será visible para los visitantes de inmediato, sin revisión. ¿Confirmas?`,
  confirmEdit: (name: string) => `Vas a guardar los cambios de la ruta «${name}». Los visitantes los verán de inmediato. ¿Confirmas?`,
  created: "Ruta viajera guardada.",
  updated: "Cambios guardados.",
  invalid: attractionTexts.invalid,
  forbidden: "No tienes permiso para administrar rutas viajeras.",
  loadError: "No pudimos cargar las rutas. Inténtalo de nuevo.",
  saveError: "No pudimos guardar la ruta. Inténtalo de nuevo.",
} as const;
