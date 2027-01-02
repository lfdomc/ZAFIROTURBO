import React, { useState, useMemo, useEffect, useContext, createContext } from "react";
import { createPortal } from "react-dom";
import { Copy, Check, ChevronDown, ChevronUp, ChevronRight, ChevronLeft, Home, MessageSquareText, Phone, Menu, X, Calendar, MapPin, ExternalLink, TriangleAlert, Sparkles, Navigation, Compass, RefreshCw, Settings, Plus, Trash2, Save, Pencil, LayoutDashboard, Wand2, ThumbsUp, ThumbsDown, ClipboardCheck, BookOpen, FileText, Building2, Ellipsis, Sun, Moon } from "lucide-react";
import DATA from "./propiedades.json";
import REFERENCIA from "./referenciaExterna.json";
import MapaView, { MiniMapa } from "./MapaView.jsx";
import logoSofia from "./assets/logo-sofia.png";

// Blindaje: normaliza DATA una sola vez acá, para que todos los usos de
// DATA.general / DATA.properties / etc. en el resto del archivo sean
// seguros sin tener que tocar cada uno — cubre el caso de Supabase
// todavía vacío (antes de la primera importación) o cualquier campo
// que el backend no haya llegado a exportar todavía.
DATA.properties = Array.isArray(DATA.properties) ? DATA.properties : [];

// Orden natural de unidades (Praia 37, 38, 40…; Oasis 1…4; 23A, 23B): primero el
// número que trae el id (o el nombre), luego alfabético. Se aplica en todos lados.
const _numUnidad = (u) => {
  const m = String(u?.id || "").match(/\d+/) || String(u?.name || "").match(/\d+/);
  return m ? parseInt(m[0], 10) : Infinity;
};
export const ordenarUnidades = (units) =>
  Array.isArray(units)
    ? [...units].sort((a, b) => _numUnidad(a) - _numUnidad(b) || String(a?.id || "").localeCompare(String(b?.id || ""), "es", { numeric: true }))
    : [];
DATA.properties = DATA.properties.map((p) => (Array.isArray(p.units) ? { ...p, units: ordenarUnidades(p.units) } : p));
DATA.masterTable = Array.isArray(DATA.masterTable) ? DATA.masterTable : [];
DATA.checkInGeneral = DATA.checkInGeneral || "";
DATA.checkOutGeneral = DATA.checkOutGeneral || "";
DATA.general = {
  mensajesFrecuentes: [], contactos: [], faqs: [],
  formulario: { texto: "", link: "", linkLabel: "" },
  comunicacion: null, reservaDirecta: null,
  ...(DATA.general || {}),
};
DATA.general.formulario = { texto: "", link: "", linkLabel: "", ...(DATA.general.formulario || {}) };

// URL del backend del bot (FastAPI en Railway) — se usa desde la pestaña Admin
// para leer/guardar propiedades en Supabase. Configurar en Vercel como variable
// de entorno VITE_BOT_API_URL; mientras no esté configurada, usa este valor de
// ejemplo (la pestaña Admin lo va a rechazar con un error claro).
const BOT_API_URL = import.meta.env.VITE_BOT_API_URL || "https://tu-bot.up.railway.app";

// URL del Apps Script del CALENDARIO (proyecto separado del bot de Telegram,
// se encarga de sincronizar los links de iCal de Airbnb/Booking cada 30 min).
// Reemplazar por la URL real una vez publicado ese Apps Script como Web App
// (Implementar → Nueva implementación → Aplicación web → copiar la URL que
// termina en /exec). Mientras diga "PEGAR_AQUI", el calendario muestra datos
// de ejemplo para poder probar el diseño sin depender del script todavía.
const CALENDARIO_APPSCRIPT_URL = "PEGAR_AQUI_LA_URL_DEL_APPS_SCRIPT_DE_CALENDARIO";

// Quita tildes/diacríticos para que la búsqueda funcione con o sin acentos
// (ej. "huespedes" encuentra "huéspedes"). NFD + strip preserva la longitud
// del string 1 a 1, así que los índices siguen siendo válidos sobre el texto original.
function normalizeStr(s) {
  return String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Contexto para resaltar el término buscado al llegar a una propiedad desde un resultado
const HighlightContext = createContext("");

function Highlight({ text }) {
  const term = useContext(HighlightContext);
  const str = text === undefined || text === null ? "" : String(text);
  const t = (term || "").trim();
  if (!t) return <>{str}</>;
  const normStr = normalizeStr(str);
  const normTerm = normalizeStr(t);
  if (!normTerm || !normStr.includes(normTerm)) return <>{str}</>;
  const parts = [];
  let idx = 0;
  let pos;
  while ((pos = normStr.indexOf(normTerm, idx)) !== -1) {
    if (pos > idx) parts.push(str.slice(idx, pos));
    parts.push(
      <mark key={pos} className="bg-yellow-200 text-slate-900 rounded px-0.5">
        {str.slice(pos, pos + normTerm.length)}
      </mark>
    );
    idx = pos + normTerm.length;
  }
  if (idx < str.length) parts.push(str.slice(idx));
  return <>{parts}</>;
}

// Metadatos visuales de cada grupo de propiedades (San José vs Guanacaste/Jacó)
const GROUP_META = {
  sanjose: {
    label: "San José",
    dot: "bg-indigo-500",
    badgeBg: "bg-indigo-50",
    badgeText: "text-indigo-700",
    pillActive: "bg-indigo-600",
    tinte: "var(--indigo)",
    ring: "ring-indigo-200"
  },
  jaco: {
    label: "Jacó",
    dot: "bg-amber-500",
    badgeBg: "bg-amber-50",
    badgeText: "text-amber-700",
    pillActive: "bg-amber-600",
    tinte: "var(--orange-fill)",
    ring: "ring-amber-200"
  },
  guanacaste: {
    label: "Guanacaste",
    dot: "bg-emerald-500",
    badgeBg: "bg-emerald-50",
    badgeText: "text-emerald-700",
    pillActive: "bg-emerald-600",
    tinte: "var(--green-fill)",
    ring: "ring-emerald-200"
  }
};

/* ============================================================================
   DATA ahora vive en ./propiedades.json — generado en build time desde
   Supabase (ver scripts/generar-propiedades.mjs). Para agregar o editar una
   propiedad, usa la pestaña Admin del sitio (o el panel/script del backend) —
   ya no se edita este archivo a mano.
   ============================================================================ */

// Mapa rápido propertyId -> grupo (San José / Playa), usado en la tabla de Inicio y el menú
// Fondos por zona (San José / Jacó / Guanacaste): mezclan el color de la zona
// con el fondo de la tarjeta, así funcionan igual en modo claro y oscuro.
const fondoZona = (gm, pct) => ({ background: `color-mix(in srgb, ${gm.tinte} ${pct}%, var(--card))` });
const panelZona = (gm) => ({ background: `color-mix(in srgb, ${gm.tinte} 13%, transparent)`, boxShadow: `inset 0 0 0 0.5px color-mix(in srgb, ${gm.tinte} 30%, transparent)` });
const SOMBRA_BOTON = "0 1px 2px var(--sombra), 0 3px 10px -4px var(--sombra)";

const PROPERTY_GROUP = Object.fromEntries(DATA.properties.map((p) => [p.id, p.group]));

/* ============================================================================
   COMPONENTES
   ============================================================================ */

// Botón flotante de Telegram, fijo en pantalla (arriba de todo, no se va con el scroll)
function TelegramFloat() {
  return (
    <a
      id="sofia-telegram-float"
      href="https://t.me/TurboZafiro_bot"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat en Telegram"
      className="fixed bottom-5 right-5 z-[60] w-14 h-14 rounded-full flex items-center justify-center shadow-lg transition-transform hover:scale-105"
      style={{ boxShadow: "0 8px 24px rgba(0,0,0,0.35)" }}
    >
      <svg viewBox="0 0 240 240" width="56" height="56">
        <circle cx="120" cy="120" r="120" fill="#29A9EB" />
        <path
          fill="white"
          d="M170.6,72.3l-20.3,95.6c-1.5,6.8-5.5,8.5-11.2,5.3l-31-22.9l-15,14.4c-1.7,1.7-3.1,3.1-6.2,3.1l2.2-31.6l57.5-52c2.5-2.2-0.5-3.5-3.9-1.2l-71.1,44.8l-30.7-9.6c-6.7-2.1-6.8-6.7,1.4-9.9l120.1-46.3C167.5,60.1,172.2,63.4,170.6,72.3z"
        />
      </svg>
    </a>
  );
}


function CopyButton({ text, small, label = "Copiar" }) {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button
      onClick={onCopy}
      className={`flex items-center gap-1.5 rounded-full font-medium transition-all ${
        copied ? "bg-emerald-600 text-white" : "bg-blue-900 text-white active:bg-blue-950"
      } ${small ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm"}`}
    >
      {copied ? <Check size={small ? 14 : 16} /> : <Copy size={small ? 14 : 16} />}
      {copied ? "Copiado" : label}
    </button>
  );
}

// Quita el sufijo "(Español)" del título para poder agrupar la versión en
// inglés y en español del mismo mensaje bajo un mismo título base.
function tituloBase(titulo) {
  return (titulo || "").replace(/\s*\(español\)\s*$/i, "").trim();
}

function esVersionEspanol(titulo) {
  return /\(español\)/i.test(titulo || "");
}

// Clasifica el mensaje por tipo (check-in / check-out / bienvenida / otro)
// para poder darle un color de fondo tenue distinto a cada uno.
function tipoDeMensaje(tituloBaseTexto) {
  const t = (tituloBaseTexto || "").toLowerCase();
  if (/welcome|bienvenida/.test(t)) return "bienvenida";
  if (/check[\s-]?in/.test(t)) return "checkin";
  if (/check[\s-]?out/.test(t)) return "checkout";
  return "otro";
}

// Colores muy tenues por tipo de mensaje (gris verdoso = check-in,
// gris rojizo = check-out, gris = bienvenida, blanco = el resto).
const ESTILOS_TIPO_MENSAJE = {
  checkin: { card: "color-mix(in srgb, var(--green-fill) 12%, var(--card))", border: "transparent", body: "color-mix(in srgb, var(--green-fill) 6%, var(--card))" },
  checkout: { card: "color-mix(in srgb, var(--red-fill) 12%, var(--card))", border: "transparent", body: "color-mix(in srgb, var(--red-fill) 6%, var(--card))" },
  bienvenida: { card: "color-mix(in srgb, var(--tint) 12%, var(--card))", border: "transparent", body: "color-mix(in srgb, var(--tint) 6%, var(--card))" },
  otro: { card: "var(--card)", border: "transparent", body: "var(--fill)" }
};

// Agrupa un array de mensajes por título base, juntando la versión en
// inglés y en español (si existe) del mismo mensaje en un solo grupo.
function agruparMensajesPorIdioma(mensajes) {
  const grupos = [];
  const indice = {};
  (mensajes || []).forEach((m) => {
    const base = tituloBase(m.title);
    if (!(base in indice)) {
      indice[base] = grupos.length;
      grupos.push({ base, variantes: [] });
    }
    grupos[indice[base]].variantes.push({ lang: esVersionEspanol(m.title) ? "es" : "en", msg: m });
  });
  // Orden fijo: Bienvenida primero, después Check In, después Check Out,
  // y cualquier otro tipo de mensaje al final (en el orden en que aparecía).
  const ORDEN_TIPO = { bienvenida: 0, checkin: 1, checkout: 2, otro: 3 };
  grupos.forEach((g, i) => { g._orden = i; }); // para mantener estable el orden dentro de un mismo tipo
  grupos.sort((a, b) => {
    const diff = ORDEN_TIPO[tipoDeMensaje(a.base)] - ORDEN_TIPO[tipoDeMensaje(b.base)];
    return diff !== 0 ? diff : a._orden - b._orden;
  });
  return grupos;
}

// Tarjeta de mensaje con pestañas Inglés/Español (si hay ambas versiones) y
// color de fondo tenue según el tipo (check-in, check-out, bienvenida, otro).
// Saca del cuerpo del mensaje cualquier "nota interna" (marcada con
// "⚠️ Nota interna:") para mostrarla aparte, como alerta junto al título —
// así nunca se cuela dentro del texto que se copia para mandarle al huésped.
function separarNotaInterna(body) {
  const texto = body || "";
  const regex = /(^|\n)\s*⚠️\s*Nota interna:?\s*([\s\S]*?)(?=\n\s*\n|$)/i;
  const match = texto.match(regex);
  if (!match) return { nota: null, cuerpo: texto };
  const nota = match[2].trim();
  const cuerpo = texto.replace(match[0], "").replace(/\n{3,}/g, "\n\n").trim();
  return { nota, cuerpo };
}

// En las plantillas se puede escribir {hoy} y {manana}: al mostrar y copiar se cambian por la fecha de hoy y la de mañana.
function rellenarFechas(texto) {
  if (!texto || !/\{(hoy|ma[ñn]ana)\}/i.test(texto)) return texto;
  const fmt = (d) => d.toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
  const hoy = new Date();
  const manana = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1);
  return texto.replace(/\{hoy\}/gi, fmt(hoy)).replace(/\{ma[ñn]ana\}/gi, fmt(manana));
}

function MessageCard({ msg, variantes: variantesProp, baseTitle: baseTitleProp }) {
  const variantes = variantesProp || [{ lang: esVersionEspanol(msg.title) ? "es" : "en", msg }];
  const base = baseTitleProp || tituloBase(msg.title);
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState(true);
  const activa = variantes[Math.min(tab, variantes.length - 1)].msg;
  const estilo = ESTILOS_TIPO_MENSAJE[tipoDeMensaje(base)];
  const { nota, cuerpo: cuerpoBase } = separarNotaInterna(activa.body);
  const cuerpo = rellenarFechas(cuerpoBase);

  return (
    <div className="rounded-2xl border overflow-hidden min-w-0" style={{ backgroundColor: estilo.card, borderColor: estilo.border }}>
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquareText size={16} className="text-blue-900 shrink-0" />
          <span className="font-semibold text-slate-800 text-sm truncate"><Highlight text={base} /></span>
          {nota && (
            <span className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-100 border border-amber-300 rounded-full px-2 py-0.5">
              ⚠️ Falta info
            </span>
          )}
        </div>
        {open ? <ChevronUp size={18} className="text-slate-400 shrink-0" /> : <ChevronDown size={18} className="text-slate-400 shrink-0" />}
      </button>
      {open && (
        <div className="px-4 pb-4">
          {nota && (
            <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
              <Highlight text={nota} />
            </div>
          )}
          {variantes.length > 1 && (
            <div className="flex gap-1.5 mb-3">
              {variantes.map((v, i) => (
                <button
                  key={v.lang}
                  onClick={() => setTab(i)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                    i === tab ? "bg-blue-900 text-white" : "bg-white text-slate-600 border border-slate-300"
                  }`}
                >
                  {v.lang === "es" ? "🇪🇸 Español" : "🇬🇧 English"}
                </button>
              ))}
            </div>
          )}
          <pre
            className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-slate-600 rounded-xl p-3 mb-3 max-h-72 overflow-y-auto"
            style={{ backgroundColor: estilo.body }}
          >
            <Highlight text={cuerpo} />
          </pre>
          <CopyButton text={cuerpo} />
        </div>
      )}
    </div>
  );
}

function Lightbox({ images, index, title, onClose, onNav }) {
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ backgroundColor: "rgba(0,0,0,0.92)" }}
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 text-white p-2 rounded-full"
        style={{ backgroundColor: "rgba(255,255,255,0.15)" }}
        aria-label="Cerrar"
      >
        <X size={22} />
      </button>

      {images.length > 1 && (
        <button
          onClick={(e) => { e.stopPropagation(); onNav(-1); }}
          className="absolute left-2 sm:left-4 text-white p-2 rounded-full"
          style={{ backgroundColor: "rgba(255,255,255,0.15)" }}
          aria-label="Anterior"
        >
          <ChevronLeft size={26} />
        </button>
      )}

      <img
        src={images[index]}
        alt={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[85vh] max-w-[92vw] object-contain rounded-lg"
      />

      {images.length > 1 && (
        <button
          onClick={(e) => { e.stopPropagation(); onNav(1); }}
          className="absolute right-2 sm:right-4 text-white p-2 rounded-full"
          style={{ backgroundColor: "rgba(255,255,255,0.15)" }}
          aria-label="Siguiente"
        >
          <ChevronRight size={26} />
        </button>
      )}

      <div className="absolute bottom-4 text-white text-xs" style={{ opacity: 0.8 }}>{index + 1} / {images.length}</div>
    </div>,
    document.body
  );
}

function ListingGallery({ listing }) {
  const [lightboxIndex, setLightboxIndex] = useState(null);
  // Si por algún motivo la ficha no tiene fotos cargadas, no rompemos la
  // página entera — simplemente no mostramos esta sección.
  if (!listing.images || listing.images.length === 0) return null;
  const navigate = (dir) => {
    setLightboxIndex((i) => (i + dir + listing.images.length) % listing.images.length);
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden min-w-0">
      <div className="relative">
        <div className="flex gap-2 overflow-x-auto p-2 no-scrollbar snap-x snap-mandatory scroll-pl-2">
          {listing.images.map((src, i) => (
            <button key={i} onClick={() => setLightboxIndex(i)} className="shrink-0 snap-start">
              <img src={src} alt={listing.title} className="h-32 w-48 sm:h-36 sm:w-52 object-cover rounded-xl bg-slate-100" loading="lazy" />
            </button>
          ))}
        </div>
        {listing.images.length > 1 && (
          <>
            <div className="pointer-events-none absolute top-2 bottom-2 right-2 w-10 bg-gradient-to-l from-white to-transparent rounded-r-xl" />
            <span className="pointer-events-none absolute top-3 right-3 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full" style={{ backgroundColor: "rgba(0,0,0,0.6)" }}>
              {listing.images.length} fotos
            </span>
          </>
        )}
      </div>
      <div className="px-4 pb-4 pt-1 min-w-0">
        <p className="font-semibold text-slate-800 text-sm"><Highlight text={listing.title} /></p>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 mt-1 mb-2">
          <span>{listing.guests} huéspedes</span>
          <span>·</span>
          <span>{listing.bedrooms} hab.</span>
          <span>·</span>
          <span>{listing.beds} camas</span>
          <span>·</span>
          <span>{listing.bathrooms} baños</span>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed mb-3 break-words"><Highlight text={listing.description} /></p>
        {listing.images.length > 1 && (
          <button
            onClick={() => setLightboxIndex(0)}
            className="text-xs text-slate-500 mb-2 flex items-center gap-1"
          >
            Ver las {listing.images.length} fotos en pantalla completa <ChevronRight size={12} />
          </button>
        )}
      </div>

      {lightboxIndex !== null && (
        <Lightbox
          images={listing.images}
          index={lightboxIndex}
          title={listing.title}
          onClose={() => setLightboxIndex(null)}
          onNav={navigate}
        />
      )}
    </div>
  );
}

function InfoRow({ k, v }) {
  const esLink = typeof v === "string" && /^https?:\/\//.test(v.trim());
  return (
    <div className="flex justify-between gap-3 py-1.5 border-b border-slate-100 last:border-0 text-sm break-inside-avoid">
      <span className="text-slate-500 shrink-0"><Highlight text={k} /></span>
      {esLink ? (
        <a href={v} target="_blank" rel="noreferrer" className="text-blue-900 font-semibold text-right underline break-all min-w-0">
          {v} ↗
        </a>
      ) : (
        <span className="text-slate-800 font-medium text-right break-words min-w-0"><Highlight text={v} /></span>
      )}
    </div>
  );
}

// soloExtras (fichas de unidad): "Cómo llegar" y "Abrir guía digital" ya salen como
// botones (Google Maps / Guía huésped) arriba de la ficha, así que acá solo se
// muestra lo adicional (nota propia, concierge, reseña, reserva directa).
// En modo soloExtras los links "Cómo llegar" y "Abrir guía digital" no se repiten: ya están
// como botones en cada unidad. Solo quedan la nota (si dice algo útil) y los links extra.
function guiaExtras(guia, soloExtras) {
  // Notas que solo describen la guía ("Guía digital de esta unidad.", "Guía digital que recibe el
  // huésped al llegar (...)") no aportan nada una vez que el botón de la guía está arriba.
  const notaEtiqueta = /^\s*gu[ií]a digital (de esta unidad|que recibe el hu[eé]sped)/i.test(guia.nota || "");
  const nota = soloExtras && notaEtiqueta ? "" : guia.nota;
  return { nota, hay: !!(nota || guia.whatsappConcierge || guia.linkReview || guia.linkReservaDirecta) };
}

function GuiaDigitalCard({ guia, soloExtras = false }) {
  const { nota, hay } = guiaExtras(guia, soloExtras);
  if (soloExtras && !hay) return null;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
      {nota && <p className="text-sm text-slate-600 mb-1">{nota}</p>}
      {!soloExtras && guia.comoLlegar && (
        <a href={guia.comoLlegar} target="_blank" rel="noreferrer" className="block text-blue-900 text-sm font-semibold underline break-all">
          Cómo llegar (Google Maps) ↗
        </a>
      )}
      {!soloExtras && (
        <a href={guia.url} target="_blank" rel="noreferrer" className="block text-blue-900 text-sm font-semibold underline break-all">
          Abrir guía digital ↗
        </a>
      )}
      {guia.whatsappConcierge && (
        <a href={guia.whatsappConcierge} target="_blank" rel="noreferrer" className="block text-blue-900 text-sm underline break-all">
          WhatsApp concierge de experiencias (Localbird) ↗
        </a>
      )}
      {guia.linkReview && (
        <a href={guia.linkReview} target="_blank" rel="noreferrer" className="block text-blue-900 text-sm underline break-all">
          Link de reseña en Airbnb ↗
        </a>
      )}
      {guia.linkReservaDirecta && (
        <a href={guia.linkReservaDirecta} target="_blank" rel="noreferrer" className="block text-blue-900 text-sm underline break-all">
          Link de reserva directa (Zafiro PM) ↗
        </a>
      )}
    </div>
  );
}

// Enlaces de la unidad como botones. Cada botón es {etiqueta, url, Icono, gradiente}.
// Si no hay url se muestra una pastilla roja punteada "Falta" (nunca se oculta),
// para que se vea de un vistazo qué dato falta cargar.
// Celular: cuadrícula de 2 columnas, botones a todo el ancho de su celda.
// Pantallas grandes (sm+): pastillas en una sola fila que se ajusta al ancho.
// Copia texto al portapapeles (con respaldo para navegadores sin la API moderna).
async function copiarTexto(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
  }
}

// copiar=true: el botón COPIA el link (para pegarlo en un mensaje al huésped) y un ícono pequeño lo abre.
// copiar=false: el botón abre el link en otra pestaña.
function BotonEnlace({ etiqueta, url, Icono, gradiente, copiar = false }) {
  const [copiado, setCopiado] = useState(false);
  if (!url) {
    return (
      <div
        role="status"
        aria-label={`Falta el link: ${etiqueta}`}
        className="flex w-full sm:w-auto items-center justify-center sm:justify-start gap-1.5 sm:gap-2 min-h-11 sm:min-h-10 px-2.5 sm:px-3.5 rounded-xl sm:rounded-full border border-dashed border-red-400 bg-red-500/10 text-red-500 text-[13px] sm:text-sm font-semibold"
      >
        <TriangleAlert size={15} className="shrink-0" />
        <span className="leading-tight text-center sm:text-left">{etiqueta}</span>
        <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wide bg-red-500 text-white rounded-full px-1.5 sm:px-2 py-0.5 shrink-0">Falta</span>
      </div>
    );
  }
  if (copiar) {
    const onCopiar = async () => {
      await copiarTexto(url);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1600);
    };
    return (
      <div className={`flex w-full sm:w-auto items-stretch min-h-11 sm:min-h-10 rounded-xl sm:rounded-full overflow-hidden text-white text-[13px] sm:text-sm font-semibold ${copiado ? "bg-emerald-600" : gradiente}`}>
        <button
          type="button"
          onClick={onCopiar}
          aria-label={`Copiar link de ${etiqueta}`}
          className="flex flex-1 items-center justify-center sm:justify-start gap-1.5 sm:gap-2 px-2.5 sm:pl-4 sm:pr-3 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {copiado ? <Check size={16} className="shrink-0" /> : <Icono size={16} className="shrink-0" />}
          <span className="leading-tight text-center sm:text-left">{copiado ? "¡Copiado!" : etiqueta}</span>
          {!copiado && <Copy size={14} className="hidden sm:block shrink-0 opacity-70" />}
        </button>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Abrir ${etiqueta}`}
          title="Abrir"
          className="flex items-center justify-center px-2.5 border-l border-white/25 hover:bg-white/15 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <ExternalLink size={14} />
        </a>
      </div>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className={`group flex w-full sm:w-auto items-center justify-center sm:justify-start gap-1.5 sm:gap-2 min-h-11 sm:min-h-10 px-2.5 sm:px-4 rounded-xl sm:rounded-full text-white text-[13px] sm:text-sm font-semibold transition duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${gradiente}`}
    >
      <Icono size={16} className="shrink-0" />
      <span className="leading-tight text-center sm:text-left">{etiqueta}</span>
      <ExternalLink size={14} className="hidden sm:block shrink-0 opacity-70 transition-opacity group-hover:opacity-100" />
    </a>
  );
}

function EnlacesAnuncio({ listing, enlaces, guia }) {
  const airbnb = (listing && listing.airbnbUrl) || "";
  const urlGeneral = (listing && listing.url) || "";
  const zafiro = urlGeneral && !/airbnb\./i.test(urlGeneral) ? urlGeneral : "";
  const e = enlaces || {};
  const botones = [
    { etiqueta: "Airbnb", url: airbnb, Icono: Home, gradiente: "bg-[#ff3b30]" },
    { etiqueta: "Zafiro PM", url: zafiro, Icono: Sparkles, gradiente: "bg-[#007aff]" },
    { etiqueta: "Guía huésped", url: guia ? String(guia).replace("guia.zafiropm.com", "auditoria.zafiropm.com") : "", Icono: BookOpen, gradiente: "bg-[#30b0c7]" },
    { etiqueta: "Google Maps", url: e.googleMaps || "", Icono: MapPin, gradiente: "bg-[#34c759]", copiar: true },
    { etiqueta: "Waze", url: e.waze || "", Icono: Navigation, gradiente: "bg-[#32ade6]", copiar: true },
    { etiqueta: "Localbird", url: e.localbird || "", Icono: Compass, gradiente: "bg-[#af52de]", copiar: true },
  ];
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {botones.map((b) => <BotonEnlace key={b.etiqueta} {...b} />)}
    </div>
  );
}

function inventarioATexto(inv) {
  return (inv || []).map((c) => `## ${c.categoria}\n${(c.items || []).join("\n")}`).join("\n\n");
}

function textoAInventario(texto) {
  const res = [];
  let actual = null;
  for (const crudo of String(texto || "").split("\n")) {
    const linea = crudo.trim();
    if (!linea) continue;
    if (linea.startsWith("##")) {
      actual = { categoria: linea.replace(/^#+\s*/, "") || "General", items: [] };
      res.push(actual);
    } else {
      if (!actual) { actual = { categoria: "General", items: [] }; res.push(actual); }
      actual.items.push(linea);
    }
  }
  return res.filter((c) => c.items.length > 0);
}

function InventarioCard({ inventario }) {
  const [copiado, setCopiado] = useState(false);
  const total = (inventario || []).reduce((n, c) => n + (c.items || []).length, 0);
  if (!total) {
    return (
      <p className="text-xs text-slate-400 italic">Inventario de la casa: todavía no está cargado (se completa en Admin).</p>
    );
  }
  const copiar = async () => {
    await copiarTexto(inventarioATexto(inventario).replace(/^## /gm, ""));
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };
  return (
    <details className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
      <summary className="text-xs font-semibold text-slate-600 uppercase tracking-wide cursor-pointer">
        Inventario de la casa · {total} artículos
      </summary>
      <div className="mt-2 space-y-3">
        {inventario.map((c, i) => (
          <div key={i}>
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">{c.categoria}</p>
            <ul className="space-y-0.5">
              {c.items.map((it, j) => (
                <li key={j} className="text-sm text-slate-700 flex gap-2"><span className="text-blue-800">•</span><Highlight text={it} /></li>
              ))}
            </ul>
          </div>
        ))}
        <button type="button" onClick={copiar}
          className="rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white">
          {copiado ? "¡Copiado!" : "Copiar inventario"}
        </button>
      </div>
    </details>
  );
}

function InventarioEditor({ value, onChange }) {
  const [texto, setTexto] = useState(inventarioATexto(value));
  return (
    <label className="block text-xs text-slate-500 pt-2 border-t border-slate-100">
      Inventario de la casa (una línea por artículo; una línea que empieza con ## abre una categoría, ej. ## Cocina)
      <textarea
        value={texto}
        onChange={(e) => { setTexto(e.target.value); onChange(textoAInventario(e.target.value)); }}
        rows={8}
        placeholder={"## Cocina\n10 tenedores\n1 tetera\n\n## Ropa de cama y baños\n10 almohadas"}
        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono"
      />
    </label>
  );
}

// Machote de autorización de ingreso (Urban, Qbo): en vez de mostrar todo el texto, solo se escogen el check in y el check out
// (hoy y mañana por defecto) y se copia. La plantilla vive en «Correo interno» de Admin y puede usar {checkin}, {checkout}, {unidad} y {parqueo};
// si no los usa, se reescriben las líneas «Check in:» y «Check out:».
function armarMachote(cuerpo, { checkin, checkout, unidad, parqueo }) {
  const fmt = (iso) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
  };
  return rellenarFechas(cuerpo || "")
    .replace(/\{check-?in\}/gi, fmt(checkin))
    .replace(/\{check-?out\}/gi, fmt(checkout))
    .replace(/\{unidad\}/gi, unidad || "[apartamento]")
    .replace(/\{parqueo\}/gi, parqueo || "[parqueo]")
    .replace(/^([•\-*\s]*)check[\s-]*in\s*:.*$/gim, `$1Check in: ${fmt(checkin)}`)
    .replace(/^([•\-*\s]*)check[\s-]*out\s*:.*$/gim, `$1Check out: ${fmt(checkout)}`);
}

function MachoteIngreso({ plantilla, unidad, parqueo }) {
  const hoy = _isoLocal(new Date());
  const [checkin, setCheckin] = useState(hoy);
  const [checkout, setCheckout] = useState(_sumarDias(hoy, 1));
  if (!plantilla || !plantilla.body) return null;
  const cambiarCheckin = (v) => {
    if (!v) return;
    setCheckin(v);
    if (checkout <= v) setCheckout(_sumarDias(v, 1));
  };
  const texto = armarMachote(plantilla.body, { checkin, checkout, unidad, parqueo });
  const campo = "w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800";
  return (
    <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50/60 p-3 space-y-2">
      <p className="text-xs font-semibold text-blue-900 uppercase tracking-wide">Autorización de ingreso</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-slate-600 space-y-0.5">
          <span>Check in</span>
          <input type="date" value={checkin} onChange={(e) => cambiarCheckin(e.target.value)} className={campo} />
        </label>
        <label className="text-xs text-slate-600 space-y-0.5">
          <span>Check out</span>
          <input type="date" value={checkout} min={_sumarDias(checkin, 1)} onChange={(e) => e.target.value && setCheckout(e.target.value)} className={campo} />
        </label>
      </div>
      <CopyButton text={texto} small label="Copiar machote" />
    </div>
  );
}

function UnitCard({ unit, correoTemplate }) {
  const [open, setOpen] = useState(true);
  const hasDetail = (unit.rooms && unit.rooms.length) || (unit.extra && unit.extra.length) || unit.checkin || unit.listing || unit.guiaDigital;
  return (
    <div id={`unidad-${unit.id}`} className="rounded-2xl border border-slate-200 bg-white p-4 min-w-0 scroll-mt-24">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-slate-800 text-sm break-words"><Highlight text={unit.name} />{unit.num ? ` · ${unit.num}` : ""}</p>
          {unit.listing && unit.listing.airbnbTitle && (
            <p className="text-xs text-slate-400 italic mt-0.5"><Highlight text={unit.listing.airbnbTitle} /> (Airbnb)</p>
          )}
        </div>
        {hasDetail && (
          <button onClick={() => setOpen(!open)} className="text-blue-900 text-xs font-medium shrink-0 flex items-center gap-0.5">
            {open ? "Ocultar" : "Detalle"} {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
      </div>

      <EnlacesAnuncio listing={unit.listing} enlaces={{ ...(unit.enlaces || {}), googleMaps: (unit.enlaces && unit.enlaces.googleMaps) || (unit.guiaDigital && unit.guiaDigital.comoLlegar) || unit.comoLlegar || "" }} guia={unit.guiaDigital && unit.guiaDigital.url} />

      {correoTemplate && (
        <MachoteIngreso
          plantilla={correoTemplate}
          unidad={unit.num || ""}
          parqueo={unit.parqueo || ((unit.extra || []).find(([k]) => /parqueo/i.test(String(k))) || [])[1] || ""}
        />
      )}

      {unit.note && (
        <div className="mt-2 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          <Highlight text={unit.note} />
        </div>
      )}

      <div className="mt-2 space-y-0.5 min-w-0">
        <InfoRow k="Pax" v={unit.pax} />
        {unit.parqueo && <InfoRow k="Parqueo" v={unit.parqueo} />}
        {unit.accessCode && <InfoRow k="Acceso" v={unit.accessCode} />}
        {unit.forms && <InfoRow k="Formulario" v={unit.forms} />}
        {unit.correo && <InfoRow k="Correo recepción" v={unit.correo} />}
        {unit.whatsapp && <InfoRow k="WhatsApp caseta" v={unit.whatsapp} />}
        {unit.app && <InfoRow k="Ingreso app" v={unit.app} />}
      </div>

      {open && (
        <div className="mt-3 pt-3 border-t border-slate-100 space-y-3 min-w-0">
          {unit.extra && unit.extra.length > 0 && (
            <div>
              {unit.extra.map(([k, v]) => <InfoRow key={k} k={k} v={v} />)}
            </div>
          )}
          {unit.rooms && unit.rooms.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-1">Habitaciones</p>
              <ul className="space-y-1">
                {unit.rooms.map((r, i) => <li key={i} className="text-sm text-slate-700 flex gap-2"><span className="text-blue-800">•</span><Highlight text={r} /></li>)}
              </ul>
            </div>
          )}
          <InventarioCard inventario={unit.inventario} />
          {unit.listing && <ListingGallery listing={unit.listing} />}
          {unit.guiaDigital && <GuiaDigitalCard guia={unit.guiaDigital} soloExtras />}
          {unit.checkin && (
            Array.isArray(unit.checkin)
              ? agruparMensajesPorIdioma(unit.checkin).map((g) => (
                  <MessageCard key={g.base} msg={g.variantes[0].msg} variantes={g.variantes} baseTitle={g.base} />
                ))
              : <MessageCard msg={unit.checkin} />
          )}
        </div>
      )}
    </div>
  );
}

function CercaniasCard({ cercanias }) {
  const cats = (cercanias?.categorias || []).filter((c) => c.items && c.items.length);
  if (!cats.length) return null;
  const emoji = { aeropuerto: "✈️", parque: "🌳", playa: "🏖️", hospital_publico: "🏥", hospital_privado: "🏥", restaurante: "🍽️" };
  const dur = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
  const dist = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`.replace(".", ","));
  // A pie (solo playas): mismo cálculo que el bot de Telegram (backend/cercanias.py): distancia por carretera
  // a 5 km/h, redondeado a 5 min; pasados 2,5 km se dice que queda lejos para ir a pie.
  const KMH_A_PIE = 5, MAX_KM_A_PIE = 2.5;
  const minAPie = (km) => (km >= 0 && km <= MAX_KM_A_PIE ? Math.max(5, Math.ceil((km / KMH_A_PIE) * 60 / 5) * 5) : null);
  const hayPlayas = cats.some((c) => c.id === "playa");
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 space-y-3">
      {cats.map((c) => (
        <div key={c.id}>
          <p className="text-xs font-semibold text-slate-500 mb-1">{emoji[c.id] || "📍"} {c.etiqueta}</p>
          <ul className="space-y-1">
            {c.items.map((it) => (
              <li key={it.id} className="text-sm text-slate-700 flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  {it.maps ? <a href={it.maps} target="_blank" rel="noopener noreferrer" className="text-blue-800 hover:underline"><Highlight text={it.nombre} /></a> : <Highlight text={it.nombre} />}
                  {it.tipo ? <span className="text-slate-400"> · {it.tipo}</span> : null}
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <span className="font-semibold text-slate-900">{dur(it.min)}</span>
                  <span className="text-slate-400"> · {dist(it.km)}</span>
                  {c.id === "playa" && (
                    <span className="block text-xs text-slate-500">
                      🚶 {minAPie(it.km) != null ? `~${dur(minAPie(it.km))} a pie` : "lejos para ir a pie"}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="text-[11px] text-slate-400">Tiempo en carro y km por carretera según Google Maps ({cercanias.fecha}), con tráfico típico; pueden variar.</p>
      {hayPlayas && <p className="text-[11px] text-slate-400">A pie (playas): estimado a {KMH_A_PIE} km/h sobre la distancia por carretera, solo hasta {String(MAX_KM_A_PIE).replace(".", ",")} km; el camino real puede variar.</p>}
    </div>
  );
}

function PropertyView({ property }) {
  const gm = GROUP_META[property.group];
  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-start gap-3 lg:gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[28px] leading-[1.1] lg:text-xl lg:leading-normal font-bold text-slate-900"><Highlight text={property.name} /></h2>
            {gm && (
              <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full ${gm.badgeBg} ${gm.badgeText}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${gm.dot}`} />
                {gm.label}
              </span>
            )}
          </div>
          <p className="text-sm text-slate-500"><Highlight text={property.zone} />{property.owner && property.owner !== "—" ? <> · Dueño: <Highlight text={property.owner} /></> : ""}</p>
        </div>
        {!property.requisitosCheckIn && (
          <div className="w-full lg:w-72 shrink-0">
            <MiniMapa key={property.id} propertyId={property.id} />
          </div>
        )}
      </div>

      {property.note && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          <Highlight text={property.note} />
        </div>
      )}

      {property.requisitosCheckIn && (
        <div className="flex flex-col lg:flex-row lg:items-stretch gap-3 lg:gap-5">
          <div className="min-w-0 flex-1">
            <div className="h-full rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
              <p className="text-xs font-bold text-amber-500 uppercase tracking-wide mb-1.5 flex items-center gap-1.5">
                ⚠️ Requisitos para el Check-In
              </p>
              <p className="text-sm font-semibold text-slate-900"><Highlight text={property.requisitosCheckIn.resumen} /></p>
              {property.requisitosCheckIn.detalle && (
                <p className="text-sm text-slate-900 mt-1"><Highlight text={property.requisitosCheckIn.detalle} /></p>
              )}
              {property.requisitosCheckIn.link && (
                <a
                  href={property.requisitosCheckIn.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block mt-2 text-sm font-semibold text-blue-900 underline"
                >
                  {property.requisitosCheckIn.linkLabel || "Abrir enlace"} →
                </a>
              )}
            </div>
          </div>
          <div className="w-full lg:w-80 shrink-0">
            <MiniMapa key={property.id} propertyId={property.id} />
          </div>
        </div>
      )}

      {property.units && property.units.length > 1 && (
        <nav aria-label="Ir a una unidad" className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2.5 px-0.5">Ir a la unidad</p>
          <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(6.1rem, 1fr))" }}>
            {property.units.map((u) => {
              const nombre = String(u.name || "").replace(/\s+/g, " ").trim();
              const num = u.num ? String(u.num) : "";
              const mostrarNum = num && !nombre.toLowerCase().includes(num.toLowerCase());
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    const el = document.getElementById(`unidad-${u.id}`);
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="flex min-h-[3rem] flex-col items-center justify-center rounded-xl bg-blue-50 px-2 py-2 text-center text-blue-900 transition-colors hover:bg-blue-100"
                >
                  <span className="text-sm font-semibold leading-tight">{nombre}</span>
                  {mostrarNum && <span className="mt-0.5 text-[11px] font-medium leading-none opacity-70">{num}</span>}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {property.quickInfo && property.quickInfo.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Datos generales</p>
          <div className="lg:columns-2 lg:gap-x-8">
            {property.quickInfo.map(([k, v]) => <InfoRow key={k} k={k} v={v} />)}
          </div>
        </div>
      )}

      {property.rules && property.rules.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Horarios de áreas comunes</p>
          <ul className="space-y-1.5 lg:columns-2 lg:gap-x-8">
            {property.rules.map((r, i) => <li key={i} className="text-sm text-slate-700 flex gap-2 break-inside-avoid"><span className="text-blue-800">•</span><Highlight text={r} /></li>)}
          </ul>
        </div>
      )}

      {property.units && property.units.length > 0 && (
        <div className="space-y-2 min-w-0">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Unidades</p>
          <div className={`grid gap-3 min-w-0 ${property.units.length > 1 ? "lg:grid-cols-2" : ""}`}>
            {property.units.map((u) => <UnitCard key={u.id} unit={u} correoTemplate={property.correoTemplate} />)}
          </div>
        </div>
      )}

      {property.correoTemplate && !(property.units && property.units.length > 0) && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Correo interno</p>
          <MachoteIngreso plantilla={property.correoTemplate} unidad="" parqueo="" />
        </div>
      )}

      {property.messages && property.messages.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Mensajes para el huésped</p>
          <div className="grid gap-3 lg:grid-cols-2 min-w-0">
            {agruparMensajesPorIdioma(property.messages).map((g) => (
              <MessageCard key={g.base} msg={g.variantes[0].msg} variantes={g.variantes} baseTitle={g.base} />
            ))}
          </div>
        </div>
      )}

      {property.publicInfo && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Amenidades y reglas · ficha pública Zafiro PM</p>
          <PublicInfoCard info={property.publicInfo} />
        </div>
      )}

      {property.localExperiences && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Experiencias y actividades cercanas · Localbird</p>
          <LocalExperiencesCard info={property.localExperiences} />
        </div>
      )}

      {property.guiaDigital && guiaExtras(property.guiaDigital, true).hay && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Guía digital del huésped</p>
          <GuiaDigitalCard guia={property.guiaDigital} soloExtras />
        </div>
      )}

      {property.cercanias && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Lugares cercanos</p>
          <CercaniasCard cercanias={property.cercanias} />
        </div>
      )}

      {property.mercadeo && <MercadeoCard texto={property.mercadeo} />}

      <VaciosResueltosCard property={property} />
    </div>
  );
}

function LocalExperiencesCard({ info }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden min-w-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <span className="font-semibold text-slate-800 text-sm">Tours, actividades y experiencias</span>
        {open ? <ChevronUp size={18} className="text-slate-400 shrink-0" /> : <ChevronDown size={18} className="text-slate-400 shrink-0" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-4">
          <p className="text-sm text-slate-600 break-words">{info.resumen}</p>

          {info.categorias && info.categorias.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Categorías</p>
              <div className="flex flex-wrap gap-1.5">
                {info.categorias.map((c, i) => (
                  <span key={i} className="text-xs bg-slate-100 text-slate-600 px-2 py-1 rounded-lg">{c}</span>
                ))}
              </div>
            </div>
          )}

          {info.destacados && info.destacados.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Algunas destacadas</p>
              <ul className="space-y-1.5">
                {info.destacados.map((d, i) => (
                  <li key={i} className="text-sm text-slate-700 flex justify-between gap-2">
                    <span>{d.nombre}</span>
                    <span className="text-slate-400 shrink-0">{d.precio}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-slate-400 italic mt-2">Precios y ofertas cambian seguido — confirmar siempre en el link antes de citarle un precio a un huésped.</p>
            </div>
          )}

          <a href={info.url} target="_blank" rel="noreferrer" className="text-blue-900 text-xs font-semibold underline">
            Ver todas las experiencias en Localbird ↗
          </a>
        </div>
      )}
    </div>
  );
}

function PublicInfoCard({ info }) {
  const [open, setOpen] = useState(true);
  const rulesText = (info.rules || []).map((r) => `• ${r}`).join("\n");
  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden min-w-0">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-3 text-left"
      >
        <span className="font-semibold text-slate-800 text-sm">Amenidades y reglas de la casa</span>
        {open ? <ChevronUp size={18} className="text-slate-400 shrink-0" /> : <ChevronDown size={18} className="text-slate-400 shrink-0" />}
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-4">
          {info.amenities && info.amenities.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Amenidades</p>
              <div className="flex flex-wrap gap-1.5">
                {info.amenities.map((a, i) => (
                  <span key={i} className="text-xs bg-slate-100 text-slate-600 px-2 py-1 rounded-lg"><Highlight text={a} /></span>
                ))}
              </div>
            </div>
          )}

          {info.nearby && info.nearby.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Cerca de la propiedad</p>
              <ul className="space-y-1">
                {info.nearby.map((n, i) => {
                  const isLink = n && typeof n === "object";
                  const text = isLink ? n.text : n;
                  return (
                    <li key={i} className="text-sm text-slate-700 flex gap-2 break-words">
                      <span className="text-blue-800">•</span>
                      {isLink ? (
                        <a href={n.url} target="_blank" rel="noreferrer" className="text-blue-900 underline">
                          <Highlight text={text} />
                        </a>
                      ) : (
                        <Highlight text={text} />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {info.rules && info.rules.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Reglas de la casa</p>
                <CopyButton text={rulesText} small />
              </div>
              <ul className="space-y-1.5">
                {info.rules.map((r, i) => <li key={i} className="text-sm text-slate-700 flex gap-2 break-words"><span className="text-blue-800">•</span><Highlight text={r} /></li>)}
              </ul>
            </div>
          )}

          {info.note && (
            <p className="text-xs text-slate-400 italic"><Highlight text={info.note} /></p>
          )}
        </div>
      )}
    </div>
  );
}
function Badge({ label, value }) {
  const positive = /^(SI|S[Ií])/i.test(value) || (value.toUpperCase().startsWith("SI"));
  const neutral = value === "—";
  return (
    <span
      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
        neutral ? "bg-slate-100 text-slate-400" : positive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
      }`}
      title={label}
    >
      {label}: {value.length > 14 ? value.slice(0, 14) + "…" : value}
    </span>
  );
}

function MasterTableRow({ row, onOpen }) {
  const gm = GROUP_META[PROPERTY_GROUP[row.propertyId]];
  return (
    <button
      onClick={() => onOpen(row.propertyId)}
      className="w-full text-left rounded-2xl p-3.5 flex items-center gap-3 relative overflow-hidden"
      style={{ ...(gm ? fondoZona(gm, 16) : { background: "var(--card)" }), boxShadow: SOMBRA_BOTON }}
    >
      {gm && <span className={`absolute left-0 top-0 bottom-0 w-1 ${gm.dot}`} />}
      <div className="min-w-0 flex-1 pl-1.5">
        <p className="font-semibold text-slate-800 text-sm truncate">{row.property}</p>
        <p className="text-xs text-slate-500 truncate mt-0.5">{row.unit} · Pax {row.pax}</p>
        <p className="text-xs text-slate-400 truncate mt-0.5">Parqueo: {row.parqueo}</p>
        <div className="flex flex-wrap gap-1 mt-1.5">
          <Badge label="Form" value={row.forms} />
          <Badge label="WSP" value={row.whatsapp} />
          <Badge label="App" value={row.app} />
        </div>
      </div>
      <ChevronRight size={18} className="text-slate-300 shrink-0" />
    </button>
  );
}

// ============================================================================
// CALENDARIO — vista multicalendario tipo Hostify: propiedades en filas,
// fechas en columnas, con barras de color por reserva. Los datos vienen del
// Apps Script de sincronización de iCal (proyecto separado del bot de
// Telegram). Mientras esa URL no esté configurada, muestra datos de ejemplo
// para poder probar el diseño.
// ============================================================================

const FUENTE_COLOR = {
  airbnb: { bg: "#FF5A5F", label: "Airbnb", inicial: "A" },
  booking: { bg: "#003580", label: "Booking.com", inicial: "B" },
  vrbo: { bg: "#3D67FF", label: "Vrbo", inicial: "V" },
  manual: { bg: "#64748b", label: "Bloqueo manual", inicial: "M" },
  otro: { bg: "#94a3b8", label: "Otro", inicial: "?" }
};

// Mismos colores que ya usa GROUP_META para cada región en el menú de
// navegación (índigo = San José, ámbar = Jacó, esmeralda = Guanacaste),
// acá en formato hex para usarlos como borde de color en el calendario.
const REGION_BORDE = {
  sanjose: "#6366f1",
  jaco: "#f59e0b",
  guanacaste: "#10b981",
  otro: "#94a3b8"
};

function formatearISO(d) {
  return d.toISOString().slice(0, 10);
}

function sumarDias(fecha, dias) {
  const d = new Date(fecha);
  d.setDate(d.getDate() + dias);
  return d;
}

function diasEntre(a, b) {
  const msPorDia = 1000 * 60 * 60 * 24;
  return Math.round((new Date(b) - new Date(a)) / msPorDia);
}

const DIAS_SEMANA_CORTO = ["D", "L", "M", "M", "J", "V", "S"];
const MESES_CORTO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Genera datos de ejemplo realistas (usando los nombres reales de tus
// propiedades y unidades) para poder ver y probar el calendario mientras
// se configura la sincronización real con Airbnb/Booking.
function generarCalendarioDeEjemplo() {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const fuentes = ["airbnb", "booking", "vrbo"];
  const nombresEjemplo = ["María José", "John Smith", "Alexandra Z.", "Rosa Kamelia", "Jonathan P.", "Kelsey Layne", "Fabrizio R.", null];
  let semilla = 42;
  const random = () => {
    semilla = (semilla * 9301 + 49297) % 233280;
    return semilla / 233280;
  };

  const propiedades = [];
  DATA.properties.forEach((p) => {
    (p.units || []).forEach((u) => {
      const reservas = [];
      let cursor = -Math.floor(random() * 10);
      for (let i = 0; i < 4; i++) {
        cursor += Math.floor(random() * 4) + 1;
        const duracion = Math.floor(random() * 6) + 2;
        reservas.push({
          inicio: formatearISO(sumarDias(hoy, cursor)),
          fin: formatearISO(sumarDias(hoy, cursor + duracion)),
          fuente: fuentes[Math.floor(random() * fuentes.length)],
          huesped: nombresEjemplo[Math.floor(random() * nombresEjemplo.length)]
        });
        cursor += duracion;
      }
      propiedades.push({
        propertyId: p.id,
        propertyName: p.name,
        unitId: u.id,
        // Algunos nombres ya incluyen el número (ej. "Oasis 1", "Casa Malinches
        // 26A") y otros no (ej. "Casa Celeste", num aparte) — solo agregamos
        // el número si no está ya incluido en el nombre, para no duplicarlo.
        unitName: (u.num && !u.name.includes(u.num)) ? `${u.name} ${u.num}` : u.name,
        reservas
      });
    });
  });

  return { actualizado: null, esEjemplo: true, propiedades };
}

function CalendarioView() {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [offsetDias, setOffsetDias] = useState(0);
  const DIAS_VISIBLES = 21;

  const cargarDatos = () => {
    setCargando(true);
    const urlConfigurada = CALENDARIO_APPSCRIPT_URL && !CALENDARIO_APPSCRIPT_URL.includes("PEGAR_AQUI");
    if (!urlConfigurada) {
      setDatos(generarCalendarioDeEjemplo());
      setCargando(false);
      return;
    }
    fetch(CALENDARIO_APPSCRIPT_URL)
      .then((r) => r.json())
      .then((data) => {
        setDatos(data);
        setCargando(false);
      })
      .catch(() => {
        setDatos(generarCalendarioDeEjemplo());
        setCargando(false);
      });
  };

  useEffect(() => {
    cargarDatos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hoy = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const rangoInicio = useMemo(() => sumarDias(hoy, offsetDias), [hoy, offsetDias]);
  const diasVisibles = useMemo(
    () => Array.from({ length: DIAS_VISIBLES }, (_, i) => sumarDias(rangoInicio, i)),
    [rangoInicio]
  );
  const rangoFin = diasVisibles[diasVisibles.length - 1];

  // Agrupar unidades por propiedad, preservando el orden de DATA.properties
  // Agrupar unidades por propiedad, y las propiedades por región (San José /
  // Jacó / Guanacaste), en ese orden — mismo criterio y colores que ya usa
  // el menú de navegación (GROUP_META).
  const filasPorRegion = useMemo(() => {
    if (!datos) return [];
    const grupoPorPropiedad = {};
    DATA.properties.forEach((p) => { grupoPorPropiedad[p.id] = p.group; });

    const porPropiedad = {};
    const ordenPropiedades = [];
    datos.propiedades.forEach((u) => {
      if (!porPropiedad[u.propertyId]) {
        porPropiedad[u.propertyId] = {
          propertyName: u.propertyName,
          group: grupoPorPropiedad[u.propertyId] || "otro",
          unidades: []
        };
        ordenPropiedades.push(u.propertyId);
      }
      porPropiedad[u.propertyId].unidades.push(u);
    });

    const regiones = { sanjose: [], jaco: [], guanacaste: [], otro: [] };
    ordenPropiedades.forEach((id) => {
      const grupo = porPropiedad[id];
      (regiones[grupo.group] || regiones.otro).push(grupo);
    });

    return ["sanjose", "jaco", "guanacaste", "otro"]
      .filter((r) => regiones[r].length > 0)
      .map((r) => ({ region: r, propiedades: regiones[r] }));
  }, [datos]);

  if (cargando) {
    return <p className="text-sm text-slate-400 text-center pt-10">Cargando calendario…</p>;
  }

  return (
    <div className="space-y-4 pb-6">
      {datos.esEjemplo && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
          ⚠️ Mostrando datos de ejemplo — todavía no está configurada la sincronización real con Airbnb/Booking.
        </div>
      )}

      {/* Controles: navegación + leyenda + actualizar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setOffsetDias((o) => o - 7)}
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 active:bg-slate-100"
            aria-label="Semana anterior"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            onClick={() => setOffsetDias(0)}
            className="px-3 h-8 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 active:bg-slate-100"
          >
            Hoy
          </button>
          <button
            onClick={() => setOffsetDias((o) => o + 7)}
            className="w-8 h-8 rounded-lg border border-slate-200 bg-white flex items-center justify-center text-slate-600 active:bg-slate-100"
            aria-label="Semana siguiente"
          >
            <ChevronRight size={16} />
          </button>
          <span className="text-xs text-slate-500 ml-1 hidden sm:inline">
            {MESES_CORTO[rangoInicio.getMonth()]} {rangoInicio.getDate()} – {MESES_CORTO[rangoFin.getMonth()]} {rangoFin.getDate()}
          </span>
        </div>
        <button
          onClick={cargarDatos}
          className="flex items-center gap-1.5 px-3 h-8 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 active:bg-slate-100"
        >
          <RefreshCw size={13} />
          Actualizar
        </button>
      </div>

      {/* Leyenda de colores */}
      <div className="flex flex-wrap gap-3">
        {Object.entries(FUENTE_COLOR).map(([key, v]) => (
          <div key={key} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: v.bg }} />
            <span className="text-[11px] text-slate-500">{v.label}</span>
          </div>
        ))}
      </div>

      {/* Grilla del calendario */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-auto max-h-[65vh]">
          <div style={{ minWidth: `${140 + DIAS_VISIBLES * 40}px` }}>
            {/* Encabezado de fechas */}
            <div className="flex sticky top-0 z-10 bg-white border-b border-slate-200">
              <div className="w-[140px] shrink-0 px-3 py-2 text-[11px] font-bold text-slate-500 uppercase tracking-wide border-r border-slate-200">
                Unidad
              </div>
              <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${DIAS_VISIBLES}, minmax(40px, 1fr))` }}>
                {diasVisibles.map((d, i) => {
                  const esHoy = formatearISO(d) === formatearISO(hoy);
                  const finde = d.getDay() === 0 || d.getDay() === 6;
                  return (
                    <div
                      key={i}
                      className={`text-center py-2 border-r border-slate-300 ${finde ? "bg-slate-50" : ""} ${esHoy ? "bg-blue-50" : ""}`}
                    >
                      <div className={`text-[10px] ${esHoy ? "text-blue-900 font-bold" : "text-slate-400"}`}>{DIAS_SEMANA_CORTO[d.getDay()]}</div>
                      <div className={`text-xs ${esHoy ? "text-blue-900 font-bold" : "text-slate-700 font-medium"}`}>{d.getDate()}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Filas agrupadas por región (San José / Jacó / Guanacaste), y
                dentro de cada región, por propiedad + unidad */}
            {filasPorRegion.map((regionGrupo) => {
              const gm = GROUP_META[regionGrupo.region] || { label: "Otras", dot: "bg-slate-400", badgeText: "text-slate-500" };
              return (
                <div key={regionGrupo.region} style={{ borderLeft: `4px solid ${REGION_BORDE[regionGrupo.region] || "#94a3b8"}` }}>
                  <div className="px-3 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${gm.dot}`} />
                    <span className={`text-[11px] font-bold uppercase tracking-wide ${gm.badgeText}`}>{gm.label}</span>
                  </div>
                  {regionGrupo.propiedades.map((grupo) => (
                    <div key={grupo.propertyName}>
                      <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100">
                        <span className="text-[11px] font-bold text-slate-600"><Highlight text={grupo.propertyName} /></span>
                      </div>
                      {grupo.unidades.map((u) => {
                        const barras = (u.reservas || [])
                          .map((r) => {
                            // La barra empieza a la MITAD del día de entrada y termina
                            // a la MITAD del día de salida (igual que Hostify) — así,
                            // si un huésped sale a las 11am y otro entra a las 3pm el
                            // mismo día, se ve clarito que el día se reparte entre los dos.
                            const inicioEnDias = diasEntre(rangoInicio, r.inicio) + 0.5;
                            const finEnDias = diasEntre(rangoInicio, r.fin) + 0.5;
                            const inicioClamp = Math.max(0, Math.min(DIAS_VISIBLES, inicioEnDias));
                            const finClamp = Math.max(0, Math.min(DIAS_VISIBLES, finEnDias));
                            return { ...r, leftPct: (inicioClamp / DIAS_VISIBLES) * 100, widthPct: ((finClamp - inicioClamp) / DIAS_VISIBLES) * 100 };
                          })
                          .filter((r) => r.widthPct > 0);

                        return (
                          <div key={u.unitId} className="flex border-b border-slate-100 last:border-b-0">
                            <div className="w-[140px] shrink-0 px-3 py-2.5 text-xs text-slate-700 border-r border-slate-200 flex items-center">
                              <Highlight text={u.unitName} />
                            </div>
                            <div
                              className="flex-1 grid relative"
                              style={{ gridTemplateColumns: `repeat(${DIAS_VISIBLES}, minmax(40px, 1fr))`, gridTemplateRows: "40px" }}
                            >
                              {diasVisibles.map((d, i) => {
                                const finde = d.getDay() === 0 || d.getDay() === 6;
                                const esHoy = formatearISO(d) === formatearISO(hoy);
                                return (
                                  <div
                                    key={i}
                                    style={{ gridColumn: i + 1, gridRow: 1 }}
                                    className={`border-r border-slate-300 ${finde ? "bg-slate-50/60" : ""} ${esHoy ? "bg-blue-50/60" : ""}`}
                                  />
                                );
                              })}
                              {barras.map((b, i) => {
                                const conf = FUENTE_COLOR[b.fuente] || FUENTE_COLOR.otro;
                                return (
                                  <div
                                    key={i}
                                    title={`${conf.label}${b.huesped ? " — " + b.huesped : ""}: ${b.inicio} → ${b.fin}`}
                                    style={{
                                      position: "absolute",
                                      left: `${b.leftPct}%`,
                                      width: `${b.widthPct}%`,
                                      top: "50%",
                                      transform: "translateY(-50%)",
                                      backgroundColor: conf.bg
                                    }}
                                    className="h-6 rounded-md opacity-90 hover:opacity-100 cursor-default flex items-center gap-1 px-1 overflow-hidden"
                                  >
                                    <span
                                      className="w-4 h-4 rounded-full bg-white flex items-center justify-center text-[9px] font-bold shrink-0"
                                      style={{ color: conf.bg }}
                                    >
                                      {conf.inicial}
                                    </span>
                                    {b.huesped && (
                                      <span className="text-[10px] font-semibold text-white truncate">{b.huesped}</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {datos.actualizado && (
        <p className="text-[11px] text-slate-400 text-center">
          Última actualización: {new Date(datos.actualizado).toLocaleString("es-CR")}
        </p>
      )}
    </div>
  );
}

function HomeView({ general, checkInGeneral, checkOutGeneral, masterTable, onOpenProperty }) {
  general = { mensajesFrecuentes: [], contactos: [], faqs: [], ...(general || {}) };
  general.formulario = { texto: "", link: "", linkLabel: "", ...(general.formulario || {}) };
  masterTable = masterTable || [];
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[24px] leading-[1.15] lg:text-xl lg:leading-normal font-bold text-slate-900">Inicio</h2>
        <p className="text-xs sm:text-sm text-slate-500">Información general y acceso rápido a cada propiedad</p>
      </div>

      <PendientesDelCorreo />

      <EntradasDelDia />

      <MapaView compacto onOpenProperty={onOpenProperty} />

      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Horario estándar</p>
          <InfoRow k="Check in" v={checkInGeneral} />
          <InfoRow k="Check out" v={checkOutGeneral} />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Formulario diario</p>
          <p className="text-sm text-slate-700 mb-2"><Highlight text={general.formulario.texto} /></p>
          <a href={general.formulario.link} target="_blank" rel="noreferrer" className="text-blue-900 text-sm font-medium underline break-all">
            {general.formulario.linkLabel}
          </a>
          {general.formulario.espaciosObligatorios && (
            <p className="text-xs text-slate-500 mt-3 pt-3 border-t border-slate-100"><Highlight text={general.formulario.espaciosObligatorios} /></p>
          )}
        </div>
      </div>

      {general.comunicacion && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">{general.comunicacion.titulo}</p>
          <ul className="space-y-1.5">
            {general.comunicacion.bullets.map((b, i) => (
              <li key={i} className="text-sm text-slate-700 flex gap-2"><span className="text-blue-800">•</span><Highlight text={b} /></li>
            ))}
          </ul>
        </div>
      )}

      {general.reservaDirecta && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Reserva directa (Zafiro PM)</p>
          <p className="text-sm text-slate-600 mb-2">{general.reservaDirecta.nota}</p>
          <a href={general.reservaDirecta.url} target="_blank" rel="noreferrer" className="text-blue-900 text-sm font-semibold underline break-all">
            Abrir zafiropm.com ↗
          </a>
        </div>
      )}

      {general.mensajesFrecuentes && general.mensajesFrecuentes.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Mensajes frecuentes · listos para copiar</p>
          <div className="grid gap-3 lg:grid-cols-2 min-w-0">
            {general.mensajesFrecuentes.map((m) => <MessageCard key={m.id} msg={m} />)}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Contactos rápidos</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {general.contactos.map((c) => (
            <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                  <Phone size={13} className="text-blue-900 shrink-0" /> <Highlight text={c.label} />
                </p>
                <p className="text-sm text-slate-600"><Highlight text={c.value} /></p>
                {c.note && <p className="text-xs text-slate-400 mt-0.5"><Highlight text={c.note} /></p>}
              </div>
              <CopyButton text={c.value} small />
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Preguntas frecuentes</p>
        <div className="grid gap-3 lg:grid-cols-2 min-w-0">
          {general.faqs.map((f) => <MessageCard key={f.q} msg={{ title: f.q, body: f.a }} />)}
        </div>
      </div>

      <div className="space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Cuadro de propiedades · toca para ver el detalle</p>
        {["sanjose", "jaco", "guanacaste"].map((groupId) => {
          const rows = masterTable.filter((row) => PROPERTY_GROUP[row.propertyId] === groupId);
          if (rows.length === 0) return null;
          const gm = GROUP_META[groupId];
          return (
            <div key={groupId} className="space-y-2 rounded-2xl p-2.5" style={panelZona(gm)}>
              <div className="flex items-center gap-1.5 px-1">
                <span className={`w-2 h-2 rounded-full ${gm.dot}`} />
                <p className={`text-xs font-bold ${gm.badgeText}`}>{gm.label}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map((row, i) => (
                  <MasterTableRow key={i} row={row} onOpen={onOpenProperty} />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {Array.isArray(general.localbirdGuias) && general.localbirdGuias.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Guías de Localbird por zona</p>
          <p className="text-xs text-slate-400 mt-0.5">Toca el nombre para copiar el link y pegarlo en el mensaje al huésped.</p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {general.localbirdGuias.map((g) => (
              <BotonEnlace key={g.id || g.url} etiqueta={g.nombre} url={g.url} Icono={Compass} gradiente="bg-[#af52de]" copiar />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}


/* ============================================================================
   ADMIN — agregar/editar propiedades sin tocar código. Lee y escribe contra
   el backend del bot (FastAPI en Railway), que a su vez guarda en Supabase,
   reindexa embeddings para el bot, y dispara un redeploy automático del sitio
   (Vercel Deploy Hook) para que propiedades.json quede al día.
   ============================================================================ */

function useAdminKey() {
  const [key, setKey] = useState(() => localStorage.getItem("zafiro_admin_key") || "");
  const guardar = (v) => {
    setKey(v);
    localStorage.setItem("zafiro_admin_key", v);
  };
  return [key, guardar];
}

async function adminFetch(path, adminKey, options = {}) {
  const resp = await fetch(`${BOT_API_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Key": adminKey,
      ...(options.headers || {}),
    },
  });
  if (!resp.ok) {
    let detalle = resp.statusText;
    try {
      const data = await resp.json();
      detalle = data.detail || detalle;
      // El backend a veces responde detail = {mensaje, errores: [...]} (ej. catálogo de cercanías inválido).
      if (detalle && typeof detalle === "object") {
        const lista = Array.isArray(detalle.errores) ? ` — ${detalle.errores.slice(0, 5).join("; ")}` : "";
        detalle = `${detalle.mensaje || "Solicitud inválida"}${lista}`;
      }
    } catch {}
    throw new Error(`${resp.status}: ${detalle}`);
  }
  if (resp.status === 204) return null;
  return resp.json();
}

function AdminKeyGate({ adminKey, onSave, children }) {
  const [input, setInput] = useState(adminKey);
  if (adminKey) return children;
  return (
    <div className="max-w-sm mx-auto mt-10 rounded-2xl border border-slate-200 bg-white p-5">
      <p className="text-sm font-semibold text-slate-800 mb-2">Clave de administrador</p>
      <p className="text-xs text-slate-500 mb-3">Se guarda solo en este navegador.</p>
      <input
        type="password"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder="Admin key"
        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm mb-3"
      />
      <button
        onClick={() => onSave(input)}
        disabled={!input.trim()}
        className="w-full rounded-lg bg-blue-900 text-white text-sm font-semibold py-2 disabled:opacity-40"
      >
        Continuar
      </button>
    </div>
  );
}

function ListaConEdicion({ items, renderLabel, onEdit, onDelete, addLabel, onAdd }) {
  // onDelete es opcional: sin él no se muestra el botón de borrar (así no se borra nada por error).
  return (
    <div className="space-y-2">
      {items.map((it) => (
        <div key={it.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
          <div className="min-w-0 flex-1">{renderLabel(it)}</div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={() => onEdit(it)} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100">
              <Pencil size={15} />
            </button>
            {onDelete && (
              <button onClick={() => onDelete(it)} className="w-8 h-8 rounded-lg flex items-center justify-center text-red-600 hover:bg-red-50">
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
      ))}
      <button onClick={onAdd} className="w-full rounded-xl border border-dashed border-slate-300 py-2.5 text-sm text-slate-500 hover:border-blue-800 hover:text-blue-900 flex items-center justify-center gap-1.5">
        <Plus size={15} /> {addLabel}
      </button>
    </div>
  );
}

function PairListEditor({ pares, onChange, placeholderA = "Etiqueta", placeholderB = "Valor" }) {
  const set = (i, idx, v) => {
    const copia = pares.map((p) => [...p]);
    copia[i][idx] = v;
    onChange(copia);
  };
  const quitar = (i) => onChange(pares.filter((_, j) => j !== i));
  const agregar = () => onChange([...pares, ["", ""]]);
  return (
    <div className="space-y-1.5">
      {pares.map((p, i) => (
        <div key={i} className="flex gap-1.5">
          <input value={p[0]} onChange={(e) => set(i, 0, e.target.value)} placeholder={placeholderA}
            className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <input value={p[1]} onChange={(e) => set(i, 1, e.target.value)} placeholder={placeholderB}
            className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <button onClick={() => quitar(i)} className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-red-600 hover:bg-red-50">
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button onClick={agregar} className="text-xs text-blue-900 font-medium flex items-center gap-1">
        <Plus size={13} /> Agregar fila
      </button>
    </div>
  );
}

function StringListEditor({ items, onChange, placeholder = "Texto" }) {
  const set = (i, v) => onChange(items.map((it, j) => (j === i ? v : it)));
  const quitar = (i) => onChange(items.filter((_, j) => j !== i));
  const agregar = () => onChange([...items, ""]);
  return (
    <div className="space-y-1.5">
      {items.map((it, i) => (
        <div key={i} className="flex gap-1.5">
          <textarea value={it} onChange={(e) => set(i, e.target.value)} placeholder={placeholder} rows={2}
            className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <button onClick={() => quitar(i)} className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-red-600 hover:bg-red-50">
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <button onClick={agregar} className="text-xs text-blue-900 font-medium flex items-center gap-1">
        <Plus size={13} /> Agregar
      </button>
    </div>
  );
}

const PROPERTY_VACIA = {
  id: "", name: "", group: "sanjose", zone: "", owner: "",
  requisitosCheckIn: { resumen: "", detalle: "", link: "", linkLabel: "" },
  quickInfo: [], rules: [], camposPersonalizados: {},
  units: [], messages: [],
};

function RevisarGuiaPanel({ propertyId, adminKey, urlGuia }) {
  const [comparacion, setComparacion] = useState(null);
  const [guia, setGuia] = useState(null);
  const [seleccionados, setSeleccionados] = useState({});
  const [cargando, setCargando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const revisar = async () => {
    setCargando(true);
    setError("");
    setAviso("");
    try {
      const r = await adminFetch("/admin/previsualizar-guia", adminKey, {
        method: "POST",
        body: JSON.stringify({ url: urlGuia, property_id: propertyId }),
      });
      setGuia(r.guia);
      setComparacion(r.comparacion || []);
      setSeleccionados({});
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  const aplicar = async () => {
    const campos = {};
    Object.keys(seleccionados).forEach((campo) => {
      if (seleccionados[campo] && guia && guia[campo] !== undefined) campos[campo] = guia[campo];
    });
    if (Object.keys(campos).length === 0) return;
    setAplicando(true);
    setError("");
    try {
      await adminFetch(`/admin/aplicar-cambios-guia/${propertyId}`, adminKey, {
        method: "POST", body: JSON.stringify({ campos }),
      });
      setAviso("Cambios guardados y reindexados para el bot.");
      setComparacion(null);
      setSeleccionados({});
    } catch (e) {
      setError(e.message);
    } finally {
      setAplicando(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Guía pública externa (guia.zafiropm.com)</p>
      <p className="text-xs text-slate-400">Compara contra lo ya cargado — nada se cambia hasta que elijas qué aceptar.</p>
      <button onClick={revisar} disabled={cargando}
        className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 disabled:opacity-40 flex items-center gap-1.5">
        <RefreshCw size={14} className={cargando ? "animate-spin" : ""} />
        {cargando ? "Revisando…" : "Revisar guía pública"}
      </button>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {aviso && <p className="text-xs text-emerald-700">{aviso}</p>}

      {comparacion && comparacion.length === 0 && (
        <p className="text-xs text-slate-400">No se encontró nada en la guía para comparar.</p>
      )}

      {comparacion && comparacion.length > 0 && (
        <div className="space-y-2">
          {comparacion.map((fila) => (
            <div key={fila.campo} className={`rounded-lg border p-2.5 text-xs ${fila.hay_diferencia ? "border-amber-300 bg-amber-50" : "border-slate-100"}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-700">
                  {fila.etiqueta}
                  {fila.hay_diferencia === true && <span className="ml-1.5 text-amber-700">· diferente</span>}
                  {fila.hay_diferencia === false && <span className="ml-1.5 text-slate-400">· igual</span>}
                </p>
                {fila.aplicable && (
                  <label className="flex items-center gap-1.5 text-slate-600 shrink-0">
                    <input type="checkbox" checked={!!seleccionados[fila.campo]}
                      onChange={(e) => setSeleccionados((s) => ({ ...s, [fila.campo]: e.target.checked }))} />
                    Usar este valor
                  </label>
                )}
              </div>
              <p className="text-slate-500 mt-1 whitespace-pre-line"><span className="font-medium">Actual:</span> {fila.valor_actual || "(no cargado)"}</p>
              <p className="text-slate-700 mt-0.5 whitespace-pre-line"><span className="font-medium">Guía:</span> {fila.valor_guia}</p>
              {fila.nota && <p className="text-slate-400 italic mt-1">{fila.nota}</p>}
            </div>
          ))}
          <button onClick={aplicar} disabled={aplicando || !Object.values(seleccionados).some(Boolean)}
            className="w-full rounded-lg bg-blue-900 text-white text-sm font-semibold py-2 disabled:opacity-40">
            {aplicando ? "Aplicando…" : "Aplicar cambios seleccionados"}
          </button>
        </div>
      )}
    </div>
  );
}

function MessageListEditor({ items, onChange }) {
  const set = (i, campo, v) => onChange(items.map((it, j) => (j === i ? { ...it, [campo]: v } : it)));
  const quitar = (i) => onChange(items.filter((_, j) => j !== i));
  const agregar = () => onChange([...items, { id: `msg-${Date.now()}`, title: "", body: "" }]);
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={it.id || i} className="rounded-lg border border-slate-200 p-2 space-y-1.5">
          <div className="flex gap-1.5">
            <input value={it.title || ""} onChange={(e) => set(i, "title", e.target.value)} placeholder="Título del mensaje"
              className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
            <button onClick={() => quitar(i)} className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-red-600 hover:bg-red-50">
              <Trash2 size={14} />
            </button>
          </div>
          <textarea value={it.body || ""} onChange={(e) => set(i, "body", e.target.value)} placeholder="Contenido del mensaje" rows={4}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </div>
      ))}
      <button onClick={agregar} className="text-xs text-blue-900 font-medium flex items-center gap-1">
        <Plus size={13} /> Agregar mensaje
      </button>
    </div>
  );
}

// Mismo criterio que completitud.py del bot (lista de propiedades de Admin),
// pero calculado en vivo sobre lo que se está editando. Si se cambia uno,
// hay que cambiar el otro.
function _utilDato(v) {
  if (v === null || v === undefined) return false;
  return !["", "no", "n/a", "na", "-", "none"].includes(String(v).trim().toLowerCase());
}

function evaluarCompletitud(prop) {
  const avisos = []; // { texto, unidad } — unidad es el id de la unidad o null
  const add = (texto, unidad = null) => avisos.push({ texto, unidad });
  if (!_utilDato(prop.zone)) add("Falta la zona/dirección de la propiedad.");
  if (!(_utilDato(prop.guiaDigital?.comoLlegar) || _utilDato(prop.requisitosCheckIn?.detalle))) add("Falta información de cómo llegar.");
  const quick = prop.quickInfo || [];
  const horaConLabel = (...palabras) => quick.some((p) => Array.isArray(p) && p.length >= 2 && palabras.every((w) => String(p[0]).toLowerCase().includes(w)) && _utilDato(p[1]));
  if (!horaConLabel("check", "in")) add("Falta el horario de check-in.");
  if (!horaConLabel("check", "out")) add("Falta el horario de check-out.");
  if (!(_utilDato((prop.rules || []).join("; ")) || _utilDato(((prop.publicInfo || {}).rules || []).join("; ")))) add("Faltan las reglas de la casa.");
  const unidades = prop.units || [];
  if (!unidades.length) add("No tiene ninguna unidad cargada.");
  const palabrasAcceso = ["codigo", "código", "llave", "keypad", "touch pad", "acceso", "lock"];
  unidades.forEach((u) => {
    const nombre = u.name || u.id || "unidad sin nombre";
    const extra = u.extra || [];
    let checkinU = u.checkin || [];
    if (!Array.isArray(checkinU)) checkinU = [checkinU];
    if (!checkinU.some((m) => String((m || {}).title || "").toLowerCase().includes("datos de ingreso"))) add(`${nombre}: falta el mensaje de datos de ingreso.`, u.id);
    if (!extra.some((p) => Array.isArray(p) && p.length >= 2 && String(p[0]).toLowerCase().includes("wifi") && _utilDato(p[1]))) add(`${nombre}: falta wifi.`, u.id);
    const tieneAcceso = _utilDato(u.accessCode) || extra.some((p) => Array.isArray(p) && p.length >= 2 && palabrasAcceso.some((w) => String(p[0]).toLowerCase().includes(w)) && _utilDato(p[1]));
    if (!tieneAcceso) add(`${nombre}: falta método de acceso/código.`, u.id);
    if (!_utilDato(u.pax)) add(`${nombre}: falta capacidad (pax).`, u.id);
    const l = u.listing || {};
    if (!(_utilDato(l.title) || _utilDato(l.airbnbTitle))) add(`${nombre}: falta el título real del anuncio de Airbnb.`, u.id);
    if (!_utilDato(l.airbnbUrl)) add(`${nombre}: falta el link del anuncio de Airbnb.`, u.id);
    const urlZafiro = String(l.url || "");
    // Las propiedades de San José no tienen ficha en Zafiro PM (reservas.zafiropm.com).
    if (prop.group !== "sanjose" && (!urlZafiro.trim() || urlZafiro.toLowerCase().includes("airbnb."))) add(`${nombre}: falta el link de la ficha en Zafiro PM.`, u.id);
    // Las propiedades de San José, por ahora, no tienen Guía Huésped Zafiro.
    if (prop.group !== "sanjose" && !(_utilDato(u.guiaDigital?.url) || _utilDato(prop.guiaDigital?.url))) add(`${nombre}: falta la guía de huéspedes (auditoria.zafiropm.com).`, u.id);
    if (!(_utilDato(l.beds) || _utilDato(l.bedrooms))) add(`${nombre}: falta la cantidad de camas/habitaciones.`, u.id);
    if (!_utilDato(l.bathrooms)) add(`${nombre}: falta la cantidad de baños.`, u.id);
  });
  return avisos;
}

function CuadroFaltantes({ avisos }) {
  if (!avisos.length) {
    return <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">✓ No falta ningún dato importante.</div>;
  }
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
      <p className="text-sm font-semibold text-red-700">⚠ {avisos.length} dato{avisos.length === 1 ? "" : "s"} importante{avisos.length === 1 ? "" : "s"} faltante{avisos.length === 1 ? "" : "s"} (se actualiza mientras escribís)</p>
      <ul className="mt-1 space-y-0.5">
        {avisos.map((a, i) => <li key={i} className="text-xs text-red-600">• {a.texto}</li>)}
      </ul>
    </div>
  );
}

// Rellena SOLO lo que está vacío en la ficha de una unidad con lo que dice su
// anuncio de Airbnb (d = respuesta de /admin/revision/leer-anuncio). Nunca
// cambia un dato que ya tenga valor. Fotos: con 3 o más la ficha ya está bien;
// si tiene menos, se suman las primeras del anuncio hasta MAX_FOTOS_AIRBNB.
const MAX_FOTOS_AIRBNB = 10;
const MIN_FOTOS_FICHA = 3;
function _rellenarDesdeAnuncio(unidad, d) {
  const l = unidad.listing || {};
  const vacio = (v) => v === undefined || v === null || v === "";
  const nuevo = { ...l };
  const llenados = [];
  const poner = (campo, valor, etiqueta) => { if (!vacio(valor) && vacio(l[campo])) { nuevo[campo] = valor; llenados.push(etiqueta); } };
  poner("title", d.titulo, "título");
  poner("guests", d.capacidad, "huéspedes");
  poner("bedrooms", d.habitaciones, "habitaciones");
  poner("beds", d.camas, "camas");
  poner("bathrooms", d.banos, "baños");
  if ((l.images || []).length < MIN_FOTOS_FICHA && (d.fotos_urls || []).length) {
    const actuales = l.images || [];
    const base = (u) => String(u).split("?")[0];
    const extra = d.fotos_urls.filter((u) => !actuales.some((a) => base(a) === base(u))).slice(0, MAX_FOTOS_AIRBNB - actuales.length);
    if (extra.length) { nuevo.images = [...actuales, ...extra]; llenados.push(`${extra.length} fotos`); }
  }
  const resultado = { ...unidad, listing: nuevo };
  if (vacio(unidad.pax) && !vacio(d.capacidad)) { resultado.pax = String(d.capacidad); llenados.push("capacidad"); }
  return { unidad: resultado, llenados };
}

// Secciones del formulario de Admin: agrupan por tipo de información y cada
// una lleva su propio tono de azul (borde de la sección y de sus fichas).
// Apariencia (estilo iOS): automática según el dispositivo, o fija clara/oscura.
// El modo se guarda en localStorage y se avisa por evento a todos los controles.
function useTema() {
  const leer = () => { try { return localStorage.getItem("sofia-tema") || "auto"; } catch { return "auto"; } };
  const sistemaOscuro = () => typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const [modo, setModoEstado] = useState(leer);
  const [oscuroSistema, setOscuroSistema] = useState(sistemaOscuro);
  useEffect(() => {
    const alCambiar = () => setModoEstado(leer());
    window.addEventListener("sofia-tema", alCambiar);
    const mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const alSistema = () => setOscuroSistema(!!(mq && mq.matches));
    if (mq) mq.addEventListener("change", alSistema);
    return () => { window.removeEventListener("sofia-tema", alCambiar); if (mq) mq.removeEventListener("change", alSistema); };
  }, []);
  const setModo = (m) => {
    try { m === "auto" ? localStorage.removeItem("sofia-tema") : localStorage.setItem("sofia-tema", m); } catch { /* sin storage */ }
    if (m === "auto") document.documentElement.removeAttribute("data-tema");
    else document.documentElement.setAttribute("data-tema", m);
    window.dispatchEvent(new Event("sofia-tema"));
  };
  const oscuro = modo === "oscuro" || (modo === "auto" && oscuroSistema);
  return { modo, oscuro, setModo };
}

function SelectorApariencia() {
  const { modo, setModo } = useTema();
  const opciones = [["auto", "Automático"], ["claro", "Claro"], ["oscuro", "Oscuro"]];
  return (
    <div className="px-3 pb-2 pt-1">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Apariencia</p>
      <div role="group" aria-label="Apariencia" className="flex rounded-[10px] bg-slate-100 p-0.5">
        {opciones.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={modo === id}
            onClick={() => setModo(id)}
            className={`flex-1 rounded-[8px] py-1.5 text-[13px] font-medium ${modo === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Botón sol/luna de la barra superior: muestra la luna en modo oscuro y el sol
// en modo claro; al tocarlo cambia al otro tono.
function BotonTema() {
  const { oscuro, setModo } = useTema();
  return (
    <button
      type="button"
      onClick={() => setModo(oscuro ? "claro" : "oscuro")}
      aria-label={oscuro ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      title={oscuro ? "Modo oscuro (tocar para claro)" : "Modo claro (tocar para oscuro)"}
      className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-blue-900 bg-slate-100 active:bg-slate-200 lg:ml-auto"
    >
      {oscuro ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}

function SeccionAdmin({ tono, titulo, descripcion, children }) {
  return (
    <section className="seccion-admin space-y-3 rounded-3xl p-3" style={{ "--tono": tono, background: `color-mix(in srgb, ${tono} 9%, transparent)` }}>
      <div className="px-1 pt-1">
        <p className="text-sm font-bold" style={{ color: tono }}>{titulo}</p>
        {descripcion && <p className="text-[11px] text-slate-400 mt-0.5">{descripcion}</p>}
      </div>
      {children}
    </section>
  );
}

function GrupoUnidad({ tono, titulo, children }) {
  return (
    <div className="space-y-3 pt-3 border-t border-slate-100 pl-3" style={{ borderLeft: `3px solid ${tono}` }}>
      <p className="text-xs font-bold uppercase tracking-wide" style={{ color: tono }}>{titulo}</p>
      {children}
    </div>
  );
}

function UnitEditCard({ unidad, onChange, onEliminar, camposUnidad, avisos = [], adminKey }) {
  const [leyendo, setLeyendo] = useState(false);
  const [aviso, setAviso] = useState("");
  const completarDesdeAirbnb = async () => {
    const url = (unidad.listing?.airbnbUrl || "").trim();
    if (!url) { setAviso("Primero pegá el link de Airbnb de esta unidad."); return; }
    setLeyendo(true);
    setAviso("");
    try {
      const d = await adminFetch("/admin/revision/leer-anuncio", adminKey, { method: "POST", body: JSON.stringify({ url }) });
      const { unidad: nueva, llenados } = _rellenarDesdeAnuncio(unidad, d);
      onChange(nueva);
      setAviso(llenados.length ? `Se completó desde Airbnb: ${llenados.join(", ")}. Revisalo y guardá.` : "No había nada vacío que completar.");
    } catch (e) {
      setAviso(`No se pudo leer el anuncio (${e.message}).`);
    } finally {
      setLeyendo(false);
    }
  };
  const set = (campo, v) => onChange({ ...unidad, [campo]: v });
  const setListing = (campo, v) => onChange({ ...unidad, listing: { ...(unidad.listing || {}), [campo]: v } });
  const setEnlace = (campo, v) => onChange({ ...unidad, enlaces: { ...(unidad.enlaces || {}), [campo]: v } });
  const setGuia = (campo, v) => onChange({ ...unidad, guiaDigital: { ...(unidad.guiaDigital || {}), [campo]: v } });
  const setCampoPersonalizado = (id, v) =>
    onChange({ ...unidad, camposPersonalizados: { ...(unidad.camposPersonalizados || {}), [id]: v } });

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <input value={unidad.name || ""} onChange={(e) => set("name", e.target.value)} placeholder="Nombre de la unidad (ej. Praia 41)"
          className="flex-1 min-w-0 font-semibold text-sm text-slate-800 rounded-lg border border-slate-300 px-2.5 py-1.5" />
        <button onClick={onEliminar} className="shrink-0 text-red-600 hover:bg-red-50 rounded-lg w-9 h-9 flex items-center justify-center">
          <Trash2 size={16} />
        </button>
      </div>
      {avisos.length > 0 && (
        <ul className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 space-y-0.5">
          {avisos.map((t, i) => <li key={i} className="text-xs text-red-600">• {t.replace(/^[^:]*: /, "")}</li>)}
        </ul>
      )}

      <GrupoUnidad tono="#3b82f6" titulo="Datos y acceso">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-slate-500">Número / identificador
          <input value={unidad.num || ""} onChange={(e) => set("num", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-slate-500">Capacidad (personas)
          <input value={unidad.pax || ""} onChange={(e) => set("pax", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-slate-500">Parqueo
          <input value={unidad.parqueo || ""} onChange={(e) => set("parqueo", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-slate-500">Código de acceso
          <input value={unidad.accessCode || ""} onChange={(e) => set("accessCode", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-slate-500">App de ingreso
          <input value={unidad.app || ""} onChange={(e) => set("app", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </label>
        <label className="text-xs text-slate-500">WhatsApp de seguridad
          <input value={unidad.whatsapp || ""} onChange={(e) => set("whatsapp", e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </label>
      </div>

      <details className="pt-2 border-t border-slate-100">
        <summary className="text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer">WiFi y otros datos</summary>
        <div className="mt-2"><PairListEditor pares={unidad.extra || []} onChange={(v) => set("extra", v)} placeholderA="ej. WiFi" placeholderB="ej. red / contraseña" /></div>
      </details>

      <details className="pt-2 border-t border-slate-100">
        <summary className="text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer">Habitaciones</summary>
        <div className="mt-2"><StringListEditor items={unidad.rooms || []} onChange={(v) => set("rooms", v)} placeholder="ej. Habitación 1: cama king" /></div>
      </details>

      </GrupoUnidad>
      <GrupoUnidad tono="#0ea5e9" titulo="Enlaces y guía">
      <details open className="pt-2 border-t border-slate-100">
        <summary className="text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer">Enlaces de la unidad (botones)</summary>
        <div className="mt-2 grid gap-2">
          {[
            ["Link de Airbnb", unidad.listing?.airbnbUrl, (v) => setListing("airbnbUrl", v)],
            ["Link de Zafiro PM", unidad.listing?.url, (v) => setListing("url", v)],
            ["Link de la Guía Huésped Zafiro", unidad.guiaDigital?.url, (v) => setGuia("url", v)],
            ["Link de Google Maps", unidad.enlaces?.googleMaps, (v) => setEnlace("googleMaps", v)],
            ["Link de Waze", unidad.enlaces?.waze, (v) => setEnlace("waze", v)],
            ["Link de Localbird", unidad.enlaces?.localbird, (v) => setEnlace("localbird", v)],
          ].map(([etiqueta, valor, guardar]) => (
            <label key={etiqueta} className="block text-xs text-slate-500">
              {etiqueta}
              <input value={valor || ""} onChange={(e) => guardar(e.target.value)} placeholder="https://..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
            </label>
          ))}
        </div>
              <div className="mt-2 flex items-center gap-2 flex-wrap">
          <button type="button" onClick={completarDesdeAirbnb} disabled={leyendo}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 text-xs font-medium text-blue-900 px-2.5 py-1.5 disabled:opacity-50">
            <RefreshCw size={12} className={leyendo ? "animate-spin" : ""} /> {leyendo ? "Leyendo anuncio…" : "Completar desde Airbnb"}
          </button>
          {aviso && <span className="text-[11px] text-slate-500">{aviso}</span>}
        </div>
      </details>

      <details className="pt-2 border-t border-slate-100">
        <summary className="text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer">Guía Huésped Zafiro: cómo llegar y nota</summary>
        <div className="mt-2 space-y-1.5">
          <input value={unidad.guiaDigital?.comoLlegar || ""} onChange={(e) => setGuia("comoLlegar", e.target.value)} placeholder="Cómo llegar"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <textarea value={unidad.guiaDigital?.nota || ""} onChange={(e) => setGuia("nota", e.target.value)} placeholder="Nota sobre esta guía" rows={2}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
        </div>
      </details>

      </GrupoUnidad>
      <GrupoUnidad tono="#06b6d4" titulo="Anuncio público">
      <details className="pt-2 border-t border-slate-100">
        <summary className="text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer">Ficha pública (listing)</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={unidad.listing?.title || ""} onChange={(e) => setListing("title", e.target.value)} placeholder="Título del listing"
            className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <input value={unidad.listing?.guests ?? ""} onChange={(e) => setListing("guests", e.target.value)} placeholder="Huéspedes"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <input value={unidad.listing?.bedrooms ?? ""} onChange={(e) => setListing("bedrooms", e.target.value)} placeholder="Habitaciones"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <input value={unidad.listing?.beds ?? ""} onChange={(e) => setListing("beds", e.target.value)} placeholder="Camas"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <input value={unidad.listing?.bathrooms ?? ""} onChange={(e) => setListing("bathrooms", e.target.value)} placeholder="Baños"
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <textarea value={unidad.listing?.description || ""} onChange={(e) => setListing("description", e.target.value)} placeholder="Descripción" rows={3}
            className="sm:col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <div className="sm:col-span-2">
            <p className="text-xs text-slate-500 mb-1">Fotos (URLs)</p>
            <StringListEditor items={unidad.listing?.images || []} onChange={(v) => setListing("images", v)} placeholder="https://..." />
          </div>
        </div>
      </details>

      <label className="block text-xs text-slate-500 pt-2 border-t border-slate-100">
        Destacados de marketing de esta unidad (Sofía los usa para sonar más cálida y vender la unidad)
        <textarea
          value={unidad.destacadosMarketing || ""}
          onChange={(e) => set("destacadosMarketing", e.target.value)}
          placeholder="ej. Vista despejada a la ciudad desde el piso 14, a pasos del Parque Francia y de los mejores restaurantes de Barrio Escalante."
          rows={3}
          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
        />
        <p className="text-[11px] text-slate-400 mt-1">
          Solo datos reales (vista, ambiente, cercanías, acabados) — Sofía nunca inventa lo que no esté acá.
        </p>
      </label>

      </GrupoUnidad>
      <GrupoUnidad tono="#a5b4fc" titulo="Mensajes y conocimiento de Sofía">
      <details className="pt-2 border-t border-slate-100">
        <summary className="text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer">Mensajes de check-in de esta unidad</summary>
        <div className="mt-2"><MessageListEditor items={unidad.checkin || []} onChange={(v) => set("checkin", v)} /></div>
      </details>

      <InventarioEditor value={unidad.inventario} onChange={(v) => set("inventario", v)} />
      <VaciosResueltosEditor value={unidad.vaciosResueltos} onChange={(v) => set("vaciosResueltos", v)} titulo="Preguntas de huéspedes ya resueltas de esta unidad (Sofía las usa para responder)" />

      </GrupoUnidad>
      <GrupoUnidad tono="#94a3b8" titulo="Interno">
      <div className="space-y-2 pt-2 border-t border-slate-100">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Chats de Telegram para reportes automáticos</p>
        <p className="text-[11px] text-slate-400">
          Si queda vacío, ese tipo de reporte de esta unidad usa el chat de la propiedad (si hay uno) o sigue
          el camino normal por WhatsApp.
        </p>
        {[
          ["telegram_chat_mantenimiento", "Mantenimiento"],
          ["telegram_chat_limpieza", "Limpieza"],
          ["telegram_chat_administrativo", "Administrativo"],
        ].map(([clave, etiqueta]) => (
          <label key={clave} className="block text-xs text-slate-500">
            {etiqueta}
            <input
              value={(unidad.camposPersonalizados || {})[clave] || ""}
              onChange={(e) => setCampoPersonalizado(clave, e.target.value)}
              placeholder="ej. -1001234567890"
              className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </label>
        ))}
      </div>

      {camposUnidad.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Campos personalizados de esta unidad</p>
          {camposUnidad.map((c) => (
            <label key={c.id} className="block text-xs text-slate-500">
              {c.etiqueta}
              <input
                value={(unidad.camposPersonalizados || {})[c.id] || ""}
                onChange={(e) => setCampoPersonalizado(c.id, e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
            </label>
          ))}
        </div>
      )}

      <label className="block text-xs text-slate-500 pt-2 border-t border-slate-100">
        Nota interna de esta unidad (nunca se le muestra al huésped)
        <textarea value={unidad.note || ""} onChange={(e) => set("note", e.target.value)} rows={2}
          className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
      </label>

      </GrupoUnidad>
    </div>
  );
}

function UnitsEditor({ unidades, onChange, camposUnidad, avisos = [], adminKey }) {
  const actualizar = (i, nueva) => onChange(unidades.map((u, j) => (j === i ? nueva : u)));
  const eliminar = (i) => {
    if (!confirm("¿Eliminar esta unidad del formulario?")) return;
    onChange(unidades.filter((_, j) => j !== i));
  };
  const agregar = () => onChange([...unidades, { id: `unidad-${Date.now()}`, name: "", num: "", pax: "" }]);

  return (
    <div className="space-y-3">
      {unidades.map((u, i) => (
        <UnitEditCard key={u.id || i} unidad={u} onChange={(n) => actualizar(i, n)} onEliminar={() => eliminar(i)} camposUnidad={camposUnidad} adminKey={adminKey} avisos={avisos.filter((a) => a.unidad === u.id).map((a) => a.texto)} />
      ))}
      <button onClick={agregar} className="w-full rounded-xl border border-dashed border-slate-300 py-2.5 text-sm text-slate-500 hover:border-blue-800 hover:text-blue-900 flex items-center justify-center gap-1.5">
        <Plus size={15} /> Agregar unidad (casa/apartamento)
      </button>
    </div>
  );
}

function VaciosResueltosCard({ property }) {
  const filas = [];
  (property.vaciosResueltos || []).forEach((v) => filas.push({ donde: "Toda la propiedad", ...v }));
  (property.units || []).forEach((u) => {
    (u.vaciosResueltos || []).forEach((v) => filas.push({ donde: `${u.name}${u.num ? ` · ${u.num}` : ""}`, ...v }));
  });
  if (!filas.length) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Preguntas de huéspedes ya resueltas</p>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        {filas.map((v, i) => (
          <div key={i} className="text-sm text-slate-700 border-b border-slate-100 last:border-0 pb-2 last:pb-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{v.donde}</p>
            <p className="mt-0.5 whitespace-pre-line"><span className="font-semibold">Pregunta:</span> <Highlight text={v.pregunta || ""} /></p>
            <p className="mt-0.5 whitespace-pre-line"><span className="font-semibold">Respuesta:</span> <Highlight text={v.respuesta || ""} /></p>
          </div>
        ))}
      </div>
    </div>
  );
}

function VaciosResueltosEditor({ value, onChange, titulo }) {
  const lista = value || [];
  const set = (i, campo, v) => onChange(lista.map((x, j) => (j === i ? { ...x, [campo]: v } : x)));
  const quitar = (i) => onChange(lista.filter((_, j) => j !== i));
  const agregar = () => onChange([...lista, { pregunta: "", respuesta: "" }]);
  return (
    <div className="space-y-2 pt-2 border-t border-slate-100">
      <p className="text-xs text-slate-500">{titulo}</p>
      {lista.map((v, i) => (
        <div key={v.id || i} className="rounded-lg border border-slate-200 p-2 space-y-1.5">
          <textarea value={v.pregunta || ""} onChange={(e) => set(i, "pregunta", e.target.value)} rows={2} placeholder="Pregunta del huésped"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <textarea value={v.respuesta || ""} onChange={(e) => set(i, "respuesta", e.target.value)} rows={2} placeholder="Respuesta del equipo"
            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm" />
          <button type="button" onClick={() => quitar(i)} className="text-xs text-red-600 flex items-center gap-1"><Trash2 size={13} /> Quitar</button>
        </div>
      ))}
      <button type="button" onClick={agregar} className="text-xs text-blue-900 font-medium flex items-center gap-1"><Plus size={13} /> Agregar pregunta resuelta</button>
    </div>
  );
}

function MercadeoCard({ texto }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    await copiarTexto(texto);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1800);
  };
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">Mensaje de mercadeo · consultas antes de reservar</p>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-sm text-slate-700 whitespace-pre-line">{texto}</p>
        <button type="button" onClick={copiar}
          className="rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white">
          {copiado ? "¡Copiado!" : "Copiar mensaje"}
        </button>
      </div>
    </div>
  );
}

function PropertyForm({ propiedadInicial, esNueva, camposPersonalizados, onGuardar, onCancelar, guardando, error, adminKey }) {
  const base = propiedadInicial || PROPERTY_VACIA;
  const [form, setForm] = useState({
    id: base.id || "", name: base.name || "", group: base.group || "sanjose",
    zone: base.zone || "", owner: base.owner || "",
    requisitosCheckIn: base.requisitosCheckIn || { resumen: "", detalle: "", link: "", linkLabel: "" },
    quickInfo: base.quickInfo || [], rules: base.rules || [],
    camposPersonalizados: base.camposPersonalizados || {},
    mercadeo: base.mercadeo || "",
    vaciosResueltos: base.vaciosResueltos || [],
  });
  const [units, setUnits] = useState(ordenarUnidades(base.units || []));
  const [messages, setMessages] = useState(base.messages || []);
  const [publicInfo, setPublicInfo] = useState(base.publicInfo || { rules: [], amenities: [], nearby: [] });
  const [localExperiences, setLocalExperiences] = useState(base.localExperiences || { url: "", resumen: "", categorias: [], destacados: [] });
  const [correoTemplate, setCorreoTemplate] = useState(base.correoTemplate || { title: "", body: "" });
  const [guiaDigitalProp, setGuiaDigitalProp] = useState(base.guiaDigital || { url: "", nota: "", comoLlegar: "" });
  const [notaInterna, setNotaInterna] = useState(base.note || "");
  const [jsonError, setJsonError] = useState("");

  const faltantes = useMemo(() => evaluarCompletitud({
    group: form.group, zone: form.zone, guiaDigital: guiaDigitalProp, requisitosCheckIn: form.requisitosCheckIn,
    quickInfo: form.quickInfo, rules: form.rules, publicInfo, units,
  }), [form.group, form.zone, guiaDigitalProp, form.requisitosCheckIn, form.quickInfo, form.rules, publicInfo, units]);
  const camposUnidad = camposPersonalizados.filter((c) => c.nivel === "unidad");
  const camposPropiedad = camposPersonalizados.filter((c) => c.nivel !== "unidad");

  const set = (campo, v) => setForm((f) => ({ ...f, [campo]: v }));
  const setPublicInfoField = (campo, v) => setPublicInfo((p) => ({ ...p, [campo]: v }));
  const setLocalExpField = (campo, v) => setLocalExperiences((p) => ({ ...p, [campo]: v }));
  const setCorreoField = (campo, v) => setCorreoTemplate((p) => ({ ...p, [campo]: v }));
  const setGuiaPropField = (campo, v) => setGuiaDigitalProp((p) => ({ ...p, [campo]: v }));

  const submit = () => {
    setJsonError("");
    if (!form.id.trim() || !form.name.trim()) {
      setJsonError("id y nombre son obligatorios.");
      return;
    }
    const tieneLocalExp = localExperiences.url || localExperiences.resumen || (localExperiences.categorias || []).length || (localExperiences.destacados || []).length;
    const tieneCorreo = correoTemplate.title || correoTemplate.body;
    const tieneGuia = guiaDigitalProp.url || guiaDigitalProp.nota || guiaDigitalProp.comoLlegar;

    onGuardar({
      ...form, units, messages,
      mercadeo: form.mercadeo.trim() || undefined,
      vaciosResueltos: form.vaciosResueltos.length ? form.vaciosResueltos : undefined,
      publicInfo,
      localExperiences: tieneLocalExp ? localExperiences : undefined,
      correoTemplate: tieneCorreo ? correoTemplate : undefined,
      guiaDigital: tieneGuia ? guiaDigitalProp : undefined,
      note: notaInterna || undefined,
      // Lo calcula el servidor desde el pin; el formulario no lo edita, pero hay que devolverlo
      // o el guardado lo borraría de la propiedad.
      cercanias: base.cercanias || undefined,
    });
  };

  return (
    <div className="space-y-4">
      <CuadroFaltantes avisos={faltantes} />
      <SeccionAdmin tono="#3b82f6" titulo="1 · Datos de la propiedad" descripcion="Identificación y ubicación general.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Datos básicos</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-500">Id (slug único)
            <input value={form.id} disabled={!esNueva} onChange={(e) => set("id", e.target.value.trim())}
              placeholder="ej. casa-nueva"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-400" />
          </label>
          <label className="text-xs text-slate-500">Nombre
            <input value={form.name} onChange={(e) => set("name", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs text-slate-500">Grupo
            <select value={form.group} onChange={(e) => set("group", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="sanjose">San José</option>
              <option value="jaco">Jacó</option>
              <option value="guanacaste">Guanacaste</option>
            </select>
          </label>
          <label className="text-xs text-slate-500">Zona
            <input value={form.zone} onChange={(e) => set("zone", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-xs text-slate-500 sm:col-span-2">Owner
            <input value={form.owner} onChange={(e) => set("owner", e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </label>
        </div>
      </div>

      </SeccionAdmin>
      <SeccionAdmin tono="#0ea5e9" titulo="2 · Llegada, acceso y reglas" descripcion="Lo que el huésped necesita para entrar y convivir.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Requisitos de check-in</p>
        <textarea value={form.requisitosCheckIn.resumen} onChange={(e) => set("requisitosCheckIn", { ...form.requisitosCheckIn, resumen: e.target.value })}
          placeholder="Resumen" rows={2} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <textarea value={form.requisitosCheckIn.detalle} onChange={(e) => set("requisitosCheckIn", { ...form.requisitosCheckIn, detalle: e.target.value })}
          placeholder="Detalle" rows={3} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <div className="grid gap-2 sm:grid-cols-2">
          <input value={form.requisitosCheckIn.link} onChange={(e) => set("requisitosCheckIn", { ...form.requisitosCheckIn, link: e.target.value })}
            placeholder="Link del formulario" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <input value={form.requisitosCheckIn.linkLabel} onChange={(e) => set("requisitosCheckIn", { ...form.requisitosCheckIn, linkLabel: e.target.value })}
            placeholder="Texto del link" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Quick info</p>
        <PairListEditor pares={form.quickInfo} onChange={(v) => set("quickInfo", v)} placeholderA="ej. Check in" placeholderB="ej. 3:00 PM" />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Reglas de la casa</p>
        <StringListEditor items={form.rules} onChange={(v) => set("rules", v)} placeholder="Regla" />
      </div>

      </SeccionAdmin>
      <SeccionAdmin tono="#6366f1" titulo="3 · Unidades" descripcion="Cada casa o apartamento real, con su acceso, enlaces, anuncio y mensajes.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Unidades (casas / apartamentos)</p>
        <p className="text-xs text-slate-400">Cada unidad es una casa o apartamento real dentro de esta propiedad/condominio.</p>
        <UnitsEditor unidades={units} onChange={setUnits} camposUnidad={camposUnidad} avisos={faltantes} adminKey={adminKey} />
      </div>

      </SeccionAdmin>
      <SeccionAdmin tono="#06b6d4" titulo="4 · Mensajes a huéspedes" descripcion="Textos que se envían a los huéspedes.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Mensajes de la propiedad</p>
        <p className="text-xs text-slate-400">Bienvenida, check-out, y otros mensajes generales de toda la propiedad (no de una unidad puntual).</p>
        <MessageListEditor items={messages} onChange={setMessages} />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Plantilla de correo a recepción (interno)</p>
        <input value={correoTemplate.title || ""} onChange={(e) => setCorreoField("title", e.target.value)} placeholder="Asunto"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <textarea value={correoTemplate.body || ""} onChange={(e) => setCorreoField("body", e.target.value)} placeholder="Cuerpo del correo" rows={4}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <p className="text-xs text-slate-400">En el panel esta plantilla no se muestra completa: cada apartamento tiene selector de check in / check out y el botón «Copiar machote». Podés escribir {"{checkin}"}, {"{checkout}"}, {"{unidad}"} (número del apartamento) y {"{parqueo}"} (campo Parqueo de la unidad); si no, se reescriben las líneas «Check in:» y «Check out:».</p>
      </div>

      </SeccionAdmin>
      <SeccionAdmin tono="#a5b4fc" titulo="5 · Sofía (asistente)" descripcion="Lo que Sofía usa para responder y vender.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Mensaje de mercadeo (consultas antes de reservar)</p>
        <p className="text-xs text-slate-500">Texto genérico de la propiedad, sin cuartos ni capacidades (varían por unidad). Cuando el mensaje de Telegram incluye la palabra "mercadeo", Sofía responde la pregunta y agrega este texto como extra al final.</p>
        <textarea value={form.mercadeo} onChange={(e) => set("mercadeo", e.target.value)}
          rows={10} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <VaciosResueltosEditor value={form.vaciosResueltos} onChange={(v) => set("vaciosResueltos", v)}
          titulo="Preguntas resueltas de toda la propiedad (las de una unidad se editan en la unidad)" />
      </div>

      </SeccionAdmin>
      <SeccionAdmin tono="#7dd3fc" titulo="6 · Guías y contenido público" descripcion="Guía Huésped Zafiro, ficha pública y experiencias.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Guía digital de la propiedad</p>
        <p className="text-xs text-slate-400">Solo si aplica a toda la propiedad y no a una unidad puntual (esas se cargan dentro de cada unidad).</p>
        <input value={guiaDigitalProp.url || ""} onChange={(e) => setGuiaPropField("url", e.target.value)} placeholder="URL de la guía"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <input value={guiaDigitalProp.comoLlegar || ""} onChange={(e) => setGuiaPropField("comoLlegar", e.target.value)} placeholder="Cómo llegar"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <textarea value={guiaDigitalProp.nota || ""} onChange={(e) => setGuiaPropField("nota", e.target.value)} placeholder="Nota" rows={2}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </div>

      {!esNueva && form.camposPersonalizados.link_guia_publica && (
        <RevisarGuiaPanel propertyId={form.id} adminKey={adminKey} urlGuia={form.camposPersonalizados.link_guia_publica} />
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Ficha pública</p>
        <div>
          <p className="text-xs text-slate-500 mb-1">Amenidades</p>
          <StringListEditor items={publicInfo.amenities || []} onChange={(v) => setPublicInfoField("amenities", v)} placeholder="ej. Piscina privada" />
        </div>
        <div className="pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500 mb-1">Reglas (ficha pública)</p>
          <StringListEditor items={publicInfo.rules || []} onChange={(v) => setPublicInfoField("rules", v)} placeholder="Regla" />
        </div>
        <div className="pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500 mb-1">Lugares cercanos</p>
          <PairListEditor
            pares={(publicInfo.nearby || []).map((n) => (typeof n === "object" ? [n.text || "", n.url || ""] : [n, ""]))}
            onChange={(pares) => setPublicInfoField("nearby", pares.map(([text, url]) => ({ text, url })))}
            placeholderA="Descripción" placeholderB="URL (opcional)"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Experiencias locales</p>
        <input value={localExperiences.url || ""} onChange={(e) => setLocalExpField("url", e.target.value)}
          placeholder="Link (ej. LocalBird)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <textarea value={localExperiences.resumen || ""} onChange={(e) => setLocalExpField("resumen", e.target.value)}
          placeholder="Resumen" rows={2} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <div>
          <p className="text-xs text-slate-500 mb-1">Categorías</p>
          <StringListEditor items={localExperiences.categorias || []} onChange={(v) => setLocalExpField("categorias", v)} placeholder="ej. Tours de aventura" />
        </div>
        <div className="pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500 mb-1">Destacados</p>
          <PairListEditor
            pares={(localExperiences.destacados || []).map((d) => [d.nombre || "", d.precio || ""])}
            onChange={(pares) => setLocalExpField("destacados", pares.map(([nombre, precio]) => ({ nombre, precio })))}
            placeholderA="Nombre" placeholderB="Precio (ej. Desde $70)"
          />
        </div>
      </div>

      </SeccionAdmin>
      <SeccionAdmin tono="#94a3b8" titulo="7 · Interno" descripcion="Chats de reportes, campos personalizados y notas. Nunca se muestran al huésped.">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Chats de Telegram para reportes automáticos</p>
        <p className="text-[11px] text-slate-400 -mt-2">
          Se usa como respaldo cuando una unidad puntual no tiene su propio chat configurado. Si queda vacío,
          ese tipo de reporte sigue el camino normal por WhatsApp.
        </p>
        {[
          ["telegram_chat_mantenimiento", "Mantenimiento"],
          ["telegram_chat_limpieza", "Limpieza"],
          ["telegram_chat_administrativo", "Administrativo"],
        ].map(([clave, etiqueta]) => (
          <label key={clave} className="block text-xs text-slate-500">
            {etiqueta}
            <input
              value={form.camposPersonalizados[clave] || ""}
              onChange={(e) => set("camposPersonalizados", { ...form.camposPersonalizados, [clave]: e.target.value })}
              placeholder="ej. -1001234567890"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
        ))}
      </div>

      {camposPropiedad.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Campos personalizados</p>
          {camposPropiedad.map((c) => (
            <label key={c.id} className="block text-xs text-slate-500">
              {c.etiqueta}
              <input
                value={form.camposPersonalizados[c.id] || ""}
                onChange={(e) => set("camposPersonalizados", { ...form.camposPersonalizados, [c.id]: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Nota interna de la propiedad</p>
        <p className="text-xs text-slate-400">Nunca se le muestra al huésped.</p>
        <textarea value={notaInterna} onChange={(e) => setNotaInterna(e.target.value)} rows={3}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </div>


      </SeccionAdmin>
      {(jsonError || error) && (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{jsonError || error}</p>
      )}

      <div className="flex gap-2">
        <button onClick={submit} disabled={guardando}
          className="flex-1 rounded-lg bg-blue-900 text-white text-sm font-semibold py-2.5 flex items-center justify-center gap-1.5 disabled:opacity-50">
          <Save size={15} /> {guardando ? "Guardando…" : "Guardar y publicar"}
        </button>
        <button onClick={onCancelar} className="rounded-lg border border-slate-300 text-sm text-slate-600 px-4">Cancelar</button>
      </div>
    </div>
  );
}

function CamposPersonalizadosPanel({ campos, adminKey, onCambio }) {
  const [abierto, setAbierto] = useState(false);
  const [nuevaEtiqueta, setNuevaEtiqueta] = useState("");
  const [nuevoNivel, setNuevoNivel] = useState("propiedad");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState("");

  const crear = async () => {
    const etiqueta = nuevaEtiqueta.trim();
    if (!etiqueta) return;
    const id = etiqueta.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    setCreando(true);
    setError("");
    try {
      await adminFetch("/admin/campos", adminKey, { method: "POST", body: JSON.stringify({ id, etiqueta, tipo: "texto", nivel: nuevoNivel }) });
      setNuevaEtiqueta("");
      onCambio();
    } catch (e) {
      setError(e.message);
    } finally {
      setCreando(false);
    }
  };

  const eliminar = async (c) => {
    if (!confirm(`¿Eliminar el campo "${c.etiqueta}"? Esto no borra los valores ya guardados en cada propiedad/unidad.`)) return;
    try {
      await adminFetch(`/admin/campos/${c.id}`, adminKey, { method: "DELETE" });
      onCambio();
    } catch (e) {
      setError(e.message);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <button type="button" onClick={() => setAbierto(!abierto)} className="w-full flex items-center justify-between text-left">
        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
          Campos personalizados ({campos.length})
        </span>
        {abierto ? <ChevronUp size={18} className="text-slate-400 shrink-0" /> : <ChevronDown size={18} className="text-slate-400 shrink-0" />}
      </button>
      {abierto && (<>
      <p className="text-xs text-slate-400">
        "Propiedad" agrega el campo una vez por propiedad. "Unidad" agrega el campo a cada casa/apartamento por separado.
      </p>
      {campos.map((c) => (
        <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2">
          <div className="min-w-0 text-sm text-slate-700">
            {c.descripcion ? (
              <>
                <p className="font-semibold">
                  {c.descripcion.propiedad || "Propiedad"}{c.descripcion.unidad ? ` · ${c.descripcion.unidad}` : ""}
                  <span className="font-normal text-slate-400"> ({c.id})</span>
                </p>
                {c.descripcion.pregunta && (
                  <p className="text-xs text-slate-500 mt-0.5 break-words">
                    <span className="font-semibold">Pregunta del huésped:</span> {c.descripcion.pregunta}
                  </p>
                )}
                {c.descripcion.respuesta && (
                  <p className="text-xs text-slate-600 mt-0.5 break-words">
                    <span className="font-semibold">Respuesta guardada:</span> {c.descripcion.respuesta}
                  </p>
                )}
              </>
            ) : (
              <>{c.etiqueta} <span className="text-slate-400">({c.id})</span></>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${c.nivel === "unidad" ? "bg-amber-50 text-amber-700" : "bg-blue-50 text-blue-700"}`}>
              {c.nivel === "unidad" ? "Unidad" : "Propiedad"}
            </span>
            <button onClick={() => eliminar(c)} className="text-red-600 hover:bg-red-50 rounded-lg w-7 h-7 flex items-center justify-center">
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-1.5 pt-1">
        <input value={nuevaEtiqueta} onChange={(e) => setNuevaEtiqueta(e.target.value)}
          placeholder="ej. ¿Aceptan animales?"
          className="flex-1 min-w-[140px] rounded-lg border border-slate-300 px-3 py-2 text-sm" />
        <select value={nuevoNivel} onChange={(e) => setNuevoNivel(e.target.value)}
          className="rounded-lg border border-slate-300 px-2 py-2 text-sm bg-white">
          <option value="propiedad">Por propiedad</option>
          <option value="unidad">Por unidad</option>
        </select>
        <button onClick={crear} disabled={creando || !nuevaEtiqueta.trim()}
          className="rounded-lg bg-blue-900 text-white text-sm font-semibold px-3 disabled:opacity-40">
          Agregar
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      </>)}
    </div>
  );
}

function ImportarJsonPanel({ adminKey }) {
  const [estado, setEstado] = useState(null); // null | {corriendo, completadas, total, error, propiedad_actual}
  const [error, setError] = useState("");
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    if (!estado?.corriendo) return;
    const t = setInterval(async () => {
      try {
        const e = await adminFetch("/admin/importar/estado", adminKey);
        setEstado(e);
      } catch {}
    }, 2000);
    return () => clearInterval(t);
  }, [estado?.corriendo, adminKey]);

  const onFile = async (file) => {
    setError("");
    setConfirmando(false);
    let datos;
    try {
      datos = JSON.parse(await file.text());
    } catch (e) {
      setError(`El archivo no es un JSON válido: ${e.message}`);
      return;
    }
    try {
      await adminFetch("/admin/importar", adminKey, { method: "POST", body: JSON.stringify(datos) });
      setEstado({ corriendo: true, completadas: 0, total: (datos.properties || []).length + 1, error: null, propiedad_actual: null });
    } catch (e) {
      setError(e.message);
    }
  };

  const reindexarTodo = async () => {
    setError("");
    try {
      const r = await adminFetch("/admin/reindexar", adminKey, { method: "POST" });
      setEstado({ corriendo: true, completadas: 0, total: r.total, error: null, propiedad_actual: null });
    } catch (e) {
      setError(e.message);
    }
  };

  const [descargando, setDescargando] = useState(false);

  const descargarJson = async () => {
    setDescargando(true);
    setError("");
    try {
      const datos = await adminFetch("/export/propiedades.json", adminKey);
      const blob = new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `propiedades_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    } finally {
      setDescargando(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Importar JSON completo (carga inicial o reemplazo total)</p>
      <p className="text-xs text-slate-400">
        Sube tu propiedades.json completo. Reemplaza TODAS las propiedades y la info general en Supabase.
        Puede tardar varios minutos — se hace en segundo plano, podés cerrar esta pestaña y volver después.
      </p>

      <div className="space-y-1">
        <button onClick={reindexarTodo} disabled={estado?.corriendo}
          className="text-sm rounded-lg bg-blue-900 text-white px-3 py-2 font-semibold disabled:opacity-40">
          ↻ Reindexar todas las propiedades
        </button>
        <p className="text-xs text-slate-400">
          Regenera lo que Sofía consulta usando los datos que ya están en Supabase. No cambia ningún dato ni reemplaza nada. Usalo después de corregir datos directo en la base.
        </p>
      </div>

      <button onClick={descargarJson} disabled={descargando}
        className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 disabled:opacity-40">
        {descargando ? "Descargando…" : "⬇ Descargar JSON actual (respaldo)"}
      </button>

      {estado?.corriendo ? (
        <div className="space-y-1.5">
          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-blue-900 transition-all" style={{ width: `${Math.min(100, (estado.completadas / Math.max(1, estado.total)) * 100)}%` }} />
          </div>
          <p className="text-xs text-slate-500">
            {estado.completadas} / {estado.total} {estado.propiedad_actual ? `— ${estado.propiedad_actual}` : ""}
          </p>
        </div>
      ) : estado && !estado.corriendo && estado.error ? (
        <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">Falló: {estado.error}</p>
      ) : estado && !estado.corriendo ? (
        <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          Importación completa ({estado.completadas} elementos). El sitio se actualiza solo en unos minutos.
        </p>
      ) : null}

      {error && <p className="text-xs text-red-600">{error}</p>}

      {!confirmando ? (
        <button onClick={() => setConfirmando(true)} disabled={estado?.corriendo}
          className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 disabled:opacity-40">
          Elegir archivo…
        </button>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Esto reemplaza todos los datos actuales en Supabase por los del archivo. ¿Confirmás?
          </p>
          <input type="file" accept="application/json"
            onChange={(e) => e.target.files[0] && onFile(e.target.files[0])}
            className="text-sm" />
        </div>
      )}
    </div>
  );
}

const ETIQUETAS_VACIO = { reglas: "reglas de la casa y seguridad", como_llegar: "cómo llegar", titulos: "título del anuncio" };

function CompletarDesdeAirbnbPanel({ adminKey }) {
  const [cargando, setCargando] = useState(false);
  const [resultado, setResultado] = useState(null); // {aplicado, guardadas, propiedades:[{id,nombre,faltan,agregaria,error}]}
  const [error, setError] = useState("");

  const correr = async (aplicar) => {
    setCargando(true); setError("");
    try {
      setResultado(await adminFetch("/admin/airbnb/completar-vacios", adminKey, { method: "POST", body: JSON.stringify({ aplicar }) }));
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  const filas = resultado?.propiedades || [];
  const porAplicar = filas.filter((f) => (f.agregaria || []).length > 0).length;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Completar datos vacíos desde Airbnb</p>
      <p className="text-xs text-slate-400">
        Lee el anuncio de Airbnb y agrega título del anuncio, reglas de la casa, seguridad y cómo llegar solo en las propiedades donde ese dato está vacío.
        Nunca pisa lo que ya está cargado. Primero mostrá qué agregaría y después aplicá.
      </p>
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      {resultado && (
        <div className="text-sm space-y-1">
          {resultado.aplicado
            ? <p className="text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">Listo: {resultado.guardadas} propiedades actualizadas. El sitio se actualiza solo en unos minutos.</p>
            : <p className="text-slate-600">{porAplicar > 0 ? `Se completarían ${porAplicar} propiedades:` : "No hay nada para completar desde Airbnb."}</p>}
          {filas.map((f) => (
            <p key={f.id} className={f.error ? "text-amber-700" : "text-slate-700"}>
              <span className="font-medium">{f.nombre}</span>
              {f.error
                ? `: ${f.error}`
                : (f.agregaria || []).length > 0
                  ? ` — ${resultado.aplicado ? "se agregó" : "agregaría"} ${(f.agregaria || []).map((c) => ETIQUETAS_VACIO[c] || c).join(" y ")}`
                  : " — Airbnb no trae ese dato"}
            </p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={cargando} onClick={() => correr(false)}
          className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 disabled:opacity-40">
          {cargando ? "Leyendo Airbnb…" : "Ver qué agregaría"}
        </button>
        {resultado && !resultado.aplicado && porAplicar > 0 && (
          <button type="button" disabled={cargando} onClick={() => correr(true)}
            className="text-sm rounded-lg bg-blue-900 text-white px-3 py-2 disabled:opacity-40">
            Aplicar a {porAplicar} propiedades
          </button>
        )}
      </div>
    </div>
  );
}

function ImportarCercaniasPanel({ adminKey }) {
  const [estado, setEstado] = useState(null); // {corriendo, mensaje, resumen, error, lugares, pines, fecha}
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargarEstado = async () => {
    try { setEstado(await adminFetch("/admin/lugares/estado", adminKey)); } catch {}
  };
  useEffect(() => { cargarEstado(); }, [adminKey]);
  useEffect(() => {
    if (!estado?.corriendo) return;
    const t = setInterval(cargarEstado, 2500);
    return () => clearInterval(t);
  }, [estado?.corriendo, adminKey]);

  const onFile = async (file) => {
    setError(""); setAviso("");
    let datos;
    try {
      datos = JSON.parse(await file.text());
    } catch (e) {
      setError(`El archivo no es un JSON válido: ${e.message}`);
      return;
    }
    // Acepta el catálogo solo ({lugares, pines, rutas}) o el JSON completo que trae `lugaresCercanos`.
    const catalogo = datos && datos.lugaresCercanos ? datos.lugaresCercanos : datos;
    if (!catalogo || !Array.isArray(catalogo.lugares)) {
      setError("El archivo no trae un catálogo de lugares (falta la lista 'lugares').");
      return;
    }
    try {
      const r = await adminFetch("/admin/lugares/importar", adminKey, { method: "POST", body: JSON.stringify(catalogo) });
      setAviso(`Catálogo guardado: ${r.lugares} lugares, ${r.pines} pines. Recalculando cercanías en segundo plano…`);
      await cargarEstado();
    } catch (e) {
      setError(e.message);
    }
  };

  const recalcular = async () => {
    setError(""); setAviso("");
    try {
      await adminFetch("/admin/lugares/recalcular", adminKey, { method: "POST" });
      setAviso("Recalculando cercanías en segundo plano…");
      await cargarEstado();
    } catch (e) {
      setError(e.message);
    }
  };

  const r = estado?.resumen;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Lugares cercanos (aeropuertos, playas, hospitales, restaurantes)</p>
      <p className="text-xs text-slate-400">
        Sube el archivo con el catálogo, los pines y las rutas en carro (minutos y km por carretera). Se valida antes de guardar:
        si algo está mal no se guarda nada. No toca el resto de la información de las propiedades.
        {estado && (estado.lugares || 0) > 0 ? ` Guardado ahora: ${estado.lugares} lugares, ${estado.pines} pines${estado.fecha ? `, rutas del ${estado.fecha}` : ""}.` : " Todavía no hay catálogo guardado."}
      </p>

      {estado?.corriendo && <p className="text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">{estado.mensaje || "Procesando…"}</p>}
      {!estado?.corriendo && estado?.error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">Falló: {estado.error}</p>}
      {!estado?.corriendo && !estado?.error && r && (
        <div className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 space-y-0.5">
          <p>Listo: {r.propiedades} propiedades actualizadas, {r.chunks} fragmentos de búsqueda.</p>
          {(r.sin_pin || []).length > 0 && <p className="text-amber-700">Sin pin: {r.sin_pin.join(", ")}</p>}
          {(r.sin_rutas || []).length > 0 && <p className="text-amber-700">Sin rutas calculadas: {r.sin_rutas.join(", ")}</p>}
          {(r.fallidas || []).length > 0 && <p className="text-red-600">No se pudieron guardar: {r.fallidas.join(", ")}</p>}
        </div>
      )}
      {aviso && !estado?.corriendo && !r && <p className="text-xs text-slate-500">{aviso}</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <label className={`text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 cursor-pointer ${estado?.corriendo ? "opacity-40 pointer-events-none" : ""}`}>
          Elegir archivo de cercanías…
          <input type="file" accept="application/json" className="hidden"
            onChange={(e) => { const f = e.target.files[0]; e.target.value = ""; if (f) onFile(f); }} />
        </label>
        <button onClick={recalcular} disabled={estado?.corriendo || !(estado?.lugares > 0)}
          className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 disabled:opacity-40">
          Recalcular con lo guardado
        </button>
      </div>
    </div>
  );
}

function NuevaPropiedadIntro({ adminKey, onListo, onOmitir }) {
  const [idSugerido, setIdSugerido] = useState("");
  const [url, setUrl] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");

  const cargarDesdeGuia = async () => {
    if (!idSugerido.trim() || !url.trim()) return;
    setCargando(true);
    setError("");
    try {
      const r = await adminFetch("/admin/previsualizar-guia", adminKey, {
        method: "POST",
        body: JSON.stringify({ url: url.trim(), id_sugerido: idSugerido.trim() }),
      });
      onListo(r.campos_prellenado);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-sm font-semibold text-slate-800">Nueva propiedad</p>
      <p className="text-xs text-slate-500">
        Si ya existe una guía en guia.zafiropm.com para esta casa, podés pre-llenar el formulario desde ahí
        (vas a poder revisar y editar todo antes de guardar).
      </p>
      <label className="block text-xs text-slate-500">Id (slug único)
        <input value={idSugerido} onChange={(e) => setIdSugerido(e.target.value.trim())} placeholder="ej. casa-nueva"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <label className="block text-xs text-slate-500">Link de la guía pública
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://guia.zafiropm.com/g/..."
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button onClick={cargarDesdeGuia} disabled={cargando || !idSugerido.trim() || !url.trim()}
          className="flex-1 rounded-lg bg-blue-900 text-white text-sm font-semibold py-2 disabled:opacity-40">
          {cargando ? "Cargando…" : "Cargar desde la guía"}
        </button>
        <button onClick={onOmitir} className="rounded-lg border border-slate-300 text-sm text-slate-600 px-4">
          Empezar en blanco
        </button>
      </div>
    </div>
  );
}

function ConfiguracionGeneralPanel({ adminKey }) {
  const [config, setConfig] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  useEffect(() => {
    adminFetch("/admin/configuracion", adminKey)
      .then(setConfig)
      .catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminKey]);

  const set = (clave, v) => setConfig((c) => ({ ...c, [clave]: v }));

  const guardar = async () => {
    setGuardando(true);
    setError("");
    setAviso("");
    try {
      await adminFetch("/admin/configuracion", adminKey, { method: "POST", body: JSON.stringify(config) });
      setAviso("Guardado.");
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  if (!config) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Configuración general</p>
      <label className="block text-xs text-slate-500">WhatsApp de mantenimiento (para todas las propiedades)
        <input value={config.whatsapp_mantenimiento_default || ""} onChange={(e) => set("whatsapp_mantenimiento_default", e.target.value)}
          placeholder="+506xxxxxxxx" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <label className="block text-xs text-slate-500">WhatsApp de limpieza (para todas las propiedades)
        <input value={config.whatsapp_limpieza_default || ""} onChange={(e) => set("whatsapp_limpieza_default", e.target.value)}
          placeholder="+506xxxxxxxx" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <label className="block text-xs text-slate-500">Destinatarios del informe mensual (separados por coma)
        <input value={config.informe_mensual_destinatarios || ""} onChange={(e) => set("informe_mensual_destinatarios", e.target.value)}
          placeholder="gerencia@zafiropm.com, dueno@ejemplo.com" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
      </label>
      <p className="text-xs text-slate-400">
        Si una propiedad puntual necesita un número distinto, se puede anular con un campo personalizado
        ("whatsapp_mantenimiento" / "whatsapp_limpieza") en esa propiedad.
      </p>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {aviso && <p className="text-xs text-emerald-700">{aviso}</p>}
      <button onClick={guardar} disabled={guardando}
        className="rounded-lg bg-blue-900 text-white text-sm font-semibold px-4 py-2 disabled:opacity-40">
        {guardando ? "Guardando…" : "Guardar"}
      </button>
    </div>
  );
}

// Número que "cuenta" desde 0 hasta su valor final cuando aparece en
// pantalla (se dispara una sola vez, con IntersectionObserver + rAF).
function Contador({ valor, sufijo = "", duracionMs = 900 }) {
  const ref = React.useRef(null);
  const [mostrado, setMostrado] = useState(0);
  const yaAnimado = React.useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entradas) => {
        entradas.forEach((entrada) => {
          if (entrada.isIntersecting && !yaAnimado.current) {
            yaAnimado.current = true;
            const inicio = performance.now();
            const paso = (ahora) => {
              const progreso = Math.min((ahora - inicio) / duracionMs, 1);
              const facilitado = 1 - Math.pow(1 - progreso, 3); // ease-out
              setMostrado(Math.round(facilitado * valor));
              if (progreso < 1) requestAnimationFrame(paso);
            };
            requestAnimationFrame(paso);
            io.unobserve(el);
          }
        });
      },
      { threshold: 0.3 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [valor, duracionMs]);

  return (
    <span ref={ref}>
      {mostrado}
      {sufijo}
    </span>
  );
}

function InformeMensualPanel({ adminKey }) {
  const ahora = new Date();
  const [anio, setAnio] = useState(ahora.getFullYear());
  const [mes, setMes] = useState(ahora.getMonth() + 1); // mes actual (parcial) por defecto; el mes anterior suele ser el más útil para un cierre
  const [informe, setInforme] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [avisoEnvio, setAvisoEnvio] = useState("");
  const [error, setError] = useState("");

  const cargar = async () => {
    const clave = `sofia_informe_cache_${anio}-${mes}`;
    try {
      const crudo = sessionStorage.getItem(clave);
      if (crudo) {
        const { datos, en } = JSON.parse(crudo);
        if (Date.now() - en < 5 * 60 * 1000) {
          setInforme(datos);
          return; // datos frescos en caché (< 5 min) — no repetir la consulta a la base de datos
        }
      }
    } catch {}
    setCargando(true);
    setError("");
    try {
      const datos = await adminFetch(`/admin/informe-mensual?anio=${anio}&mes=${mes}`, adminKey);
      setInforme(datos);
      sessionStorage.setItem(clave, JSON.stringify({ datos, en: Date.now() }));
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  const descargar = () => {
    if (!informe) return;
    const blob = new Blob([JSON.stringify(informe, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `informe_${anio}-${String(mes).padStart(2, "0")}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const descargarPdf = async () => {
    setError("");
    try {
      const resp = await fetch(`${BOT_API_URL}/admin/informe-mensual/pdf?anio=${anio}&mes=${mes}`, {
        headers: { "X-Admin-Key": adminKey },
      });
      if (!resp.ok) throw new Error(`No se pudo generar el PDF (HTTP ${resp.status})`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `informe_${anio}-${String(mes).padStart(2, "0")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    }
  };

  const enviarPorCorreo = async () => {
    setEnviando(true);
    setError("");
    setAvisoEnvio("");
    try {
      const resultado = await adminFetch(`/admin/informe-mensual/enviar?anio=${anio}&mes=${mes}`, adminKey, { method: "POST" });
      setAvisoEnvio(`Enviado a: ${resultado.enviado_a.join(", ")}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando(false);
    }
  };

  const nombresMes = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Informe mensual de consultas</p>
      <p className="text-xs text-slate-400">
        Desglose de las consultas del mes por tipo (informativa, mantenimiento, limpieza, queja...) y por
        sentimiento (positivo/neutral/negativo), en base al historial histórico.
      </p>

      <div className="flex gap-2">
        <select value={mes} onChange={(e) => setMes(Number(e.target.value))} className="rounded-lg border border-slate-300 px-2 py-2 text-sm bg-white">
          {nombresMes.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}
        </select>
        <input type="number" value={anio} onChange={(e) => setAnio(Number(e.target.value))}
          className="w-24 rounded-lg border border-slate-300 px-2 py-2 text-sm" />
        <button onClick={cargar} disabled={cargando}
          className="rounded-lg bg-blue-900 text-white text-sm font-semibold px-4 disabled:opacity-40">
          {cargando ? "Cargando…" : "Ver"}
        </button>
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {informe && (
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <p className="text-sm text-slate-700">
            <span className="font-semibold text-2xl text-slate-900"><Contador valor={informe.total_consultas} /></span> consultas en {nombresMes[informe.mes - 1]} {informe.anio}
          </p>

          {informe.total_consultas > 0 && (
            <>
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1">Por tipo</p>
                {Object.entries(informe.por_tipo).sort((a, b) => b[1] - a[1]).map(([tipo, n]) => (
                  <p key={tipo} className="text-xs text-slate-600">
                    {tipo}: {n} (<Contador valor={Math.round((n / informe.total_consultas) * 100)} sufijo="%" />)
                  </p>
                ))}
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1">Por sentimiento</p>
                {Object.entries(informe.por_sentimiento).sort((a, b) => b[1] - a[1]).map(([s, n]) => (
                  <p key={s} className="text-xs text-slate-600">
                    {s}: {n} ({Math.round((n / informe.total_consultas) * 100)}%)
                  </p>
                ))}
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1">Por propiedad</p>
                {Object.entries(informe.por_propiedad).map(([prop, tipos]) => (
                  <p key={prop} className="text-xs text-slate-600">
                    <span className="font-medium">{prop}</span>: {Object.entries(tipos).map(([t, n]) => `${t} ${n}`).join(", ")}
                  </p>
                ))}
              </div>
            </>
          )}

          <div className="flex gap-2 flex-wrap">
            <button onClick={descargar} className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600">
              ⬇ Descargar (JSON)
            </button>
            <button onClick={descargarPdf} className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600">
              📄 Descargar (PDF)
            </button>
            <button onClick={enviarPorCorreo} disabled={enviando}
              className="text-sm rounded-lg bg-blue-900 text-white px-3 py-2 disabled:opacity-40">
              {enviando ? "Enviando…" : "✉ Enviar por correo"}
            </button>
          </div>
          {avisoEnvio && <p className="text-xs text-emerald-700">{avisoEnvio}</p>}
        </div>
      )}
    </div>
  );
}

// Barra horizontal simple (CSS, sin librería de gráficos) — para el
// dashboard en vivo: una barra de progreso coloreada + etiqueta + %.
function BarraViva({ etiqueta, pct, color = "#e1543c" }) {
  return (
    <div className="mb-2">
      <div className="flex justify-between text-xs text-slate-600 mb-1">
        <span className="truncate pr-2">{etiqueta}</span>
        <span className="font-semibold shrink-0"><Contador valor={pct} sufijo="%" /></span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  );
}

// Botoncito "i" con la descripción de cómo se calcula un dato — funciona
// tanto con click (mouse) como con toque (mobile), a diferencia de un
// tooltip nativo por :hover que no sirve en celular.
function InfoTip({ texto }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <span className="relative inline-block ml-1 align-middle">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setAbierto((v) => !v); }}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        className="w-3.5 h-3.5 rounded-full bg-slate-500 text-white text-[9px] flex items-center justify-center leading-none shrink-0"
        aria-label="Cómo se calcula este dato"
      >
        i
      </button>
      {abierto && (
        <span
          className="absolute z-30 left-0 top-5 w-56 text-[11px] font-normal normal-case leading-snug text-slate-200 rounded-lg p-2.5 shadow-lg"
          style={{ background: "var(--fill2)", border: "0.5px solid var(--sep)" }}
        >
          {texto}
        </span>
      )}
    </span>
  );
}

const COLOR_SEMAFORO_DASH = { verde: "#16a34a", amarillo: "#d97706", rojo: "#dc2626" };
const PALETA_DASH = ["#1e3a8a", "#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe"];
const COLOR_SENTIMIENTO = { positivo: "#16a34a", neutral: "#2563eb", negativo: "#dc2626" };
const COLOR_CONFIANZA = { alta: "#16a34a", media: "#d97706", baja: "#dc2626" };

// Dona multi-segmento (CSS conic-gradient, sin librería de gráficos) — el
// centro muestra el % del segmento más grande, y abajo su etiqueta con el
// color que le corresponde en el anillo.
function DonutMulti({ titulo, entradas, colorPara, infoTexto }) {
  const total = entradas.reduce((s, [, n]) => s + n, 0);
  let acumulado = 0;
  const paradas = entradas.map(([label, n], i) => {
    const desde = total ? (acumulado / total) * 100 : 0;
    acumulado += n;
    const hasta = total ? (acumulado / total) * 100 : 0;
    return `${colorPara(label, i)} ${desde}% ${hasta}%`;
  });
  const dominante = entradas[0] || ["—", 0];
  const pctDominante = total ? Math.round((dominante[1] / total) * 100) : 0;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col items-center">
      <p className="text-sm font-semibold text-slate-800 self-start mb-3">{titulo}{infoTexto && <InfoTip texto={infoTexto} />}</p>
      <div
        className="relative w-28 h-28 rounded-full transition-all duration-700"
        style={{ background: total ? `conic-gradient(${paradas.join(", ")})` : "var(--fill)" }}
      >
        <div className="absolute inset-3 rounded-full flex items-center justify-center" style={{ background: "var(--card)" }}>
          <span className="text-xl font-extrabold text-slate-900"><Contador valor={pctDominante} sufijo="%" /></span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mt-3 text-xs text-slate-400">
        {entradas.map(([label], i) => (
          <span key={label} className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: colorPara(label, i) }} />
            {label}
          </span>
        ))}
      </div>
      <table className="w-full mt-3 text-xs">
        <tbody>
          {entradas.map(([label, n], i) => (
            <tr key={label} className="border-t border-slate-100">
              <td className="py-1.5 w-4"><span className="block w-2.5 h-2.5 rounded-sm" style={{ background: colorPara(label, i) }} /></td>
              <td className="py-1.5 text-slate-600 capitalize">{label}</td>
              <td className="py-1.5 text-slate-500 text-right">{n}</td>
              <td className="py-1.5 text-slate-500 text-right w-12">{total ? Math.round((n / total) * 100) : 0}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Tarjeta de alerta: verde con check si no hay nada que revisar, o naranja
// con la lista de propiedades puntuales si sí hay.
function TarjetaAlerta({ vacia, tituloVacio, subtituloVacio, tituloConDatos, datos }) {
  if (vacia) {
    return (
      <div className="rounded-2xl border p-4 flex items-start gap-3" style={{ background: "#10261c", borderColor: "#1e3a2c" }}>
        <span className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-white text-xs" style={{ background: "#16a34a" }}>✓</span>
        <div>
          <p className="text-sm font-semibold text-slate-900">{tituloVacio}</p>
          <p className="text-xs text-slate-400 mt-0.5">{subtituloVacio}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border p-4" style={{ background: "#2a2311", borderColor: "#4a3a12" }}>
      <p className="text-sm font-semibold text-slate-900 mb-2">⚠️ {tituloConDatos}</p>
      {Object.entries(datos).sort((a, b) => b[1] - a[1]).map(([prop, n]) => (
        <p key={prop} className="text-xs text-amber-200 flex justify-between py-0.5">
          <span>{prop}</span><span className="font-semibold">{n}</span>
        </p>
      ))}
    </div>
  );
}

// Mismo contenido que la sección "Por revisar — confianza media o baja"
// del informe PDF/mensual (ver _lista_ejemplos en admin.py) — acá en vivo,
// con los mismos datos que ya trae /admin/informe-mensual (ejemplos_por_revisar).
function ListaPorRevisar({ ejemplos, resueltas = [], resueltasTotal = 0, adminKey, onCambio }) {
  const [estado, setEstado] = useState(null); // estado de la revisión automática (polling)
  const [verResueltas, setVerResueltas] = useState(false);
  const [reabriendo, setReabriendo] = useState(null);
  const [errorRev, setErrorRev] = useState("");
  // Respuesta en el lugar: id de la pregunta abierta, texto, casa elegida y lista de casas.
  const [abierta, setAbierta] = useState(null);
  const [textoResp, setTextoResp] = useState("");
  const [casaSel, setCasaSel] = useState("");
  const [casas, setCasas] = useState([]);
  const [guardando, setGuardando] = useState(false);

  const corriendo = !!estado?.corriendo;

  // Mientras hay una revisión corriendo se consulta el avance cada 2 s; al terminar
  // se recarga el informe para que lo resuelto salga de la lista.
  useEffect(() => {
    if (!corriendo) return undefined;
    const t = setInterval(async () => {
      try {
        const e = await adminFetch("/admin/revision-auto/estado", adminKey);
        setEstado(e);
        if (!e.corriendo) onCambio?.();
      } catch {
        /* se reintenta en el próximo ciclo */
      }
    }, 2000);
    return () => clearInterval(t);
  }, [corriendo, adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const revisarAhora = async () => {
    setErrorRev("");
    try {
      setEstado(await adminFetch("/admin/revision-auto", adminKey, { method: "POST" }));
    } catch (e) {
      // 409 = ya hay una corriendo (por un guardado reciente): solo se muestra su avance
      if (/409|en curso/i.test(e.message)) {
        try { setEstado(await adminFetch("/admin/revision-auto/estado", adminKey)); } catch { /* sin avance */ }
      } else {
        setErrorRev(e.message);
      }
    }
  };

  const reabrir = async (id) => {
    setReabriendo(id);
    setErrorRev("");
    try {
      await adminFetch(`/admin/revision-auto/${id}/reabrir`, adminKey, { method: "POST" });
      onCambio?.();
    } catch (e) {
      setErrorRev(e.message);
    } finally {
      setReabriendo(null);
    }
  };

  const abrirRespuesta = async (e) => {
    setAbierta(e.id);
    setTextoResp("");
    setCasaSel(e.property_id || "");
    setErrorRev("");
    if (!e.property_id && casas.length === 0) {
      try {
        const lista = await adminFetch("/admin/propiedades", adminKey);
        setCasas((lista || []).map((c) => ({ id: c.id, nombre: c.nombre })));
      } catch (err) {
        setErrorRev(err.message);
      }
    }
  };

  const guardarRespuesta = async (e) => {
    setGuardando(true);
    setErrorRev("");
    try {
      await adminFetch(`/admin/revision-auto/${e.id}/responder`, adminKey, {
        method: "POST",
        body: JSON.stringify({ respuesta: textoResp, property_id: casaSel || undefined }),
      });
      setAbierta(null);
      onCambio?.();
    } catch (err) {
      setErrorRev(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const etiquetaRevision = (r) =>
    r === "sin_casa" ? "No se pudo identificar la casa de esta pregunta"
      : r === "pendiente" ? "Revisada: la información actual todavía no la contesta"
        : null;

  const hayEjemplos = ejemplos && ejemplos.length > 0;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <p className="text-xs text-slate-400">
          Contexto real de la pregunta para poder revisar la conversación y ver si falta completar
          información en esa unidad. El app revisa solo, después de cada cambio, si la información
          ya contesta lo pendiente.
        </p>
        <button
          onClick={revisarAhora}
          disabled={corriendo || !adminKey}
          className="shrink-0 rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold px-2.5 py-1.5 disabled:opacity-50"
        >
          {corriendo ? `Revisando ${estado.hechas}/${estado.total}…` : "Revisar ahora"}
        </button>
      </div>

      {estado && !corriendo && estado.terminado_en && (
        <p className="text-[11px] mb-2" style={{ color: estado.error ? "#dc2626" : "#059669" }}>
          {estado.error
            ? `La revisión falló: ${estado.error}`
            : `Revisión terminada: ${estado.resueltas} pregunta(s) resuelta(s)${estado.vacios_resueltos ? ` y ${estado.vacios_resueltos} vacío(s) de información cerrado(s)` : ""}.`}
        </p>
      )}
      {errorRev && <p className="text-[11px] mb-2 text-red-600">{errorRev}</p>}

      {!hayEjemplos ? (
        <p className="text-sm font-semibold text-slate-800">Ninguna en este período — todo en orden.</p>
      ) : (
        <div className="space-y-3">
          {ejemplos.map((e, i) => (
            <div key={e.id ?? i} className="pb-3 border-b border-slate-100 last:border-0 last:pb-0">
              <p className="text-xs">
                <span className="font-semibold text-slate-800">{e.propiedad}</span>
                {e.confianza && (
                  <span className="ml-1.5 font-semibold" style={{ color: COLOR_CONFIANZA[e.confianza] || "#94a3b8" }}>
                    ● {e.confianza === "media" ? "Media" : "Baja"}
                  </span>
                )}
                <span className="text-slate-400"> · {e.tipo} · {e.fecha}</span>
              </p>
              <p className="text-xs text-slate-500 mt-0.5">{e.mensaje}</p>
              {etiquetaRevision(e.estado_revision) && (
                <p className="text-[11px] text-slate-400 mt-0.5 italic">{etiquetaRevision(e.estado_revision)}</p>
              )}
              {abierta === e.id ? (
                <div className="mt-2 space-y-2">
                  {!e.property_id && (
                    <select
                      value={casaSel}
                      onChange={(ev) => setCasaSel(ev.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white text-xs px-2 py-1.5"
                    >
                      <option value="">¿De qué casa es esta pregunta?</option>
                      {casas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    </select>
                  )}
                  <textarea
                    value={textoResp}
                    onChange={(ev) => setTextoResp(ev.target.value)}
                    rows={3}
                    placeholder="Escribí la respuesta correcta: se guarda en la ficha y Sofía la usa desde ya."
                    className="w-full rounded-lg border border-slate-300 bg-white text-xs px-2.5 py-2"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => guardarRespuesta(e)}
                      disabled={guardando || !textoResp.trim() || (!e.property_id && !casaSel)}
                      className="rounded-lg bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5 disabled:opacity-50"
                    >
                      {guardando ? "Guardando…" : "Guardar en la ficha"}
                    </button>
                    <button
                      onClick={() => setAbierta(null)}
                      disabled={guardando}
                      className="rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold px-3 py-1.5"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => abrirRespuesta(e)}
                  className="mt-1.5 text-[11px] font-semibold text-emerald-700 underline"
                >
                  Contestar y guardar en la ficha
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {resueltasTotal > 0 && (
        <div className="mt-4 pt-3 border-t border-slate-100">
          <button
            onClick={() => setVerResueltas((v) => !v)}
            className="text-xs font-semibold text-emerald-700 flex items-center gap-1"
          >
            <span>{verResueltas ? "▾" : "▸"}</span>
            Resueltas automáticamente ({resueltasTotal})
          </button>
          {verResueltas && (
            <div className="space-y-3 mt-3">
              <p className="text-[11px] text-slate-400">
                La información actual ya contesta estas preguntas; la frase en verde es la que lo demuestra.
                Si alguna no está bien resuelta, volvela a pendiente y el app no la dará por resuelta otra vez.
              </p>
              {resueltas.map((e) => (
                <div key={e.id} className="pb-3 border-b border-slate-100 last:border-0 last:pb-0">
                  <p className="text-xs">
                    <span className="font-semibold text-slate-800">{e.propiedad}</span>
                    <span className="text-slate-400"> · {e.tipo} · {e.fecha}</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">{e.mensaje}</p>
                  {e.evidencia && (
                    <p className="text-xs mt-1 rounded-lg px-2.5 py-1.5" style={{ background: "var(--green-fill, #ecfdf5)", color: "var(--green, #047857)" }}>
                      “{e.evidencia}”
                    </p>
                  )}
                  <button
                    onClick={() => reabrir(e.id)}
                    disabled={reabriendo === e.id}
                    className="mt-1.5 text-[11px] font-semibold text-slate-500 underline disabled:opacity-50"
                  >
                    Volver a pendiente
                  </button>
                </div>
              ))}
              {resueltasTotal > resueltas.length && (
                <p className="text-[11px] text-slate-400">Se muestran las {resueltas.length} más recientes.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   Correcciones — Fases 3 y 4 del autoaprendizaje por retrieval. Vive
   SEPARADO de Admin (edición de propiedades) y de Dashboard (informe
   mensual de atención al huésped): es su propia cola de revisión humana,
   con su propio sub-"Informe" aparte de la de aprobación pendiente.
   Nada de acá cambia una respuesta en vivo hasta que se aprueba a mano.
   ============================================================================ */

function TarjetaCorreccion({ c, procesando, onAprobar, onDescartar }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-xs text-slate-400 mb-2">
        {c.nombre_propiedad || "Sin propiedad identificada"}
        {c.etiqueta_unidad ? ` — ${c.etiqueta_unidad}` : ""}
        {" · "}
        {new Date(c.creado_en).toLocaleString("es-CR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
      </p>
      <div className="space-y-2">
        <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wide text-red-500 mb-0.5">Borrador de Sofía</p>
          <p className="text-sm text-slate-700 whitespace-pre-wrap">{c.texto_original}</p>
        </div>
        <div className="rounded-lg bg-emerald-50 border border-emerald-100 px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-600 mb-0.5">Lo que mandó el admin</p>
          <p className="text-sm text-slate-700 whitespace-pre-wrap">{c.texto_editado}</p>
        </div>
      </div>
      {onAprobar && onDescartar && (
        <div className="flex items-center gap-2 mt-3">
          <button
            onClick={() => onAprobar(c.id)}
            disabled={procesando}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 text-white text-sm font-semibold py-2 disabled:opacity-50"
          >
            <ThumbsUp size={14} /> Aprobar
          </button>
          <button
            onClick={() => onDescartar(c.id)}
            disabled={procesando}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 text-slate-600 text-sm font-semibold py-2 disabled:opacity-50"
          >
            <ThumbsDown size={14} /> Descartar
          </button>
        </div>
      )}
    </div>
  );
}

function CorreccionesPendientesPanel({ adminKey }) {
  const [pendientes, setPendientes] = useState(null);
  const [error, setError] = useState("");
  const [procesandoId, setProcesandoId] = useState(null);

  const cargar = async () => {
    setError("");
    try {
      const datos = await adminFetch("/correcciones/pendientes", adminKey);
      setPendientes(datos);
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => { cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const manejar = async (id, accion) => {
    setProcesandoId(id);
    setError("");
    try {
      await adminFetch(`/correcciones/${id}/${accion}`, adminKey, { method: "POST" });
      setPendientes((prev) => prev.filter((c) => c.id !== id));
    } catch (e) {
      setError(e.message);
    } finally {
      setProcesandoId(null);
    }
  };

  if (pendientes === null && !error) return <p className="text-sm text-slate-400">Cargando…</p>;

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        Cada vez que le hacés <span className="font-semibold">reply</span> a un mensaje de Sofía en Telegram para
        corregirlo, si el cambio fue de tono (no de un dato), aparece acá. Aprobar hace que Sofía use ese ejemplo
        como guía de estilo en consultas parecidas; descartar lo elimina de la cola sin ningún efecto.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {pendientes && pendientes.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-sm font-semibold text-slate-800">No hay correcciones pendientes de revisar.</p>
        </div>
      ) : (
        pendientes?.map((c) => (
          <TarjetaCorreccion
            key={c.id}
            c={c}
            procesando={procesandoId === c.id}
            onAprobar={(id) => manejar(id, "aprobar")}
            onDescartar={(id) => manejar(id, "descartar")}
          />
        ))
      )}
    </div>
  );
}

function InformeCorreccionesPanel({ adminKey }) {
  const [informe, setInforme] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    adminFetch("/correcciones/informe", adminKey)
      .then(setInforme)
      .catch((e) => setError(e.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!informe) return <p className="text-sm text-slate-400">Cargando…</p>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-2xl font-bold text-amber-600">{informe.total_pendientes}</p>
          <p className="text-[11px] text-slate-500">Pendientes</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-2xl font-bold text-emerald-600">{informe.total_aprobadas}</p>
          <p className="text-[11px] text-slate-500">Aprobadas</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 text-center">
          <p className="text-2xl font-bold text-slate-400">{informe.total_descartadas}</p>
          <p className="text-[11px] text-slate-500">Descartadas</p>
        </div>
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-800 mb-2">Aprobadas — hoy influyen en el tono de Sofía</p>
        {informe.aprobadas.length === 0 ? (
          <p className="text-sm text-slate-400">Todavía no se aprobó ninguna.</p>
        ) : (
          <div className="space-y-3">
            {informe.aprobadas.map((c) => <TarjetaCorreccion key={c.id} c={c} />)}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Revisión de anuncios: cruza la app Sofía (datos EN VIVO desde el bot) con lo
// que dicen el anuncio de Airbnb y la guía de huéspedes. Lo de Airbnb y la guía
// es una lectura guardada en referenciaExterna.json (fecha en el propio
// archivo); lo de la app se vuelve a traer con el botón "Actualizar", así un
// cambio hecho en Admin deja de aparecer como inconsistencia sin esperar deploy.
// ---------------------------------------------------------------------------
const NIVEL_REVISION = {
  diferencia: { texto: "Diferencia", clase: "bg-red-100" },
  faltante: { texto: "Falta", clase: "bg-amber-100" },
  guia: { texto: "Guía de huéspedes", clase: "bg-violet-100" },
  info: { texto: "Nota", clase: "bg-slate-100" },
};

function _rNorm(s) { return String(s ?? "").toLowerCase().replace(/\s+/g, ""); }
function _rHora(txt) {
  const m = String(txt || "").toLowerCase().match(/(\d{1,2})(?:\s*:\s*\d\d)?\s*(a\.?\s?m|p\.?\s?m)/);
  if (!m) return null;
  let h = +m[1];
  const pm = m[2].startsWith("p");
  if (pm && h < 12) h += 12;
  if (!pm && h === 12) h = 0;
  return h;
}
function _rDistM(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const x = rad(b[1] - a[1]) * Math.cos(rad((a[0] + b[0]) / 2));
  const y = rad(b[0] - a[0]);
  return R * Math.hypot(x, y);
}
function _rMascotasHoja(prop) {
  const clasif = (t, exigirPalabra) => {
    const s = String(t || "").toLowerCase();
    if (exigirPalabra && !s.includes("mascota")) return null;
    if (/solo de servicio|solo mascotas de servicio/.test(s)) return "servicio";
    if (/no se (permiten|admiten|aceptan)|no permitidas|mascotas no|no mascotas|sin mascotas/.test(s)) return "no";
    if (/se aceptan|bienvenidas|permitidas|aprobaci|discreci|se permiten|se admiten/.test(s)) return "si";
    return null;
  };
  const qi = (prop.quickInfo || []).find((p) => Array.isArray(p) && String(p[0]).toLowerCase().includes("mascota"));
  if (qi) { const r = clasif(qi[1], false); if (r) return r; }
  for (const t of [...((prop.publicInfo || {}).rules || []), ...(prop.rules || [])]) {
    const r = clasif(t, true);
    if (r) return r;
  }
  return null;
}

const _DEST_TXT = {
  airbnb: "Anuncio de Airbnb",
  guia: "Guía Huésped Zafiro",
  interno: "Interno (Información Sofía)",
};
const _D = (dest, dato, sofia, airbnb, guia, solicitud) => ({ dest, dato, sofia, airbnb, guia, solicitud });

function compararFuentes(prop, REF = REFERENCIA) {
  const mapa = new Map(); // clave -> { nivel, texto, det, unidades:Set }
  const unidades = prop.units || [];
  const add = (nivel, texto, unidadLabel, det) => {
    const k = nivel + "|" + texto;
    if (!mapa.has(k)) mapa.set(k, { nivel, texto, det: det || null, unidades: new Set() });
    if (unidadLabel) mapa.get(k).unidades.add(unidadLabel);
  };
  const quick = prop.quickInfo || [];
  const qv = (...pal) => { const f = quick.find((p) => Array.isArray(p) && pal.every((w) => String(p[0]).toLowerCase().includes(w))); return f ? f[1] : ""; };
  const hojaIn = _rHora(qv("check", "in")), hojaOut = _rHora(qv("check", "out"));
  const mascotasHoja = _rMascotasHoja(prop);
  const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
  const hh = (h) => `${h}:00`;
  const txtSofiaMasc = (m) => (m === "servicio" ? "Solo mascotas de servicio / a discreción del anfitrión" : m === "si" ? "Sí se aceptan" : m === "no" ? "No se permiten" : "No lo dice");

  unidades.forEach((u) => {
    const etiqueta = u.name || u.num || u.id;
    const l = u.listing || {};
    const ref = (REF.unidades || {})[u.id] || {};
    const ab = ref.airbnb, gu = ref.guia;
    const txtAirMasc = ab ? (ab.mascotas ? "Se admiten mascotas" : "No se admiten mascotas") : "No se pudo leer";
    const txtGuiaMasc = gu && gu.mascotas !== null && gu.mascotas !== undefined ? (gu.mascotas ? "Se permiten mascotas" : "No se permiten mascotas") : "No menciona mascotas";

    if (!l.airbnbUrl) add("faltante", "Sin link de Airbnb en Información Sofía: no se pudo revisar el anuncio.", etiqueta,
      _D("interno", "Enlace del anuncio de Airbnb", "No registrado", "—", "—", "Registrar el enlace del anuncio en Admin para poder revisarlo."));
    if (prop.group !== "sanjose" && !(((u.guiaDigital || {}).url) || ((prop.guiaDigital || {}).url))) add("faltante", "Falta la guía de huéspedes (auditoria.zafiropm.com): el huésped no recibe su guía automática.", etiqueta,
      _D("guia", "Guía de huéspedes de la unidad", "—", "—", "No existe", "Crear la guía de esta unidad en auditoria.zafiropm.com para que el huésped la reciba en el mensaje automático."));

    if (ab) {
      const cmp = (nombre, hoja, air) => {
        if (air === null || air === undefined) return;
        const h = num(hoja);
        if (h === null) add("faltante", `${nombre}: Información Sofía está vacía; el Anuncio de Airbnb dice ${air}.`, etiqueta,
          _D("interno", nombre, "Vacío", String(air), "—", `Completar en Información Sofía con el dato del anuncio (${air}).`));
        else if (h !== Number(air)) add("diferencia", `${nombre}: Información Sofía dice ${h}, el Anuncio de Airbnb dice ${air}.`, etiqueta,
          _D("airbnb", nombre, String(h), String(air), "No indica", "Confirmar la cifra real. Si el anuncio está desactualizado, corregirlo en Airbnb; si es correcto, Zafiro corrige su información."));
      };
      cmp("Capacidad máxima de huéspedes", l.guests ?? u.pax, ab.capacidad);
      cmp("Habitaciones", l.bedrooms, ab.habitaciones);
      cmp("Camas", l.beds, ab.camas);
      cmp("Baños", l.bathrooms, ab.banos);
      if (ab.checkout && hojaOut !== null && ab.checkout !== hojaOut) {
        const coincide = gu && gu.checkout === hojaOut;
        add("diferencia", `Check-out: Información Sofía dice ${hh(hojaOut)}, el Anuncio de Airbnb dice ${hh(ab.checkout)}.`, etiqueta,
          _D("airbnb", "Hora de check-out", hh(hojaOut), hh(ab.checkout), gu && gu.checkout ? hh(gu.checkout) : "No indica",
            coincide ? `Propuesta: cambiar el check-out del anuncio a ${hh(hojaOut)} (coinciden Información Sofía y la Guía).` : "Confirmar el horario real y alinear el anuncio."));
      }
      const nImg = (l.images || []).length;
      if (nImg < MIN_FOTOS_FICHA && ab.fotos > nImg) add("faltante", `Información Sofía tiene ${nImg} foto${nImg === 1 ? "" : "s"} (con ${MIN_FOTOS_FICHA} o más alcanza); el Anuncio de Airbnb tiene ${ab.fotos}. Usá "Completar desde Airbnb" en la unidad.`, etiqueta,
        _D("interno", "Fotos de la unidad", `${nImg} foto${nImg === 1 ? "" : "s"}`, `${ab.fotos} fotos`, "—", "Traer fotos del anuncio con el botón \"Completar desde Airbnb\" de la unidad en Admin."));
      const solMasc = "Confirmar la política real de mascotas. Si el anuncio no la refleja, corregirlo en Airbnb; si es correcto, Zafiro corrige su información.";
      if (mascotasHoja === null) add("faltante", `Mascotas: Información Sofía no lo dice. Anuncio de Airbnb: ${ab.mascotas ? "se admiten" : "NO se admiten"}.`, etiqueta,
        _D("interno", "Política de mascotas", "No lo dice", txtAirMasc, txtGuiaMasc, "Agregar la regla de mascotas (y el cargo, si aplica) en Información Sofía."));
      else if (ab.mascotas && (mascotasHoja === "no" || mascotasHoja === "servicio")) add("diferencia", `Mascotas: Información Sofía dice ${mascotasHoja === "servicio" ? "solo de servicio" : "que no"}, pero el Anuncio de Airbnb dice que se admiten.`, etiqueta,
        _D("airbnb", "Política de mascotas", txtSofiaMasc(mascotasHoja), txtAirMasc, txtGuiaMasc, solMasc));
      else if (!ab.mascotas && mascotasHoja === "si") add("diferencia", "Mascotas: Información Sofía dice que sí se aceptan, pero el Anuncio de Airbnb dice que NO.", etiqueta,
        _D("airbnb", "Política de mascotas", txtSofiaMasc(mascotasHoja), txtAirMasc, txtGuiaMasc, solMasc));
    }

    if (gu) {
      if (gu.checkout && hojaOut !== null && gu.checkout !== hojaOut) add("guia", `Check-out: Información Sofía dice ${hh(hojaOut)}, la Guía Huésped Zafiro dice ${hh(gu.checkout)}.`, etiqueta,
        _D("guia", "Hora de check-out", hh(hojaOut), ab && ab.checkout ? hh(ab.checkout) : "No indica", hh(gu.checkout), "Corregir la hora en la guía, o confirmar si Información Sofía es la desactualizada."));
      if (gu.checkin && hojaIn !== null && gu.checkin !== hojaIn) add("guia", `Check-in: Información Sofía dice ${hh(hojaIn)}, la Guía Huésped Zafiro dice ${hh(gu.checkin)}.`, etiqueta,
        _D("guia", "Hora de check-in", hh(hojaIn), "No indica", hh(gu.checkin), "Corregir la hora en la guía, o confirmar si Información Sofía es la desactualizada."));
      const extra = u.extra || [];
      const wifiHoja = extra.filter((p) => Array.isArray(p) && /wifi|wi-fi|internet/i.test(String(p[0]))).map((p) => p[1]).join(" ");
      if (gu.red && !_rNorm(wifiHoja).includes(_rNorm(gu.red))) add("guia", `WiFi: la Guía Huésped Zafiro muestra la red "${gu.red}" y Información Sofía dice "${wifiHoja || "nada"}".`, etiqueta,
        _D("guia", "Nombre de la red WiFi", wifiHoja ? "Distinto al de la guía" : "Vacío", "—", `Red "${gu.red}"`, "Verificar cuál es la red real (si la guía muestra una sola y hay más, agregarlas)."));
      if (gu.clave && !_rNorm(wifiHoja).includes(_rNorm(gu.clave))) add("guia", `WiFi: la clave de la Guía Huésped Zafiro ("${gu.clave}") no coincide con Información Sofía.`, etiqueta,
        _D("guia", "Clave del WiFi", "Distinta a la de la guía", "—", "Distinta a la de Información Sofía", "Verificar la clave real y corregir la fuente equivocada. (La clave no se incluye en este reporte por seguridad.)"));
      if (gu.codigo) {
        const codHoja = _rNorm([u.accessCode, ...extra.filter((p) => Array.isArray(p) && /codigo|código|llave|keypad|touch|acceso|lock|caja/i.test(String(p[0]))).map((p) => p[1])].join(" "));
        if (!codHoja.includes(_rNorm(gu.codigo))) add("diferencia", `Código de acceso: la Guía Huésped Zafiro dice ${gu.codigo} e Información Sofía dice otro (${String(u.accessCode || "sin código").slice(0, 70)}). Revisar urgente: es lo que recibe el huésped.`, etiqueta,
          _D("guia", "Código de la puerta", "Distinto al de la guía", "—", "Distinto al de Información Sofía", "URGENTE: verificar el código real y corregir la fuente equivocada. Es el dato que el huésped usa para entrar. (El código no se incluye en este reporte por seguridad.)"));
      }
      if (gu.mascotas !== null && gu.mascotas !== undefined && mascotasHoja !== null) {
        const hojaSi = mascotasHoja === "si";
        if (gu.mascotas !== hojaSi) add("guia", `Mascotas: la Guía Huésped Zafiro dice que ${gu.mascotas ? "sí se permiten" : "no se permiten"}, Información Sofía dice ${mascotasHoja === "servicio" ? "solo de servicio" : hojaSi ? "que sí" : "que no"}.`, etiqueta,
          _D("guia", "Política de mascotas", txtSofiaMasc(mascotasHoja), txtAirMasc, txtGuiaMasc, "Alinear la guía con la política confirmada (ver también lo que se pide al anuncio de Airbnb)."));
      }
      const w = String(((u.enlaces || {}).waze) || "").match(/ll=([-\d.]+),([-\d.]+)/);
      if (gu.coords && w) {
        const g = gu.coords.split(",").map(Number);
        const d = _rDistM(g, [Number(w[1]), Number(w[2])]);
        if (d > 500) add("info", `Pin de ubicación: el de la Guía Huésped Zafiro queda a unos ${Math.round(d / 10) * 10} m del de Información Sofía. Confirmar cuál es el correcto.`, etiqueta,
          _D("guia", "Pin de ubicación en el mapa", "Pin de la propiedad", "—", `Pin a unos ${Math.round(d / 10) * 10} m de distancia`, "Verificar la ubicación exacta y corregir el pin de la guía."));
      }
    }
  });

  const total = unidades.length;
  const items = [...mapa.values()].map((it) => {
    const n = it.unidades.size;
    return { nivel: it.nivel, texto: it.texto, det: it.det, unidad: total > 1 && n === total ? "Todas las unidades" : [...it.unidades].join(", ") };
  });
  ((REF.notas || {})[prop.id] || []).forEach((t) => {
    if (typeof t === "string") items.push({ nivel: "info", unidad: "", texto: t, det: null });
    else items.push({ nivel: "info", unidad: t.unidad || "", texto: t.texto, det: t.det || null });
  });
  const orden = { diferencia: 0, guia: 1, faltante: 2, info: 3 };
  return items.sort((a, b) => orden[a.nivel] - orden[b.nivel]);
}

function RevisionAnunciosView({ onOpenProperty }) {
  const [adminKey, setAdminKey] = useAdminKey();
  return (
    <AdminKeyGate adminKey={adminKey} onSave={setAdminKey}>
      <RevisionAnunciosContenido adminKey={adminKey} onOpenProperty={onOpenProperty} />
    </AdminKeyGate>
  );
}

function _unirReferencia(base, guardada) {
  const unidades = JSON.parse(JSON.stringify(base.unidades || {}));
  const fechas = { airbnb: base.fecha || "", guia: base.fecha || "", ...(base.fechas || {}) };
  Object.entries((guardada && guardada.unidades) || {}).forEach(([id, fuentes]) => {
    unidades[id] = { ...(unidades[id] || {}) };
    Object.entries(fuentes || {}).forEach(([f, v]) => { unidades[id][f] = { ...(unidades[id][f] || {}), ...v }; });
  });
  return { unidades, notas: base.notas || {}, fechas: { ...fechas, ...((guardada && guardada.fechas) || {}) } };
}
function _fechaCorta(iso) {
  if (!iso) return "sin lectura";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString("es-CR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
// Por ahora los reportes no piden cambios de ubicación (pin / "cómo llegar") ni de títulos o nombres de anuncio.
const _DATOS_FUERA_REPORTE = /ubicaci|\bpin\b|t[ií]tulo|nombre del anuncio/i;
const _PROPS_FUERA_REPORTE = ["farmstay"]; // Heavenly Highlands: la administra otra persona por ahora

function ReporteInconsistencias({ resultados, propiedades }) {
  const [dest, setDest] = useState("consolidado");
  const [fuera, setFuera] = useState(_PROPS_FUERA_REPORTE);
  const fecha = new Date().toLocaleDateString("es-CR", { day: "numeric", month: "long", year: "numeric" });
  const guiaUrl = (u, p) => String(((u.guiaDigital || {}).url) || ((p.guiaDigital || {}).url) || "").replace("guia.zafiropm.com", "auditoria.zafiropm.com");
  const seccionesPara = (d) => resultados
    .filter((r) => !fuera.includes(r.id))
    .map((r) => {
      const prop = propiedades.find((p) => p.id === r.id) || {};
      const filas = r.items.filter((it) => it.det && it.det.dest === d && !_DATOS_FUERA_REPORTE.test(it.det.dato || ""));
      const unidadesProp = prop.units || [];
      const enlaces = (it) => {
        const etiquetas = it.unidad === "Todas las unidades" ? unidadesProp.map((u) => u.name || u.num || u.id) : String(it.unidad || "").split(", ").filter(Boolean);
        return unidadesProp
          .filter((u) => etiquetas.includes(u.name || u.num || u.id))
          .map((u) => ({ etiqueta: u.name || u.num || u.id, url: d === "airbnb" ? (u.listing || {}).airbnbUrl : guiaUrl(u, prop) }))
          .filter((x) => x.url);
      };
      return { id: r.id, nombre: r.nombre, filas: filas.map((it) => ({ ...it, enlaces: enlaces(it) })) };
    })
    .filter((x) => x.filas.length > 0);
  const partes = dest === "consolidado" ? ["airbnb", "guia"] : [dest];
  const porParte = partes.map((d) => {
    const secs = seccionesPara(d);
    return { d, secs, puntos: secs.reduce((a, x) => a + x.filas.length, 0) };
  });
  const total = porParte.reduce((a, x) => a + x.puntos, 0);
  const nProps = new Set(porParte.flatMap((x) => x.secs.map((y) => y.id))).size;
  const titulos = {
    consolidado: ["Reporte consolidado de inconsistencias", "Datos que no coinciden entre el anuncio de Airbnb, la Guía Huésped Zafiro y la información que usa Zafiro. Primero se listan las solicitudes para Airbnb y después las de la Guía Huésped Zafiro."],
    airbnb: ["Solicitudes para el administrador del anuncio de Airbnb", "Datos que no coinciden entre el anuncio de Airbnb y la información que usa Zafiro."],
    guia: ["Solicitudes para el administrador de la Guía Huésped Zafiro", "Datos de la guía (la que el huésped recibe por mensaje automático) que no coinciden con las otras fuentes, y guías que aún no existen."],
  };
  const PARTES_META = {
    airbnb: { rotulo: "ANUNCIO DE AIRBNB", dirigido: "Dirigido al administrador del anuncio de Airbnb", color: "#b42318" },
    guia: { rotulo: "GUÍA HUÉSPED ZAFIRO", dirigido: "Dirigido al administrador de la Guía Huésped Zafiro", color: "#0f766e" },
  };

  const imprimir = () => {
    const estilo = document.createElement("style");
    estilo.id = "sofia-reporte-page";
    estilo.textContent = "@page { size: A4 landscape; margin: 12mm; }";
    document.head.appendChild(estilo);
    document.body.classList.add("imprimiendo-reporte");
    const limpiar = () => {
      document.body.classList.remove("imprimiendo-reporte");
      estilo.remove();
      window.removeEventListener("afterprint", limpiar);
    };
    window.addEventListener("afterprint", limpiar);
    window.print();
  };

  const tabla = (sec) => (
    <div key={sec.id} style={{ marginTop: 14 }}>
      <p style={{ fontSize: 13, fontWeight: 700, color: "#1e3a8a", marginBottom: 4, breakAfter: "avoid" }}>{sec.nombre}</p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10.5, tableLayout: "fixed" }}>
          <thead>
            <tr style={{ background: "#1e3a8a", color: "#fff" }}>
              {[["Unidad", "13%"], ["Qué se revisó", "12%"], ["Información Sofía", "17%"], ["Anuncio de Airbnb", "17%"], ["Guía Huésped Zafiro", "17%"], ["Qué se solicita", "24%"]].map(([h, w]) => (
                <th key={h} style={{ width: w, textAlign: "left", padding: "4px 6px", border: "1px solid #cbd5e1", color: "#fff" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sec.filas.map((it, i) => (
              <tr key={i} style={{ pageBreakInside: "avoid", breakInside: "avoid", background: i % 2 ? "#f1f5f9" : "#fff", verticalAlign: "top" }}>
                <td style={{ padding: "4px 6px", border: "1px solid #cbd5e1", fontWeight: 600, wordBreak: "break-word" }}>
                  {it.unidad || "Toda la propiedad"}
                  {it.enlaces.slice(0, 6).map((e) => (
                    <div key={e.etiqueta} style={{ fontWeight: 400, fontSize: 8.5, color: "#475569", wordBreak: "break-all" }}>{e.url}</div>
                  ))}
                </td>
                <td style={{ padding: "4px 6px", border: "1px solid #cbd5e1" }}>{it.det.dato}</td>
                <td style={{ padding: "4px 6px", border: "1px solid #cbd5e1" }}>{it.det.sofia}</td>
                <td style={{ padding: "4px 6px", border: "1px solid #cbd5e1" }}>{it.det.airbnb}</td>
                <td style={{ padding: "4px 6px", border: "1px solid #cbd5e1" }}>{it.det.guia}</td>
                <td style={{ padding: "4px 6px", border: "1px solid #cbd5e1" }}>{it.det.solicitud}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="no-imprimir rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-semibold text-slate-800">Reporte de inconsistencias para enviar</p>
        <p className="text-xs text-slate-500 mt-1">Elegí el reporte. El consolidado trae primero lo de Airbnb y después lo de la Guía Huésped Zafiro, cada parte identificada. En la ventana de impresión escogé "Guardar como PDF". El reporte no incluye claves de WiFi ni códigos de acceso.</p>
        <div className="flex flex-wrap gap-2 mt-3">
          {[["consolidado", "Consolidado (Airbnb + Guía)"], ["airbnb", "Solo Anuncio de Airbnb"], ["guia", "Solo Guía Huésped Zafiro"]].map(([id, label]) => (
            <button key={id} onClick={() => setDest(id)} className={`px-3 py-1.5 rounded-full text-xs font-medium ${dest === id ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600"}`}>{label}</button>
          ))}
          <button onClick={imprimir} disabled={total === 0} className="ml-auto flex items-center gap-1.5 rounded-lg bg-blue-900 text-white text-sm font-medium px-3 py-1.5 disabled:opacity-50">
            <FileText size={14} /> Generar PDF
          </button>
        </div>
        <p className="text-xs font-medium text-slate-600 mt-3">Propiedades incluidas</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
          {resultados.map((r) => (
            <label key={r.id} className="text-xs text-slate-600 flex items-center gap-1.5">
              <input type="checkbox" checked={!fuera.includes(r.id)} onChange={(e) => setFuera((f) => (e.target.checked ? f.filter((x) => x !== r.id) : [...f, r.id]))} />
              {r.nombre}
            </label>
          ))}
        </div>
      </div>

      <div id="sofia-reporte-print" className="rounded-2xl border border-slate-200 bg-white p-5" style={{ color: "#000", background: "#fff" }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: "#1e3a8a" }}>{titulos[dest][0]}</h2>
        <p style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>Zafiro Property Management · {fecha}</p>
        <p style={{ fontSize: 12, marginTop: 8 }}>{titulos[dest][1]}</p>
        <p style={{ fontSize: 11, color: "#334155", marginTop: 6 }}>
          Se compararon tres fuentes de cada unidad: <b>Información Sofía</b>, el <b>Anuncio de Airbnb</b> y la <b>Guía Huésped Zafiro</b>. En cada fila se muestra lo que dice cada fuente y qué se solicita. Toda propuesta debe ser validada por Zafiro antes de aplicarla.
          {total > 0 ? ` En total: ${total} ${total === 1 ? "punto" : "puntos"} en ${nProps} ${nProps === 1 ? "propiedad" : "propiedades"}.` : ""}
        </p>
        {dest === "consolidado" && total > 0 && (
          <table style={{ marginTop: 8, borderCollapse: "collapse", fontSize: 11 }}>
            <tbody>
              {porParte.map((x, k) => (
                <tr key={x.d}>
                  <td style={{ padding: "2px 10px 2px 0", fontWeight: 700, color: PARTES_META[x.d].color }}>Parte {k + 1}</td>
                  <td style={{ padding: "2px 10px 2px 0" }}>{PARTES_META[x.d].rotulo}</td>
                  <td style={{ padding: "2px 0", color: "#334155" }}>{x.puntos} {x.puntos === 1 ? "solicitud" : "solicitudes"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {total === 0 && <p style={{ fontSize: 12, marginTop: 12, color: "#047857" }}>✓ No hay inconsistencias para este destinatario con las propiedades seleccionadas.</p>}
        {porParte.map((x, k) => (
          <div key={x.d} style={dest === "consolidado" && k > 0 ? { breakBefore: "page", pageBreakBefore: "always" } : undefined}>
            {dest === "consolidado" && (
              <div style={{ marginTop: 16, background: PARTES_META[x.d].color, color: "#fff", padding: "6px 10px", borderRadius: 4, breakAfter: "avoid" }}>
                <p style={{ fontSize: 13, fontWeight: 700, color: "#fff" }}>PARTE {k + 1} · {PARTES_META[x.d].rotulo}</p>
                <p style={{ fontSize: 11, color: "#fff" }}>{PARTES_META[x.d].dirigido} · {x.puntos} {x.puntos === 1 ? "solicitud" : "solicitudes"}</p>
              </div>
            )}
            {dest === "consolidado" && x.puntos === 0 && <p style={{ fontSize: 12, marginTop: 8, color: "#047857" }}>✓ Sin solicitudes en esta parte.</p>}
            {x.secs.map(tabla)}
          </div>
        ))}
      </div>
    </div>
  );
}

function RevisionAnunciosContenido({ adminKey, onOpenProperty }) {
  const [filtro, setFiltro] = useState("pendientes");
  const [propiedades, setPropiedades] = useState(DATA.properties);
  const [referencia, setReferencia] = useState(() => _unirReferencia(REFERENCIA, null));
  const [cargando, setCargando] = useState("");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [hora, setHora] = useState("");

  const actualizarSofia = async () => {
    setCargando("sofia");
    setError("");
    try {
      const datos = await adminFetch("/export/propiedades.json", adminKey);
      if (!Array.isArray(datos.properties)) throw new Error("La respuesta del bot no trae propiedades.");
      setPropiedades(datos.properties.map((p) => (Array.isArray(p.units) ? { ...p, units: ordenarUnidades(p.units) } : p)));
      setHora(new Date().toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) {
      setError(`No se pudo traer lo último de Información Sofía (${e.message}). Se muestran los datos del último despliegue.`);
    } finally {
      setCargando("");
    }
  };
  const cargarReferencia = async () => {
    try {
      const g = await adminFetch("/admin/revision/referencia", adminKey);
      if (g && g.unidades) setReferencia(_unirReferencia(REFERENCIA, g));
    } catch (e) { /* si no existe todavía, se usa la lectura del despliegue */ }
  };
  const actualizarExterna = async (fuente) => {
    setCargando(fuente);
    setError("");
    setAviso("");
    try {
      const r = await adminFetch(`/admin/revision/actualizar/${fuente}`, adminKey, { method: "POST" });
      setReferencia(_unirReferencia(REFERENCIA, r.referencia));
      const nombre = fuente === "airbnb" ? "Anuncio de Airbnb" : "Guía Huésped Zafiro";
      setAviso(`${nombre}: se leyeron ${r.leidos} de ${r.total} unidades.${r.errores && r.errores.length ? ` No se pudieron leer ${r.errores.length} (se conserva la lectura anterior): ${r.errores.slice(0, 3).join("; ")}${r.errores.length > 3 ? "…" : ""}` : ""}`);
    } catch (e) {
      setError(`No se pudo leer ${fuente === "airbnb" ? "el Anuncio de Airbnb" : "la Guía Huésped Zafiro"} (${e.message}). Se conserva la lectura anterior.`);
    } finally {
      setCargando("");
    }
  };
  useEffect(() => { actualizarSofia(); cargarReferencia(); }, [adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lo que falta en Información Sofía y sí está en el anuncio de Airbnb se trae y se
  // guarda en la propiedad (misma ruta de guardado que usa Admin).
  const unidadNecesitaAnuncio = (u) => {
    const l = u.listing || {};
    if (!/\/rooms\/\d+/.test(String(l.airbnbUrl || ""))) return false;
    const vacio = (v) => v === undefined || v === null || v === "";
    return vacio(l.title) || vacio(l.guests) || vacio(l.bedrooms) || vacio(l.beds) || vacio(l.bathrooms) || vacio(u.pax) || (l.images || []).length < MIN_FOTOS_FICHA;
  };
  const completarPropiedades = async (lista) => {
    const candidatas = lista.filter((p) => (p.units || []).some(unidadNecesitaAnuncio));
    if (!candidatas.length) { setAviso("No hay nada que completar desde Airbnb."); return; }
    if (!confirm(`Se va a leer el anuncio de Airbnb de ${candidatas.reduce((a, p) => a + p.units.filter(unidadNecesitaAnuncio).length, 0)} unidades y guardar en Información Sofía lo que esté vacío (en ${candidatas.length} ${candidatas.length === 1 ? "propiedad" : "propiedades"}), incluidas hasta ${MAX_FOTOS_AIRBNB} fotos si la unidad tiene menos de ${MIN_FOTOS_FICHA}. Solo se llenan campos vacíos; lo que ya está escrito no se toca. ¿Continuar?`)) return;
    setCargando("completar");
    setError("");
    setAviso("");
    const resumen = [];
    const fallos = [];
    for (const p of candidatas) {
      try {
        const completa = await adminFetch(`/admin/propiedades/${p.id}`, adminKey);
        let cambios = 0;
        const units = [];
        for (const u of completa.units || []) {
          if (!unidadNecesitaAnuncio(u)) { units.push(u); continue; }
          try {
            const d = await adminFetch("/admin/revision/leer-anuncio", adminKey, { method: "POST", body: JSON.stringify({ url: u.listing.airbnbUrl }) });
            const r = _rellenarDesdeAnuncio(u, d);
            if (r.llenados.length) { cambios += r.llenados.length; resumen.push(`${u.name || u.id}: ${r.llenados.join(", ")}`); }
            units.push(r.unidad);
          } catch (e) {
            fallos.push(`${u.name || u.id} (${e.message})`);
            units.push(u);
          }
        }
        if (cambios) {
          await adminFetch("/admin/propiedades", adminKey, { method: "POST", body: JSON.stringify({ ...completa, units }) });
          setPropiedades((ps) => ps.map((x) => (x.id === p.id ? { ...x, units } : x)));
        }
      } catch (e) {
        fallos.push(`${p.name || p.id} (${e.message})`);
      }
    }
    setCargando("");
    setAviso(resumen.length ? `Completado desde Airbnb y guardado: ${resumen.join(" · ")}. El sitio se actualiza solo en unos minutos.` : "No se completó nada.");
    if (fallos.length) setError(`No se pudo completar: ${fallos.join("; ")}.`);
  };

  const resultados = useMemo(
    () => propiedades.map((p) => ({ id: p.id, nombre: p.name, items: compararFuentes(p, referencia), unidades: p.units || [] })),
    [propiedades, referencia]
  );
  const contar = (r, n) => r.items.filter((i) => i.nivel === n).length;
  const conPendientes = resultados.filter((r) => contar(r, "diferencia") + contar(r, "faltante") + contar(r, "guia") > 0);
  const visibles = filtro === "pendientes" ? conPendientes : resultados;
  const totalDif = resultados.reduce((a, r) => a + contar(r, "diferencia"), 0);
  const totalGuia = resultados.reduce((a, r) => a + contar(r, "guia"), 0);
  const totalFalt = resultados.reduce((a, r) => a + contar(r, "faltante"), 0);
  const todasUnidades = propiedades.flatMap((p) => (p.units || []).map((u) => ({ u, p })));
  const unidadesConGuiaAplica = todasUnidades.filter(({ p }) => p.group !== "sanjose"); // San José no tiene guía por ahora
  const sinGuia = unidadesConGuiaAplica.filter(({ u, p }) => !(((u.guiaDigital || {}).url) || ((p.guiaDigital || {}).url))).length;
  const pill = { color: "#000" };
  const botones = [
    ["sofia", "Información Sofía", hora ? `actualizada a las ${hora}` : "sin traer", () => actualizarSofia(), "Trae lo último de la app (lo que se edita en Admin)."],
    ["airbnb", "Anuncio de Airbnb", _fechaCorta(referencia.fechas.airbnb), () => actualizarExterna("airbnb"), "Vuelve a leer los anuncios publicados en Airbnb."],
    ["guia", "Guía Huésped Zafiro", _fechaCorta(referencia.fechas.guia), () => actualizarExterna("guia"), "Vuelve a leer las guías de auditoria.zafiropm.com."],
  ];

  return (
    <div className="space-y-4 pb-10">
      <div className="no-imprimir rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-semibold text-slate-800">Revisión de anuncios: Información Sofía · Anuncio de Airbnb · Guía Huésped Zafiro</p>
        <p className="text-xs text-slate-400 mt-1">Cada fuente se actualiza por separado: tocá el botón de la que cambiaste.</p>
        <div className="grid gap-2 mt-3 sm:grid-cols-3">
          {botones.map(([id, nombre, estado, onClick, ayuda]) => (
            <button key={id} onClick={onClick} disabled={!!cargando} title={ayuda} className="text-left rounded-xl border border-slate-200 px-3 py-2 disabled:opacity-60 hover:bg-slate-50">
              <span className="flex items-center gap-1.5 text-sm font-medium text-blue-900">
                <RefreshCw size={14} className={cargando === id ? "animate-spin" : ""} />
                {cargando === id ? "Actualizando…" : `Actualizar ${nombre}`}
              </span>
              <span className="block text-[11px] text-slate-500 mt-0.5">Última lectura: {estado}</span>
            </button>
          ))}
        </div>
        <button onClick={() => completarPropiedades(propiedades)} disabled={!!cargando}
          title="Trae del anuncio de Airbnb lo que esté vacío en Información Sofía (título, huéspedes, habitaciones, camas, baños, y fotos si hay menos de 3) y lo guarda. Lo que ya tiene valor no se toca."
          className="mt-2 flex items-center gap-1.5 rounded-lg bg-blue-900 text-white text-sm font-medium px-3 py-2 disabled:opacity-60">
          <RefreshCw size={14} className={cargando === "completar" ? "animate-spin" : ""} />
          {cargando === "completar" ? "Completando desde Airbnb…" : "Completar faltantes desde Airbnb (todas)"}
        </button>
        {aviso && <p className="text-xs text-emerald-700 mt-2">{aviso}</p>}
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        <div className="flex flex-wrap gap-2 mt-3">
          <span style={pill} className="text-xs rounded-full bg-red-100 px-2.5 py-1">{totalDif} diferencias</span>
          <span style={pill} className="text-xs rounded-full bg-violet-100 px-2.5 py-1">{totalGuia} de la guía</span>
          <span style={pill} className="text-xs rounded-full bg-amber-100 px-2.5 py-1">{totalFalt} datos que faltan</span>
          <span style={pill} className="text-xs rounded-full bg-sky-100 px-2.5 py-1">Guías: {unidadesConGuiaAplica.length - sinGuia} con guía · {sinGuia} sin guía</span>
          <span style={pill} className="text-xs rounded-full bg-emerald-100 px-2.5 py-1">{resultados.length - conPendientes.length} propiedades sin pendientes</span>
        </div>
        <div className="flex gap-2 mt-3">
          {[["pendientes", "Con pendientes"], ["todas", "Todas"], ["reporte", "Reporte para enviar"]].map(([id, label]) => (
            <button key={id} onClick={() => setFiltro(id)} className={`px-3 py-1.5 rounded-full text-xs font-medium ${filtro === id ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600"}`}>{label}</button>
          ))}
        </div>
      </div>
      {filtro === "reporte" && <ReporteInconsistencias resultados={resultados} propiedades={propiedades} />}
      {filtro !== "reporte" && visibles.map((r) => (
        <div key={r.id} className="no-imprimir rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-800">{r.nombre}</p>
            <div className="flex items-center gap-3 shrink-0">
              {r.unidades.some(unidadNecesitaAnuncio) && (
                <button onClick={() => completarPropiedades(propiedades.filter((p) => p.id === r.id))} disabled={!!cargando} className="text-xs text-blue-900 underline disabled:opacity-50">Completar desde Airbnb</button>
              )}
              <button onClick={() => onOpenProperty(r.id)} className="text-xs text-blue-900 underline">Abrir ficha</button>
            </div>
          </div>
          {r.items.length === 0 ? (
            <p className="text-xs text-emerald-700 mt-2">✓ Todo coincide.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {r.items.map((it, i) => {
                const n = NIVEL_REVISION[it.nivel] || NIVEL_REVISION.info;
                return (
                  <li key={i} className="text-xs text-slate-700 flex gap-2 items-start">
                    <span style={{ color: "#000" }} className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${n.clase}`}>{n.texto}</span>
                    <span>{it.unidad && <b>{it.unidad}: </b>}{it.texto}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

// Preguntas que Sofía no pudo responder pero sí identificó de qué propiedad
// se trataba. Se responden una vez acá y la respuesta pasa a la lista
// "Preguntas de huéspedes ya resueltas" al final de la ficha de esa casa
// (vaciosResueltos), donde Sofía la usa y el equipo la puede editar.
function VaciosInfoPanel({ adminKey }) {
  const [vacios, setVacios] = useState(null);
  const [respuestas, setRespuestas] = useState({});
  const [guardandoId, setGuardandoId] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = () => {
    setError("");
    adminFetch("/admin/vacios-informacion", adminKey)
      .then(setVacios)
      .catch((e) => setError(e.message));
  };

  useEffect(cargar, [adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const responder = async (id) => {
    const respuesta = (respuestas[id] || "").trim();
    if (!respuesta) return;
    setGuardandoId(id);
    setError("");
    setAviso("");
    try {
      await adminFetch(`/admin/vacios-informacion/${id}/responder`, adminKey, {
        method: "POST", body: JSON.stringify({ respuesta }),
      });
      setVacios((lista) => lista.filter((v) => v.id !== id));
      setAviso("Guardado en la ficha de esa casa (al final, en \"Preguntas de huéspedes ya resueltas\"). Sofía ya puede usarlo; el sitio se actualiza en unos minutos.");
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  const descartar = async (id) => {
    if (!confirm("¿Borrar esta pregunta sin responderla? No se agrega ningún dato a la ficha.")) return;
    setGuardandoId(id);
    setError("");
    setAviso("");
    try {
      await adminFetch(`/admin/vacios-informacion/${id}`, adminKey, { method: "DELETE" });
      setVacios((lista) => lista.filter((v) => v.id !== id));
      setAviso("Borrada.");
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  if (!vacios) {
    return error ? <p className="text-sm text-red-600">{error}</p> : <p className="text-sm text-slate-400">Cargando…</p>;
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <p className="text-sm font-semibold text-slate-800 mb-1">Vacíos de información ({vacios.length})</p>
      <p className="text-xs text-slate-400 mb-3">
        Preguntas que Sofía no pudo responder con los datos actuales, pero sí identificó de cuál casa se trataba.
        Al responder, la pregunta y la respuesta pasan al final de la ficha de esa casa; si la borrás, se descarta sin agregar nada.
      </p>

      {vacios.length === 0 ? (
        <p className="text-xs text-emerald-700">🎉 No hay vacíos pendientes de responder.</p>
      ) : (
        <div className="space-y-3">
          {vacios.map((v) => (
            <div key={v.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800">
                    {v.nombre_propiedad}{v.etiqueta_unidad ? ` — ${v.etiqueta_unidad}` : ""}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 whitespace-pre-line break-words">"{v.pregunta}"</p>
                </div>
                <span className="shrink-0 text-[11px] rounded-full bg-slate-100 text-slate-600 px-2 py-0.5">
                  {v.veces_detectado}× · desde {new Date(v.primera_vez).toLocaleDateString("es-CR")}
                </span>
              </div>
              <textarea
                value={respuestas[v.id] || ""}
                onChange={(e) => setRespuestas((r) => ({ ...r, [v.id]: e.target.value }))}
                placeholder="Respuesta que se guarda en la ficha de la casa…"
                rows={2}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={() => responder(v.id)}
                  disabled={guardandoId === v.id || !(respuestas[v.id] || "").trim()}
                  className="text-sm rounded-lg bg-blue-900 text-white px-3 py-1.5 disabled:opacity-40"
                >
                  {guardandoId === v.id ? "Guardando…" : "Guardar en la ficha"}
                </button>
                <button
                  onClick={() => descartar(v.id)}
                  disabled={guardandoId === v.id}
                  className="text-sm rounded-lg border border-red-300 text-red-700 px-3 py-1.5 disabled:opacity-40"
                >
                  {guardandoId === v.id ? "…" : "Borrar"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {aviso && <p className="text-xs text-emerald-700 mt-3">{aviso}</p>}
      {error && <p className="text-xs text-red-600 mt-3">{error}</p>}
    </div>
  );
}

function CorreccionesView() {
  const [adminKey, setAdminKey] = useAdminKey();
  const [subvista, setSubvista] = useState("vacios");

  return (
    <AdminKeyGate adminKey={adminKey} onSave={setAdminKey}>
      <div className="space-y-4">
        <div>
          <h2 className="text-[28px] leading-[1.1] lg:text-xl lg:leading-normal font-bold text-slate-900 flex items-center gap-2"><Wand2 size={18} /> Correcciones</h2>
          <p className="text-sm text-slate-500">
            Vacíos de información que Sofía no supo responder, y autoaprendizaje de tono a partir de tus correcciones por reply en Telegram.
          </p>
        </div>
        <div className="flex gap-2 border-b border-slate-200 overflow-x-auto">
          <button
            onClick={() => setSubvista("vacios")}
            className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap ${subvista === "vacios" ? "border-blue-900 text-blue-900" : "border-transparent text-slate-400"}`}
          >
            Vacíos de información
          </button>
          <button
            onClick={() => setSubvista("pendientes")}
            className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px ${subvista === "pendientes" ? "border-blue-900 text-blue-900" : "border-transparent text-slate-400"}`}
          >
            Por aprobar
          </button>
          <button
            onClick={() => setSubvista("informe")}
            className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px ${subvista === "informe" ? "border-blue-900 text-blue-900" : "border-transparent text-slate-400"}`}
          >
            Informe
          </button>
        </div>
        {subvista === "vacios" ? (
          <VaciosInfoPanel adminKey={adminKey} />
        ) : subvista === "pendientes" ? (
          <CorreccionesPendientesPanel adminKey={adminKey} />
        ) : (
          <InformeCorreccionesPanel adminKey={adminKey} />
        )}
      </div>
    </AdminKeyGate>
  );
}

// ---------------------------------------------------------------------------
// Retroalimentación: calificación 👍/👎 que la persona que atiende da en
// Telegram a cada respuesta de Sofía. Muestra cuántas fueron buenas y malas,
// cómo se comporta el bot en el tiempo y deja revisar las malas (la pregunta,
// lo que contestó el bot y lo que Sofía cambiaría) antes de tocar ninguna ficha.
// ---------------------------------------------------------------------------
const PERIODOS_RETRO = [7, 30, 90];
const ETIQUETA_MOTIVO_RETRO = { dato_incorrecto: "Dato incorrecto", dato_faltante: "Dato faltante", tono: "Tono", sin_motivo: "Sin motivo indicado" };
const COLOR_RETRO = { buenas: "var(--green-fill)", malas: "var(--red-fill)", sin_calificar: "var(--fill2)" };

function _fechaCortaRetro(iso) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("es-CR", { day: "numeric", month: "short" });
}

// Tope "redondo" para el eje Y: números pares para que la marca del medio sea entera.
function _topeEje(max) {
  return [2, 4, 8, 10, 20, 40, 60, 100, 200, 400, 600, 1000, 2000, 4000].find((n) => n >= max) || Math.ceil(max / 100) * 100;
}

function _barraRedondeada(x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + h} Z`;
}

function TooltipRetro({ izquierda, children }) {
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-lg text-xs"
      style={{ left: `${izquierda}%`, transform: `translateX(${izquierda > 70 ? "-100%" : izquierda < 30 ? "0%" : "-50%"})` }}
    >
      {children}
    </div>
  );
}

function FilaTooltipRetro({ color, nombre, valor }) {
  return (
    <p className="flex items-center gap-2 mt-0.5">
      <span className="inline-block w-3 h-[3px] rounded" style={{ background: color }} />
      <span className="font-semibold text-slate-900">{valor}</span>
      <span className="text-slate-500">{nombre}</span>
    </p>
  );
}

function GraficoDiarioRetro({ dias }) {
  const [hover, setHover] = useState(null);
  const W = 640, H = 220, M = { l: 30, r: 8, t: 10, b: 24 };
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const n = dias.length;
  const tope = _topeEje(Math.max(1, ...dias.map((d) => d.buenas + d.malas + d.sin_calificar)));
  const escala = ph / tope;
  const slot = pw / n;
  const bw = Math.min(24, slot * 0.7);
  const paso = Math.ceil(n / 6);

  return (
    <div className="relative">
      {hover !== null && (
        <TooltipRetro izquierda={((M.l + slot * (hover + 0.5)) / W) * 100}>
          <p className="text-slate-500">{_fechaCortaRetro(dias[hover].fecha)}</p>
          <FilaTooltipRetro color={COLOR_RETRO.buenas} nombre="buenas" valor={dias[hover].buenas} />
          <FilaTooltipRetro color={COLOR_RETRO.malas} nombre="malas" valor={dias[hover].malas} />
          <FilaTooltipRetro color={COLOR_RETRO.sin_calificar} nombre="sin calificar" valor={dias[hover].sin_calificar} />
        </TooltipRetro>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Respuestas del bot por día: buenas, malas y sin calificar">
        {[0, tope / 2, tope].map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={M.t + ph - v * escala} y2={M.t + ph - v * escala} stroke="var(--sep)" strokeWidth="1" />
            <text x={M.l - 6} y={M.t + ph - v * escala + 4} textAnchor="end" fontSize="11" fill="var(--label2)">{v}</text>
          </g>
        ))}
        {dias.map((d, i) => {
          const x = M.l + slot * i + (slot - bw) / 2;
          let base = M.t + ph; // y donde termina (abajo) el siguiente segmento
          const segmentos = ["buenas", "malas", "sin_calificar"].filter((k) => d[k] > 0);
          return (
            <g key={d.fecha}>
              {hover === i && <rect x={M.l + slot * i} y={M.t} width={slot} height={ph} fill="var(--fill)" opacity="0.7" />}
              {segmentos.map((k, j) => {
                const h = d[k] * escala;
                const y = base - h;
                const alto = j === 0 ? h : Math.max(1, h - 2); // 2px de aire entre segmentos
                const arriba = j === segmentos.length - 1;
                base = y;
                const forma = arriba
                  ? <path d={_barraRedondeada(x, y, bw, alto, 4)} fill={COLOR_RETRO[k]} />
                  : <rect x={x} y={y} width={bw} height={alto} fill={COLOR_RETRO[k]} />;
                return <g key={k}>{forma}</g>;
              })}
              {(i % paso === 0 || i === n - 1) && (
                <text x={M.l + slot * (i + 0.5)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--label2)">{_fechaCortaRetro(d.fecha)}</text>
              )}
              <rect
                x={M.l + slot * i} y={M.t} width={slot} height={ph + M.b} fill="transparent"
                onPointerEnter={() => setHover(i)} onPointerMove={() => setHover(i)} onPointerLeave={() => setHover(null)}
              />
            </g>
          );
        })}
        <line x1={M.l} x2={W - M.r} y1={M.t + ph} y2={M.t + ph} stroke="var(--label2)" strokeWidth="1" opacity="0.5" />
      </svg>
    </div>
  );
}

// Tendencia del % de buenas: por día si el período es corto, por semana si es largo.
function _agruparTendencia(dias) {
  const tamano = dias.length <= 14 ? 1 : 7;
  const grupos = [];
  for (let fin = dias.length; fin > 0; fin -= tamano) {
    const trozo = dias.slice(Math.max(0, fin - tamano), fin);
    const buenas = trozo.reduce((s, d) => s + d.buenas, 0);
    const malas = trozo.reduce((s, d) => s + d.malas, 0);
    grupos.unshift({
      desde: trozo[0].fecha, hasta: trozo[trozo.length - 1].fecha, buenas, malas,
      pct: buenas + malas ? Math.round((buenas / (buenas + malas)) * 100) : null,
    });
  }
  return { grupos, porSemana: tamano > 1 };
}

function GraficoTendenciaRetro({ dias }) {
  const [hover, setHover] = useState(null);
  const { grupos, porSemana } = useMemo(() => _agruparTendencia(dias), [dias]);
  const W = 640, H = 170, M = { l: 34, r: 40, t: 12, b: 24 };
  const pw = W - M.l - M.r, ph = H - M.t - M.b;
  const slot = pw / grupos.length;
  const px = (i) => M.l + slot * (i + 0.5);
  const py = (v) => M.t + ph - (v / 100) * ph;
  const tramos = [];
  grupos.forEach((g, i) => {
    if (g.pct === null) { tramos.push(null); return; }
    if (!tramos.length || tramos[tramos.length - 1] === null) tramos.push([]);
    tramos[tramos.length - 1].push([px(i), py(g.pct)]);
  });
  const ultimo = [...grupos.keys()].reverse().find((i) => grupos[i].pct !== null);
  const rotulo = (g) => (porSemana ? `${_fechaCortaRetro(g.desde)} – ${_fechaCortaRetro(g.hasta)}` : _fechaCortaRetro(g.desde));

  if (ultimo === undefined) return <p className="text-xs text-slate-400">Todavía no hay respuestas calificadas en este período.</p>;

  return (
    <div className="relative">
      {hover !== null && (
        <TooltipRetro izquierda={(px(hover) / W) * 100}>
          <p className="text-slate-500">{rotulo(grupos[hover])}</p>
          {grupos[hover].pct === null ? (
            <p className="mt-0.5 text-slate-500">Sin calificaciones</p>
          ) : (
            <FilaTooltipRetro color="var(--tint)" nombre={`buenas (${grupos[hover].buenas} de ${grupos[hover].buenas + grupos[hover].malas})`} valor={`${grupos[hover].pct}%`} />
          )}
        </TooltipRetro>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Porcentaje de respuestas buenas en el tiempo">
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={M.l} x2={W - M.r} y1={py(v)} y2={py(v)} stroke="var(--sep)" strokeWidth="1" />
            <text x={M.l - 6} y={py(v) + 4} textAnchor="end" fontSize="11" fill="var(--label2)">{v}%</text>
          </g>
        ))}
        {tramos.filter(Boolean).map((t, k) => (
          <polyline key={k} points={t.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--tint)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        ))}
        {grupos.map((g, i) => g.pct !== null && (
          <circle key={g.desde} cx={px(i)} cy={py(g.pct)} r={hover === i ? 5 : 4} fill="var(--tint)" stroke="var(--card)" strokeWidth="2" />
        ))}
        <text x={px(ultimo) + 9} y={py(grupos[ultimo].pct) + 4} fontSize="12" fontWeight="600" fill="var(--label)">{grupos[ultimo].pct}%</text>
        {grupos.map((g, i) => (i % Math.ceil(grupos.length / 6) === 0 || i === grupos.length - 1) && (
          <text key={`x${g.desde}`} x={px(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--label2)">{_fechaCortaRetro(g.desde)}</text>
        ))}
        {grupos.map((g, i) => (
          <rect
            key={`h${g.desde}`} x={M.l + slot * i} y={M.t} width={slot} height={ph + M.b} fill="transparent"
            onPointerEnter={() => setHover(i)} onPointerMove={() => setHover(i)} onPointerLeave={() => setHover(null)}
          />
        ))}
      </svg>
      <p className="text-[11px] text-slate-400 mt-1">{porSemana ? "Cada punto es una semana." : "Cada punto es un día."} Los períodos sin calificaciones no se dibujan.</p>
    </div>
  );
}

function BarrasMotivosRetro({ porMotivo }) {
  const filas = Object.entries(porMotivo).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...filas.map(([, v]) => v));
  if (!filas.length) return <p className="text-xs text-slate-400">Todavía no hay respuestas malas con motivo.</p>;
  return (
    <div className="space-y-2">
      {filas.map(([motivo, valor]) => (
        <div key={motivo} className="flex items-center gap-2 text-xs">
          <span className="w-32 shrink-0 text-slate-600">{ETIQUETA_MOTIVO_RETRO[motivo]}</span>
          <div className="flex-1 h-4">
            <div className="h-4" style={{ width: `${(valor / max) * 100}%`, background: "var(--tint)", borderRadius: "0 4px 4px 0", minWidth: 4 }} />
          </div>
          <span className="w-8 text-right font-semibold text-slate-800">{valor}</span>
        </div>
      ))}
    </div>
  );
}

function TarjetaKpiRetro({ icono, titulo, valor, detalle, color }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">{icono}{titulo}</p>
      <p className="text-3xl font-bold mt-1" style={{ color: color || "var(--label)" }}>{valor}</p>
      {detalle && <p className="text-[11px] text-slate-400 mt-0.5">{detalle}</p>}
    </div>
  );
}

function ResumenRetroalimentacion({ resumen }) {
  if (!resumen) return null;
  const r = resumen;
  return (
    <div className="space-y-4">
      {r.total === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          Todavía no hay respuestas registradas en este período. Los botones 👍 / 👎 aparecen debajo de cada respuesta de Sofía en Telegram
          (en el mensaje de confianza).
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <TarjetaKpiRetro titulo="Respuestas" valor={r.total} detalle="del bot en el período" />
        <TarjetaKpiRetro titulo="Calificadas" valor={r.calificadas} detalle={r.pct_calificadas === null ? "—" : `${r.pct_calificadas}% del total`} />
        <TarjetaKpiRetro icono={<ThumbsUp size={12} />} titulo="Buenas" valor={r.buenas} color="var(--green)" />
        <TarjetaKpiRetro icono={<ThumbsDown size={12} />} titulo="Malas" valor={r.malas} color="var(--red)" detalle={r.por_revisar ? `${r.por_revisar} por revisar` : "ninguna por revisar"} />
        <div className="col-span-2 lg:col-span-1">
          <TarjetaKpiRetro titulo="% de buenas" valor={r.pct_buenas === null ? "—" : `${r.pct_buenas}%`} detalle="de las calificadas" />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-semibold text-slate-800">Comportamiento del bot por día</p>
        <p className="text-xs text-slate-400 mb-2">Cada columna es un día; se divide en buenas, malas y las que nadie calificó.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2 text-xs text-slate-600">
          {[["buenas", "Buenas", <ThumbsUp key="u" size={11} />], ["malas", "Malas", <ThumbsDown key="d" size={11} />], ["sin_calificar", "Sin calificar", null]].map(([k, nombre, ic]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COLOR_RETRO[k] }} />{ic}{nombre}
            </span>
          ))}
        </div>
        <GraficoDiarioRetro dias={r.por_dia} />
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-sm font-semibold text-slate-800">¿Está mejorando?</p>
        <p className="text-xs text-slate-400 mb-2">Porcentaje de respuestas buenas entre las que sí se calificaron.</p>
        <GraficoTendenciaRetro dias={r.por_dia} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-sm font-semibold text-slate-800 mb-2">Por qué fallaron las malas</p>
          <BarrasMotivosRetro porMotivo={r.por_motivo} />
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-sm font-semibold text-slate-800 mb-2">Por casa</p>
          {r.por_propiedad.length === 0 ? (
            <p className="text-xs text-slate-400">Todavía no hay calificaciones con casa identificada.</p>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-400">
                  <th className="font-semibold pb-1">Casa</th>
                  <th className="font-semibold pb-1 text-right">👍</th>
                  <th className="font-semibold pb-1 text-right">👎</th>
                  <th className="font-semibold pb-1 text-right">% buenas</th>
                </tr>
              </thead>
              <tbody>
                {r.por_propiedad.slice(0, 10).map((p) => (
                  <tr key={p.property_id} className="border-t border-slate-100">
                    <td className="py-1 pr-2 text-slate-700">{p.nombre}</td>
                    <td className="py-1 text-right tabular-nums">{p.buenas}</td>
                    <td className="py-1 text-right tabular-nums">{p.malas}</td>
                    <td className="py-1 text-right tabular-nums font-semibold">{p.pct_buenas === null ? "—" : `${p.pct_buenas}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <details className="rounded-2xl border border-slate-200 bg-white p-4">
        <summary className="text-sm font-semibold text-slate-800 cursor-pointer">Ver los datos del gráfico en tabla</summary>
        <div className="overflow-x-auto mt-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-400">
                <th className="font-semibold pb-1">Día</th><th className="font-semibold pb-1 text-right">Buenas</th>
                <th className="font-semibold pb-1 text-right">Malas</th><th className="font-semibold pb-1 text-right">Sin calificar</th>
              </tr>
            </thead>
            <tbody>
              {r.por_dia.map((d) => (
                <tr key={d.fecha} className="border-t border-slate-100">
                  <td className="py-1">{_fechaCortaRetro(d.fecha)}</td>
                  <td className="py-1 text-right tabular-nums">{d.buenas}</td>
                  <td className="py-1 text-right tabular-nums">{d.malas}</td>
                  <td className="py-1 text-right tabular-nums">{d.sin_calificar}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <p className="text-[11px] text-slate-400">
        "Sin calificar" son respuestas que nadie marcó: no cuentan en el % de buenas. Un 👍 dice que la respuesta se vio bien,
        no que se haya usado.
      </p>
    </div>
  );
}

const FILTROS_REVISION_RETRO = {
  pendientes: { etiqueta: "Por revisar", query: "calificacion=mala&estado=pendiente" },
  revisadas: { etiqueta: "Revisadas", query: "calificacion=mala&estado=revisada" },
  en_ficha: { etiqueta: "Guardadas en ficha", query: "calificacion=mala&estado=en_ficha" },
  buenas: { etiqueta: "Buenas", query: "calificacion=buena&estado=todas" },
};

function TarjetaRevisionRetro({ fila, adminKey, onCambio }) {
  const [texto, setTexto] = useState(fila.respuesta_sugerida || "");
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState("");
  const [verRespuesta, setVerRespuesta] = useState(false);
  const esMala = fila.calificacion === "mala";
  const puedeFicha = esMala && fila.estado === "pendiente" && fila.property_id && fila.motivo !== "tono";

  const ejecutar = async (ruta, cuerpo, confirmacion) => {
    if (confirmacion && !confirm(confirmacion)) return;
    setTrabajando(true);
    setError("");
    try {
      await adminFetch(`/feedback/${fila.id}/${ruta}`, adminKey, { method: "POST", body: cuerpo ? JSON.stringify(cuerpo) : undefined });
      onCambio(ruta === "guardar-en-ficha"
        ? "Guardado en la ficha. Sofía ya puede usarlo; el sitio se actualiza en unos minutos."
        : "Marcada como revisada.");
    } catch (e) {
      setError(e.message);
      setTrabajando(false);
    }
  };

  const borrar = async () => {
    if (!confirm("¿Borrar esta respuesta? Se quita de Retroalimentación y de los conteos. No cambia ninguna ficha. No se puede deshacer.")) return;
    setTrabajando(true);
    setError("");
    try {
      await adminFetch(`/feedback/${fila.id}`, adminKey, { method: "DELETE" });
      onCambio("Respuesta borrada.");
    } catch (e) {
      setError(e.message);
      setTrabajando(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <p className="text-sm font-medium text-slate-800">{fila.nombre_propiedad || "Casa sin identificar"}</p>
        <div className="flex items-center gap-1.5 text-[11px]">
          {fila.motivo && <span className="rounded-full bg-slate-100 text-slate-600 px-2 py-0.5">{ETIQUETA_MOTIVO_RETRO[fila.motivo]}</span>}
          <span className="text-slate-400">{new Date(fila.creado_en).toLocaleString("es-CR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Pregunta</p>
        <p className="text-sm text-slate-700 whitespace-pre-line break-words">{fila.pregunta}</p>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Respuesta del bot</p>
        <p className={`text-sm text-slate-700 whitespace-pre-line break-words ${verRespuesta ? "" : "line-clamp-4"}`}>{fila.respuesta_bot}</p>
        {fila.respuesta_bot.length > 280 && (
          <button onClick={() => setVerRespuesta((v) => !v)} className="text-xs text-blue-900 font-medium mt-0.5">{verRespuesta ? "Ver menos" : "Ver completa"}</button>
        )}
      </div>

      {esMala && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Lo que Sofía cambiaría</p>
          {fila.estado === "pendiente" && fila.motivo !== "tono" ? (
            <textarea
              value={texto} onChange={(e) => setTexto(e.target.value)} rows={3}
              placeholder={fila.respuesta_sugerida ? "" : "No dejó sugerencia. Podés escribir acá la respuesta correcta."}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          ) : (
            <p className="text-sm text-slate-700 whitespace-pre-line break-words">{fila.respuesta_sugerida || "No dejó sugerencia."}</p>
          )}
          {fila.motivo === "tono" && fila.estado === "pendiente" && (
            <p className="text-xs text-slate-400 mt-1">Es un tema de tono, no de datos de la casa: no se guarda en la ficha. Ajustalo en la instrucción del bot o con una corrección por reply.</p>
          )}
        </div>
      )}

      {esMala && fila.estado === "pendiente" && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {puedeFicha && (
            <button
              onClick={() => ejecutar("guardar-en-ficha", { respuesta: texto.trim() }, `Se guarda en la ficha de ${fila.nombre_propiedad} y Sofía la va a usar para responder. ¿Continuar?`)}
              disabled={trabajando || !texto.trim()}
              className="text-sm rounded-lg bg-blue-900 text-white px-3 py-1.5 disabled:opacity-40"
            >
              {trabajando ? "Guardando…" : "Guardar en la ficha"}
            </button>
          )}
          <button onClick={() => ejecutar("revisada")} disabled={trabajando} className="text-sm rounded-lg border border-slate-300 text-slate-700 px-3 py-1.5 disabled:opacity-40">
            Marcar revisada
          </button>
        </div>
      )}
      <div className="flex justify-end">
        <button onClick={borrar} disabled={trabajando} className="text-xs text-red-600 font-medium disabled:opacity-40">
          Borrar
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

function RevisionRetroalimentacion({ adminKey, dias, onCambio }) {
  const [filtro, setFiltro] = useState("pendientes");
  const [filas, setFilas] = useState(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = () => {
    setError("");
    adminFetch(`/feedback/lista?dias=${dias}&${FILTROS_REVISION_RETRO[filtro].query}&limite=100`, adminKey)
      .then(setFilas)
      .catch((e) => setError(e.message));
  };
  useEffect(() => { setFilas(null); cargar(); }, [filtro, dias, adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto">
        {Object.entries(FILTROS_REVISION_RETRO).map(([id, f]) => (
          <button
            key={id} onClick={() => setFiltro(id)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap ${filtro === id ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600"}`}
          >
            {f.etiqueta}
          </button>
        ))}
      </div>
      {filtro === "buenas" && (
        <p className="text-xs text-slate-400">
          Las respuestas buenas se quitan solas de esta lista a los 7 días. Siguen contando en el resumen y en los gráficos.
        </p>
      )}
      {aviso && <p className="text-xs text-emerald-700">{aviso}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!filas && !error && <p className="text-sm text-slate-400">Cargando…</p>}
      {filas && filas.length === 0 && (
        <p className="text-sm text-slate-400">
          {filtro === "pendientes" ? "🎉 No hay respuestas malas por revisar en este período." : "No hay respuestas en esta lista para este período."}
        </p>
      )}
      {filas && filas.map((fila) => (
        <TarjetaRevisionRetro
          key={fila.id} fila={fila} adminKey={adminKey}
          onCambio={(mensaje) => { setAviso(mensaje); setFilas((l) => l.filter((x) => x.id !== fila.id)); onCambio(); }}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Multicalendario: reservas y bloqueos de todas las casas a partir de los enlaces
// iCal (backend: app/ical_calendarios.py). Una fila por casa. El enlace iCal es una
// llave de lectura: el panel nunca lo recibe completo, solo una versión enmascarada.
// ---------------------------------------------------------------------------
const ANCHO_DIA = 30;
const ANCHO_NOMBRE = 128;
const COLORES_ORIGEN = {
  Airbnb: "#e11d48", Booking: "#1d4ed8", VRBO: "#4338ca", Directa: "#059669", "Dueño": "#d97706", Otro: "#475569",
};
const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Unidades que se pueden conectar a un calendario. Propiedades con varias unidades (Praia, Oasis...)
// tienen un calendario por unidad; las de una sola unidad, uno por propiedad.
const UNIDADES_CALENDARIO = DATA.properties.flatMap((p) => {
  const us = p.units || [];
  return us.length > 1
    ? us.map((u) => ({ property_id: p.id, unit_id: u.id, nombre: (u.name || u.id).trim(), multiple: true }))
    : [{ property_id: p.id, unit_id: us.length === 1 ? us[0].id : "", nombre: p.name, multiple: false }];
});

function _isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function _diasEntre(aIso, bIso) {
  const [ya, ma, da] = aIso.split("-").map(Number);
  const [yb, mb, db] = bIso.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}
function _fechaLarga(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES_CORTOS[m - 1]} ${y}`;
}

/* Resumen de entradas (check-in) de un día, para ver qué ingresos hay que atender y marcar los que ya se hicieron.
   Sale del multicalendario; solo se muestra si este navegador tiene la clave de administrador.
   Urban y Qbo no se incluyen (así se avisa en la leyenda). Las marcas "hecho" se guardan en el servidor, así que se
   comparten entre todos los navegadores: el servidor avisa en vivo solo cuando alguien marca algo. */
const PROPIEDADES_FUERA_DEL_RESUMEN = ["urban-escalante", "qbo"];
const DIAS_RESUMEN = 14;
const DIAS_SEMANA_LARGO = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function _sumarDias(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return _isoLocal(new Date(y, m - 1, d + n));
}
// Datos del registro que llena el huésped (llegan por correo desde Zafiro PM). Desplegable por entrada; el parqueo sale de la ficha de la casa.
function parqueoDeCasa(propertyId) {
  const p = DATA.properties.find((x) => x.id === propertyId);
  const fila = p && (p.quickInfo || []).find((q) => /parqueo/i.test(q[0]));
  return fila ? fila[1] : "";
}

function _fechaConDia(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${DIAS_SEMANA_LARGO[new Date(y, m - 1, d).getDay()]} ${d} de ${MESES_CORTOS[m - 1]} ${y}`;
}

// Texto listo para copiar y pegar (WhatsApp, correo) en la aplicación de ingreso: casa, fechas, personas, huéspedes, placa, parqueo e información adicional.
// El correo, el teléfono, el contrato y la información adicional no van aquí: solo se ven en pantalla.
function nombreConPropiedad(propertyId, casaNombre) {
  const prop = DATA.properties.find((x) => x.id === propertyId);
  const propNombre = prop ? String(prop.name || "").trim() : "";
  const a = propNombre.toLowerCase();
  const b = String(casaNombre || "").trim().toLowerCase();
  if (!propNombre || b.includes(a)) return casaNombre; // el nombre de la casa ya trae la propiedad
  if (a.includes(b)) return propNombre;
  return `${propNombre} · ${casaNombre}`;
}

function textoParaCopiar(registro, casaNombre, parqueo) {
  const d = registro.datos || {};
  // Texto plano (sin asteriscos, para que también sirva por correo) con una línea en blanco entre bloques.
  const bloques = [
    [`Casa: ${casaNombre}`],
    [`Entrada: ${_fechaConDia(registro.entrada)}`, `Salida: ${_fechaConDia(registro.salida)}`],
    d.personas ? [`Personas: ${d.personas}`] : null,
    (d.huespedes || []).length
      ? ["Huéspedes:", ...d.huespedes.map((h, i) => `${i + 1}. ${h.nombre}${h.documento ? ` · ${h.tipo_documento || "Documento"} ${h.documento}${h.pais ? ` (${h.pais})` : ""}` : ""}`)]
      : null,
    d.placa || parqueo ? [d.placa ? `Placa: ${d.placa}` : null, parqueo ? `Parqueo de la casa: ${parqueo}` : null].filter(Boolean) : null,
  ];
  return bloques.filter(Boolean).map((b) => b.join("\n")).join("\n\n");
}

function _tokensNombre(n) {
  return String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
}

// true si el nombre del calendario comparte al menos 2 palabras (o la única que tiene) con alguno de los huéspedes del formulario.
function nombreCoincide(nombreCalendario, registro) {
  const cal = _tokensNombre(nombreCalendario);
  if (cal.length === 0) return true; // sin nombre en el calendario no hay con qué comparar
  const necesarias = Math.min(2, cal.length);
  const d = registro.datos || {};
  const candidatos = [d.quien_lleno, ...(d.huespedes || []).map((h) => h.nombre)].filter(Boolean);
  return candidatos.some((c) => {
    const t = new Set(_tokensNombre(c));
    return cal.filter((x) => t.has(x)).length >= necesarias;
  });
}

function RegistroHuespedes({ registro, propertyId, casaNombre, huespedCalendario }) {
  const [copiado, setCopiado] = useState(false);
  if (!registro) {
    return <p className="mt-1 ml-7 text-xs text-slate-400">Registro del huésped: aún no llega.</p>;
  }
  const d = registro.datos || {};
  const parqueo = parqueoDeCasa(propertyId);
  const texto = textoParaCopiar(registro, nombreConPropiedad(propertyId, casaNombre), parqueo);
  const soloVer = [["Información adicional", d.info_adicional], ["Correo", d.correo], ["Teléfono", d.telefono], ["Contrato", d.contrato]].filter(([, v]) => v);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      const ta = document.createElement("textarea"); // respaldo para navegadores sin acceso al portapapeles
      ta.value = texto; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  };
  const coincide = nombreCoincide(huespedCalendario, registro);
  return (
    <>
    {!coincide && (
      <p className="mt-1 ml-7 text-xs font-medium text-amber-600">
        Verificá que sea el mismo huésped: la reserva dice «{huespedCalendario}» y el formulario lo llenó «{(registro.datos || {}).quien_lleno || "otra persona"}».
      </p>
    )}
    {(registro.datos || {}).corregido && (
      <p className="mt-1 ml-7 text-xs font-medium text-amber-600">
        El huésped corrigió su registro{registro.recibido_en ? ` (${new Date(registro.recibido_en).toLocaleString("es-CR", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })})` : ""}: si ya habías copiado los datos, copialos de nuevo.
      </p>
    )}
    <details className="mt-1 ml-7 group">
      <summary className="cursor-pointer select-none text-xs font-medium text-blue-900 flex items-center gap-1 list-none [&::-webkit-details-marker]:hidden">
        <ChevronRight size={14} className="transition-transform group-open:rotate-90" />
        Datos del registro ({(d.huespedes || []).length} huésped{(d.huespedes || []).length === 1 ? "" : "es"}{d.placa ? ` · placa ${d.placa}` : ""})
      </summary>
      <div className="mt-2 rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Para copiar y pegar</p>
            <button type="button" onClick={copiar} className="inline-flex items-center gap-1 rounded-lg bg-blue-900 px-2.5 py-1.5 text-xs font-medium text-white">
              {copiado ? <Check size={12} /> : <Copy size={12} />} {copiado ? "Copiado" : "Copiar"}
            </button>
          </div>
          <pre className="whitespace-pre-wrap break-words rounded-lg bg-white border border-slate-200 p-2.5 text-sm text-slate-800 font-sans">{texto}</pre>
        </div>
        {soloVer.length > 0 && (
          <div>
            <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1">Solo para ver</p>
            <dl className="text-sm grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {soloVer.map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="text-slate-800 break-words">{v}</dd>
                </React.Fragment>
              ))}
            </dl>
          </div>
        )}
        <p className="text-[11px] text-slate-400">Datos sensibles: se borran solos 7 días después de la fecha de entrada.</p>
      </div>
    </details>
    </>
  );
}

// Pendientes que llegan por correo (Zafiro PM): pagos que faltan y avisos (correos sin identificar, «falta la entrada»).
// Va cerrado por defecto; sin pendientes no se muestra. La clave se pide en la tarjeta «Entradas del día», aquí no se repite.
function PendientesDelCorreo() {
  const [adminKey] = useAdminKey();
  const [datos, setDatos] = useState({ pagos: [], avisos: [] });
  const [error, setError] = useState("");
  const [quitando, setQuitando] = useState("");
  const traer = React.useCallback(async () => {
    try {
      const r = await adminFetch("/admin/pendientes", adminKey);
      setDatos({ pagos: r.pagos || [], avisos: r.avisos || [] });
      setError("");
    } catch (e) {
      setError(String(e.message));
    }
  }, [adminKey]);
  useEffect(() => {
    if (!adminKey) return undefined;
    traer();
    const alVolver = () => { if (document.visibilityState === "visible") traer(); };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("zafiro-correo-leido", traer);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("zafiro-correo-leido", traer);
    };
  }, [adminKey, traer]);
  const quitar = async (clave) => {
    setQuitando(clave);
    try {
      await adminFetch("/admin/pendientes/descartar", adminKey, { method: "POST", body: JSON.stringify({ clave }) });
      setDatos((d) => ({ pagos: d.pagos.filter((x) => x.clave !== clave), avisos: d.avisos.filter((x) => x.clave !== clave) }));
    } catch (e) {
      setError(String(e.message));
    } finally {
      setQuitando("");
    }
  };
  if (!adminKey) return null;
  const sinClave = /^(401|403)/.test(error);
  if (sinClave) return null; // la tarjeta «Entradas del día» ya pide la clave
  const { pagos, avisos } = datos;
  const total = pagos.length + avisos.length;
  if (error) {
    return <p className="text-xs text-slate-400">Pendientes del correo: no se pudieron leer ({error.replace(/^\d+:\s*/, "")})</p>;
  }
  if (total === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 flex items-center gap-2">
        <span className="text-sm font-semibold text-slate-900">Pendientes</span>
        <span className="text-xs text-slate-500">Sin pendientes</span>
      </div>
    );
  }
  const sinIdentificar = avisos.filter((a) => a.tipo === "sin_identificar").length;
  const diasPara = (iso) => Math.round((new Date(`${iso}T00:00:00`) - new Date(`${_isoLocal(new Date())}T00:00:00`)) / 86400000);
  const cuando = (iso) => {
    const n = diasPara(iso);
    const fecha = new Date(`${iso}T00:00:00`).toLocaleDateString("es-CR", { weekday: "short", day: "numeric", month: "short" });
    return `${fecha} (${n === 0 ? "hoy" : n === 1 ? "mañana" : n < 0 ? `hace ${-n} día${n === -1 ? "" : "s"}` : `en ${n} días`})`;
  };
  const hora = (iso) => new Date(iso).toLocaleString("es-CR", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const monto = (p) => (p.monto == null ? "monto no indicado" : `${p.moneda || ""} ${Number(p.monto).toLocaleString("es-CR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim());
  return (
    <details className={`group rounded-2xl border bg-white shadow-sm ${sinIdentificar ? "border-amber-300" : "border-slate-200"}`}>
      <summary className="cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden px-4 py-3 flex items-center gap-2">
        <span className="text-slate-400 transition-transform group-open:rotate-90">›</span>
        <span className="text-sm font-semibold text-slate-900">Pendientes</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${sinIdentificar ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-900"}`}>{total}</span>
        <span className="ml-auto text-xs text-slate-400 group-open:hidden">Tocá para ver</span>
      </summary>
      <div className="px-4 pb-4 space-y-3">
        {pagos.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Pagos que faltan</p>
            <ul className="divide-y divide-slate-100">
              {pagos.map((p) => (
                <li key={p.clave} className="py-2 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-900">{p.casa} · {p.huesped}</p>
                    <p className="text-xs text-slate-600">Falta <span className="font-semibold">{monto(p)}</span>{p.canal ? ` · ${p.canal}` : ""} · llega {cuando(p.entrada)}</p>
                    <p className="text-[11px] text-slate-400">Último aviso: {hora(p.recibido_en)}. Mandale el link de pago por WhatsApp o por correo.</p>
                  </div>
                  <button type="button" disabled={quitando === p.clave} onClick={() => quitar(p.clave)} className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Ya pagó</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {avisos.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Avisos del correo</p>
            <ul className="divide-y divide-slate-100">
              {avisos.map((a) => (
                <li key={a.clave} className="py-2 flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-semibold ${a.tipo === "sin_identificar" ? "text-amber-600" : "text-blue-900"}`}>{a.tipo === "sin_identificar" ? "Correo sin identificar" : "Entrada pendiente"}</p>
                    <p className="text-sm text-slate-900 break-words">{a.asunto}</p>
                    <p className="text-[11px] text-slate-400">Llegó {hora(a.recibido_en)}. Está en Gmail sin leer.</p>
                  </div>
                  <button type="button" disabled={quitando === a.clave} onClick={() => quitar(a.clave)} className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">Visto</button>
                </li>
              ))}
            </ul>
            {sinIdentificar > 0 && <p className="mt-1 text-[11px] text-slate-400">Los correos sin identificar quedan en Gmail con la etiqueta «Zafiro-sin-identificar».</p>}
          </div>
        )}
      </div>
    </details>
  );
}

function EntradasDelDia() {
  const [adminKey, setAdminKey] = useAdminKey();
  const [claveEscrita, setClaveEscrita] = useState("");
  const hoy = _isoLocal(new Date());
  const [offset, setOffset] = useState(0);
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [hechas, setHechas] = useState({});
  const [errorMarcas, setErrorMarcas] = useState("");
  const guardandoMarca = React.useRef(0); // mientras se guarda una marca no se pisa el estado con una lectura vieja
  const [registros, setRegistros] = useState({});
  const [errorRegistros, setErrorRegistros] = useState("");
  const [correo, setCorreo] = useState(null); // estado del lector de correo de registros
  const [leyendoCorreo, setLeyendoCorreo] = useState(false);
  const [avisoCorreo, setAvisoCorreo] = useState("");
  const dia = _sumarDias(hoy, offset);

  // Registros de huéspedes (correo): se leen al abrir, al volver a la pestaña y tras «Leer correo»; no hay consultas periódicas.
  const traerRegistros = React.useCallback(async () => {
    try {
      const r = await adminFetch(`/admin/registros?desde=${hoy}&dias=${DIAS_RESUMEN}`, adminKey);
      const porClave = {};
      for (const reg of r.registros || []) if (reg.property_id) porClave[`${reg.property_id}|${reg.unit_id}|${reg.entrada}`] = reg;
      setRegistros(porClave);
      setErrorRegistros("");
    } catch (e) {
      setErrorRegistros(e.message);
    }
    try { setCorreo(await adminFetch("/admin/registros/estado", adminKey)); } catch { /* sin estado */ }
  }, [adminKey, hoy]);

  useEffect(() => {
    if (!adminKey) return undefined;
    traerRegistros();
    const alVolver = () => { if (document.visibilityState === "visible") traerRegistros(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => document.removeEventListener("visibilitychange", alVolver);
  }, [adminKey, traerRegistros]);

  const leerCorreo = async () => {
    setAvisoCorreo(""); setLeyendoCorreo(true);
    try {
      const z = await adminFetch("/admin/registros/leer", adminKey, { method: "POST" });
      setCorreo(z);
      if (!z.ultimo_error) setAvisoCorreo(`Correo leído: ${z.mensajes_nuevos} nuevo${z.mensajes_nuevos === 1 ? "" : "s"}, ${z.guardados} registro${z.guardados === 1 ? "" : "s"} guardado${z.guardados === 1 ? "" : "s"}${z.ilegibles ? `, ${z.ilegibles} que no pude interpretar` : ""}.`);
    } catch (e) {
      setAvisoCorreo(String(e.message).startsWith("409") ? "Ya hay una lectura en curso, probá en un momento." : e.message);
    } finally {
      setLeyendoCorreo(false);
      traerRegistros();
      window.dispatchEvent(new Event("zafiro-correo-leido")); // refresca el bloque «Pendientes»
    }
  };

  // Marcas compartidas: el servidor avisa por una conexión abierta (Server-Sent Events) solo cuando alguien marca
  // o desmarca; no hay consultas periódicas. Si la conexión se corta, se reconecta y se vuelve a leer la lista.
  useEffect(() => {
    if (!adminKey) return undefined;
    let vivo = true;
    let control = null;
    let reintento = null;
    const aplicar = (clave, hecha) => setHechas((h) => {
      if (Boolean(h[clave]) === hecha) return h;
      const sig = { ...h };
      if (hecha) sig[clave] = true; else delete sig[clave];
      return sig;
    });
    const traerLista = async () => {
      if (guardandoMarca.current > 0) return;
      try {
        const r = await adminFetch(`/admin/entradas-hechas?desde=${hoy}`, adminKey);
        if (vivo && guardandoMarca.current === 0) {
          setHechas(Object.fromEntries((r.hechas || []).map((k) => [k, true])));
          setErrorMarcas("");
        }
      } catch (e) {
        if (vivo) setErrorMarcas(e.message);
      }
    };
    const conectar = async () => {
      control = new AbortController();
      try {
        const resp = await fetch(`${BOT_API_URL}/admin/entradas-hechas/eventos`, { headers: { "X-Admin-Key": adminKey }, signal: control.signal });
        if (!resp.ok || !resp.body) throw new Error(`${resp.status}`);
        traerLista(); // ya estamos suscritos: se lee el estado actual y de ahí en adelante llegan los cambios
        const lector = resp.body.getReader();
        const decodificador = new TextDecoder();
        let pendiente = "";
        while (vivo) {
          const { done, value } = await lector.read();
          if (done) break;
          pendiente += decodificador.decode(value, { stream: true });
          let corte;
          while ((corte = pendiente.indexOf("\n\n")) >= 0) {
            const bloque = pendiente.slice(0, corte);
            pendiente = pendiente.slice(corte + 2);
            const linea = bloque.split("\n").find((l) => l.startsWith("data: "));
            if (!linea) continue; // latido del servidor
            try { const ev = JSON.parse(linea.slice(6)); aplicar(ev.clave, Boolean(ev.hecha)); } catch { /* mensaje ilegible */ }
          }
        }
      } catch { /* se corta al cerrar la pestaña o si cae la red: se reconecta abajo */ }
      if (vivo) reintento = setTimeout(conectar, 3000);
    };
    conectar();
    const alVolver = () => { if (document.visibilityState === "visible") traerLista(); }; // por si la conexión se cayó en silencio
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      vivo = false;
      clearTimeout(reintento);
      if (control) control.abort();
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [adminKey, hoy]);

  useEffect(() => {
    if (!adminKey) return undefined;
    let vivo = true;
    adminFetch(`/admin/multicalendario?desde=${hoy}&dias=${DIAS_RESUMEN}`, adminKey)
      .then((d) => { if (vivo) { setDatos(d); setError(""); } })
      .catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [adminKey, hoy]);

  if (!adminKey) {
    // Las entradas llevan datos personales de los huéspedes: sin la clave no se piden al servidor. La clave se escribe una vez por navegador.
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Entradas del día</p>
        <p className="text-sm text-slate-600 mt-1">Escribí la clave de administrador para ver las entradas de hoy. Se guarda solo en este navegador.</p>
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(ev) => { ev.preventDefault(); if (claveEscrita.trim()) setAdminKey(claveEscrita.trim()); }}
        >
          <input
            type="password"
            autoComplete="current-password"
            value={claveEscrita}
            onChange={(ev) => setClaveEscrita(ev.target.value)}
            placeholder="Clave de administrador"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" disabled={!claveEscrita.trim()} className="shrink-0 rounded-lg bg-blue-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Ver</button>
        </form>
      </div>
    );
  }

  const entradas = [];
  for (const casa of (datos && datos.casas) || []) {
    if (PROPIEDADES_FUERA_DEL_RESUMEN.includes(casa.property_id)) continue;
    for (const ev of casa.eventos || []) {
      if (ev.tipo === "reserva" && ev.inicio === dia) entradas.push({ casa, ev });
    }
  }
  entradas.sort((a, b) => a.casa.nombre.localeCompare(b.casa.nombre, "es"));
  const claveHecha = (e) => `${dia}|${e.casa.property_id}|${e.casa.unit_id}|${e.ev.fin}`;
  // El registro se busca por casa + unidad + día de entrada; si la casa tiene una sola unidad, basta la casa.
  const registroDe = (e) => {
    const exacto = registros[`${e.casa.property_id}|${e.casa.unit_id}|${e.ev.inicio}`];
    if (exacto) return exacto;
    const prop = DATA.properties.find((x) => x.id === e.casa.property_id);
    if (prop && (prop.units || []).length > 1) return undefined;
    return Object.values(registros).find((r) => r.property_id === e.casa.property_id && r.entrada === e.ev.inicio);
  };
  const pendientes = entradas.filter((e) => !hechas[claveHecha(e)]).length;
  const marcar = async (e) => {
    const k = claveHecha(e);
    const nueva = !hechas[k];
    setHechas((h) => { const sig = { ...h }; if (nueva) sig[k] = true; else delete sig[k]; return sig; });
    guardandoMarca.current += 1;
    try {
      await adminFetch("/admin/entradas-hechas", adminKey, { method: "POST", body: JSON.stringify({ clave: k, hecha: nueva }) });
      setErrorMarcas("");
    } catch (err) {
      setHechas((h) => { const sig = { ...h }; if (nueva) delete sig[k]; else sig[k] = true; return sig; }); // se revierte
      setErrorMarcas(err.message);
    } finally {
      guardandoMarca.current -= 1;
    }
  };
  const [y, m, d] = dia.split("-").map(Number);
  const etiquetaDia = `${offset === 0 ? "Hoy" : offset === 1 ? "Mañana" : DIAS_SEMANA_LARGO[new Date(y, m - 1, d).getDay()]} · ${d} ${MESES_CORTOS[m - 1]}`;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Entradas del día</p>
          <p className="text-base font-bold text-slate-900 capitalize">{etiquetaDia}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" aria-label="Día anterior" disabled={offset === 0} onClick={() => setOffset(offset - 1)} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 bg-slate-100 disabled:opacity-30">
            <ChevronLeft size={16} />
          </button>
          <button type="button" aria-label="Día siguiente" disabled={offset >= DIAS_RESUMEN - 1} onClick={() => setOffset(offset + 1)} className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 bg-slate-100 disabled:opacity-30">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {error && <p className="text-xs text-amber-600 mt-2">No se pudo cargar el resumen: {error}</p>}
      {error && /^(401|403)/.test(String(error)) && (
        <button type="button" onClick={() => setAdminKey("")} className="mt-1 text-xs font-medium text-blue-900 underline">La clave no sirve: escribirla de nuevo</button>
      )}
      {!error && !datos && <p className="text-xs text-slate-400 mt-2">Cargando…</p>}
      {datos && (
        <>
          <p className={`text-sm mt-2 font-medium ${entradas.length === 0 ? "text-slate-500" : pendientes === 0 ? "text-emerald-700" : "text-slate-800"}`}>
            {entradas.length === 0
              ? "Sin entradas este día."
              : pendientes === 0
                ? `Listo: ${entradas.length === 1 ? "la entrada" : `las ${entradas.length} entradas`} están atendidas.`
                : `${pendientes} pendiente${pendientes === 1 ? "" : "s"} de ${entradas.length} entrada${entradas.length === 1 ? "" : "s"}.`}
          </p>
          {entradas.length > 0 && (
            <ul className="mt-2 divide-y divide-slate-100">
              {entradas.map((e) => {
                const hecha = Boolean(hechas[claveHecha(e)]);
                const noches = _diasEntre(e.ev.inicio, e.ev.fin);
                const dueno = e.ev.origen === "Dueño";
                const quien = e.ev.huesped || (dueno ? "Estadía del dueño" : "Reserva sin nombre");
                const detalle = [
                  dueno ? null : e.ev.origen,
                  `${noches} noche${noches === 1 ? "" : "s"} (sale ${e.ev.fin.slice(8)} ${MESES_CORTOS[Number(e.ev.fin.slice(5, 7)) - 1]})`,
                  e.ev.telefono_ult4 ? `tel. …${e.ev.telefono_ult4}` : null,
                ].filter(Boolean).join(" · ");
                return (
                  <li key={claveHecha(e)} className="py-2" style={dueno ? { borderLeft: `3px solid ${COLORES_ORIGEN["Dueño"]}`, paddingLeft: 10 } : undefined}>
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input type="checkbox" checked={hecha} onChange={() => marcar(e)} className="mt-1 h-4 w-4 shrink-0 accent-blue-900" />
                      <span className={`min-w-0 flex-1 ${hecha ? "opacity-50" : ""}`}>
                        <span className={`block text-sm font-semibold text-slate-800 ${hecha ? "line-through" : ""}`}>{e.casa.nombre}</span>
                        <span className="block text-sm text-slate-700" >
                          {quien}
                          {dueno && <span className="ml-2 align-middle text-[11px] font-semibold rounded-full px-2 py-0.5" style={{ background: "rgba(217, 119, 6, 0.16)", color: COLORES_ORIGEN["Dueño"] }}>Dueño</span>}
                        </span>
                        <span className="block text-xs text-slate-500">{detalle}</span>
                        {e.ev.cambio_mismo_dia && (() => {
                          const sale = (e.casa.eventos || []).find((x) => x.tipo === "reserva" && x.fin === e.ev.inicio);
                          return (
                            <span className="block text-xs font-medium text-amber-600">
                              Mismo día sale {sale && sale.huesped ? `${sale.huesped}` : "otro huésped"}: no se aceptan check-in anticipados ni se da check-out tardío.
                            </span>
                          );
                        })()}
                      </span>
                      {e.ev.reserva_url && (
                        <a href={e.ev.reserva_url} target="_blank" rel="noreferrer" onClick={(ev) => ev.stopPropagation()} className="text-xs text-blue-900 font-medium underline shrink-0">Ver ↗</a>
                      )}
                    </label>
                    {!dueno && <RegistroHuespedes registro={registroDe(e)} propertyId={e.casa.property_id} casaNombre={e.casa.nombre} huespedCalendario={e.ev.huesped || ""} />}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-[11px] text-slate-400 mt-3 pt-2 border-t border-slate-100">
            Los departamentos de Urban y Qbo no salen reflejados en este resumen. Las marcas de «hecho» se comparten entre todos los navegadores.
          </p>
          {errorMarcas && <p className="text-xs text-amber-600 mt-1">No se pudo sincronizar la marca: {errorMarcas}</p>}
          {errorRegistros && <p className="text-xs text-amber-600 mt-1">No se pudieron cargar los registros de huéspedes: {errorRegistros}</p>}
          <div className="mt-2 flex items-start justify-between gap-2">
            <div className="min-w-0 text-[11px] leading-snug">
              {correo && !correo.configurado && <p className="text-amber-600">Correo de registros apagado: faltan las variables ZAFIRO_CORREO_USUARIO y ZAFIRO_CORREO_CLAVE en Railway.</p>}
              {correo && correo.configurado && correo.ultimo_error && <p className="text-red-600">Correo de registros: {correo.ultimo_error}</p>}
              {correo && correo.configurado && !correo.ultimo_error && (
                <p className="text-slate-400">
                  {correo.ultimo_ok
                    ? `Correo revisado a las ${new Date(correo.ultimo_ok).toLocaleTimeString("es-CR", { hour: "2-digit", minute: "2-digit" })} (se revisa solo a las ${(correo.horarios || []).map((h) => `${h}:00`).join(" y ")}, hora de Costa Rica; también podés tocar «Leer correo»).`
                    : "Correo configurado: todavía no se ha revisado."}
                  {correo.aviso ? ` ${correo.aviso}` : ""}
                </p>
              )}
              {avisoCorreo && <p className="text-slate-600">{avisoCorreo}</p>}
              {correo && (correo.casas_sin_equivalencia || []).length > 0 && <p className="text-amber-600">Registros sin casa equivalente en el panel: {correo.casas_sin_equivalencia.join(", ")}.</p>}
            </div>
            {correo && correo.configurado && (
              <button type="button" onClick={leerCorreo} disabled={leyendoCorreo} className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50">
                <RefreshCw size={12} className={leyendoCorreo ? "animate-spin" : ""} /> {leyendoCorreo ? "Leyendo…" : "Leer correo"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MulticalendarioView() {
  const [adminKey, setAdminKey] = useAdminKey();
  const [dias, setDias] = useState(60);
  const [datos, setDatos] = useState(null);
  const [calendarios, setCalendarios] = useState([]);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [cargando, setCargando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [elegido, setElegido] = useState(null);
  const [form, setForm] = useState({ property_id: "", unit_id: "", origen: "Airbnb", url: "" });
  const propiedadForm = DATA.properties.find((p) => p.id === form.property_id);
  const unidadesForm = propiedadForm && (propiedadForm.units || []).length > 1 ? propiedadForm.units : [];
  const [agregando, setAgregando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [zpm, setZpm] = useState(null); // estado del lector automático del portal de Zafiro PM
  const [leyendoZpm, setLeyendoZpm] = useState(false);

  const leerZafiroAhora = async () => {
    setError(""); setAviso(""); setLeyendoZpm(true);
    try {
      const z = await adminFetch("/admin/zafiro-pm/leer", adminKey, { method: "POST" });
      if (z.ultimo_error) setError(`Portal de Zafiro PM: ${z.ultimo_error}`);
      else {
        const sin = Object.entries(z.sin_equivalencia || {}).map(([k, v]) => `${k} (${v})`).join(", ");
        setAviso(`Portal de Zafiro PM leído: ${z.reservas_guardadas} reservas guardadas.${sin ? ` Sin casa equivalente en el panel: ${sin}.` : ""}`);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLeyendoZpm(false);
      cargar();
    }
  };

  const subirFoto = async (archivo) => {
    if (!archivo) return;
    setError(""); setAviso(""); setSubiendo(true);
    try {
      const cuerpo = JSON.parse(await archivo.text());
      const r = await adminFetch("/admin/multicalendario/foto", adminKey, { method: "POST", body: JSON.stringify(cuerpo) });
      const sin = Object.entries(r.sin_equivalencia || {}).map(([k, v]) => `${k} (${v})`).join(", ");
      setAviso(`Foto cargada: ${r.guardadas} reservas.${sin ? ` Sin casa equivalente en el panel: ${sin}.` : ""}`);
      cargar();
    } catch (e) {
      setError(e instanceof SyntaxError ? "El archivo no es un JSON válido." : e.message);
    } finally {
      setSubiendo(false);
    }
  };

  const cargar = async () => {
    setError("");
    setCargando(true);
    try {
      const [mc, lista] = await Promise.all([
        adminFetch(`/admin/multicalendario?dias=${dias}`, adminKey),
        adminFetch("/admin/calendarios", adminKey),
      ]);
      setDatos(mc);
      setCalendarios(lista.calendarios || []);
      setSincronizando(Boolean(lista.sincronizacion && lista.sincronizacion.corriendo));
      try { setZpm(await adminFetch("/admin/zafiro-pm/estado", adminKey)); } catch { setZpm(null); }
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };
  useEffect(() => { if (adminKey) cargar(); }, [dias, adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const actualizarAhora = async () => {
    setError(""); setAviso("");
    try {
      await adminFetch("/admin/calendarios/sincronizar", adminKey, { method: "POST" });
    } catch (e) {
      if (!String(e.message).startsWith("409")) { setError(e.message); return; }
    }
    setSincronizando(true);
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      try {
        const e = await adminFetch("/admin/calendarios/estado", adminKey);
        if (!e.corriendo) {
          setAviso(e.con_error ? `Listo, pero ${e.con_error} calendario(s) no se pudieron leer.` : "Calendarios actualizados.");
          break;
        }
      } catch { /* sin avance */ }
    }
    if (zpm && zpm.configurado) {
      try {
        const z = await adminFetch("/admin/zafiro-pm/leer", adminKey, { method: "POST" });
        if (z.ultimo_error) setError(`Portal de Zafiro PM: ${z.ultimo_error}`);
        else setAviso((a) => `${a ? `${a} ` : ""}Portal de Zafiro PM leído: ${z.reservas_guardadas} reservas.`);
      } catch (e) {
        if (!String(e.message).startsWith("409")) setError(e.message);
      }
    }
    setSincronizando(false);
    cargar();
  };

  const agregar = async () => {
    setError(""); setAviso(""); setAgregando(true);
    try {
      const r = await adminFetch("/admin/calendarios", adminKey, { method: "POST", body: JSON.stringify(form) });
      setAviso(r.lectura.ok ? `Calendario guardado: ${r.lectura.eventos} eventos leídos.` : `Se guardó, pero no se pudo leer: ${r.lectura.error}`);
      setForm((f) => ({ ...f, url: "", unit_id: "" }));
      cargar();
    } catch (e) {
      setError(e.message);
    } finally {
      setAgregando(false);
    }
  };

  const hoy = _isoLocal(new Date());
  const columnas = useMemo(() => {
    if (!datos) return [];
    const [y, m, d] = datos.desde.split("-").map(Number);
    return Array.from({ length: datos.dias }, (_, i) => {
      const f = new Date(y, m - 1, d + i);
      return { iso: _isoLocal(f), dia: f.getDate(), mes: f.getMonth(), semana: f.getDay() };
    });
  }, [datos]);

  const anchoTotal = columnas.length * ANCHO_DIA;
  const posX = (iso) => _diasEntre(datos.desde, iso) * ANCHO_DIA + ANCHO_DIA / 2; // mediodía: entrada y salida encajan
  const nombreCalendario = (c) => {
    const u = UNIDADES_CALENDARIO.find((x) => x.property_id === c.property_id && (!x.multiple || x.unit_id === c.unit_id));
    return u ? u.nombre : c.property_id;
  };
  const sinCalendario = UNIDADES_CALENDARIO.filter((u) => u.property_id !== "farmstay" /* Heavenly Highlands: no se administra */ && !calendarios.some((k) => k.property_id === u.property_id && (!u.multiple || k.unit_id === u.unit_id)));

  return (
    <AdminKeyGate adminKey={adminKey} onSave={setAdminKey}>
      <div className="space-y-4 pb-10">
        <div>
          <h2 className="text-[28px] leading-[1.1] lg:text-xl lg:leading-normal font-bold text-slate-900 flex items-center gap-2"><Calendar size={18} /> Multicalendario</h2>
          <p className="text-sm text-slate-500">Reservas y bloqueos de todas las casas. Las que tienen calendario iCal se actualizan solas cada 3 horas; las demás salen de la última foto de Zafiro PM.</p>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex gap-1.5">
            {[30, 60, 90].map((p) => (
              <button key={p} onClick={() => setDias(p)} className={`px-3 py-1.5 rounded-full text-xs font-medium ${dias === p ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600"}`}>
                {p} días
              </button>
            ))}
          </div>
          <div className="flex items-center gap-4">
            <label className={`flex items-center gap-1.5 text-xs text-blue-900 font-medium cursor-pointer ${subiendo ? "opacity-50 pointer-events-none" : ""}`}>
              <Plus size={13} /> {subiendo ? "Cargando…" : "Cargar foto de Zafiro PM"}
              <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => { subirFoto(e.target.files[0]); e.target.value = ""; }} />
            </label>
            {zpm && zpm.configurado && (
              <button onClick={leerZafiroAhora} disabled={leyendoZpm || sincronizando} className="flex items-center gap-1.5 text-xs text-blue-900 font-medium disabled:opacity-50">
                <RefreshCw size={13} className={leyendoZpm ? "animate-spin" : ""} /> {leyendoZpm ? "Leyendo portal…" : "Leer portal Zafiro PM"}
              </button>
            )}
            <button onClick={actualizarAhora} disabled={sincronizando || cargando} className="flex items-center gap-1.5 text-xs text-blue-900 font-medium disabled:opacity-50">
              <RefreshCw size={13} className={sincronizando || cargando ? "animate-spin" : ""} /> {sincronizando ? "Leyendo calendarios…" : "Actualizar ahora"}
            </button>
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {aviso && <p className="text-sm text-emerald-700">{aviso}</p>}
        {zpm && (
          <p className={`text-xs ${zpm.configurado && zpm.ultimo_error ? "text-amber-600" : "text-slate-500"}`}>
            {!zpm.configurado
              ? "Lector automático de Zafiro PM apagado: faltan las variables ZAFIRO_PM_USUARIO y ZAFIRO_PM_CLAVE en Railway. Mientras tanto podés cargar la foto a mano."
              : zpm.ultimo_error
                ? `Lector de Zafiro PM: ${zpm.ultimo_error}${zpm.ultimo_ok ? ` (última lectura buena: ${new Date(zpm.ultimo_ok).toLocaleString("es-CR", { dateStyle: "short", timeStyle: "short" })})` : ""}`
                : zpm.ultimo_ok
                  ? `Zafiro PM se lee solo a las ${(zpm.horarios || []).map((h) => h.replace(/^0/, "")).join(", ")} (hora de Costa Rica). Última lectura: ${new Date(zpm.ultimo_ok).toLocaleString("es-CR", { dateStyle: "short", timeStyle: "short" })}.`
                  : "Lector de Zafiro PM activo: todavía no hizo su primera lectura."}
          </p>
        )}

        {datos && datos.casas.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <div style={{ width: ANCHO_NOMBRE + anchoTotal }} className="relative">
              <div className="flex sticky top-0 z-10 bg-white border-b border-slate-200">
                <div style={{ width: ANCHO_NOMBRE }} className="shrink-0 sticky left-0 z-20 bg-white border-r border-slate-200" />
                {columnas.map((c, i) => (
                  <div key={c.iso} style={{ width: ANCHO_DIA }} className={`shrink-0 text-center text-[10px] leading-tight py-1 ${c.iso === hoy ? "bg-blue-900 text-white font-bold" : c.semana === 0 || c.semana === 6 ? "bg-slate-50 text-slate-500" : "text-slate-500"}`}>
                    <div className="h-3 font-semibold">{i === 0 || c.dia === 1 ? MESES_CORTOS[c.mes] : ""}</div>
                    <div>{c.dia}</div>
                  </div>
                ))}
              </div>
              {datos.casas.map((casa) => (
                <div key={`${casa.property_id}|${casa.unit_id}`} className="flex border-b border-slate-100 last:border-0">
                  <div style={{ width: ANCHO_NOMBRE }} className="shrink-0 sticky left-0 z-10 bg-white border-r border-slate-200 px-2 py-1.5 flex flex-col justify-center">
                    <span className="text-xs font-semibold text-slate-800 leading-tight">{casa.nombre}</span>
                    {casa.fuente === "zafiro"
                      ? <span className="text-[10px] text-slate-400">Foto de Zafiro PM{casa.ultima_lectura ? ` · ${new Date(casa.ultima_lectura).toLocaleDateString("es-CR", { day: "numeric", month: "short" })}` : ""}</span>
                      : casa.errores > 0 && <span className="text-[10px] text-amber-600">No se pudo leer {casa.errores > 1 ? `${casa.errores} calendarios` : "el calendario"}</span>}
                  </div>
                  <div style={{ width: anchoTotal }} className="relative h-11 shrink-0">
                    {columnas.map((c, i) => (
                      <div key={c.iso} style={{ left: i * ANCHO_DIA, width: ANCHO_DIA }} className={`absolute top-0 bottom-0 ${c.iso === hoy ? "bg-blue-50" : c.semana === 0 || c.semana === 6 ? "bg-slate-50" : ""}`} />
                    ))}
                    {casa.eventos.map((ev) => {
                      const izq = Math.max(0, posX(ev.inicio));
                      const der = Math.min(anchoTotal, posX(ev.fin));
                      if (der <= izq) return null;
                      const bloqueo = ev.tipo === "bloqueo" && !ev.huesped;
                      const consulta = ev.tipo === "consulta";
                      const colorOrigen = COLORES_ORIGEN[ev.origen] || COLORES_ORIGEN.Otro;
                      const id = `${casa.property_id}|${casa.unit_id}|${ev.uid}|${ev.inicio}`;
                      return (
                        <button
                          key={id}
                          onClick={() => setElegido({ ...ev, casa: casa.nombre, id })}
                          title={`${casa.nombre}: ${_fechaLarga(ev.inicio)} → ${_fechaLarga(ev.fin)}`}
                          style={{
                            left: izq + 1, width: der - izq - 2,
                            ...(bloqueo
                              ? { backgroundImage: "repeating-linear-gradient(45deg,#cbd5e1 0 4px,#e2e8f0 4px 8px)", color: "#475569" }
                              : consulta
                                ? { backgroundColor: "#fff", border: `2px dashed ${colorOrigen}`, color: colorOrigen }
                                : { backgroundColor: colorOrigen, color: "#fff" }),
                          }}
                          className={`absolute top-1.5 bottom-1.5 rounded-md text-[10px] font-semibold px-1.5 overflow-hidden whitespace-nowrap text-left ${elegido && elegido.id === id ? "ring-2 ring-offset-1 ring-blue-900" : ""}`}
                        >
                          {bloqueo ? "Bloqueado" : `${ev.huesped ? `${ev.huesped.split(" ")[0]} · ` : ""}${_diasEntre(ev.inicio, ev.fin)} n${ev.cambio_mismo_dia ? " ⟲" : ""}${consulta ? " ?" : ""}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {datos && datos.casas.length === 0 && !cargando && (
          <p className="text-sm text-slate-500 rounded-xl border border-dashed border-slate-300 p-4">Todavía no hay calendarios ni foto cargada. Agregá un calendario abajo o cargá la foto de Zafiro PM.</p>
        )}
        {!datos && !error && <p className="text-sm text-slate-400">Cargando…</p>}

        {datos && datos.casas.length > 0 && (
          <p className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-1">
            {Object.entries(COLORES_ORIGEN).map(([o, c]) => <span key={o} className="flex items-center gap-1"><span style={{ backgroundColor: c }} className="inline-block w-2.5 h-2.5 rounded-sm" />{o}</span>)}
            <span>▨ Bloqueado</span><span>┄ Consulta sin confirmar</span><span>⟲ Cambio de huésped el mismo día</span>
          </p>
        )}

        {elegido && (
          <div className="rounded-xl border border-slate-200 bg-white p-3 text-sm space-y-1">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-slate-800">{elegido.casa}</p>
              <button onClick={() => setElegido(null)} className="text-slate-400"><X size={16} /></button>
            </div>
            {elegido.huesped && <p className="text-slate-800 font-medium">{elegido.huesped}</p>}
            <p className="text-slate-600">{elegido.tipo === "bloqueo" ? "Bloqueado" : elegido.tipo === "consulta" ? `Consulta sin confirmar · ${elegido.origen}` : `Reserva ${elegido.origen}`} · {_fechaLarga(elegido.inicio)} → {_fechaLarga(elegido.fin)} ({_diasEntre(elegido.inicio, elegido.fin)} noches)</p>
            {elegido.cambio_mismo_dia && <p className="text-amber-700">Entra el mismo día que sale otro huésped.</p>}
            {elegido.telefono_ult4 && <p className="text-slate-600">Teléfono del huésped termina en {elegido.telefono_ult4}</p>}
            {elegido.reserva_url && (
              <a href={elegido.reserva_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-900 font-medium">
                Abrir la reserva en {elegido.origen} <ExternalLink size={13} />
              </a>
            )}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
          <p className="text-sm font-semibold text-slate-800">Calendarios conectados ({calendarios.length})</p>
          {calendarios.map((c) => {
            const nombre = nombreCalendario(c);
            return (
              <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-slate-800 truncate">{nombre} · {c.origen}</p>
                  <p className="text-slate-400 truncate">{c.url_enmascarada} · {c.eventos} eventos{c.ultima_lectura ? ` · leído ${new Date(c.ultima_lectura).toLocaleString("es-CR", { dateStyle: "short", timeStyle: "short" })}` : " · sin leer"}</p>
                  {c.ultimo_error && <p className="text-amber-600">Último error: {c.ultimo_error}</p>}
                </div>
              </div>
            );
          })}

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className="text-xs font-semibold text-slate-600">Agregar un calendario</p>
            <select value={form.property_id} onChange={(e) => setForm({ ...form, property_id: e.target.value, unit_id: "" })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Elegí la casa…</option>
              {[...DATA.properties].sort((a, b) => a.name.localeCompare(b.name, "es")).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {unidadesForm.length > 0 && (
              <select value={form.unit_id} onChange={(e) => setForm({ ...form, unit_id: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="">Elegí la unidad…</option>
                {unidadesForm.map((u) => <option key={u.id} value={u.id}>{(u.name || u.id).trim()}</option>)}
              </select>
            )}
            <select value={form.origen} onChange={(e) => setForm({ ...form, origen: e.target.value })} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
              {["Airbnb", "Booking", "VRBO", "Directa", "Otro"].map((o) => <option key={o}>{o}</option>)}
            </select>
            <input
              type="password" autoComplete="off" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })}
              placeholder="Enlace iCal (https://…ics)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <p className="text-[11px] text-slate-400">El enlace es una llave de lectura del calendario: se guarda solo en el servidor y acá se muestra recortado.</p>
            <button onClick={agregar} disabled={agregando || !form.property_id || !form.url.trim() || (unidadesForm.length > 0 && !form.unit_id)} className="w-full rounded-lg bg-blue-900 text-white text-sm font-semibold py-2 disabled:opacity-40">
              {agregando ? "Guardando y leyendo…" : "Guardar y leer"}
            </button>
          </div>

          {sinCalendario.length > 0 && (
            <details className="text-xs text-slate-500">
              <summary className="cursor-pointer">Casas sin calendario ({sinCalendario.length})</summary>
              <p className="mt-1">{sinCalendario.map((u) => u.nombre).join(" · ")}</p>
            </details>
          )}
        </div>
      </div>
    </AdminKeyGate>
  );
}

function RetroalimentacionView() {
  const [adminKey, setAdminKey] = useAdminKey();
  const [dias, setDias] = useState(30);
  const [subvista, setSubvista] = useState("resumen");
  const [resumen, setResumen] = useState(null);
  const [error, setError] = useState("");
  const [recargando, setRecargando] = useState(false);

  const cargarResumen = () => {
    setError("");
    setRecargando(true);
    adminFetch(`/feedback/resumen?dias=${dias}`, adminKey)
      .then(setResumen)
      .catch((e) => setError(e.message))
      .finally(() => setRecargando(false));
  };
  useEffect(() => { if (adminKey) cargarResumen(); }, [dias, adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AdminKeyGate adminKey={adminKey} onSave={setAdminKey}>
      <div className="space-y-4 pb-10">
        <div>
          <h2 className="text-[28px] leading-[1.1] lg:text-xl lg:leading-normal font-bold text-slate-900 flex items-center gap-2"><ThumbsUp size={18} /> Retroalimentación</h2>
          <p className="text-sm text-slate-500">
            Cómo califica tu equipo las respuestas de Sofía en Telegram con 👍 / 👎, y qué cambiaría en las que salieron mal.
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex gap-1.5">
            {PERIODOS_RETRO.map((p) => (
              <button
                key={p} onClick={() => setDias(p)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium ${dias === p ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                Últimos {p} días
              </button>
            ))}
          </div>
          <button onClick={cargarResumen} disabled={recargando} className="flex items-center gap-1.5 text-xs text-blue-900 font-medium disabled:opacity-50">
            <RefreshCw size={13} className={recargando ? "animate-spin" : ""} /> Actualizar
          </button>
        </div>

        <div className="flex gap-2 border-b border-slate-200">
          {[["resumen", "Resumen"], ["revision", `Revisar${resumen && resumen.por_revisar ? ` (${resumen.por_revisar})` : ""}`]].map(([id, nombre]) => (
            <button
              key={id} onClick={() => setSubvista(id)}
              className={`px-3 py-2 text-sm font-semibold border-b-2 -mb-px whitespace-nowrap ${subvista === id ? "border-blue-900 text-blue-900" : "border-transparent text-slate-400"}`}
            >
              {nombre}
            </button>
          ))}
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
        <div style={{ opacity: recargando && resumen ? 0.6 : 1, transition: "opacity 150ms" }}>
          {subvista === "resumen" ? (
            resumen ? <ResumenRetroalimentacion resumen={resumen} /> : !error && <p className="text-sm text-slate-400">Cargando…</p>
          ) : (
            <RevisionRetroalimentacion adminKey={adminKey} dias={dias} onCambio={cargarResumen} />
          )}
        </div>
      </div>
    </AdminKeyGate>
  );
}

const DASHBOARD_CACHE_KEY = "sofia_dashboard_cache";
const DASHBOARD_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos — suficiente para no repetir la consulta al ir y venir de pestañas, pero sigue "casi en vivo"
const RANGOS_DASHBOARD = [
  { valor: "actual", etiqueta: "Mes actual" },
  { valor: "3m", etiqueta: "Últimos 3 meses" },
  { valor: "6m", etiqueta: "Semestral (6 meses)" },
  { valor: "anio", etiqueta: "Año" },
];

function DashboardLive({ adminKey }) {
  const [rango, setRango] = useState("actual");
  const [informe, setInforme] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [actualizadoEn, setActualizadoEn] = useState(null);
  const [descargandoPdf, setDescargandoPdf] = useState(false);

  const claveCache = `sofia_dashboard_cache_${rango}`;

  const leerCache = () => {
    try {
      const crudo = sessionStorage.getItem(claveCache);
      if (!crudo) return null;
      const { datos, en } = JSON.parse(crudo);
      if (Date.now() - en > DASHBOARD_CACHE_TTL_MS) return null; // venció
      return { datos, en };
    } catch {
      return null;
    }
  };

  const cargar = async (forzar = false) => {
    if (!forzar) {
      const cache = leerCache();
      if (cache) {
        setInforme(cache.datos);
        setActualizadoEn(new Date(cache.en));
        return;
      }
    }
    setCargando(true);
    setError("");
    try {
      const datos = await adminFetch(`/admin/informe-mensual?rango=${rango}`, adminKey);
      setInforme(datos);
      const en = Date.now();
      setActualizadoEn(new Date(en));
      sessionStorage.setItem(claveCache, JSON.stringify({ datos, en }));
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => { cargar(false); }, [rango]); // eslint-disable-line react-hooks/exhaustive-deps

  const descargarPdf = async () => {
    setDescargandoPdf(true);
    setError("");
    try {
      const resp = await fetch(`${BOT_API_URL}/admin/informe-mensual/pdf?rango=${rango}`, {
        headers: { "X-Admin-Key": adminKey },
      });
      if (!resp.ok) throw new Error(`No se pudo generar el PDF (HTTP ${resp.status})`);
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `dashboard_${rango}_${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message);
    } finally {
      setDescargandoPdf(false);
    }
  };

  const nombresMes = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const ahora = new Date();
  const total = informe?.total_consultas || 0;
  const pctConfianzaAlta = total ? Math.round(((informe.por_confianza?.alta || 0) / total) * 100) : 0;
  const pctSentimientoNeg = total ? Math.round(((informe.por_sentimiento?.negativo || 0) / total) * 100) : 0;
  const indicesServicio = informe?.indices_servicio || {};
  const pctLimpieza = indicesServicio.limpieza?.pct;
  const pctMantenimiento = indicesServicio.mantenimiento?.pct;
  const colorIndice = (pct) => pct == null ? "#94a3b8" : pct >= 70 ? "#16a34a" : pct >= 40 ? "#d97706" : "#dc2626";
  // Preferir los campos por unidad (más detallados); si el backend
  // desplegado todavía no los manda, usar los de propiedad para no romper.
  const porUnidadVolumen = informe?.por_unidad || informe?.por_propiedad || {};
  const alertasConfianzaBaja = informe?.confianza_baja_por_unidad || informe?.confianza_baja_por_propiedad || {};
  const alertasSentimientoNeg = informe?.sentimiento_negativo_por_unidad || informe?.sentimiento_negativo_por_propiedad || {};

  return (
    <div className="space-y-4" id="sofia-dashboard-print">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-[28px] leading-[1.1] lg:text-xl lg:leading-normal font-bold text-slate-900 flex items-center gap-2"><LayoutDashboard size={18} /> Dashboard</h2>
          <p className="text-sm text-slate-500">
            {informe?.periodo_etiqueta || `${nombresMes[ahora.getMonth()]} ${ahora.getFullYear()}`} · datos guardados en este navegador hasta 5 min, para no golpear la base de datos en cada visita.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap no-imprimir">
          <select
            value={rango}
            onChange={(e) => setRango(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-sm bg-white text-slate-700"
          >
            {RANGOS_DASHBOARD.map((r) => <option key={r.valor} value={r.valor}>{r.etiqueta}</option>)}
          </select>
          <button onClick={() => cargar(true)} disabled={cargando} className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 flex items-center gap-1.5 disabled:opacity-40">
            <RefreshCw size={14} className={cargando ? "animate-spin" : ""} /> Actualizar
          </button>
          <button onClick={() => window.print()} className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600">
            🖨️ Imprimir
          </button>
          <button onClick={descargarPdf} disabled={descargandoPdf} className="text-sm rounded-lg border border-slate-300 px-3 py-2 text-slate-600 disabled:opacity-40">
            {descargandoPdf ? "Generando…" : "📄 Descargar PDF"}
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      {informe && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-2xl font-extrabold text-blue-900"><Contador valor={total} /></p>
              <p className="text-[11px] text-slate-500 uppercase tracking-wide mt-1">
                Consultas este mes
                <InfoTip texto="Cuenta cada mensaje de huésped que Sofía clasificó este mes. No incluye las respuestas del bot, solo lo que preguntó la gente." />
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-2xl font-extrabold" style={{ color: pctConfianzaAlta >= 70 ? "#16a34a" : pctConfianzaAlta >= 40 ? "#d97706" : "#dc2626" }}>
                <Contador valor={pctConfianzaAlta} sufijo="%" />
              </p>
              <p className="text-[11px] text-slate-500 uppercase tracking-wide mt-1">
                Confianza alta
                <InfoTip texto="% de consultas donde Sofía identificó con certeza la propiedad Y la unidad, y encontró información para responder. Sin eso, la respuesta queda en confianza media o baja." />
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-2xl font-extrabold" style={{ color: pctSentimientoNeg >= 20 ? "#dc2626" : pctSentimientoNeg >= 10 ? "#d97706" : "#16a34a" }}>
                <Contador valor={pctSentimientoNeg} sufijo="%" />
              </p>
              <p className="text-[11px] text-slate-500 uppercase tracking-wide mt-1">
                Sentimiento negativo
                <InfoTip texto="% de consultas donde Gemini clasificó el tono del mensaje del huésped como negativo (queja, molestia). No mide si Sofía respondió bien, solo cómo llegó el huésped." />
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-2xl font-extrabold" style={{ color: colorIndice(pctLimpieza) }}>
                {pctLimpieza != null ? <Contador valor={pctLimpieza} sufijo="%" /> : "—"}
              </p>
              <p className="text-[11px] text-slate-500 uppercase tracking-wide mt-1">
                Índice de limpieza
                <InfoTip texto="De los reportes de LIMPIEZA del mes: % que NO tuvo otro reporte del mismo tipo, en la misma unidad, dentro de los 7 días siguientes. Es una aproximación — todavía no hay un botón para marcar un reporte como 'resuelto'." />
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-2xl font-extrabold" style={{ color: colorIndice(pctMantenimiento) }}>
                {pctMantenimiento != null ? <Contador valor={pctMantenimiento} sufijo="%" /> : "—"}
              </p>
              <p className="text-[11px] text-slate-500 uppercase tracking-wide mt-1">
                Índice de mantenimiento
                <InfoTip texto="De los reportes de MANTENIMIENTO del mes: % que NO tuvo otro reporte del mismo tipo, en la misma unidad, dentro de los 7 días siguientes. Es una aproximación — todavía no hay un botón para marcar un reporte como 'resuelto'." />
              </p>
            </div>
          </div>

          {total > 0 && (
            <>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-sm bg-orange-500" /> Por tipo, sentimiento y confianza
              </p>
              <div className="grid gap-3 lg:grid-cols-3">
                <DonutMulti
                  titulo="Consultas por tipo"
                  entradas={Object.entries(informe.por_tipo).sort((a, b) => b[1] - a[1])}
                  colorPara={(_, i) => PALETA_DASH[i % PALETA_DASH.length]}
                  infoTexto="Gemini clasifica cada mensaje del huésped en una categoría: informativa, mantenimiento, limpieza, queja, solicitud de excepción o emergencia. El % del centro es el de la categoría más frecuente."
                />
                <DonutMulti
                  titulo="Consultas por sentimiento"
                  entradas={Object.entries(informe.por_sentimiento).sort((a, b) => b[1] - a[1])}
                  colorPara={(label) => COLOR_SENTIMIENTO[label] || "#94a3b8"}
                  infoTexto="Gemini evalúa el tono del mensaje del huésped: positivo, neutral o negativo. No mide la respuesta de Sofía, solo cómo llegó el huésped."
                />
                <DonutMulti
                  titulo="Confianza de respuestas"
                  entradas={Object.entries(informe.por_confianza).sort((a, b) => b[1] - a[1])}
                  colorPara={(label) => COLOR_CONFIANZA[label] || "#94a3b8"}
                  infoTexto="Alta: se identificó la propiedad y la unidad, y había información para responder. Media: se identificó la propiedad pero no la unidad exacta. Baja: no se identificó la propiedad o no se encontró información."
                />
              </div>

              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5 pt-1">
                <span className="w-1.5 h-1.5 rounded-sm bg-orange-500" /> Por unidad
              </p>
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4">
                  <p className="text-sm font-semibold text-slate-800 mb-3">
                    Consultas por unidad
                    <InfoTip texto="Cada casa/apartamento puntual, no la propiedad completa — ej. 'Urban Escalante — Vistas de Volcanes (1411)' en vez de solo 'Urban Escalante'." />
                  </p>
                  {Object.entries(porUnidadVolumen)
                    .map(([u, tipos]) => [u, Object.values(tipos).reduce((a, b) => a + b, 0)])
                    .sort((a, b) => b[1] - a[1])
                    .map(([u, n]) => (
                      <BarraViva key={u} etiqueta={u} pct={Math.round((n / total) * 100)} color="#e1543c" />
                    ))}
                  <table className="w-full mt-2 text-xs">
                    <thead>
                      <tr className="text-slate-500"><th className="text-left font-semibold pb-1">Unidad</th><th className="text-left font-semibold pb-1">Desglose</th></tr>
                    </thead>
                    <tbody>
                      {Object.entries(porUnidadVolumen).map(([u, tipos]) => (
                        <tr key={u} className="border-t border-slate-100">
                          <td className="py-1.5 text-slate-700 font-medium">{u}</td>
                          <td className="py-1.5 text-slate-500">{Object.entries(tipos).map(([t, n]) => `${t}: ${n}`).join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(informe.rendimiento_por_unidad || []).length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4">
                    <p className="text-sm font-semibold text-slate-800 mb-1">
                      Rendimiento del bot por unidad
                      <InfoTip texto="Confianza = % de respuestas de esa unidad puntual con confianza alta. Sentimiento = % de respuestas sin sentimiento negativo. Verde ≥70%/80%, amarillo ≥40%/60%, rojo por debajo." />
                    </p>
                    <p className="text-xs text-slate-400 mb-3">Verde = va bien · amarillo = revisar · rojo = necesita atención.</p>
                    {informe.rendimiento_por_unidad.map((r) => (
                      <div key={r.unidad} className="mb-3 pb-3 border-b border-slate-100 last:border-0 last:mb-0 last:pb-0">
                        <p className="text-xs font-medium text-slate-700 mb-1.5">{r.unidad} <span className="text-slate-400">({r.total_consultas} consultas)</span></p>
                        <BarraViva etiqueta="Confianza alta" pct={r.confianza_pct} color={COLOR_SEMAFORO_DASH[r.confianza_color]} />
                        <BarraViva etiqueta="Sin sentimiento negativo" pct={r.sentimiento_pct} color={COLOR_SEMAFORO_DASH[r.sentimiento_color]} />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {(indicesServicio.limpieza?.por_unidad?.length > 0 || indicesServicio.mantenimiento?.por_unidad?.length > 0) && (
                <div className="grid gap-3 lg:grid-cols-2">
                  {indicesServicio.limpieza?.por_unidad?.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <p className="text-sm font-semibold text-slate-800 mb-1">
                        Índice de limpieza por unidad
                        <InfoTip texto="% de reportes de limpieza de esa unidad que no necesitaron un reporte de seguimiento del mismo tipo dentro de los 7 días siguientes." />
                      </p>
                      <p className="text-xs text-slate-400 mb-3">De {indicesServicio.limpieza.total_reportes} reportes de limpieza este mes.</p>
                      {indicesServicio.limpieza.por_unidad.map((u) => (
                        <BarraViva key={u.unidad} etiqueta={`${u.unidad} (${u.total_reportes})`} pct={u.pct} color={COLOR_SEMAFORO_DASH[u.color]} />
                      ))}
                    </div>
                  )}
                  {indicesServicio.mantenimiento?.por_unidad?.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <p className="text-sm font-semibold text-slate-800 mb-1">
                        Índice de mantenimiento por unidad
                        <InfoTip texto="% de reportes de mantenimiento de esa unidad que no necesitaron un reporte de seguimiento del mismo tipo dentro de los 7 días siguientes." />
                      </p>
                      <p className="text-xs text-slate-400 mb-3">De {indicesServicio.mantenimiento.total_reportes} reportes de mantenimiento este mes.</p>
                      {indicesServicio.mantenimiento.por_unidad.map((u) => (
                        <BarraViva key={u.unidad} etiqueta={`${u.unidad} (${u.total_reportes})`} pct={u.pct} color={COLOR_SEMAFORO_DASH[u.color]} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5 pt-1">
                <span className="w-1.5 h-1.5 rounded-sm bg-orange-500" /> Alertas
              </p>
              <div className="space-y-3">
                <TarjetaAlerta
                  vacia={Object.keys(alertasConfianzaBaja).length === 0}
                  tituloVacio="Ninguna unidad con respuestas de baja confianza este mes."
                  subtituloVacio="Cruzalo con los avisos de la lista de propiedades en Admin."
                  tituloConDatos="Unidades con respuestas de baja confianza"
                  datos={alertasConfianzaBaja}
                />
                <TarjetaAlerta
                  vacia={Object.keys(alertasSentimientoNeg).length === 0}
                  tituloVacio="Ninguna unidad con sentimiento negativo este mes."
                  subtituloVacio="Sin ejemplos de baja confianza que revisar."
                  tituloConDatos="Unidades con sentimiento negativo"
                  datos={alertasSentimientoNeg}
                />
              </div>

              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide flex items-center gap-1.5 pt-1">
                <span style={{ color: "#d97706" }}>●</span><span style={{ color: "#dc2626" }}>●</span> Por revisar — confianza media o baja
              </p>
              <ListaPorRevisar
                ejemplos={informe.ejemplos_por_revisar}
                resueltas={informe.ejemplos_resueltos_auto || []}
                resueltasTotal={informe.revision_auto?.resueltas || 0}
                adminKey={adminKey}
                onCambio={() => cargar(true)}
              />
            </>
          )}

          {actualizadoEn && (
            <p className="text-[11px] text-slate-400 text-right">Actualizado {actualizadoEn.toLocaleTimeString("es-CR")}</p>
          )}
        </>
      )}
    </div>
  );
}

function DashboardView() {
  const [adminKey, setAdminKey] = useAdminKey();
  return (
    <AdminKeyGate adminKey={adminKey} onSave={setAdminKey}>
      <DashboardLive adminKey={adminKey} />
    </AdminKeyGate>
  );
}

function FaqsPanel({ adminKey }) {
  const [general, setGeneral] = useState(null);
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = () => {
    setError("");
    adminFetch("/admin/general", adminKey)
      .then((datos) => setGeneral({ faqs: [], ...datos }))
      .catch((e) => setError(e.message));
  };

  useEffect(cargar, [adminKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFaq = (i, campo, valor) =>
    setGeneral((g) => ({ ...g, faqs: g.faqs.map((f, idx) => (idx === i ? { ...f, [campo]: valor } : f)) }));

  const agregarFaq = () => setGeneral((g) => ({ ...g, faqs: [...g.faqs, { q: "", a: "" }] }));
  const eliminarFaq = (i) => setGeneral((g) => ({ ...g, faqs: g.faqs.filter((_, idx) => idx !== i) }));

  const guardar = async () => {
    setGuardando(true);
    setError("");
    setAviso("");
    try {
      // Solo se tocan las FAQs acá — el resto de "general" (mensajes
      // frecuentes, contactos, formulario, etc.) se manda tal cual vino,
      // para no perder nada que este panel no edita.
      await adminFetch("/admin/general", adminKey, { method: "POST", body: JSON.stringify(general) });
      setAviso("Guardado — el sitio y la búsqueda del bot se actualizan en un par de minutos.");
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  if (!general) {
    return error ? <p className="text-sm text-red-600">{error}</p> : null;
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <button type="button" onClick={() => setAbierto(!abierto)} className="w-full flex items-center justify-between text-left">
        <span className="text-sm font-semibold text-slate-800">Preguntas frecuentes (FAQs generales) ({general.faqs.length})</span>
        {abierto ? <ChevronUp size={18} className="text-slate-400 shrink-0" /> : <ChevronDown size={18} className="text-slate-400 shrink-0" />}
      </button>
      {abierto && (<div className="mt-1">
      <p className="text-xs text-slate-400 mb-3">
        Se aplican a las 13 propiedades por igual — si algo solo aplica a una propiedad puntual, va en los
        datos de esa propiedad, no acá.
      </p>

      <div className="space-y-3">
        {general.faqs.map((f, i) => (
          <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <input
                value={f.q}
                onChange={(e) => setFaq(i, "q", e.target.value)}
                placeholder="Pregunta"
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-medium"
              />
              <button onClick={() => eliminarFaq(i)} className="shrink-0 text-red-500 p-1.5" aria-label="Eliminar">
                <Trash2 size={16} />
              </button>
            </div>
            <textarea
              value={f.a}
              onChange={(e) => setFaq(i, "a", e.target.value)}
              placeholder="Respuesta"
              rows={2}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
          </div>
        ))}
      </div>

      <button onClick={agregarFaq} className="mt-3 text-sm text-blue-900 font-medium flex items-center gap-1">
        <Plus size={14} /> Agregar FAQ
      </button>

      <div className="flex items-center gap-3 mt-4 pt-3 border-t border-slate-100">
        <button onClick={guardar} disabled={guardando} className="text-sm rounded-lg bg-blue-900 text-white px-3 py-2 disabled:opacity-40">
          {guardando ? "Guardando…" : "Guardar"}
        </button>
        {aviso && <p className="text-xs text-emerald-700">{aviso}</p>}
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>
      </div>)}
    </div>
  );
}

function AdminView() {
  const [adminKey, setAdminKey] = useAdminKey();
  const [vista, setVista] = useState("lista"); // 'lista' | 'nueva' | id de propiedad
  const [propiedades, setPropiedades] = useState([]);
  const [camposPersonalizados, setCamposPersonalizados] = useState([]);
  const [propiedadEditando, setPropiedadEditando] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  const cargarListas = async () => {
    setCargando(true);
    setError("");
    try {
      const [props, campos] = await Promise.all([
        adminFetch("/admin/propiedades", adminKey),
        adminFetch("/admin/campos", adminKey),
      ]);
      setPropiedades(props);
      setCamposPersonalizados(campos);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (adminKey) cargarListas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminKey]);

  const abrirEdicion = async (resumen) => {
    setCargando(true);
    setError("");
    try {
      const completa = await adminFetch(`/admin/propiedades/${resumen.id}`, adminKey);
      setPropiedadEditando(completa);
      setVista(resumen.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setCargando(false);
    }
  };

  const guardarPropiedad = async (datos) => {
    setGuardando(true);
    setError("");
    try {
      await adminFetch("/admin/propiedades", adminKey, { method: "POST", body: JSON.stringify(datos) });
      setAviso("Guardado. El sitio se va a actualizar solo en unos minutos (redeploy automático).");
      setVista("lista");
      setPropiedadEditando(null);
      cargarListas();
    } catch (e) {
      setError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <AdminKeyGate adminKey={adminKey} onSave={setAdminKey}>
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[28px] leading-[1.1] lg:text-xl lg:leading-normal font-bold text-slate-900 flex items-center gap-2"><Settings size={18} /> Admin</h2>
            <p className="text-sm text-slate-500">Agregar, editar y eliminar propiedades — se guarda en Supabase y el sitio se actualiza solo.</p>
          </div>
          {vista !== "lista" && (
            <button onClick={() => { setVista("lista"); setPropiedadEditando(null); }} className="text-sm text-blue-900 font-medium">
              ← Volver a la lista
            </button>
          )}
        </div>

        {aviso && <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{aviso}</p>}
        {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        {cargando && <p className="text-sm text-slate-400">Cargando…</p>}

        {vista === "lista" && !cargando && (
          <>
            <ConfiguracionGeneralPanel adminKey={adminKey} />
            <FaqsPanel adminKey={adminKey} />
            <InformeMensualPanel adminKey={adminKey} />
            <ImportarJsonPanel adminKey={adminKey} />
            <ImportarCercaniasPanel adminKey={adminKey} />
            <CompletarDesdeAirbnbPanel adminKey={adminKey} />
            <CamposPersonalizadosPanel campos={camposPersonalizados} adminKey={adminKey} onCambio={cargarListas} />
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">Propiedades ({propiedades.length})</p>
              <ListaConEdicion
                items={propiedades}
                renderLabel={(p) => (
                  <div>
                    <p className="text-sm font-medium text-slate-800">{p.nombre}</p>
                    <p className="text-xs text-slate-400">{p.zona}</p>
                    {p.avisos?.length > 0 && (
                      <details className="mt-1">
                        <summary className="text-xs text-red-600 font-medium cursor-pointer">
                          ⚠ {p.avisos.length} dato{p.avisos.length === 1 ? "" : "s"} importante{p.avisos.length === 1 ? "" : "s"} faltante{p.avisos.length === 1 ? "" : "s"}
                        </summary>
                        <ul className="mt-1 space-y-0.5">
                          {p.avisos.map((a, i) => <li key={i} className="text-xs text-red-500">• {a}</li>)}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
                onEdit={abrirEdicion}
                addLabel="Agregar propiedad"
                onAdd={() => { setPropiedadEditando(null); setVista("nueva-intro"); }}
              />
            </div>
          </>
        )}

        {vista === "nueva-intro" && (
          <NuevaPropiedadIntro
            adminKey={adminKey}
            onListo={(campos) => { setPropiedadEditando(campos); setVista("nueva"); }}
            onOmitir={() => { setPropiedadEditando(null); setVista("nueva"); }}
          />
        )}

        {(vista === "nueva" || (vista !== "lista" && propiedadEditando)) && (
          <PropertyForm
            key={propiedadEditando?.id || "nueva"}
            propiedadInicial={propiedadEditando}
            esNueva={vista === "nueva"}
            camposPersonalizados={camposPersonalizados}
            onGuardar={guardarPropiedad}
            onCancelar={() => { setVista("lista"); setPropiedadEditando(null); }}
            guardando={guardando}
            error={error}
            adminKey={adminKey}
          />
        )}
      </div>
    </AdminKeyGate>
  );
}

// Hoja inferior (bottom sheet) estilo iOS: sube desde abajo con fondo atenuado.
function HojaInferior({ abierta, onCerrar, titulo, children }) {
  useEffect(() => {
    if (!abierta) return undefined;
    const alTecla = (e) => { if (e.key === "Escape") onCerrar(); };
    document.addEventListener("keydown", alTecla);
    return () => document.removeEventListener("keydown", alTecla);
  }, [abierta, onCerrar]);
  if (!abierta) return null;
  return (
    <div className="fixed inset-0 z-[70] lg:hidden" role="dialog" aria-modal="true" aria-label={titulo}>
      <button type="button" aria-label="Cerrar" onClick={onCerrar} className="sofia-hoja-fondo absolute inset-0 w-full h-full cursor-default" style={{ background: "rgba(0,0,0,0.4)" }} />
      <div className="sofia-hoja absolute bottom-0 left-0 right-0 max-h-[88vh] overflow-y-auto bg-slate-50 rounded-t-[20px]" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        <div className="sticky top-0 z-10 bg-slate-50 pt-2 pb-2 px-4">
          <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-slate-200" />
          <div className="flex items-center justify-between">
            <span className="w-16" />
            <p className="text-[17px] font-semibold text-slate-900">{titulo}</p>
            <button type="button" onClick={onCerrar} className="w-16 text-right text-[17px] text-blue-900 font-medium">Listo</button>
          </div>
        </div>
        <div className="px-4 pb-6 space-y-5">{children}</div>
      </div>
    </div>
  );
}

// Lista agrupada estilo iOS: filas dentro de una tarjeta, con flecha ›.
function ListaIOS({ titulo, filas, zona }) {
  const gm = zona ? GROUP_META[zona] : null;
  return (
    <div className={gm ? "rounded-[18px] p-2" : ""} style={gm ? panelZona(gm) : undefined}>
      {titulo && (
        <p className={`px-3 pb-1.5 pt-0.5 text-[13px] font-semibold uppercase tracking-wide flex items-center gap-1.5 ${gm ? gm.badgeText : "text-slate-500"}`}>
          {gm && <span className={`w-2 h-2 rounded-full ${gm.dot}`} />}{titulo}
        </p>
      )}
      <div className="rounded-[14px] overflow-hidden" style={{ ...(gm ? fondoZona(gm, 16) : { background: "var(--card)" }), boxShadow: SOMBRA_BOTON }}>
        {filas.map((f, i) => (
          <button
            key={f.id}
            type="button"
            onClick={f.onClick}
            className={`w-full flex items-center gap-3 px-4 py-3 text-left active:bg-slate-200 ${i < filas.length - 1 ? "border-b border-slate-200" : ""}`}
          >
            {f.Icono && <f.Icono size={20} className="text-blue-900 shrink-0" />}
            <span className={`flex-1 text-[17px] ${f.activo ? "text-blue-900 font-semibold" : "text-slate-900"}`}>{f.nombre}</span>
            {f.activo ? <Check size={18} className="text-blue-900" /> : <ChevronRight size={18} className="text-slate-400" />}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  const [selected, setSelected] = useState("home");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [hoja, setHoja] = useState(null); // hoja inferior (móvil): "props" | "mas" | null
  const [highlightTerm, setHighlightTerm] = useState("");

  // Spotlight que sigue el cursor: en cada movimiento, si el mouse está
  // sobre una tarjeta, actualiza --mx/--my con la posición relativa
  // (usadas por el ::before de la tarjeta en index.css).
  // (Se quitó la animación "aparecer al entrar en pantalla" — con
  // propiedades largas, varias tarjetas podían quedar con opacity:0 sin
  // que el IntersectionObserver llegara a marcarlas .in-view, dejando
  // espacios en blanco en la edición. Ahora todas las tarjetas se ven
  // de una vez, sin depender de hacer scroll.)
  useEffect(() => {
    const SELECTOR = ".rounded-2xl.border.border-slate-200.bg-white";
    const alMoverMouse = (e) => {
      const tarjeta = e.target.closest(SELECTOR);
      if (!tarjeta) return;
      const rect = tarjeta.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * 100;
      const my = ((e.clientY - rect.top) / rect.height) * 100;
      tarjeta.style.setProperty("--mx", `${mx}%`);
      tarjeta.style.setProperty("--my", `${my}%`);
    };
    document.addEventListener("mousemove", alMoverMouse);
    return () => document.removeEventListener("mousemove", alMoverMouse);
  }, []);

  // Propiedades en orden alfabético para el menú (Inicio siempre va primero, fijo)
  const alphabeticalProperties = useMemo(
    () => [...DATA.properties].sort((a, b) => a.name.localeCompare(b.name, "es")),
    []
  );

  const navItems = useMemo(
    () => [{ id: "home", name: "Inicio", icon: true, group: null }, ...alphabeticalProperties.map((p) => ({ id: p.id, name: p.name, group: p.group }))],
    [alphabeticalProperties]
  );

  // Índice de búsqueda: recorre propiedades, unidades y datos generales
  // para poder encontrar coincidencias de contenido (ej. "42", "S2P34", "aditum")
  const searchIndex = useMemo(() => {
    const items = [];
    const push = (label, sub, propertyId, text) => {
      items.push({ label, sub, propertyId, text: normalizeStr(text) });
    };

    // Contenido general de Inicio (mensajes frecuentes, contactos, FAQs, comunicación)
    (DATA.general.mensajesFrecuentes || []).forEach((m) => {
      push(m.title, "Inicio · Mensajes frecuentes", "home", `${m.title} ${m.body}`);
    });
    (DATA.general.contactos || []).forEach((c) => {
      push(c.label, "Inicio · Contactos rápidos", "home", `${c.label} ${c.value} ${c.note || ""}`);
    });
    (DATA.general.faqs || []).forEach((f) => {
      push(f.q, "Inicio · Preguntas frecuentes", "home", `${f.q} ${f.a}`);
    });
    if (DATA.general.comunicacion) {
      push(DATA.general.comunicacion.titulo, "Inicio", "home", `${DATA.general.comunicacion.titulo} ${DATA.general.comunicacion.bullets.join(" ")}`);
    }
    if (DATA.general.formulario) {
      push("Formulario diario", "Inicio", "home", `${DATA.general.formulario.texto} ${DATA.general.formulario.espaciosObligatorios || ""}`);
    }

    DATA.properties.forEach((p) => {
      push(p.name, p.zone, p.id, `${p.name} ${p.zone} ${p.owner || ""} ${p.note || ""}`);

      (p.quickInfo || []).forEach(([k, v]) => {
        push(`${k}: ${v}`, p.name, p.id, `${p.name} ${k} ${v}`);
      });

      (p.rules || []).forEach((r) => {
        push(r.length > 70 ? r.slice(0, 70) + "…" : r, `${p.name} · Horarios`, p.id, `${p.name} ${r}`);
      });

      if (p.correoTemplate) {
        push(p.correoTemplate.title, p.name, p.id, `${p.name} ${p.correoTemplate.title} ${p.correoTemplate.body}`);
      }

      (p.messages || []).forEach((m) => {
        push(m.title, p.name, p.id, `${p.name} ${m.title} ${m.body}`);
      });

      if (p.publicInfo) {
        const pi = p.publicInfo;
        if (pi.amenities && pi.amenities.length) {
          push("Amenidades", p.name, p.id, `${p.name} amenidades ${pi.amenities.join(" ")}`);
        }
        (pi.rules || []).forEach((r) => {
          push(r.length > 70 ? r.slice(0, 70) + "…" : r, `${p.name} · Reglas de la casa`, p.id, `${p.name} ${r}`);
        });
        (pi.nearby || []).forEach((n) => {
          const text = n && typeof n === "object" ? n.text : n;
          push(text, `${p.name} · Cerca de la propiedad`, p.id, `${p.name} ${text}`);
        });
        if (pi.note) push(pi.note.length > 70 ? pi.note.slice(0, 70) + "…" : pi.note, p.name, p.id, `${p.name} ${pi.note}`);
      }

      if (p.localExperiences) {
        push("Experiencias y actividades cercanas", p.name, p.id, `${p.name} tours actividades experiencias localbird ${p.localExperiences.resumen} ${(p.localExperiences.categorias || []).join(" ")} ${(p.localExperiences.destacados || []).map((d) => d.nombre).join(" ")}`);
      }

      if (p.guiaDigital) {
        push("Guía digital del huésped", p.name, p.id, `${p.name} guia digital huesped ${p.guiaDigital.nota || ""}`);
      }

      (p.units || []).forEach((u) => {
        const baseFields = [u.name, u.num, u.pax, u.parqueo, u.accessCode, u.forms, u.correo, u.whatsapp, u.app].filter(Boolean).join(" ");
        push(`${u.name}${u.num ? ` · ${u.num}` : ""}`, p.name, p.id, `${p.name} ${baseFields}`);

        (u.extra || []).forEach(([k, v]) => {
          push(`${k}: ${v}`, `${p.name} · ${u.name}`, p.id, `${p.name} ${u.name} ${k} ${v}`);
        });

        (u.rooms || []).forEach((r) => {
          push(r, `${p.name} · ${u.name} · Habitaciones`, p.id, `${p.name} ${u.name} ${r}`);
        });

        (u.inventario || []).forEach((cat) => {
          (cat.items || []).forEach((it) => {
            push(it, `${p.name} · ${u.name} · Inventario · ${cat.categoria}`, p.id, `${p.name} ${u.name} inventario ${cat.categoria} ${it}`);
          });
        });

        if (u.checkin) {
          const checkinMsgs = Array.isArray(u.checkin) ? u.checkin : [u.checkin];
          checkinMsgs.forEach((cm) => {
            push(cm.title, p.name, p.id, `${p.name} ${u.name} ${cm.title} ${cm.body}`);
          });
        }

        if (u.listing) {
          push(u.listing.title, `${p.name} · ficha pública`, p.id, `${p.name} ${u.name} ${u.listing.title} ${u.listing.description}`);
          if (u.listing.airbnbTitle) {
            push(u.listing.airbnbTitle, `${p.name} · ${u.name} · título en Airbnb`, p.id, `${p.name} ${u.name} ${u.listing.airbnbTitle} anuncio airbnb`);
          }
        }

        if (u.guiaDigital) {
          push("Guía digital del huésped", `${p.name} · ${u.name}`, p.id, `${p.name} ${u.name} guia digital huesped ${u.guiaDigital.nota || ""}`);
        }
      });
    });

    return items;
  }, []);

  const searchResults = useMemo(() => {
    const q = normalizeStr(search.trim());
    if (!q) return [];
    const seen = new Set();
    const out = [];
    for (const item of searchIndex) {
      if (!item.text.includes(q)) continue;
      const key = item.propertyId + "|" + item.label;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 20) break;
    }
    return out;
  }, [search, searchIndex]);

  const [searchFocused, setSearchFocused] = useState(false);

  const selectedProperty = DATA.properties.find((p) => p.id === selected);
  const touchInicio = React.useRef(null); // para detectar deslizamiento (swipe) entre propiedades en mobile

  // Al llegar desde un resultado del buscador, baja hasta la primera palabra resaltada
  // (en vez de quedarse arriba de la página). Reintenta unos instantes porque la
  // propiedad se pinta recién después de cambiar `selected`.
  useEffect(() => {
    const term = (highlightTerm || "").trim();
    if (!term || selected === "home") return undefined;
    let intentos = 0;
    const t = setInterval(() => {
      intentos += 1;
      const marca = document.querySelector("mark.bg-yellow-200");
      if (marca) {
        clearInterval(t);
        marca.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      // Hay textos que no pasan por <Highlight> (datos de la unidad, extras…): se busca
      // el término en el texto visible de la página y se marca con un contorno temporal.
      if (intentos >= 3) {
        const buscado = normalizeStr(term);
        const raiz = document.querySelector("main") || document.body;
        const caminante = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT);
        let nodo;
        while ((nodo = caminante.nextNode())) {
          const el = nodo.parentElement;
          if (!el || /^(SCRIPT|STYLE|INPUT|TEXTAREA)$/.test(el.tagName) || el.closest("[role=dialog]")) continue;
          if (!normalizeStr(nodo.nodeValue).includes(buscado)) continue;
          if (!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)) continue; // oculto
          clearInterval(t);
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          const previo = el.style.outline;
          el.style.outline = "2px solid #facc15";
          el.style.borderRadius = "6px";
          setTimeout(() => { el.style.outline = previo; }, 3500);
          return;
        }
      }
      if (intentos >= 10) clearInterval(t);
    }, 150);
    return () => clearInterval(t);
  }, [selected, highlightTerm]);

  const goToProperty = (id, term) => {
    setSelected(id);
    setSearch("");
    setMenuOpen(false);
    setHoja(null);
    setHighlightTerm(term || "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="sofia-fondo min-h-screen w-full max-w-full bg-slate-50 pb-28 lg:pb-10">
      <TelegramFloat />
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-6xl mx-auto">
          <div className="px-4 sm:px-6 lg:px-8 pt-3 pb-2 flex items-center gap-2">
            <button onClick={() => goToProperty("home")} className="flex items-center gap-2 min-w-0 shrink-0 lg:flex-initial text-left">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 overflow-hidden">
                <img src={logoSofia} alt="S.O.F.I.A." className="w-full h-full object-contain" />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-slate-900 text-sm leading-tight whitespace-nowrap">S.O.F.I.A.</p>
                <p className="hidden sm:block text-[11px] text-slate-400 leading-tight whitespace-nowrap">Sistema Operativo de Fidelización e Información Avanzada</p>
              </div>
            </button>

            {/* Búsqueda inline: solo en desktop/tablet (lg+), al lado del nombre */}
            <div className="hidden lg:block flex-1 max-w-sm relative ml-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
                placeholder="Buscar en el contenido... (ej. 42, S2P34, wifi)"
                className="w-full rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-700 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-blue-800"
              />
              {searchFocused && search.trim() && (
                <div className="absolute left-0 right-0 top-full mt-1 bg-white rounded-2xl border border-slate-200 shadow-lg max-h-80 overflow-y-auto z-30">
                  {searchResults.length === 0 ? (
                    <p className="text-sm text-slate-400 px-4 py-3">Sin resultados para "{search}"</p>
                  ) : (
                    searchResults.map((r, i) => (
                      <button
                        key={i}
                        onMouseDown={() => goToProperty(r.propertyId, search)}
                        className="w-full text-left px-4 py-2.5 border-b border-slate-100 last:border-0 hover:bg-slate-50"
                      >
                        <p className="text-sm font-medium text-slate-800 truncate">{r.label}</p>
                        <p className="text-xs text-slate-400 truncate">{r.sub}</p>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 lg:hidden" />

            <BotonTema />

            {/* Hamburguesa: solo en escritorio (en móvil está la barra inferior) */}
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="shrink-0 w-9 h-9 rounded-lg hidden lg:flex items-center justify-center text-slate-600 bg-slate-100 active:bg-slate-200"
              aria-label="Abrir menú"
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>

          {/* Search: mobile, debajo del header (en desktop ya está arriba, al lado del nombre) */}
          <div className="lg:hidden px-4 sm:px-6 pb-2 relative">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 150)}
              placeholder="Buscar en el contenido... (ej. 42, S2P34, wifi)"
              className="w-full rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-700 placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-blue-800"
            />
            {searchFocused && search.trim() && (
              <div className="absolute left-4 right-4 sm:left-6 top-full mt-1 bg-white rounded-2xl border border-slate-200 shadow-lg max-h-80 overflow-y-auto z-30">
                {searchResults.length === 0 ? (
                  <p className="text-sm text-slate-400 px-4 py-3">Sin resultados para "{search}"</p>
                ) : (
                  searchResults.map((r, i) => (
                    <button
                      key={i}
                      onMouseDown={() => goToProperty(r.propertyId, search)}
                      className="w-full text-left px-4 py-2.5 border-b border-slate-100 last:border-0 hover:bg-slate-50"
                    >
                      <p className="text-sm font-medium text-slate-800 truncate">{r.label}</p>
                      <p className="text-xs text-slate-400 truncate">{r.sub}</p>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Menú desplegable (grupos San José / Guanacaste-Jacó): en todos los tamaños, con hamburguesa */}
          {menuOpen && (
            <div className="px-4 sm:px-6 lg:px-8 pb-3 max-h-[60vh] overflow-y-auto sofia-menu-desplegable">
              <div className="flex flex-col gap-1 border-t border-slate-100 pt-2">
                <SelectorApariencia />
                {["sanjose", "jaco", "guanacaste"].map((groupId, gi) => {
                  const items = navItems.filter((i) => i.group === groupId);
                  if (items.length === 0) return null;
                  const gm = GROUP_META[groupId];
                  return (
                    <div key={groupId} className="mt-2 rounded-2xl p-2" style={{ animationDelay: `${120 + gi * 20}ms`, ...panelZona(gm) }}>
                      <p className={`sofia-menu-item flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide px-3 mb-1 ${gm.badgeText}`} style={{ animationDelay: `${120 + gi * 20}ms` }}>
                        <span className={`w-1.5 h-1.5 rounded-full ${gm.dot}`} />
                        {gm.label}
                      </p>
                      <div className="lg:grid lg:grid-cols-3 lg:gap-1">
                        {items.map((item, ii) => (
                          <button
                            key={item.id}
                            onClick={() => goToProperty(item.id)}
                            style={{ animationDelay: `${140 + gi * 20 + ii * 15}ms`, ...(selected === item.id ? { boxShadow: SOMBRA_BOTON } : { ...fondoZona(gm, 20), boxShadow: SOMBRA_BOTON }) }}
                            className={`sofia-menu-item w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium transition-colors flex items-center gap-2 ${
                              selected === item.id ? `${gm.pillActive} text-white` : "text-slate-800"
                            }`}
                          >
                            {item.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {/* Accesos administrativos: debajo de las propiedades (lo que más se busca), en fila horizontal */}
                <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap gap-1.5">
                  {[
                    { id: "home", label: "Inicio", Icono: Home },
                    { id: "mapa", label: "Mapa", Icono: MapPin },
                    { id: "multicalendario", label: "Multicalendario", Icono: Calendar },
                    { id: "dashboard", label: "Dashboard", Icono: LayoutDashboard },
                    { id: "admin", label: "Admin", Icono: Settings },
                    { id: "correcciones", label: "Correcciones", Icono: Wand2 },
                    { id: "retroalimentacion", label: "Retroalimentación", Icono: ThumbsUp },
                    { id: "revision", label: "Revisión de anuncios", Icono: ClipboardCheck },
                  ].map(({ id, label, Icono }, k) => (
                    <button
                      key={id}
                      onClick={() => goToProperty(id)}
                      style={{ animationDelay: `${200 + k * 20}ms` }}
                      className={`sofia-menu-item px-3 py-2 rounded-full text-sm font-medium transition-colors flex items-center gap-1.5 ${
                        selected === id ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600 active:bg-slate-200"
                      }`}
                    >
                      <Icono size={14} />
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div
        className="px-4 sm:px-6 lg:px-8 pt-4 max-w-6xl mx-auto"
        onTouchStart={(e) => { touchInicio.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
        onTouchEnd={(e) => {
          if (!touchInicio.current || !selectedProperty) return;
          const dx = e.changedTouches[0].clientX - touchInicio.current.x;
          const dy = e.changedTouches[0].clientY - touchInicio.current.y;
          touchInicio.current = null;
          if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return; // debe ser un deslizamiento sobre todo horizontal
          const idx = alphabeticalProperties.findIndex((p) => p.id === selected);
          if (idx === -1) return;
          const siguienteIdx = dx < 0 ? idx + 1 : idx - 1; // izquierda = siguiente, derecha = anterior
          const destino = alphabeticalProperties[siguienteIdx];
          if (destino) goToProperty(destino.id);
        }}
      >
        {selected !== "home" && (
          <button type="button" onClick={() => goToProperty("home")} className="lg:hidden -ml-1 mb-1 flex items-center text-[17px] text-blue-900">
            <ChevronLeft size={24} />Inicio
          </button>
        )}
        <HighlightContext.Provider value={highlightTerm}>
          {selected === "home" ? (
            <HomeView
              general={DATA.general}
              checkInGeneral={DATA.checkInGeneral}
              checkOutGeneral={DATA.checkOutGeneral}
              masterTable={DATA.masterTable}
              onOpenProperty={goToProperty}
            />
          ) : selected === "mapa" ? (
            <MapaView onOpenProperty={goToProperty} />
          ) : selected === "dashboard" ? (
            <DashboardView />
          ) : selected === "multicalendario" ? (
            <MulticalendarioView />
          ) : selected === "admin" ? (
            <AdminView />
          ) : selected === "correcciones" ? (
            <CorreccionesView />
          ) : selected === "retroalimentacion" ? (
            <RetroalimentacionView />
          ) : selected === "revision" ? (
            <RevisionAnunciosView onOpenProperty={goToProperty} />
          ) : selectedProperty ? (
            <PropertyView property={selectedProperty} />
          ) : (
            <p className="text-sm text-slate-400 text-center pt-10">Selecciona una propiedad arriba.</p>
          )}
        </HighlightContext.Provider>
      </div>


      {/* Barra de pestañas inferior (móvil), como en iOS */}
      <nav aria-label="Navegación principal" className="sofia-tabbar fixed bottom-0 left-0 right-0 z-30 lg:hidden">
        <div className="mx-auto flex max-w-md items-stretch justify-around px-2 pt-1.5">
          {[
            { id: "home", label: "Inicio", Icono: Home, on: () => goToProperty("home"), activo: selected === "home" && !hoja },
            { id: "props", label: "Propiedades", Icono: Building2, on: () => setHoja("props"), activo: hoja === "props" || (!!selectedProperty && !hoja) },
            { id: "mapa", label: "Mapa", Icono: MapPin, on: () => goToProperty("mapa"), activo: selected === "mapa" && !hoja },
            { id: "multicalendario", label: "Calendario", Icono: Calendar, on: () => goToProperty("multicalendario"), activo: selected === "multicalendario" && !hoja },
            { id: "mas", label: "Más", Icono: Ellipsis, on: () => setHoja("mas"), activo: hoja === "mas" || (["dashboard", "admin", "correcciones", "retroalimentacion", "revision"].includes(selected) && !hoja) },
          ].map(({ id, label, Icono, on, activo }) => (
            <button key={id} type="button" onClick={on} aria-current={activo ? "page" : undefined} className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[10px] font-medium ${activo ? "text-blue-900" : "text-slate-500"}`}>
              <Icono size={24} strokeWidth={activo ? 2.2 : 1.8} />
              {label}
            </button>
          ))}
        </div>
      </nav>

      <HojaInferior abierta={hoja === "props"} onCerrar={() => setHoja(null)} titulo="Propiedades">
        {["sanjose", "jaco", "guanacaste"].map((g) => {
          const filas = navItems.filter((i) => i.group === g).map((i) => ({ id: i.id, nombre: i.name, activo: selected === i.id, onClick: () => goToProperty(i.id) }));
          return filas.length ? <ListaIOS key={g} zona={g} titulo={GROUP_META[g].label} filas={filas} /> : null;
        })}
      </HojaInferior>

      <HojaInferior abierta={hoja === "mas"} onCerrar={() => setHoja(null)} titulo="Más">
        <ListaIOS
          filas={[
            { id: "dashboard", nombre: "Dashboard", Icono: LayoutDashboard, activo: selected === "dashboard", onClick: () => goToProperty("dashboard") },
            { id: "admin", nombre: "Admin", Icono: Settings, activo: selected === "admin", onClick: () => goToProperty("admin") },
            { id: "correcciones", nombre: "Correcciones", Icono: Wand2, activo: selected === "correcciones", onClick: () => goToProperty("correcciones") },
            { id: "retroalimentacion", nombre: "Retroalimentación", Icono: ThumbsUp, activo: selected === "retroalimentacion", onClick: () => goToProperty("retroalimentacion") },
            { id: "revision", nombre: "Revisión de anuncios", Icono: ClipboardCheck, activo: selected === "revision", onClick: () => goToProperty("revision") },
          ]}
        />
        <div className="rounded-[14px] bg-white py-2"><SelectorApariencia /></div>
      </HojaInferior>

      <style>{`
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        html, body { max-width: 100%; overflow-x: hidden; }
        img { max-width: 100%; }
      `}</style>
    </div>
  );
}
