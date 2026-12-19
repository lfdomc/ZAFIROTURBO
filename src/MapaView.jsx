import React, { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, ChevronRight } from "lucide-react";
import GEO from "./propiedades-geo.json";
import DATA from "./propiedades.json";

// Mapa de propiedades. Las coordenadas viven en src/propiedades.geojson
// (FeatureCollection de Points, orden GeoJSON: [lng, lat]).
// verificado:false = coordenada tomada del enlace "cómo llegar" (aproximada).
export default function MapaView({ onOpenProperty }) {
  const divRef = useRef(null);
  const mapRef = useRef(null);

  const features = useMemo(
    () => (GEO.features || []).filter((f) => f.geometry && f.geometry.type === "Point"),
    []
  );

  const sinCoordenadas = useMemo(() => {
    const conMapa = new Set(features.map((f) => f.properties.property_id));
    return (DATA.properties || []).filter((p) => !conMapa.has(p.id));
  }, [features]);

  useEffect(() => {
    if (!divRef.current || mapRef.current) return;
    const map = L.map(divRef.current, { scrollWheelZoom: true });
    mapRef.current = map;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    }).addTo(map);

    const bounds = [];
    features.forEach((f) => {
      const [lng, lat] = f.geometry.coordinates;
      const p = f.properties;
      bounds.push([lat, lng]);
      const marker = L.circleMarker([lat, lng], {
        radius: 9,
        color: "#ffffff",
        weight: 2,
        fillColor: p.verificado ? "#16a34a" : "#1e3a8a",
        fillOpacity: 0.95,
      }).addTo(map);
      const cont = document.createElement("div");
      const t = document.createElement("strong");
      t.textContent = p.name;
      const z = document.createElement("div");
      z.textContent = (p.zone || "") + (p.verificado ? "" : " · ubicación aproximada");
      const a = document.createElement("a");
      a.href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = "Abrir en Google Maps";
      cont.append(t, z, a);
      marker.bindPopup(cont);
    });
    if (bounds.length) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
    else map.setView([9.9, -84.9], 8);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [features]);

  function irA(f) {
    const map = mapRef.current;
    if (!map) return;
    const [lng, lat] = f.geometry.coordinates;
    map.setView([lat, lng], 15);
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
          <MapPin size={20} /> Mapa de propiedades
        </h2>
        <p className="text-sm text-slate-500">
          Azul = ubicación aproximada (del enlace de cómo llegar). Verde = verificada.
        </p>
      </div>
      <div ref={divRef} className="w-full rounded-xl border border-slate-200 overflow-hidden" style={{ height: "60vh", minHeight: 320 }} />
      <div className="grid gap-2 sm:grid-cols-2">
        {features.map((f) => (
          <div key={f.properties.property_id} className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
            <button onClick={() => irA(f)} className="flex-1 text-left">
              <div className="text-sm font-semibold text-slate-800">{f.properties.name}</div>
              <div className="text-xs text-slate-500">{f.properties.zone}</div>
            </button>
            <button onClick={() => onOpenProperty(f.properties.property_id)} className="text-slate-400" aria-label="Abrir propiedad">
              <ChevronRight size={18} />
            </button>
          </div>
        ))}
      </div>
      {sinCoordenadas.length > 0 && (
        <p className="text-xs text-slate-500">
          Sin coordenadas todavía: {sinCoordenadas.map((p) => p.nombre || p.name || p.id).join(", ")}.
        </p>
      )}
    </div>
  );
}
