# Berg und Beiz

Neuaufbau einer interaktiven Berg-und-Beiz-Karte als reine Frontend-Lösung mit:

- index.html
- style.css
- script.js

Ziel ist es, die bestehende Shiny-Karte funktional und visuell möglichst genau nachzubauen – ohne R/Shiny, stattdessen mit HTML, CSS und JavaScript.

## Grundlage

Die neue Umsetzung orientiert sich an den vorhandenen Referenzen aus:

- ui.R
- server.R
- helperfunctions.R
- Marker-PNGs
- JSON-Feed-Ausschnitt

Datenbasis:

- JSON-Feed mit Artikeln und Koordinaten
- Primärer Artikellink über seo_canonical_url
- Robuste Fallbacks für optionale oder fehlende Felder

## Anforderungen in Kürze

- Fullscreen-Karte mit Filterbereich
- dynamische Filter für Kategorie, Dauer, Schwierigkeit und Region
- Marker-Clustering
- kategoriebasierte Marker inklusive aktiver Zustände
- teaserbasierte Detailansicht nach Vorbild der bisherigen Shiny-Lösung
- responsives Verhalten für Desktop und Mobile
- strukturierter, wartbarer Vanilla-JS-Code

## Technischer Fokus

Bevorzugt wird Leaflet, sofern kein klarer Vorteil für MapLibre besteht.

Die Marker-Pfade sollen zentral konfigurierbar sein, damit AWS-/CDN-URLs einfach angepasst werden können.

## Status

Projektstart / Grundgerüst für den Frontend-Neuaufbau.
