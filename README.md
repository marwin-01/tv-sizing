# TV Sizing

Virtuellen Fernseher in echter Grösse mit der **Meta Quest 3** an die eigene Wand hängen – um vor dem Kauf zu sehen, welche Grösse passt.

Läuft als WebXR-Seite direkt im Quest-Browser, ohne App-Store und ohne Installation.

## Funktionen

- Grössen 43″, 50″, 55″, 65″ und beliebige eigene Zollangaben (20–120″)
- Automatische Wanderkennung über den Raumscan der Quest, TV wird bündig und gerade an die Wand gesetzt
- Feinjustierung per Controller-Stick und Höhen-Knöpfen
- Einstellbare Gerätedicke und Wandhalterung → zeigt, wie weit der TV absteht
- Bildinhalt: echter TV-Beitrag, Natur-Doku oder Animationsfilm (alle 1080p), Testbild mit Untertitel-Grössen oder eigenes Video (MP4)
- iPhone/iPad: Export als 3D-Modell für AR Quick Look, an der Wand platzierbar in echter Grösse
- Vergleichsrahmen: andere Grössen als farbige Umrisse gleichzeitig einblenden
- Live-Anzeige: Masse, Höhe über Boden, Abstand zu dir, Sichtwinkel und empfohlene Grösse
- Vorschau am PC-Bildschirm mit einstellbarem Sitzabstand

## Benutzen

1. In der Quest die Raumeinrichtung durchführen (Einstellungen → Physischer Raum → Raumeinrichtung), damit die Wände bekannt sind.
2. Im Quest-Browser `https://marwin-01.github.io/tv-sizing/` öffnen.
3. **AR starten** und die Erlaubnis für den Raumzugriff bestätigen.
4. Mit dem rechten Controller auf die Wand zielen (Ring wird grün) und Trigger drücken.

| Eingabe | Funktion |
|---|---|
| Menü über linkem Controller | mit rechtem Strahl + Trigger bedienen |
| Rechter Stick | TV entlang der Wand verschieben |
| Linker Stick hoch/runter | ±1 Zoll |
| A | Neu platzieren ein/aus |
| X | Menü ein/aus |

### iPhone / iPad

Safari auf iOS unterstützt kein WebXR. Stattdessen erscheint dort der Knopf **„Auf dem iPhone in AR ansehen“**: Er erzeugt ein USDZ-Modell des aktuell eingestellten TVs (Grösse, Dicke, Halterung, Standbild des Inhalts) und öffnet es in AR Quick Look. Auf die Wand zielen, antippen – Zoomen ist gesperrt, damit die Grösse echt bleibt. Video läuft in Quick Look nicht.

`?panel` an die URL anhängen zeigt das Brillen-Menü zum Testen auch am PC.

## Veröffentlichen (GitHub Pages)

Repo → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, Ordner `/ (root)` → Save. Nach ein bis zwei Minuten ist die Seite unter der Adresse oben erreichbar. WebXR braucht HTTPS, das liefert GitHub Pages automatisch.

## Technik

Reines HTML/JS ohne Build-Schritt. [three.js](https://threejs.org) (MIT) liegt in `vendor/`, damit nichts von einem CDN abhängt.

## Beispielvideos

- **TV-Beitrag:** „Hiplet: When Ballet Meets Hip-Hop“, Voice of America, gemeinfrei – gestreamt von [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Hiplet-_When_Ballet_Meets_Hip-Hop.webm)
- **Doku:** „Earth Day 2017 – 4K Earth Views From Space“, NASA, gemeinfrei – gestreamt von [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Earth_Day_2017_-_4K_Earth_Views_From_Space.webm) (1080p-Fassung)
- **Animation:** `media/big-buck-bunny-1080p.mp4` – liegt im Repo und dient als Ersatz, falls Wikimedia nicht erreichbar ist. 30-Sekunden-Ausschnitt aus *Big Buck Bunny*, © Blender Foundation, [peach.blender.org](https://peach.blender.org), lizenziert unter [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

## Grenzen

- Streaming-Dienste (YouTube, Netflix …) lassen sich nicht als Bild auf den TV legen, eigene MP4-Dateien schon.
- Video-URLs funktionieren nur, wenn der Server CORS erlaubt.
- Die Wandgenauigkeit hängt vom Raumscan ab, deshalb gibt es die Feinjustierung.
