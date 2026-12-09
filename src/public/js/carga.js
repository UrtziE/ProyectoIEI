// Comportamiento del formulario de carga del almacén de datos (vista home.ejs).
// El formulario funciona sin este script; aquí solo se añaden comodidades.
(function () {
    'use strict';

    const form = document.getElementById('form-carga');
    if (!form) return;

    const todas = document.getElementById('seleccionar-todas');
    const fuentes = Array.from(form.querySelectorAll('input.fuente'));
    const btnBorrar = document.getElementById('btn-borrar');
    const caja = document.getElementById('resultados');
    const contenidoInicial = caja ? caja.innerHTML : '';

    let enviando = false;
    let ultimoBoton = null;

    const mostrar = (texto, clase) => {
        if (!caja) return;
        const p = document.createElement('p');
        p.className = clase;
        p.textContent = texto;
        caja.replaceChildren(p);
    };

    const restaurarCaja = () => {
        if (caja && !enviando) caja.innerHTML = contenidoInicial;
    };

    // "Seleccionar todas" refleja el estado de las tres fuentes.
    const sincronizarTodas = () => {
        const marcadas = fuentes.filter((f) => f.checked).length;
        todas.checked = marcadas === fuentes.length;
        todas.indeterminate = marcadas > 0 && marcadas < fuentes.length;
    };

    todas.addEventListener('change', () => {
        fuentes.forEach((f) => { f.checked = todas.checked; });
        todas.indeterminate = false;
        restaurarCaja();
    });

    fuentes.forEach((f) => {
        f.addEventListener('change', () => {
            sincronizarTodas();
            restaurarCaja();
        });
    });

    // Respaldo para navegadores sin SubmitEvent.submitter.
    form.querySelectorAll('button[type="submit"]').forEach((b) => {
        b.addEventListener('click', () => { ultimoBoton = b; });
    });

    form.addEventListener('submit', (e) => {
        if (enviando) {
            e.preventDefault();
            return;
        }

        const boton = e.submitter || ultimoBoton;
        const esBorrar = boton === btnBorrar;

        if (esBorrar) {
            if (!window.confirm('¿Seguro que quieres borrar todo el almacén de datos?')) {
                e.preventDefault();
                return;
            }
            mostrar('Borrando el almacén de datos…', 'resultado-cargando');
        } else {
            if (!fuentes.some((f) => f.checked)) {
                e.preventDefault();
                mostrar('Selecciona al menos una fuente para cargar.', 'resultado-aviso');
                return;
            }
            mostrar('Cargando… puede tardar unos minutos.', 'resultado-cargando');
        }

        enviando = true;
        form.classList.add('enviando');
    });

    // "Cancelar" (reset): el navegador desmarca después del evento, así que se sincroniza a continuación.
    form.addEventListener('reset', () => {
        setTimeout(() => {
            todas.checked = false;
            todas.indeterminate = false;
            restaurarCaja();
        }, 0);
    });

    // Al volver con el botón "atrás" la página puede venir de la caché con el estado de envío.
    window.addEventListener('pageshow', (e) => {
        if (e.persisted) {
            enviando = false;
            form.classList.remove('enviando');
            sincronizarTodas();
            restaurarCaja();
        }
    });
})();
