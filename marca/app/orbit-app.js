/* Stratechna Chat — a app instalada (PWA), 27-11-2026. docs/PLANO-CHAT-PWA.md
 *
 * Carregado em todas as páginas pelo base.html (passo 10 do Dockerfile):
 *   1. regista o service worker /orbit-sw.js;
 *   2. no telemóvel, fora da app instalada, propõe instalar (Android pelo
 *      `beforeinstallprompt`; iPhone com as instruções «Partilhar → Adicionar
 *      ao ecrã principal», porque o Safari não tem botão de instalar);
 *   3. dentro da app, com sessão, propõe ligar os avisos. O pedido de
 *      autorização tem de nascer de um toque (o iPhone recusa-o de outra forma).
 *
 * Avisos: gera-se um token `wp:<aleatório>` por aparelho, regista-se no Zulip
 * como dispositivo (POST /json/users/me/android_gcm_reg_id — o Zulip avisa o
 * chat-avisos pelo push/register) e entrega-se a subscrição Web Push ao
 * chat-avisos com esse mesmo token (/orbit-avisos/ligar). Sem o registo no
 * Zulip, que exige sessão, o chat-avisos não liga nada.
 */
( function () {
	'use strict';
	if ( window.__orbitChatApp ) { return; }
	window.__orbitChatApp = true;

	/* 0. Conversas (06-12-2026, docs/PLANO-CHAT-CONVERSAS.md). A entrada do Chat e
	 * os avisos («/#narrow/...») abrem a interface própria em /c/. O Zulip original
	 * fica para a administração (#settings, #organization…) e para quem abre
	 * «/?zulip=1». */
	var conversas = location.pathname.indexOf( '/c/' ) === 0;
	if ( location.pathname === '/' && ! /[?&]zulip=1\b/.test( location.search ) ) {
		var h = location.hash;
		if ( ! h || h === '#' || /^#(narrow\/|inbox|recent|feed|all_messages)/.test( h ) ) {
			var resto = /^#narrow\//.test( h ) ? h : '';
			if ( document.getElementById( 'page-params' ) || document.querySelector( '#app-loading, .app' ) ) {
				location.replace( '/c/' + resto );
				return;
			}
		}
	}

	var guardar = {
		ler: function ( k ) { try { return localStorage.getItem( k ); } catch ( x ) { return null; } },
		gravar: function ( k, v ) { try { localStorage.setItem( k, v ); } catch ( x ) {} }
	};
	var instalada = window.matchMedia( '(display-mode: standalone)' ).matches || window.navigator.standalone === true;
	var telemovel = /Android|iPhone|iPad|iPod/i.test( navigator.userAgent ) ||
		( navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 );
	var ios = /iPhone|iPad|iPod/i.test( navigator.userAgent ) || ( navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 );

	var LING = ( document.documentElement.lang || navigator.language || 'pt' ).slice( 0, 2 ).toLowerCase();
	var D = {
		pt: { instalar: 'Instale o Stratechna Chat no telemóvel', botao: 'Instalar', ios: 'Para instalar: toque em Partilhar e depois em «Adicionar ao ecrã principal».',
			avisos: 'Receber avisos de mensagens novas neste aparelho?', ligar: 'Ativar avisos', depois: 'Agora não', feito: 'Avisos ativados neste aparelho.', recusado: 'Os avisos estão bloqueados nas definições do telemóvel para esta app.', falhou: 'Não foi possível ativar os avisos. Tente mais tarde.' },
		en: { instalar: 'Install Stratechna Chat on your phone', botao: 'Install', ios: 'To install: tap Share, then “Add to Home Screen”.',
			avisos: 'Get notified of new messages on this device?', ligar: 'Turn on', depois: 'Not now', feito: 'Notifications are on for this device.', recusado: 'Notifications are blocked in your phone settings for this app.', falhou: 'Could not turn on notifications. Please try later.' },
		es: { instalar: 'Instale Stratechna Chat en el móvil', botao: 'Instalar', ios: 'Para instalar: pulse Compartir y luego «Añadir a pantalla de inicio».',
			avisos: '¿Recibir avisos de mensajes nuevos en este dispositivo?', ligar: 'Activar', depois: 'Ahora no', feito: 'Avisos activados en este dispositivo.', recusado: 'Los avisos están bloqueados en los ajustes del móvil para esta app.', falhou: 'No se pudieron activar los avisos. Inténtelo más tarde.' },
		fr: { instalar: 'Installez Stratechna Chat sur votre téléphone', botao: 'Installer', ios: 'Pour installer : touchez Partager, puis « Sur l’écran d’accueil ».',
			avisos: 'Recevoir les notifications des nouveaux messages sur cet appareil ?', ligar: 'Activer', depois: 'Pas maintenant', feito: 'Notifications activées sur cet appareil.', recusado: 'Les notifications sont bloquées dans les réglages du téléphone pour cette app.', falhou: 'Impossible d’activer les notifications. Réessayez plus tard.' }
	};
	var T = D[ LING ] || D.pt;

	/* 1. Service worker. */
	var registo = null;
	if ( 'serviceWorker' in navigator ) {
		registo = navigator.serviceWorker.register( '/orbit-sw.js', { scope: '/' } ).catch( function () { return null; } );
	}

	/* A faixa (uma de cada vez), por baixo de tudo, com a cor da marca. */
	function faixa( texto, botoes, chave ) {
		var antiga = document.getElementById( 'orbit-app-faixa' );
		if ( antiga ) { antiga.remove(); }
		var f = document.createElement( 'div' );
		f.id = 'orbit-app-faixa';
		f.setAttribute( 'role', 'dialog' );
		f.style.cssText = 'position:fixed;left:8px;right:8px;bottom:calc(8px + env(safe-area-inset-bottom));z-index:2147483000;' +
			'background:#22303d;color:#e6ebef;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.25);padding:12px 14px;' +
			'display:flex;flex-wrap:wrap;align-items:center;gap:10px;font:14px/1.4 "DM Sans",system-ui,sans-serif';
		var p = document.createElement( 'span' );
		p.style.cssText = 'flex:1 1 200px';
		p.textContent = texto;
		f.appendChild( p );
		( botoes || [] ).forEach( function ( b ) {
			var el = document.createElement( 'button' );
			el.type = 'button';
			el.textContent = b.texto;
			el.style.cssText = 'font:inherit;font-weight:600;border:0;border-radius:6px;padding:8px 14px;cursor:pointer;' +
				( b.principal ? 'background:#b20009;color:#fff' : 'background:transparent;color:#a3b0bc' );
			el.addEventListener( 'click', function () { b.accao( f ); } );
			f.appendChild( el );
		} );
		var x = document.createElement( 'button' );
		x.type = 'button';
		x.setAttribute( 'aria-label', 'Fechar' );
		x.textContent = '×';
		x.style.cssText = 'font:20px/1 system-ui;border:0;background:transparent;color:#a3b0bc;cursor:pointer;padding:0 4px';
		x.addEventListener( 'click', function () { fechar( f, chave ); } );
		f.appendChild( x );
		document.body.appendChild( f );
		return f;
	}
	function fechar( f, chave ) {
		if ( chave ) { guardar.gravar( chave, String( Date.now() ) ); }
		f.remove();
	}
	function adiado( chave, dias ) {
		var t = parseInt( guardar.ler( chave ) || '0', 10 );
		return t && Date.now() - t < dias * 864e5;
	}

	/* 2. Instalar. */
	var pedidoInstalar = null;
	window.addEventListener( 'beforeinstallprompt', function ( e ) {
		e.preventDefault();
		pedidoInstalar = e;
		propor();
	} );
	function propor() {
		if ( instalada || ! telemovel || adiado( 'orbit-chat-instalar', 30 ) || ! document.body ) { return; }
		if ( pedidoInstalar ) {
			faixa( T.instalar, [ { texto: T.botao, principal: true, accao: function ( f ) {
				pedidoInstalar.prompt();
				pedidoInstalar.userChoice.finally( function () { fechar( f, 'orbit-chat-instalar' ); } );
			} } ], 'orbit-chat-instalar' );
		} else if ( ios ) {
			faixa( T.ios, [], 'orbit-chat-instalar' );
		}
	}

	/* 3. Avisos. */
	function csrf() {
		var i = document.querySelector( 'input[name="csrfmiddlewaretoken"]' );
		return i ? i.value : ( window.__orbitCsrf || null );   // nas Conversas, o token que a app leu
	}
	function b64url( bytes ) {
		var s = '';
		for ( var i = 0; i < bytes.length; i++ ) { s += String.fromCharCode( bytes[ i ] ); }
		return btoa( s ).replace( /\+/g, '-' ).replace( /\//g, '_' ).replace( /=+$/, '' );
	}
	function chaveBytes( s ) {
		var b = atob( s.replace( /-/g, '+' ).replace( /_/g, '/' ) + '==='.slice( ( s.length + 3 ) % 4 ) );
		var u = new Uint8Array( b.length );
		for ( var i = 0; i < b.length; i++ ) { u[ i ] = b.charCodeAt( i ); }
		return u;
	}
	function tokenDoAparelho() {
		var t = guardar.ler( 'orbit-chat-wp' );
		if ( ! t ) {
			var r = new Uint8Array( 32 );
			crypto.getRandomValues( r );
			t = 'wp:' + b64url( r );
			guardar.gravar( 'orbit-chat-wp', t );
		}
		return t;
	}
	function registarNoZulip( token ) {
		return fetch( '/json/users/me/android_gcm_reg_id', {
			method: 'POST', credentials: 'same-origin',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRFToken': csrf() },
			body: 'token=' + encodeURIComponent( token )
		} ).then( function ( r ) { if ( ! r.ok ) { throw new Error( 'zulip ' + r.status ); } } );
	}
	function ligar( reg, token ) {
		return fetch( '/orbit-avisos/chave' ).then( function ( r ) { return r.json(); } ).then( function ( j ) {
			return reg.pushManager.getSubscription().then( function ( s ) {
				return s || reg.pushManager.subscribe( { userVisibleOnly: true, applicationServerKey: chaveBytes( j.chave ) } );
			} );
		} ).then( function ( sub ) {
			return registarNoZulip( token ).then( function () {
				return fetch( '/orbit-avisos/ligar', {
					method: 'POST', headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify( { token: token, subscricao: sub.toJSON() } )
				} );
			} );
		} ).then( function ( r ) { if ( ! r.ok ) { throw new Error( 'avisos ' + r.status ); } } );
	}
	/* 10-12-2026: também no computador. Antes só havia avisos com o separador aberto;
	 * agora o computador fica com a sua subscrição Web Push e recebe-os com o
	 * navegador aberto, mesmo sem o Chat. Nas Conversas a faixa é a delas (pedem a
	 * autorização e chamam window.orbitChatAvisos); aqui só se liga em silêncio.
	 * «orbit-chat-push» = este aparelho recebe por Web Push (as Conversas deixam de
	 * mostrar os seus, para não chegarem dois). */
	var computador = ! instalada && ! telemovel;
	function marcarPush( sim ) { guardar.gravar( 'orbit-chat-push', sim ? '1' : '0' ); }
	window.orbitChatAvisos = function () { avisos.tentativas = 0; avisos(); };
	function avisos() {
		if ( ! registo || ! ( 'PushManager' in window ) || ! ( 'Notification' in window ) ) { return; }
		if ( ! csrf() ) { if ( conversas && ( avisos.tentativas = ( avisos.tentativas || 0 ) + 1 ) < 15 ) { setTimeout( avisos, 2000 ); } return; }
		registo.then( function ( reg ) {
			if ( ! reg ) { return; }
			var token = tokenDoAparelho();
			if ( Notification.permission === 'granted' ) {
				ligar( reg, token ).then( function () { marcarPush( true ); }, function () { marcarPush( false ); } );   // em silêncio: mantém a subscrição em dia
				return;
			}
			marcarPush( false );
			if ( computador && conversas ) { return; }        // a faixa é a das Conversas
			if ( Notification.permission === 'denied' || adiado( 'orbit-chat-avisos', 7 ) ) { return; }
			if ( ios && ! instalada ) { return; }              // no iPhone só há avisos com a app no ecrã principal
			faixa( T.avisos, [
				{ texto: T.depois, accao: function ( f ) { fechar( f, 'orbit-chat-avisos' ); } },
				{ texto: T.ligar, principal: true, accao: function ( f ) {
					Notification.requestPermission().then( function ( p ) {
						if ( p !== 'granted' ) { faixa( T.recusado, [], 'orbit-chat-avisos' ); return; }
						return ligar( reg, token ).then( function () {
							marcarPush( true );
							var ok = faixa( T.feito, [], null );
							setTimeout( function () { ok.remove(); }, 4000 );
						} );
					} ).catch( function () { faixa( T.falhou, [], 'orbit-chat-avisos' ); } );
				} }
			], null );
		} );
	}

	/* 4. Botão «Mensagem para #canal > tópico» (06-12-2026). Já se está dentro do
	 * canal: fica só o tópico (no canal WhatsApp, o nome da pessoa). O Zulip monta
	 * o «#canal > tópico» no código, não na tradução, por isso troca-se aqui. Em
	 * mensagens privadas não há «#» e o texto fica como está. */
	function soTopico( b ) {
		var t = b.textContent;
		var m = /^(.*?)#[^>]*?\s>\s(.+)$/.exec( t );
		if ( m ) { b.textContent = m[ 1 ] + m[ 2 ]; }
	}
	function vigiarResponder() {
		var b = document.getElementById( 'left_bar_compose_reply_button_big' );
		if ( ! b ) { return setTimeout( vigiarResponder, 1000 ); }
		soTopico( b );
		new MutationObserver( function () { soTopico( b ); abrirEscrita( b ); } ).observe( b, { childList: true, characterData: true, subtree: true } );
		window.addEventListener( 'hashchange', function () { setTimeout( function () { abrirEscrita( b ); }, 300 ); } );
		setTimeout( function () { abrirEscrita( b ); }, 500 );
		document.addEventListener( 'click', function ( e ) {
			if ( e.target && e.target.closest && e.target.closest( '#compose_close' ) ) { fechadaEm = location.hash; }
		}, true );
	}

	/* 5. Como no WhatsApp (06-12-2026): no telemóvel, dentro de uma conversa (tópico
	 * de um canal ou mensagem privada), a caixa de escrever e o botão de enviar
	 * ficam sempre abertos — em vez da linha «Mensagem para…» que era preciso tocar.
	 * Abre-se pelo próprio botão do Zulip e tira-se o foco, para o teclado não
	 * saltar sozinho. Se a pessoa fechar a caixa (×), só volta a abrir noutra conversa. */
	var fechadaEm = null;
	function emConversa() {
		var h = location.hash;
		if ( /^#narrow\/(channel|stream)\/[^/]+\/topic\//.test( h ) || /^#narrow\/dm\//.test( h ) ) { return true; }
		return /^#narrow\/(channel|stream)\/[^/]+\/?$/.test( h );
	}
	function abrirEscrita( b ) {
		if ( ! window.matchMedia( '(max-width: 767px)' ).matches ) { return; }
		var c = document.getElementById( 'compose' );
		if ( ! c || c.classList.contains( 'compose-box-open' ) ) { return; }
		if ( fechadaEm === location.hash || ! emConversa() || b.offsetParent === null ) { return; }
		if ( /#/.test( b.textContent ) ) { return; }          // ainda sem o tópico escolhido
		var antes = document.activeElement;
		b.click();
		setTimeout( function () {
			var t = document.getElementById( 'compose-textarea' );
			if ( t && document.activeElement === t ) { t.blur(); if ( antes && antes.focus && antes !== document.body ) { try { antes.focus( { preventScroll: true } ); } catch ( x ) {} } }
		}, 50 );
	}

	function arrancar() {
		propor();
		if ( ! conversas ) { vigiarResponder(); }   // só na página do Zulip
		setTimeout( avisos, 3000 );   // deixa a app do Chat acabar de carregar
	}
	if ( document.readyState === 'loading' ) { document.addEventListener( 'DOMContentLoaded', arrancar ); } else { arrancar(); }
} )();
