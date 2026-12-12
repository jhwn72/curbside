// Spanish for the US and Latin America. Uses "usted". Needs a fluent reader's review before launch.
import { BRAND, type BusinessType, type IssueCategory } from "@curbside/shared";
import { lister, type Strings, type SuitGroup } from "./types";

const list = lister("es-US");

const BUSINESS: Record<BusinessType, { one: string; many: string }> = {
  restaurant: { one: "un restaurante", many: "restaurantes" },
  cafe_bakery: { one: "un café o panadería", many: "cafés o panaderías" },
  bar: { one: "un bar", many: "bares" },
  retail: { one: "una tienda", many: "tiendas" },
  grocery_market: { one: "un supermercado o mercado", many: "supermercados o mercados" },
  salon_nail_spa: { one: "un salón de belleza, uñas o spa", many: "salones de belleza, uñas o spa" },
  medical_dental: { one: "un consultorio médico o dental", many: "consultorios médicos o dentales" },
  auto_service: { one: "un negocio de servicio automotriz", many: "negocios de servicio automotriz" },
  hotel_motel: { one: "un hotel o motel", many: "hoteles o moteles" },
  gym_studio: { one: "un gimnasio o estudio", many: "gimnasios o estudios" },
  professional_office: { one: "una oficina profesional", many: "oficinas profesionales" },
  gas_station: { one: "una gasolinera", many: "gasolineras" },
  other: { one: "un negocio", many: "negocios" },
};

// Each one has to read well after "problemas de" and inside a list.
const ISSUE: Record<IssueCategory, string> = {
  parking: "estacionamiento",
  path_of_travel: "pasillos",
  entrance_ramp: "rampas de entrada",
  door_hardware: "manijas de puertas",
  door_width_threshold: "ancho de puertas",
  restroom: "baños",
  counter_height: "altura del mostrador",
  dining_surfaces: "mesas",
  signage: "letreros",
  fitting_room: "probadores",
  pool_spa: "acceso a albercas o spas",
  lodging_room: "habitaciones",
  website: "accesibilidad del sitio web",
  service_animal: "animales de servicio",
  other: "otros problemas de acceso",
};
const issues = (cited: IssueCategory[]) => list(cited.map((i) => ISSUE[i]));

const OUTCOME = { settled: "Acuerdo", dismissed: "Desestimada", judgment: "Sentencia", pending: "Pendiente" };

// "Demandaron a ..." avoids having to match demandado/demandada to the business.
const suitSubject = ({ count, type, city = "el Condado de Orange", issues: shared }: SuitGroup) => {
  const who = count === 1 ? BUSINESS[type].one : `${count} ${BUSINESS[type].many}`;
  return `Demandaron a ${who} en ${city} por problemas de ${shared.length ? issues(shared) : "accesibilidad"}`;
};

export const es: Strings = {
  dates: "es-US",
  ruleStatus: {
    proposed: "Propuesta, todavía no es ley",
    passed: "Aprobada",
    effective: "Vigente",
    program_open: "Programa abierto",
  },

  suitSubject,
  suitAndRuleSubject: (suits, rules) =>
    `${suitSubject(suits)}, además de ${rules} ${rules === 1 ? "cambio" : "cambios"} de reglas`,
  rulesSubject: (rules) => `${rules} cambios de reglas de accesibilidad para su negocio`,
  nothingSubject: "No hay novedades para su negocio",

  firstHeading: `Su primera alerta de ${BRAND.name}`,
  firstIntro: "Gracias por contarnos sobre su negocio. Esto es lo que encontramos que le puede importar, y qué revisar.",
  firstEmpty:
    "Gracias por contarnos sobre su negocio. Por ahora, nada en nuestros registros se parece mucho a su caso. Seguiremos pendientes.",
  instantIntro: "Esto es nuevo en nuestros registros y coincide con lo que nos contó sobre su negocio.",
  weeklyHeading: "Su resumen semanal",
  weeklyIntro: "Estas son las novedades de esta semana para su negocio.",
  weeklyEmpty: "Esta semana no hay novedades para su negocio. Seguiremos pendientes.",
  weeklySuits: "Demandas contra negocios como el suyo",
  weeklyRules: "Cambios de reglas",

  suitLabel: "Demanda de accesibilidad",
  suit: ({ type, city, miles, cityOnly, filed, issues: cited }) => {
    const what = `por problemas de accesibilidad a ${BUSINESS[type].one} en ${city}${miles ? `, a unas ${miles} millas de usted` : ""}.`;
    return [
      filed ? `${filed.day ? "El" : "En"} ${filed.text} demandaron ${what}` : `Demandaron ${what}`,
      cityOnly && "La dirección exacta no está en la fuente.",
      !filed && "La fuente no indica la fecha de la demanda.",
      cited.length > 0 && `Problemas citados en la demanda: ${issues(cited)}.`,
    ].filter(Boolean).join(" ");
  },
  outcome: (status, amount) => `Resultado: ${OUTCOME[status]}${amount ? `, ${amount}` : ""}.`,
  outcomeUnknown: "Resultado no reportado.",
  effectiveDate: (date) => `Fecha de entrada en vigor: ${date}`,
  plannedDate: (date) => `Fecha prevista de entrada en vigor: ${date}`,
  sources: (count) => (count === 1 ? "Fuente: " : "Fuentes: "),
  appliesToYou: "Qué tiene que ver esto con usted",
  whatToCheck: "Qué revisar",

  notLegalAdvice: `${BRAND.name} comparte información pública, no consejos legales. Para una inspección formal, busque a un Certified Access Specialist (CASp), es decir, un Especialista Certificado en Accesibilidad.`,
  whyYouGetThis: (name) => `Recibe estos correos porque se inscribió a las alertas de ${BRAND.name}${name ? ` para ${name}` : ""}.`,
  unsubscribe: "Cancelar la suscripción",
  deleteData: "Eliminar mi perfil y mis correos",
};
