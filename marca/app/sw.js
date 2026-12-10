/* Stratechna Chat — service worker da app instalada (PWA), 27-11-2026.
 *
 * Duas coisas, e só estas:
 *   1. se a abertura de uma página falhar por falta de rede, mostra «Sem
 *      ligação» em vez do ecrã de erro do sistema. Não guarda mensagens nem
 *      páginas do Chat; os pedidos da app seguem directos à rede;
 *   2. mostra os avisos de mensagem nova que o serviço chat-avisos envia por
 *      Web Push (docs/PLANO-CHAT-PWA.md §8), e fecha-os quando a mensagem é lida.
 *
 * Servido em /orbit-sw.js (nginx do contentor, marca/app/nginx-orbit-app.conf)
 * para que o seu alcance seja o Chat inteiro. Mudar a VERSAO obriga os
 * navegadores a trocar a página guardada.
 */
var VERSAO = 'chat-app-4';
var SEM_LIGACAO = '/static/orbit-app/sem-ligacao.html';
var GUARDAR = [ SEM_LIGACAO, '/static/orbit-app/logotipo.png' ];
var ICONE = '/static/orbit-app/icone-192.png?v=3';

self.addEventListener( 'install', function ( e ) {
	e.waitUntil( caches.open( VERSAO ).then( function ( c ) { return c.addAll( GUARDAR ); } ) );
	self.skipWaiting();
} );

self.addEventListener( 'activate', function ( e ) {
	e.waitUntil( caches.keys().then( function ( nomes ) {
		return Promise.all( nomes.filter( function ( n ) { return n !== VERSAO; } )
			.map( function ( n ) { return caches.delete( n ); } ) );
	} ).then( function () { return self.clients.claim(); } ) );
} );

self.addEventListener( 'fetch', function ( e ) {
	var url = new URL( e.request.url );
	if ( url.origin === self.location.origin && url.pathname.indexOf( '/static/orbit-app/' ) === 0 ) {
		e.respondWith( caches.match( e.request ).then( function ( r ) { return r || fetch( e.request ); } ) );
		return;
	}
	if ( e.request.mode !== 'navigate' ) { return; }
	e.respondWith( fetch( e.request ).catch( function () {
		return caches.match( SEM_LIGACAO );
	} ) );
} );

/* Avisos. O chat-avisos manda { tipo: 'mensagem', titulo, corpo, etiqueta, url }
 * ou { tipo: 'lida', etiquetas: [...] } quando a pessoa já leu (noutro aparelho). */
self.addEventListener( 'push', function ( e ) {
	var d = {};
	try { d = e.data ? e.data.json() : {}; } catch ( x ) { d = { corpo: e.data ? e.data.text() : '' }; }
	if ( d.tipo === 'lida' ) {
		var etiquetas = d.etiquetas || [];
		e.waitUntil( self.registration.getNotifications().then( function ( lista ) {
			lista.forEach( function ( n ) { if ( etiquetas.indexOf( n.tag ) >= 0 ) { n.close(); } } );
		} ) );
		return;
	}
	// 10-12-2026: com o Chat à frente (janela visível e com o foco) não se avisa — a pessoa já está a ver.
	e.waitUntil( self.clients.matchAll( { type: 'window', includeUncontrolled: true } ).then( function ( lista ) {
		for ( var i = 0; i < lista.length; i++ ) {
			if ( lista[ i ].focused && lista[ i ].visibilityState === 'visible' ) { return; }
		}
		return self.registration.showNotification( d.titulo || 'Stratechna Chat', {
			body: d.corpo || '', tag: d.etiqueta || undefined, renotify: !! d.etiqueta,
			icon: ICONE, badge: ICONE, data: { url: d.url || '/' }
		} );
	} ) );
} );

self.addEventListener( 'notificationclick', function ( e ) {
	e.notification.close();
	var url = ( e.notification.data && e.notification.data.url ) || '/c/';
	// Os avisos do Zulip apontam para «/#narrow/...»: abrem-se nas Conversas (06-12-2026).
	url = url.replace( /^(https?:\/\/[^/]+)?\/(#narrow\/|$)/, function ( t, base, resto ) { return ( base || '' ) + '/c/' + resto; } );
	e.waitUntil( self.clients.matchAll( { type: 'window', includeUncontrolled: true } ).then( function ( lista ) {
		for ( var i = 0; i < lista.length; i++ ) {
			if ( new URL( lista[ i ].url ).origin === self.location.origin && 'focus' in lista[ i ] ) {
				return lista[ i ].focus().then( function ( c ) { return c.navigate ? c.navigate( url ) : c; } );
			}
		}
		return self.clients.openWindow( url );
	} ) );
} );
