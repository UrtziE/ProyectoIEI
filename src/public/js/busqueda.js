(() => {
    'use strict';

    const API_BUSQUEDA = '/api/busqueda/entidades';
    const API_MAPA = '/api/busqueda/mapa';

    const form = document.getElementById('form-busqueda');
    const resultsStatus = document.getElementById('estado-resultados');
    const tableWrap = document.getElementById('tabla-wrap');
    const tableBody = document.getElementById('tabla-resultados');
    const mapStatus = document.getElementById('estado-mapa');

    // Etiquetas legibles de cada ámbito, tomadas del desplegable "Tipo" que ya pinta el servidor
    const ambitoLabels = Object.fromEntries(
        [...form.elements.tipo.options].filter((option) => option.value).map((option) => [option.value, option.textContent.trim()])
    );

    // ---------- Utilidades ----------

    // Las fuentes de datos son externas: todo se inserta con textContent (nunca innerHTML) para evitar inyección de HTML.
    const element = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = text;
        return node;
    };

    // Solo se enlazan URLs http(s); "javascript:..." u otras se muestran como texto o se ignoran.
    const safeUrl = (value) => {
        try {
            const url = new URL(value);
            return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
        } catch {
            return null;
        }
    };

    const link = (url) => {
        const href = safeUrl(url);
        if (!href) return null;
        const anchor = element('a', '', 'Web');
        anchor.href = href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        return anchor;
    };

    const setStatus = (node, message, isError = false) => {
        node.textContent = message;
        node.classList.toggle('estado-error', isError);
    };

    const fetchEntidades = async (url) => {
        const response = await fetch(url);
        if (!response.ok) {
            const body = await response.json().catch(() => ({}));
            const details = Array.isArray(body.detalles) && body.detalles.length > 0 ? ` ${body.detalles.join(' ')}` : '';
            throw new Error((body.error || `Error ${response.status} al consultar la API de búsqueda.`) + details);
        }
        return response.json();
    };

    // ---------- Formulario y tabla de resultados ----------

    const clearResults = () => {
        tableBody.replaceChildren();
        tableWrap.hidden = true;
    };

    const renderResults = (entidades) => {
        const rows = entidades.map((entidad) => {
            const row = document.createElement('tr');
            [
                entidad.nombre,
                ambitoLabels[entidad.tipo] ?? entidad.tipo,
                entidad.localidad,
                entidad.provincia,
                entidad.codigo_postal,
                entidad.direccion,
                entidad.contacto
            ].forEach((value) => row.append(element('td', '', value ?? '')));

            const webCell = element('td');
            const anchor = entidad.url ? link(entidad.url) : null;
            if (anchor) webCell.append(anchor);
            row.append(webCell);
            return row;
        });

        tableBody.replaceChildren(...rows);
        tableWrap.hidden = rows.length === 0;
    };

    form.addEventListener('submit', async (event) => {
        event.preventDefault();

        const params = new URLSearchParams();
        for (const [name, value] of new FormData(form)) {
            const text = String(value).trim();
            if (text) params.set(name, text);
        }

        setStatus(resultsStatus, 'Buscando…');
        try {
            const { total, resultados } = await fetchEntidades(`${API_BUSQUEDA}?${params}`);
            renderResults(resultados);
            setStatus(
                resultsStatus,
                total === 0
                    ? 'No se han encontrado entidades con esos criterios.'
                    : `${total} ${total === 1 ? 'entidad encontrada' : 'entidades encontradas'}.`
            );
        } catch (error) {
            clearResults();
            setStatus(resultsStatus, error.message, true);
        }
    });

    form.addEventListener('reset', () => {
        clearResults();
        setStatus(resultsStatus, 'Rellena algún campo y pulsa Buscar. Sin filtros se muestran todas las entidades.');
    });

    // ---------- Mapa (Google Maps) ----------

    const buildInfoContent = (entidad) => {
        const box = element('div', 'info-mapa');
        box.append(element('strong', '', entidad.nombre));
        const tipoLabel = ambitoLabels[entidad.tipo] ?? entidad.tipo;
        if (tipoLabel) box.append(element('div', 'info-tipo', tipoLabel));

        // "08017 Barcelona" y, solo si la provincia es distinta de la localidad, " (Provincia)"
        const place = [entidad.codigo_postal, entidad.localidad].filter(Boolean).join(' ');
        const province = entidad.provincia && entidad.provincia !== entidad.localidad ? ` (${entidad.provincia})` : '';
        const address = [entidad.direccion, place ? `${place}${province}` : '']
            .filter(Boolean)
            .join(', ');
        if (address) box.append(element('div', '', address));
        if (entidad.contacto) box.append(element('div', '', entidad.contacto));

        const anchor = entidad.url ? link(entidad.url) : null;
        if (anchor) {
            anchor.textContent = 'Sitio web';
            box.append(anchor);
        }
        return box;
    };

    // Google Maps llama a esta función cuando termina de cargar (parámetro callback=initMap de la URL)
    window.initMap = async () => {
        try {
            const { Map, InfoWindow } = await google.maps.importLibrary('maps');
            const { AdvancedMarkerElement } = await google.maps.importLibrary('marker');
            const { LatLngBounds } = await google.maps.importLibrary('core');

            const map = new Map(document.getElementById('mapa'), {
                center: { lat: 40.2, lng: -3.7 }, // centro de España
                zoom: 6,
                mapId: 'DEMO_MAP_ID', // necesario para AdvancedMarkerElement; sustituir por un Map ID propio si se quiere personalizar el estilo
                mapTypeControl: false,
                streetViewControl: false
            });
            const infoWindow = new InfoWindow();

            // El mapa no depende del formulario: carga una vez todo el almacén de datos.
            const { resultados } = await fetchEntidades(API_MAPA);
            const bounds = new LatLngBounds();
            let points = 0;

            for (const entidad of resultados) {
                if (typeof entidad.latitud !== 'number' || typeof entidad.longitud !== 'number') continue;

                const position = { lat: entidad.latitud, lng: entidad.longitud };
                const marker = new AdvancedMarkerElement({
                    map,
                    position,
                    title: entidad.nombre,
                    gmpClickable: true, // sin esto el marcador no responde al clic
                    content: element('div', 'punto')
                });
                marker.addEventListener('gmp-click', () => {
                    infoWindow.setContent(buildInfoContent(entidad));
                    infoWindow.open({ map, anchor: marker });
                });

                bounds.extend(position);
                points += 1;
            }

            if (points > 0) map.fitBounds(bounds, 40);
            setStatus(mapStatus, points === 0 ? 'No hay entidades guardadas todavía.' : `${points} entidades en el mapa.`);
        } catch (error) {
            setStatus(mapStatus, `No se pudo cargar el mapa: ${error.message}`, true);
        }
    };

    // Google Maps avisa aquí si la clave es inválida, está mal restringida o no tiene facturación activa
    window.gm_authFailure = () => {
        setStatus(mapStatus, 'Google Maps ha rechazado la clave de API. Revisa la clave, sus restricciones y la facturación.', true);
    };
})();
