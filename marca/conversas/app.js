/* Stratechna Chat — Conversas (06-12-2026). docs/PLANO-CHAT-CONVERSAS.md
 *
 * Interface própria por cima do Zulip, como no WhatsApp: uma lista de conversas
 * (pessoas, grupos e contactos dos canais externos — WhatsApp, Messenger,
 * Instagram), a conversa com a caixa de escrever sempre aberta e, no computador,
 * o painel do contacto. O Zulip continua a ser o motor: a sessão é a dele, as
 * chamadas vão a /json/* no mesmo endereço e os eventos chegam por /json/events.
 *
 * Arranque: a página principal do Zulip traz o estado inteiro (#page-params →
 * state_data, com a fila de eventos) e o token CSRF; lê-se uma vez e depois só
 * se escuta. Vocabulário: canal → «grupo», tópico → «assunto».
 */
( function () {
	'use strict';

	/* ── utilitários ─────────────────────────────────────────────────────── */
	var $ = function ( s, el ) { return ( el || document ).querySelector( s ); };
	function el( tag, attrs ) {
		var e = document.createElement( tag );
		if ( attrs ) {
			Object.keys( attrs ).forEach( function ( k ) {
				var v = attrs[ k ];
				if ( v === null || v === undefined || v === false ) { return; }
				if ( k === 'class' ) { e.className = v; }
				else if ( k === 'html' ) { e.innerHTML = v; }
				else if ( k === 'text' ) { e.textContent = v; }
				else if ( k.slice( 0, 2 ) === 'on' ) { e.addEventListener( k.slice( 2 ), v ); }
				else if ( k === 'style' ) { e.style.cssText = v; }
				else { e.setAttribute( k, v === true ? '' : v ); }
			} );
		}
		for ( var i = 2; i < arguments.length; i++ ) {
			var f = arguments[ i ];
			if ( f === null || f === undefined || f === false ) { continue; }
			if ( Array.isArray( f ) ) { f.forEach( function ( x ) { if ( x ) { e.appendChild( typeof x === 'string' ? document.createTextNode( x ) : x ); } } ); }
			else { e.appendChild( typeof f === 'string' ? document.createTextNode( f ) : f ); }
		}
		return e;
	}
	var ICONES = {
		procurar: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
		mais: '<path d="M12 5v14M5 12h14"/>',
		voltar: '<path d="M15 5l-7 7 7 7"/>',
		enviar: '<path d="M4 12l16-8-6 16-2.5-6.5z"/>',
		clipe: '<path d="M21 11.5 12.5 20a5 5 0 0 1-7-7L14 4.5a3.3 3.3 0 0 1 4.7 4.7L10 17.9a1.7 1.7 0 0 1-2.4-2.4L15.5 7.6"/>',
		emoji: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c1 1.2 2.1 1.8 3.5 1.8s2.5-.6 3.5-1.8M9 10h.01M15 10h.01"/>',
		conversas: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
		pessoas: '<circle cx="9" cy="8" r="3.5"/><path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2 0 3.5 1.2 4 3"/>',
		grupos: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
		definicoes: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
		ficha: '<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="10" r="2.5"/><path d="M8 16c.6-1.8 2.2-2.6 4-2.6s3.4.8 4 2.6"/>',
		info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
		fechar: '<path d="M6 6l12 12M18 6 6 18"/>',
		zap: '<path d="M5 19l1.5-4A7 7 0 1 1 9 17.5z"/>',
		sair: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
		lua: '<path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z"/>',
		admin: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
		sino: '<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0"/>'
	};
	function ic( nome ) { return el( 'span', { html: '<svg class="i" viewBox="0 0 24 24">' + ICONES[ nome ] + '</svg>', style: 'display:contents' } ); }
	function esc( s ) { return String( s == null ? '' : s ).replace( /[&<>"']/g, function ( c ) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ c ]; } ); }
	/* Os emojis do Zulip vêm como <span class="emoji emoji-1f44b">:wave:</span> (desenhados pela folha do Zulip,
	 * que aqui não há): passam ao carácter. Os personalizados (<img class="emoji">) ficam como imagem. */
	function emojis( html ) {
		if ( html.indexOf( 'emoji-' ) < 0 ) { return html; }
		return html.replace( /<span[^>]*class="emoji emoji-([0-9a-f-]+)"[^>]*>[^<]*<\/span>/g, function ( t, cod ) {
			try { return String.fromCodePoint.apply( null, cod.split( '-' ).map( function ( h ) { return parseInt( h, 16 ); } ) ); } catch ( x ) { return t; }
		} );
	}
	function textoDe( html ) { var d = document.createElement( 'div' ); d.innerHTML = emojis( html ); d.querySelectorAll( 'img.emoji' ).forEach( function ( i ) { i.replaceWith( i.alt || '' ); } ); return ( d.textContent || '' ).replace( /\s+/g, ' ' ).trim(); }
	function iniciais( nome ) {
		var p = String( nome || '?' ).trim().split( /\s+/ ).filter( Boolean );
		return ( ( p[ 0 ] || '?' )[ 0 ] + ( p.length > 1 ? p[ p.length - 1 ][ 0 ] : '' ) ).toUpperCase();
	}
	var CORES = [ '#7c3aed', '#0e7490', '#b45309', '#be185d', '#15803d', '#1d4ed8', '#9a3412', '#4d7c0f', '#6d28d9', '#0f766e' ];
	function corDe( s ) { var h = 0; s = String( s ); for ( var i = 0; i < s.length; i++ ) { h = ( h * 31 + s.charCodeAt( i ) ) >>> 0; } return CORES[ h % CORES.length ]; }
	var telemovel = window.matchMedia( '(max-width: 799px)' );
	var pequenoToque = /Android|iPhone|iPad|iPod/i.test( navigator.userAgent ) || ( navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1 );

	/* datas à portuguesa */
	var DIAS = [ 'dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.' ];
	function hm( d ) { return String( d.getHours() ).padStart( 2, '0' ) + ':' + String( d.getMinutes() ).padStart( 2, '0' ); }
	function mesmoDia( a, b ) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
	function quando( ts ) {
		if ( ! ts ) { return ''; }
		var d = new Date( ts * 1000 ), hoje = new Date(), ontem = new Date( Date.now() - 864e5 );
		if ( mesmoDia( d, hoje ) ) { return hm( d ); }
		if ( mesmoDia( d, ontem ) ) { return 'Ontem'; }
		if ( Date.now() - d < 6 * 864e5 ) { return DIAS[ d.getDay() ].replace( /^./, function ( c ) { return c.toUpperCase(); } ); }
		return String( d.getDate() ).padStart( 2, '0' ) + '/' + String( d.getMonth() + 1 ).padStart( 2, '0' ) + '/' + String( d.getFullYear() ).slice( 2 );
	}
	function diaLongo( ts ) {
		var d = new Date( ts * 1000 ), hoje = new Date(), ontem = new Date( Date.now() - 864e5 );
		if ( mesmoDia( d, hoje ) ) { return 'Hoje'; }
		if ( mesmoDia( d, ontem ) ) { return 'Ontem'; }
		return d.toLocaleDateString( 'pt-PT', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === hoje.getFullYear() ? undefined : 'numeric' } );
	}

	/* ── estado ──────────────────────────────────────────────────────────── */
	var S = {
		csrf: null, eu: null, euNome: '', admin: false, organizacao: '',
		pessoas: new Map(),     // user_id → { user_id, full_name, email, is_bot, timezone, role, is_active }
		grupos: new Map(),      // stream_id → { stream_id, name, description, externo: 'whatsapp'|… }
		conversas: new Map(),   // chave → conversa
		msgConversa: new Map(), // message_id → chave
		fila: null, ultimoEvento: -1,
		filtro: 'todas', separador: 'conversas', procura: '', grupoAberto: null, actual: null,
		pendentes: new Map(), localId: 1, ladoAberto: true, avisosLigados: false
	};
	var EXTERNOS = [ [ /^whatsapp/i, 'whatsapp', 'WhatsApp' ], [ /^messenger|^facebook/i, 'messenger', 'Messenger' ], [ /^instagram/i, 'instagram', 'Instagram' ] ];
	function externoDe( nome ) { for ( var i = 0; i < EXTERNOS.length; i++ ) { if ( EXTERNOS[ i ][ 0 ].test( nome ) ) { return EXTERNOS[ i ][ 1 ]; } } return null; }
	function rotuloExterno( o ) { for ( var i = 0; i < EXTERNOS.length; i++ ) { if ( EXTERNOS[ i ][ 1 ] === o ) { return EXTERNOS[ i ][ 2 ]; } } return o; }

	function chaveDm( ids ) {
		var outros = ids.filter( function ( i ) { return i !== S.eu; } );
		if ( ! outros.length ) { outros = [ S.eu ]; }
		return 'dm:' + outros.sort( function ( a, b ) { return a - b; } ).join( ',' );
	}
	function chaveAssunto( sid, assunto ) { return 't:' + sid + ':' + assunto; }

	function conversa( chave ) {
		var c = S.conversas.get( chave );
		if ( c ) { return c; }
		c = { chave: chave, msgs: [], naoLidas: new Set(), ultimaId: 0, ultimaTs: 0, ultimaTexto: '', ultimaQuem: '', tudo: false, carregada: false, crm: null };
		if ( chave.indexOf( 'dm:' ) === 0 ) {
			c.tipo = 'dm';
			c.ids = chave.slice( 3 ).split( ',' ).map( Number );
		} else if ( chave.indexOf( 't:' ) === 0 ) {
			var r = /^t:(\d+):([\s\S]*)$/.exec( chave );
			c.sid = Number( r[ 1 ] ); c.assunto = r[ 2 ];
			var g = S.grupos.get( c.sid );
			c.tipo = g && g.externo ? 'externo' : 'assunto';
			c.origem = g && g.externo;
		} else if ( chave.indexOf( 's:' ) === 0 ) {
			c.tipo = 'grupo'; c.sid = Number( chave.slice( 2 ) );
		}
		S.conversas.set( chave, c );
		return c;
	}
	function nomeDe( c ) {
		if ( c.tipo === 'dm' ) {
			if ( c.ids.length === 1 && c.ids[ 0 ] === S.eu ) { return S.euNome + ' (eu)'; }
			return c.ids.map( function ( i ) { var p = S.pessoas.get( i ); return p ? p.full_name : 'Pessoa ' + i; } ).join( ', ' );
		}
		if ( c.tipo === 'grupo' ) { var g = S.grupos.get( c.sid ); return g ? g.name : 'Grupo'; }
		return c.assunto || 'Geral';
	}
	function naoLidasGrupo( sid ) {
		var n = 0;
		S.conversas.forEach( function ( c ) { if ( c.tipo === 'assunto' && c.sid === sid ) { n += c.naoLidas.size; } } );
		return n;
	}
	function totalNaoLidas() {
		var n = 0;
		S.conversas.forEach( function ( c ) { if ( c.tipo !== 'grupo' ) { n += c.naoLidas.size; } } );
		return n;
	}

	/* ── rede ────────────────────────────────────────────────────────────── */
	function pedir( metodo, caminho, dados, opcoes ) {
		var o = { method: metodo, credentials: 'same-origin', headers: { 'X-CSRFToken': S.csrf || '' } };
		var url = caminho;
		if ( dados instanceof FormData ) { o.body = dados; }
		else if ( dados ) {
			var p = new URLSearchParams();
			Object.keys( dados ).forEach( function ( k ) { var v = dados[ k ]; if ( v !== undefined && v !== null ) { p.append( k, typeof v === 'object' ? JSON.stringify( v ) : String( v ) ); } } );
			if ( metodo === 'GET' ) { url += ( url.indexOf( '?' ) >= 0 ? '&' : '?' ) + p.toString(); }
			else { o.body = p; o.headers[ 'Content-Type' ] = 'application/x-www-form-urlencoded'; }
		}
		if ( opcoes && opcoes.sinal ) { o.signal = opcoes.sinal; }
		return fetch( url, o ).then( function ( r ) {
			if ( r.status === 401 ) { irParaEntrada(); throw new Error( 'sem sessão' ); }
			return r.json().catch( function () { return { result: 'error', msg: 'HTTP ' + r.status }; } ).then( function ( j ) {
				if ( j.result !== 'success' ) { var e = new Error( j.msg || 'erro' ); e.code = j.code; e.status = r.status; throw e; }
				return j;
			} );
		} );
	}
	function irParaEntrada() { location.href = '/login/?next=' + encodeURIComponent( '/c/' + location.hash ); }

	/* ── arranque ────────────────────────────────────────────────────────── */
	function arrancar() {
		return fetch( '/', { credentials: 'same-origin', headers: { 'X-Orbit-Conversas': '1' } } ).then( function ( r ) {
			if ( r.redirected && /\/login\b|\/accounts\/login/.test( r.url ) ) { irParaEntrada(); throw new Error( 'sem sessão' ); }
			return r.text();
		} ).then( function ( html ) {
			var d = new DOMParser().parseFromString( html, 'text/html' );
			var pp = d.getElementById( 'page-params' );
			var token = d.querySelector( 'input[name="csrfmiddlewaretoken"]' );
			if ( ! pp ) { irParaEntrada(); throw new Error( 'sem sessão' ); }
			var p = JSON.parse( pp.getAttribute( 'data-params' ) );
			if ( p.is_spectator || ! p.state_data ) { irParaEntrada(); throw new Error( 'sem sessão' ); }
			S.csrf = token ? token.value : null;
			window.__orbitCsrf = S.csrf;   // o orbit-app.js (avisos do telemóvel) usa-o
			carregarEstado( p.state_data );
		} );
	}

	function carregarEstado( st ) {
		S.eu = st.user_id; S.euNome = st.full_name; S.admin = !! st.is_admin; S.organizacao = st.realm_name;
		S.fila = st.queue_id; S.ultimoEvento = st.last_event_id;
		S.pessoas.clear();
		( st.realm_users || [] ).concat( st.cross_realm_bots || [] ).forEach( function ( u ) { S.pessoas.set( u.user_id, u ); } );
		( st.realm_non_active_users || [] ).forEach( function ( u ) { if ( ! S.pessoas.has( u.user_id ) ) { u.is_active = false; S.pessoas.set( u.user_id, u ); } } );
		S.grupos.clear();
		( st.subscriptions || [] ).forEach( function ( s ) {
			S.grupos.set( s.stream_id, { stream_id: s.stream_id, name: s.name, description: s.description || '', externo: externoDe( s.name ), muted: s.is_muted } );
		} );
		var tema = st.user_settings ? st.user_settings.color_scheme : st.color_scheme;
		aplicarTema( localStorage.getItem( 'orbit-conversas-tema' ) || ( tema === 2 ? 'escuro' : tema === 3 ? 'claro' : 'auto' ) );
		// conversas que já existem
		( st.recent_private_conversations || [] ).forEach( function ( r ) {
			var c = conversa( chaveDm( r.user_ids.concat( [ S.eu ] ) ) );
			c.ultimaId = Math.max( c.ultimaId, r.max_message_id );
		} );
		S.grupos.forEach( function ( g ) { conversa( 's:' + g.stream_id ); } );
		// não lidas
		var u = st.unread_msgs || {};
		( u.pms || [] ).forEach( function ( x ) {
			var outro = x.other_user_id !== undefined ? x.other_user_id : x.sender_id;
			var c = conversa( chaveDm( [ outro ] ) );
			x.unread_message_ids.forEach( function ( id ) { c.naoLidas.add( id ); S.msgConversa.set( id, c.chave ); } );
		} );
		( u.huddles || [] ).forEach( function ( x ) {
			var c = conversa( chaveDm( x.user_ids_string.split( ',' ).map( Number ) ) );
			x.unread_message_ids.forEach( function ( id ) { c.naoLidas.add( id ); S.msgConversa.set( id, c.chave ); } );
		} );
		( u.streams || [] ).forEach( function ( x ) {
			if ( ! S.grupos.has( x.stream_id ) ) { return; }
			var c = conversa( chaveAssunto( x.stream_id, x.topic ) );
			x.unread_message_ids.forEach( function ( id ) { c.naoLidas.add( id ); S.msgConversa.set( id, c.chave ); } );
		} );
	}

	function carregarRecentes() {
		var pedidos = [ pedir( 'GET', '/json/messages', { anchor: 'newest', num_before: 1000, num_after: 0, apply_markdown: true, client_gravatar: false, allow_empty_topic_name: true } ).then( function ( j ) {
			j.messages.forEach( function ( m ) { juntarMensagem( m, false ); } );
		} ) ];
		S.grupos.forEach( function ( g ) {
			pedidos.push( pedir( 'GET', '/json/users/me/' + g.stream_id + '/topics', { allow_empty_topic_name: true } ).then( function ( j ) {
				j.topics.forEach( function ( t ) {
					var c = conversa( chaveAssunto( g.stream_id, t.name ) );
					if ( t.max_id > c.ultimaId ) { c.ultimaId = t.max_id; }
				} );
			} ).catch( function () {} ) );
		} );
		return Promise.all( pedidos );
	}

	/* ── mensagens ───────────────────────────────────────────────────────── */
	function chaveDaMensagem( m ) {
		if ( m.type === 'stream' ) { return chaveAssunto( m.stream_id, m.subject ); }
		return chaveDm( m.display_recipient.map( function ( r ) { return r.id; } ) );
	}
	/* Mensagens dos robôs num canal externo (app orbit, orbit/whatsapp.py):
	 *   «**X** escreveu no WhatsApp:» + citação + «Abrir a ficha»  → balão do contacto, à esquerda;
	 *   «**X** respondeu pelo CRM:» + citação                        → balão da equipa, à direita, com o nome;
	 *   «⚠️ Não enviado…» e outras                                   → linha de sistema.
	 * As mensagens das pessoas seguem pelo WhatsApp (o robô reage com ✓ quando seguiram); começadas por «//»
	 * são notas da equipa e não seguem. */
	function lerExterna( m, c ) {
		var p = S.pessoas.get( m.sender_id );
		if ( ! p || ! p.is_bot ) {
			if ( /^<p>\/\//.test( m.content ) ) { return { lado: 'nota', html: m.content.replace( /^<p>\/\/\s*/, '<p>' ) }; }
			return null;
		}
		var d = document.createElement( 'div' ); d.innerHTML = m.content;
		var ficha = d.querySelector( 'a[href*="/crm/"], a[href*="/orbit/"], a[href*="/app/"]' );
		if ( ficha ) { c.crm = ficha.getAttribute( 'href' ); }
		var cit = d.querySelector( 'blockquote' );
		var autor = d.querySelector( 'p strong' );
		if ( cit && /respondeu pelo/i.test( d.textContent ) ) { return { lado: 'equipa', html: cit.innerHTML, quem: ( autor ? autor.textContent : '' ) + ' · pelo CRM' }; }
		if ( cit ) { return { lado: 'contacto', html: cit.innerHTML }; }
		return { lado: 'sistema', html: m.content };
	}
	function enviadoPeloRobo( m ) {
		return ( m.reactions || [] ).some( function ( r ) { var p = S.pessoas.get( r.user_id ); return r.emoji_name === 'check' && p && p.is_bot; } );
	}
	function juntarMensagem( m, aoVivo ) {
		var chave = chaveDaMensagem( m );
		var c = conversa( chave );
		S.msgConversa.set( m.id, chave );
		if ( ! c.msgs.some( function ( x ) { return x.id === m.id; } ) ) {
			c.msgs.push( m );
			if ( c.msgs.length > 1 && c.msgs[ c.msgs.length - 2 ].id > m.id ) { c.msgs.sort( function ( a, b ) { return a.id - b.id; } ); }
		}
		if ( c.tipo === 'externo' ) { m._ext = lerExterna( m, c ); }
		if ( m.id >= c.ultimaId ) {
			c.ultimaId = m.id; c.ultimaTs = m.timestamp;
			c.ultimaTexto = textoDe( m._ext ? m._ext.html : m.content );
			c.ultimaQuem = m.sender_id === S.eu ? 'Eu' : ( ( S.pessoas.get( m.sender_id ) || {} ).is_bot ? '' : String( m.sender_full_name || '' ).split( ' ' )[ 0 ] );
		}
		if ( c.tipo === 'assunto' ) {
			var g = conversa( 's:' + c.sid );
			if ( m.id >= g.ultimaId ) {
				g.ultimaId = m.id; g.ultimaTs = m.timestamp; g.ultimaTexto = c.ultimaTexto;
				g.ultimaQuem = c.ultimaQuem; g.ultimoAssunto = c.assunto;
			}
		}
		if ( aoVivo && m.flags && m.flags.indexOf( 'read' ) < 0 && m.sender_id !== S.eu ) { c.naoLidas.add( m.id ); }
		return c;
	}

	/* ── eventos ─────────────────────────────────────────────────────────── */
	var falhasSeguidas = 0;
	function escutar() {
		if ( ! S.fila ) { return; }
		pedir( 'GET', '/json/events', { queue_id: S.fila, last_event_id: S.ultimoEvento, dont_block: false } ).then( function ( j ) {
			falhasSeguidas = 0;
			j.events.forEach( function ( e ) { S.ultimoEvento = Math.max( S.ultimoEvento, e.id ); try { tratarEvento( e ); } catch ( x ) { console.error( x ); } } );
			escutar();
		} ).catch( function ( e ) {
			if ( e.code === 'BAD_EVENT_QUEUE_ID' ) { recomecar(); return; }
			falhasSeguidas++;
			setTimeout( escutar, Math.min( 30000, 1000 * Math.pow( 2, falhasSeguidas ) ) );
		} );
	}
	function recomecar() {
		arrancar().then( carregarRecentes ).then( function () { desenhar(); escutar(); } ).catch( function () { setTimeout( recomecar, 10000 ); } );
	}
	function tratarEvento( e ) {
		if ( e.type === 'message' ) {
			var m = e.message; m.flags = e.flags || [];
			if ( e.local_message_id && S.pendentes.has( e.local_message_id ) ) { S.pendentes.delete( e.local_message_id ); }
			var c = juntarMensagem( m, true );
			if ( S.actual === c.chave && document.visibilityState === 'visible' && document.hasFocus() ) { marcarLidas( c ); }
			else if ( m.sender_id !== S.eu ) { avisar( c, m ); }
			desenharLista(); if ( S.actual === c.chave ) { desenharMensagens( true ); }
			actualizarTitulo();
		} else if ( e.type === 'update_message_flags' && e.flag === 'read' ) {
			var ids = e.all ? null : e.messages;
			S.conversas.forEach( function ( c ) {
				if ( e.op === 'add' ) { if ( ids ) { ids.forEach( function ( id ) { c.naoLidas.delete( id ); } ); } else { c.naoLidas.clear(); } }
			} );
			if ( e.op === 'remove' && ids ) {
				ids.forEach( function ( id ) { var k = S.msgConversa.get( id ); if ( k ) { S.conversas.get( k ).naoLidas.add( id ); } } );
			}
			desenharLista(); actualizarTitulo();
		} else if ( e.type === 'update_message' && e.rendered_content !== undefined ) {
			var k = S.msgConversa.get( e.message_id ), c2 = k && S.conversas.get( k );
			if ( c2 ) {
				c2.msgs.forEach( function ( m ) { if ( m.id === e.message_id ) { m.content = e.rendered_content; if ( c2.tipo === 'externo' ) { m._ext = lerExterna( m, c2 ); } } } );
				if ( S.actual === k ) { desenharMensagens( false ); }
			}
		} else if ( e.type === 'reaction' ) {
			var kr = S.msgConversa.get( e.message_id ), cr = kr && S.conversas.get( kr );
			if ( cr ) {
				cr.msgs.forEach( function ( m ) {
					if ( m.id !== e.message_id ) { return; }
					m.reactions = m.reactions || [];
					if ( e.op === 'add' ) { m.reactions.push( { emoji_name: e.emoji_name, user_id: e.user_id } ); }
					else { m.reactions = m.reactions.filter( function ( r ) { return ! ( r.emoji_name === e.emoji_name && r.user_id === e.user_id ); } ); }
				} );
				if ( S.actual === kr ) { desenharMensagens( false ); }
			}
		} else if ( e.type === 'delete_message' ) {
			( e.message_ids || [ e.message_id ] ).forEach( function ( id ) {
				var k = S.msgConversa.get( id ), c3 = k && S.conversas.get( k );
				if ( c3 ) { c3.msgs = c3.msgs.filter( function ( m ) { return m.id !== id; } ); c3.naoLidas.delete( id ); }
			} );
			desenharLista(); if ( S.actual ) { desenharMensagens( false ); }
		} else if ( e.type === 'realm_user' && e.op === 'add' ) {
			S.pessoas.set( e.person.user_id, e.person );
		} else if ( e.type === 'subscription' && e.op === 'add' ) {
			e.subscriptions.forEach( function ( s ) { S.grupos.set( s.stream_id, { stream_id: s.stream_id, name: s.name, description: s.description || '', externo: externoDe( s.name ) } ); conversa( 's:' + s.stream_id ); } );
			desenharLista();
		}
	}

	function marcarLidas( c ) {
		if ( ! c || ! c.naoLidas.size ) { return; }
		var ids = Array.from( c.naoLidas );
		c.naoLidas.clear();
		desenharLista(); actualizarTitulo();
		pedir( 'POST', '/json/messages/flags', { messages: ids, op: 'add', flag: 'read' } ).catch( function () { ids.forEach( function ( id ) { c.naoLidas.add( id ); } ); } );
	}
	function actualizarTitulo() {
		var n = totalNaoLidas();
		document.title = ( n ? '(' + n + ') ' : '' ) + 'Conversas · Stratechna Chat';
		if ( navigator.setAppBadge ) { ( n ? navigator.setAppBadge( n ) : navigator.clearAppBadge() ).catch( function () {} ); }
		var b = $( '#n-conversas' ); if ( b ) { b.textContent = n; b.classList.toggle( 'oculto', ! n ); }
		var t = $( '#n-trilho' ); if ( t ) { t.textContent = n; t.classList.toggle( 'oculto', ! n ); }
	}

	/* Avisos no computador (no telemóvel são os do chat-avisos, por Web Push). */
	var som = null;
	function avisar( c, m ) {
		if ( pequenoToque || ! S.avisosLigados || ! ( 'Notification' in window ) || Notification.permission !== 'granted' ) { return; }
		if ( document.visibilityState === 'visible' && document.hasFocus() ) { return; }
		var g = c.sid ? S.grupos.get( c.sid ) : null;
		var titulo = c.tipo === 'externo' ? nomeDe( c ) + ' · ' + rotuloExterno( c.origem ) : c.tipo === 'assunto' ? ( g ? g.name : '' ) + ' › ' + nomeDe( c ) : m.sender_full_name;
		var corpo = ( c.tipo === 'assunto' ? m.sender_full_name + ': ' : '' ) + textoDe( m._ext ? m._ext.html : m.content ).slice( 0, 180 );
		var dados = { body: corpo, tag: c.chave, renotify: true, icon: '/static/orbit-app/icone-192.png?v=3', data: { url: '/c/#/c/' + encodeURIComponent( c.chave ) } };
		( navigator.serviceWorker && navigator.serviceWorker.ready ? navigator.serviceWorker.ready.then( function ( r ) { return r.showNotification( titulo, dados ); } ) : Promise.reject() )
			.catch( function () { try { var n = new Notification( titulo, dados ); n.onclick = function () { window.focus(); abrirConversa( c.chave ); }; } catch ( x ) {} } );
		try { if ( ! som ) { som = new Audio( '/static/audio/notification_sounds/zulip.ogg' ); } som.currentTime = 0; som.play().catch( function () {} ); } catch ( x ) {}
	}

	/* ── desenho ─────────────────────────────────────────────────────────── */
	var R = {}; // referências aos nós principais

	function aplicarTema( t ) {
		S.tema = t;
		var escuro = t === 'escuro' || ( t === 'auto' && window.matchMedia( '(prefers-color-scheme: dark)' ).matches );
		document.documentElement.setAttribute( 'data-tema', escuro ? 'escuro' : 'claro' );
	}
	window.matchMedia( '(prefers-color-scheme: dark)' ).addEventListener( 'change', function () { if ( S.tema === 'auto' ) { aplicarTema( 'auto' ); } } );

	function avatar( c, cls ) {
		cls = cls || '';
		if ( c.tipo === 'dm' ) {
			if ( c.ids.length === 1 ) {
				var p = S.pessoas.get( c.ids[ 0 ] ) || {};
				var a = el( 'div', { class: 'av ' + cls, style: 'background-color:' + corDe( p.full_name || c.chave ) }, iniciais( p.full_name ) );
				carregarFoto( a, c.ids[ 0 ] );
				return a;
			}
			return el( 'div', { class: 'av grupo ' + cls }, String( c.ids.length + 1 ) );
		}
		if ( c.tipo === 'grupo' ) { return el( 'div', { class: 'av grupo ' + cls }, '#' ); }
		if ( c.tipo === 'externo' ) {
			return el( 'div', { class: 'av o-' + c.origem + ' ' + cls }, iniciais( c.assunto ),
				el( 'span', { class: 'origem o-' + c.origem, html: '<svg viewBox="0 0 24 24">' + ICONES.zap + '</svg>' } ) );
		}
		return el( 'div', { class: 'av assunto ' + cls }, ( c.assunto || 'G' ).trim().charAt( 0 ).toUpperCase() || 'G' );
	}
	/* Foto da pessoa no Zulip, se tiver; senão ficam as iniciais. */
	var fotos = new Map();
	function carregarFoto( a, id ) {
		var p = S.pessoas.get( id );
		if ( ! p || p.is_bot ) { return; }
		if ( fotos.has( id ) ) { var u = fotos.get( id ); if ( u ) { a.style.backgroundImage = 'url("' + u + '")'; a.textContent = ''; } return; }
		var src = p.avatar_url || ( '/avatar/' + id + '?s=medium' );
		if ( ! p.avatar_url && ( p.avatar_version || 0 ) <= 1 ) { fotos.set( id, null ); return; }   // sem foto carregada: as iniciais bastam
		var img = new Image();
		img.onload = function () { fotos.set( id, src ); a.style.backgroundImage = 'url("' + src + '")'; a.textContent = ''; };
		img.onerror = function () { fotos.set( id, null ); };
		img.src = src;
	}

	function montar() {
		var app = $( '#app' );
		app.className = '';
		app.innerHTML = '';
		R.casa = el( 'div', { class: 'casa' } );
		// trilho (computador)
		R.trilho = el( 'nav', { class: 'trilho', 'aria-label': 'Navegação' },
			el( 'div', { class: 'marca' }, el( 'img', { src: '/static/orbit-app/icone.svg?v=3', alt: 'Stratechna Chat' } ) ),
			botaoSeparador( 'conversas', 'Conversas', 'tb', 'n-trilho' ),
			botaoSeparador( 'pessoas', 'Pessoas', 'tb' ),
			botaoSeparador( 'grupos', 'Grupos', 'tb' ),
			el( 'div', { class: 'fim' },
				botaoSeparador( 'definicoes', 'Definições', 'tb' ),
				el( 'span', { 'data-orbit-barra': '', id: 'barra-pc' } ) )
		);
		R.col = el( 'section', { class: 'col' } );
		R.meio = el( 'section', { class: 'meio' } );
		R.lado = el( 'aside', { class: 'lado' } );
		R.casa.append( R.trilho, R.col, R.meio, R.lado );
		app.appendChild( R.casa );
		app.appendChild( el( 'button', { class: 'fab', 'aria-label': 'Nova conversa', onclick: novaConversa }, ic( 'mais' ) ) );
		lugarDaBarra();
		telemovel.addEventListener( 'change', function () { lugarDaBarra(); desenhar(); } );
	}
	/* O botão das apps do Orbit (orbit-barra-loader) entra no primeiro [data-orbit-barra]. */
	function lugarDaBarra() {
		var pc = $( '#barra-pc' );
		if ( pc ) { if ( telemovel.matches ) { pc.removeAttribute( 'data-orbit-barra' ); } else { pc.setAttribute( 'data-orbit-barra', '' ); } }
	}
	function botaoSeparador( id, rotulo, cls, idContador ) {
		return el( 'button', { class: cls + ( S.separador === id ? ' on' : '' ), 'data-sep': id, title: rotulo, 'aria-label': rotulo, onclick: function () { irSeparador( id ); } },
			ic( id ), cls === 'tb' ? null : el( 'span', { text: rotulo } ),
			idContador ? el( 'i', { class: 'n oculto', id: idContador } ) : null );
	}
	function irSeparador( id ) {
		if ( id === 'definicoes' ) { definicoes(); return; }
		S.separador = id; S.grupoAberto = null;
		if ( telemovel.matches && S.actual ) { location.hash = '#/'; }
		desenharCol();
	}

	function desenhar() { desenharCol(); desenharMeio(); desenharLado(); actualizarTitulo(); }

	/* coluna da esquerda */
	function desenharCol() {
		document.querySelectorAll( '[data-sep]' ).forEach( function ( b ) { b.classList.toggle( 'on', b.getAttribute( 'data-sep' ) === S.separador && ! S.grupoAberto ); } );
		R.col.innerHTML = '';
		if ( S.grupoAberto ) { desenharGrupo(); return; }
		var titulos = { conversas: 'Conversas', pessoas: 'Pessoas', grupos: 'Grupos' };
		var topo = el( 'div', { class: 'col-topo' },
			el( 'h1', { text: titulos[ S.separador ] } ),
			el( 'button', { class: 'ib so-tel', 'aria-label': 'Procurar', onclick: function () { var i = $( '#procura' ); if ( i ) { i.focus(); } } }, ic( 'procurar' ) ),
			telemovel.matches ? el( 'span', { 'data-orbit-barra': '' } ) : null,
			el( 'button', { class: 'nova', onclick: novaConversa }, ic( 'mais' ), 'Nova' )
		);
		R.col.appendChild( topo );
		if ( ! pequenoToque && 'Notification' in window && Notification.permission === 'default' && S.separador === 'conversas' ) {
			R.col.appendChild( el( 'div', { class: 'faixa-avisos' }, ic( 'sino' ), el( 'span', { style: 'flex:1', text: 'Receber avisos de mensagens novas neste computador.' } ),
				el( 'button', { onclick: function () { Notification.requestPermission().then( function ( p ) { S.avisosLigados = p === 'granted'; desenharCol(); } ); } }, 'Ativar' ) ) );
		}
		var entrada = el( 'input', { id: 'procura', type: 'search', placeholder: S.separador === 'conversas' ? 'Procurar conversas e mensagens' : 'Procurar', value: S.procura, autocomplete: 'off',
			oninput: function ( e ) { S.procura = e.target.value; desenharLista(); procurarMensagens(); } } );
		R.col.appendChild( el( 'div', { class: 'procura' }, ic( 'procurar' ), entrada,
			S.procura ? el( 'button', { 'aria-label': 'Limpar', onclick: function () { S.procura = ''; desenharCol(); } }, ic( 'fechar' ) ) : null ) );
		if ( S.separador === 'conversas' ) {
			var f = el( 'div', { class: 'filtros' } );
			var opcoes = [ [ 'todas', 'Todas' ], [ 'naolidas', 'Não lidas' ], [ 'pessoas', 'Pessoas' ], [ 'grupos', 'Grupos' ] ];
			var origens = {};
			S.grupos.forEach( function ( g ) { if ( g.externo ) { origens[ g.externo ] = true; } } );
			Object.keys( origens ).forEach( function ( o ) { opcoes.push( [ 'ext:' + o, rotuloExterno( o ) ] ); } );
			opcoes.forEach( function ( o ) {
				var n = o[ 0 ] === 'naolidas' ? totalNaoLidas() : 0;
				f.appendChild( el( 'button', { class: S.filtro === o[ 0 ] ? 'on' : '', onclick: function () { S.filtro = o[ 0 ]; desenharCol(); } }, o[ 1 ] + ( n ? ' ' + n : '' ) ) );
			} );
			R.col.appendChild( f );
		}
		R.lista = el( 'div', { class: 'lista' } );
		R.col.appendChild( R.lista );
		if ( telemovel.matches ) {
			R.col.appendChild( el( 'nav', { class: 'baixo' },
				botaoSeparador( 'conversas', 'Conversas', '', 'n-conversas' ),
				botaoSeparador( 'pessoas', 'Pessoas', '' ),
				botaoSeparador( 'grupos', 'Grupos', '' ),
				botaoSeparador( 'definicoes', 'Definições', '' ) ) );
		}
		desenharLista();
		actualizarTitulo();
	}

	function linhaConversa( c, extra ) {
		var n = c.tipo === 'grupo' ? naoLidasGrupo( c.sid ) : c.naoLidas.size;
		var previa = c.ultimaTexto;
		var quem = c.ultimaQuem && c.tipo !== 'dm' ? c.ultimaQuem : ( c.ultimaQuem === 'Eu' ? 'Eu' : '' );
		if ( c.tipo === 'grupo' && c.ultimoAssunto && ! quem ) { quem = c.ultimoAssunto; }
		var linha2 = el( 'span', {} );
		if ( quem ) { linha2.appendChild( el( 'em', { text: quem + ': ' } ) ); }
		linha2.appendChild( document.createTextNode( previa || ( c.tipo === 'grupo' ? ( ( S.grupos.get( c.sid ) || {} ).description || 'Sem mensagens' ) : ( extra || '' ) ) ) );
		return el( 'button', { class: 'linha' + ( S.actual === c.chave ? ' on' : '' ), onclick: function () {
				if ( c.tipo === 'grupo' ) { abrirGrupo( c.sid ); } else { abrirConversa( c.chave ); }
			} },
			avatar( c ),
			el( 'div', { class: 'c' },
				el( 'div', { class: 'l1' }, el( 'b', { text: nomeDe( c ) } ), el( 'time', { class: n ? 'nl' : '', text: quando( c.ultimaTs ) } ) ),
				el( 'div', { class: 'l2' }, linha2, n ? el( 'i', { class: 'n', text: n > 99 ? '99+' : String( n ) } ) : null ) ) );
	}
	function coincide( c, q ) {
		if ( ! q ) { return true; }
		q = q.toLowerCase();
		return nomeDe( c ).toLowerCase().indexOf( q ) >= 0 || ( c.ultimaTexto || '' ).toLowerCase().indexOf( q ) >= 0;
	}
	function desenharLista() {
		if ( ! R.lista || S.grupoAberto ) { if ( S.grupoAberto ) { desenharAssuntos(); } return; }
		var lista = R.lista, topoScroll = lista.scrollTop;
		lista.innerHTML = '';
		var q = S.procura.trim();
		if ( S.separador === 'pessoas' ) {
			var pessoas = Array.from( S.pessoas.values() ).filter( function ( p ) { return ! p.is_bot && p.is_active !== false && p.user_id !== S.eu && ( ! q || p.full_name.toLowerCase().indexOf( q.toLowerCase() ) >= 0 ); } )
				.sort( function ( a, b ) { return a.full_name.localeCompare( b.full_name, 'pt' ); } );
			if ( ! pessoas.length ) { lista.appendChild( el( 'div', { class: 'vazio', text: 'Ninguém encontrado.' } ) ); }
			pessoas.forEach( function ( p ) {
				var c = conversa( chaveDm( [ p.user_id ] ) );
				lista.appendChild( linhaConversa( c, papel( p ) ) );
			} );
			return;
		}
		if ( S.separador === 'grupos' ) {
			var gs = Array.from( S.grupos.values() ).filter( function ( g ) { return ! q || g.name.toLowerCase().indexOf( q.toLowerCase() ) >= 0; } )
				.sort( function ( a, b ) { return a.name.localeCompare( b.name, 'pt' ); } );
			if ( ! gs.length ) { lista.appendChild( el( 'div', { class: 'vazio', text: 'Sem grupos.' } ) ); }
			gs.forEach( function ( g ) { lista.appendChild( linhaConversa( conversa( 's:' + g.stream_id ) ) ); } );
			return;
		}
		var todas = [];
		S.conversas.forEach( function ( c ) {
			if ( c.tipo === 'assunto' ) { return; }                                   // os assuntos vivem dentro do grupo
			if ( c.tipo === 'grupo' && ( S.grupos.get( c.sid ) || {} ).externo ) { return; }   // canal externo: os contactos aparecem soltos
			if ( c.tipo === 'dm' && ! c.ultimaId && ! c.naoLidas.size ) { return; }
			if ( c.tipo === 'externo' && ! c.ultimaId && ! c.naoLidas.size ) { return; }
			var f = S.filtro;
			if ( f === 'naolidas' && ! ( c.tipo === 'grupo' ? naoLidasGrupo( c.sid ) : c.naoLidas.size ) ) { return; }
			if ( f === 'pessoas' && c.tipo !== 'dm' ) { return; }
			if ( f === 'grupos' && c.tipo !== 'grupo' ) { return; }
			if ( f.indexOf( 'ext:' ) === 0 && ! ( c.tipo === 'externo' && c.origem === f.slice( 4 ) ) ) { return; }
			if ( ! coincide( c, q ) ) { return; }
			todas.push( c );
		} );
		todas.sort( function ( a, b ) { return b.ultimaId - a.ultimaId; } );
		if ( ! todas.length && ! q ) { lista.appendChild( el( 'div', { class: 'vazio', html: S.filtro === 'naolidas' ? 'Está tudo lido.' : 'Ainda não há conversas.<br>Toque em <b>+</b> para começar.' } ) ); }
		todas.forEach( function ( c ) { lista.appendChild( linhaConversa( c ) ); } );
		if ( q ) {
			R.resultados = el( 'div', {} );
			lista.appendChild( R.resultados );
			desenharResultados();
		}
		lista.scrollTop = topoScroll;
	}
	function papel( p ) { return { 100: 'Proprietário', 200: 'Administrador', 300: 'Moderador', 400: 'Membro', 600: 'Convidado' }[ p.role ] || ''; }

	/* procura nas mensagens (servidor) */
	var procuraTempo = null, resultados = [], procuraFeita = '';
	function procurarMensagens() {
		clearTimeout( procuraTempo );
		var q = S.procura.trim();
		if ( q.length < 3 || S.separador !== 'conversas' ) { resultados = []; procuraFeita = ''; return; }
		procuraTempo = setTimeout( function () {
			pedir( 'GET', '/json/messages', { anchor: 'newest', num_before: 30, num_after: 0, apply_markdown: true, narrow: [ { operator: 'search', operand: q } ] } ).then( function ( j ) {
				if ( S.procura.trim() !== q ) { return; }
				resultados = j.messages.reverse(); procuraFeita = q; desenharResultados();
			} ).catch( function () {} );
		}, 350 );
	}
	function desenharResultados() {
		if ( ! R.resultados ) { return; }
		R.resultados.innerHTML = '';
		if ( procuraFeita !== S.procura.trim() || ! resultados.length ) { return; }
		R.resultados.appendChild( el( 'div', { class: 'sec', text: 'Mensagens' } ) );
		resultados.forEach( function ( m ) {
			var c = conversa( chaveDaMensagem( m ) );
			R.resultados.appendChild( el( 'button', { class: 'linha', onclick: function () { abrirConversa( c.chave ); } }, avatar( c ),
				el( 'div', { class: 'c' }, el( 'div', { class: 'l1' }, el( 'b', { text: nomeDe( c ) } ), el( 'time', { text: quando( m.timestamp ) } ) ),
					el( 'div', { class: 'l2' }, el( 'span', {}, el( 'em', { text: String( m.sender_full_name ).split( ' ' )[ 0 ] + ': ' } ), textoDe( m.content ) ) ) ) ) );
		} );
	}

	/* um grupo aberto: os assuntos */
	function abrirGrupo( sid ) {
		S.grupoAberto = sid;
		if ( telemovel.matches ) { if ( location.hash !== '#/g/' + sid ) { location.hash = '#/g/' + sid; } }
		desenharCol();
		pedir( 'GET', '/json/users/me/' + sid + '/topics', { allow_empty_topic_name: true } ).then( function ( j ) {
			j.topics.forEach( function ( t ) { var c = conversa( chaveAssunto( sid, t.name ) ); if ( t.max_id > c.ultimaId ) { c.ultimaId = t.max_id; } } );
			desenharAssuntos();
		} ).catch( function () {} );
	}
	function desenharGrupo() {
		var g = S.grupos.get( S.grupoAberto ) || { name: 'Grupo' };
		R.col.appendChild( el( 'div', { class: 'col-topo' },
			el( 'button', { class: 'ib', 'aria-label': 'Voltar', onclick: function () { S.grupoAberto = null; if ( telemovel.matches ) { history.back(); } else { desenharCol(); } } }, ic( 'voltar' ) ),
			el( 'div', { class: 'av grupo peq' }, '#' ),
			el( 'div', { style: 'flex:1;min-width:0;line-height:1.2' }, el( 'b', { style: 'display:block;font-size:15.5px', text: g.name } ),
				el( 'small', { style: 'opacity:.75;font-size:12px', id: 'grupo-sub', text: g.description || 'Assuntos deste grupo' } ) ),
			el( 'button', { class: 'nova', onclick: function () { novoAssunto( S.grupoAberto ); } }, ic( 'mais' ), 'Assunto' )
		) );
		if ( telemovel.matches ) {
			R.col.lastChild.lastChild.classList.remove( 'nova' );
			R.col.lastChild.lastChild.className = 'ib';
			R.col.lastChild.lastChild.innerHTML = '';
			R.col.lastChild.lastChild.appendChild( ic( 'mais' ) );
			R.col.lastChild.lastChild.setAttribute( 'aria-label', 'Novo assunto' );
		}
		R.lista = el( 'div', { class: 'lista' } );
		R.col.appendChild( R.lista );
		desenharAssuntos();
	}
	function desenharAssuntos() {
		if ( ! R.lista || ! S.grupoAberto ) { return; }
		R.lista.innerHTML = '';
		var as = [];
		S.conversas.forEach( function ( c ) { if ( ( c.tipo === 'assunto' || c.tipo === 'externo' ) && c.sid === S.grupoAberto ) { as.push( c ); } } );
		as.sort( function ( a, b ) { return b.ultimaId - a.ultimaId; } );
		if ( ! as.length ) { R.lista.appendChild( el( 'div', { class: 'vazio', html: 'Ainda não há assuntos neste grupo.<br>Crie o primeiro em <b>+ Assunto</b>.' } ) ); }
		as.forEach( function ( c ) { R.lista.appendChild( linhaConversa( c ) ); } );
	}

	/* ── conversa ────────────────────────────────────────────────────────── */
	function narrowDe( c ) {
		if ( c.tipo === 'dm' ) { return [ { operator: 'dm', operand: c.ids } ]; }
		return [ { operator: 'channel', operand: c.sid }, { operator: 'topic', operand: c.assunto } ];
	}
	function abrirConversa( chave, semHistorico ) {
		var c = conversa( chave );
		S.actual = chave;
		if ( ! semHistorico ) {
			var h = '#/c/' + encodeURIComponent( chave );
			if ( location.hash !== h ) { if ( telemovel.matches && /^#\/c\//.test( location.hash ) ) { location.replace( h ); } else { location.hash = h; } }
		}
		R.casa.classList.add( 'em-conversa' );
		desenharMeio(); desenharLado(); desenharLista();
		if ( ! c.carregada ) {
			pedir( 'GET', '/json/messages', { anchor: 'newest', num_before: 60, num_after: 0, apply_markdown: true, allow_empty_topic_name: true, narrow: narrowDe( c ) } ).then( function ( j ) {
				j.messages.forEach( function ( m ) { juntarMensagem( m, false ); } );
				c.carregada = true; c.tudo = j.found_oldest;
				if ( S.actual === chave ) { desenharMensagens( true ); desenharLado(); }
			} ).catch( function () { aviso( 'Não foi possível carregar a conversa.' ); } );
		}
		if ( document.hasFocus() ) { marcarLidas( c ); }
		if ( ! pequenoToque && R.texto ) { R.texto.focus(); }
	}
	function fecharConversa() {
		S.actual = null;
		R.casa.classList.remove( 'em-conversa' );
		desenharMeio(); desenharLado(); desenharLista();
	}

	function desenharMeio() {
		R.meio.innerHTML = '';
		var c = S.actual && S.conversas.get( S.actual );
		R.casa.classList.toggle( 'com-lado', !! c && S.ladoAberto && window.innerWidth >= 1200 );
		if ( ! c ) {
			R.meio.appendChild( el( 'div', { class: 'inicio' }, el( 'div', {},
				el( 'img', { src: '/static/orbit-app/icone.svg?v=3', alt: '' } ),
				el( 'div', { style: 'font-size:16px;font-weight:600;color:var(--ink-2)', text: S.organizacao } ),
				el( 'div', { text: 'Escolha uma conversa ou comece uma nova.' } ) ) ) );
			return;
		}
		var g = c.sid ? S.grupos.get( c.sid ) : null;
		var sub = '';
		if ( c.tipo === 'externo' ) { sub = rotuloExterno( c.origem ); }
		else if ( c.tipo === 'assunto' ) { sub = 'Grupo ' + ( g ? g.name : '' ); }
		else if ( c.ids.length === 1 ) { var p = S.pessoas.get( c.ids[ 0 ] ); sub = p ? ( p.is_bot ? 'Robô' : horaLocal( p ) ) : ''; }
		else { sub = ( c.ids.length + 1 ) + ' pessoas'; }
		R.meio.appendChild( el( 'div', { class: 'meio-topo' },
			el( 'button', { class: 'ib voltar', 'aria-label': 'Voltar', onclick: function () { history.length > 1 && /^#\/c\//.test( location.hash ) ? history.back() : ( location.hash = '#/' ); } }, ic( 'voltar' ) ),
			avatar( c, 'peq' ),
			el( 'div', { class: 'titulo' }, el( 'b', { text: nomeDe( c ) } ), el( 'small', { text: sub } ) ),
			c.crm ? el( 'a', { class: 'ib', href: c.crm, target: '_blank', rel: 'noopener', title: 'Abrir a ficha no CRM', 'aria-label': 'Abrir a ficha no CRM' }, ic( 'ficha' ) ) : null,
			window.innerWidth >= 1200 ? el( 'button', { class: 'ib', title: 'Informação', 'aria-label': 'Informação', onclick: function () { S.ladoAberto = ! S.ladoAberto; desenharMeio(); desenharLado(); } }, ic( 'info' ) ) : null
		) );
		R.msgs = el( 'div', { class: 'mensagens', onscroll: aoRolar } );
		R.meio.appendChild( R.msgs );
		desenharMensagens( true );
		desenharEscrita( c );
	}
	function horaLocal( p ) {
		if ( ! p.timezone ) { return p.email || ''; }
		try { return 'Hora local ' + new Date().toLocaleTimeString( 'pt-PT', { hour: '2-digit', minute: '2-digit', timeZone: p.timezone } ); } catch ( x ) { return ''; }
	}

	function desenharMensagens( descer ) {
		var c = S.actual && S.conversas.get( S.actual );
		if ( ! c || ! R.msgs ) { return; }
		var caixa = R.msgs, perto = caixa.scrollHeight - caixa.scrollTop - caixa.clientHeight < 120;
		var alturaAntes = caixa.scrollHeight, topoAntes = caixa.scrollTop;
		caixa.innerHTML = '';
		if ( ! c.carregada ) { caixa.appendChild( el( 'div', { class: 'mais-antigas', text: 'A carregar…' } ) ); }
		else if ( ! c.tudo ) { caixa.appendChild( el( 'div', { class: 'mais-antigas', text: 'Deslize para cima para ver mensagens anteriores' } ) ); }
		else if ( ! c.msgs.length ) { caixa.appendChild( el( 'div', { class: 'mais-antigas', text: c.tipo === 'assunto' ? 'Assunto novo — escreva a primeira mensagem.' : 'Ainda não há mensagens.' } ) ); }
		var diaAnt = null, quemAnt = null, tsAnt = 0;
		var lista = c.msgs.concat( Array.from( S.pendentes.values() ).filter( function ( p ) { return p.chave === c.chave; } ) );
		lista.forEach( function ( m ) {
			var d = new Date( m.timestamp * 1000 ), chaveDia = d.toDateString();
			if ( chaveDia !== diaAnt ) { caixa.appendChild( el( 'div', { class: 'dia', text: diaLongo( m.timestamp ) } ) ); diaAnt = chaveDia; quemAnt = null; }
			var ext = m._ext;
			if ( ext && ext.lado === 'sistema' ) {
				caixa.appendChild( el( 'div', { class: 'b sis o-ext', html: emojis( ext.html ) } ) );
				quemAnt = null; return;
			}
			var p = S.pessoas.get( m.sender_id ) || {};
			var externo = c.tipo === 'externo';
			var meu = m.sender_id === S.eu || ( externo && ( ! p.is_bot || ( ext && ext.lado === 'equipa' ) ) );   // no canal externo, a equipa fala à direita
			var nome = ext && ext.quem ? ext.quem : m.sender_full_name;
			var quem = ext && ext.lado === 'contacto' ? 'contacto' : nome;
			var seguida = quem === quemAnt && m.timestamp - tsAnt < 300;
			var mostrarNome = ! seguida && ( ( ! meu && ( c.tipo === 'assunto' || ( c.tipo === 'dm' && c.ids.length > 1 ) ) ) || ( meu && m.sender_id !== S.eu ) || ( meu && ext && ext.lado === 'equipa' ) );
			var hora = m.falhou ? 'Falhou — toque para repetir' : m.pendente ? 'a enviar…' : hm( d );
			if ( externo && ! m.pendente && ! m.falhou && m.id && ! p.is_bot ) {
				hora = ext && ext.lado === 'nota' ? 'nota da equipa · ' + hora : hora + ( enviadoPeloRobo( m ) ? ' ✓' : ' · a seguir' );
			}
			var b = el( 'div', { class: 'b ' + ( meu ? 'meu' : 'out' ) + ( seguida ? ' seg' : '' ) + ( ext && ext.lado === 'nota' ? ' nota' : '' ) + ( m.pendente ? ' pendente' : '' ) + ( m.falhou ? ' falhou' : '' ), 'data-id': m.id || '' },
				mostrarNome ? el( 'span', { class: 'quem', style: 'color:' + corDe( nome || '' ), text: nome } ) : null,
				el( 'span', { class: 'h', text: hora } ),
				el( 'div', { class: 't', html: emojis( ext ? ext.html : m.content ) } ) );
			if ( m.falhou ) { b.addEventListener( 'click', function () { S.pendentes.delete( m.local_id ); enviarTexto( c, m.texto ); } ); }
			caixa.appendChild( b );
			quemAnt = quem; tsAnt = m.timestamp;
		} );
		caixa.querySelectorAll( '.t a[href]' ).forEach( function ( a ) {
			var href = a.getAttribute( 'href' );
			if ( /^#narrow\//.test( href ) ) { a.addEventListener( 'click', function ( e ) { e.preventDefault(); irParaNarrow( href ); } ); }
			else if ( ! /^\/user_uploads\//.test( href ) || true ) { a.setAttribute( 'target', '_blank' ); a.setAttribute( 'rel', 'noopener' ); }
		} );
		if ( descer || perto ) { caixa.scrollTop = caixa.scrollHeight; }
		else { caixa.scrollTop = topoAntes + ( caixa.scrollHeight - alturaAntes ); }
	}
	var aCarregarAntigas = false;
	function aoRolar() {
		var c = S.actual && S.conversas.get( S.actual );
		if ( ! c || c.tudo || aCarregarAntigas || ! c.msgs.length || R.msgs.scrollTop > 80 ) { return; }
		aCarregarAntigas = true;
		var alt = R.msgs.scrollHeight;
		pedir( 'GET', '/json/messages', { anchor: c.msgs[ 0 ].id, num_before: 60, num_after: 0, include_anchor: false, apply_markdown: true, allow_empty_topic_name: true, narrow: narrowDe( c ) } ).then( function ( j ) {
			j.messages.forEach( function ( m ) { juntarMensagem( m, false ); } );
			c.tudo = j.found_oldest;
			if ( S.actual === c.chave ) {
				var topo = R.msgs.scrollTop;
				desenharMensagens( false );
				R.msgs.scrollTop = topo + ( R.msgs.scrollHeight - alt );
			}
		} ).catch( function () {} ).then( function () { aCarregarAntigas = false; } );
	}

	/* caixa de escrever */
	var EMOJIS = '😀 😃 😄 😁 😅 😂 🙂 😉 😊 😍 😘 😎 🤔 😮 😢 😡 👍 👎 👏 🙏 💪 👌 ✌️ 🤝 👋 🙌 🎉 🔥 ✅ ❌ ⚠️ ❤️ 💡 📌 📎 📅 ⏰ 📞 ✉️ 🚚'.split( ' ' );
	function desenharEscrita( c ) {
		var dica = c.tipo === 'externo' ? 'A resposta segue pelo ' + rotuloExterno( c.origem ) + ' (só texto). Comece por // para uma nota só da equipa.' : null;
		var texto = el( 'textarea', { rows: 1, placeholder: 'Mensagem', 'aria-label': 'Mensagem para ' + nomeDe( c ) } );
		texto.value = rascunhos.get( c.chave ) || '';
		var enviarB = el( 'button', { class: 'enviar', 'aria-label': 'Enviar', title: 'Enviar', onclick: function () { enviar( c ); } }, ic( 'enviar' ) );
		var ficheiro = el( 'input', { type: 'file', multiple: true, class: 'oculto', onchange: function ( e ) { Array.from( e.target.files ).forEach( function ( f ) { carregarAnexo( f ); } ); e.target.value = ''; } } );
		var emojiB = el( 'button', { class: 'ib', 'aria-label': 'Emojis', title: 'Emojis', onclick: function ( e ) { e.stopPropagation(); alternarEmojis(); } }, ic( 'emoji' ) );
		var clipe = el( 'button', { class: 'ib', 'aria-label': 'Anexar ficheiro', title: 'Anexar ficheiro', onclick: function () { ficheiro.click(); } }, ic( 'clipe' ) );
		if ( c.tipo === 'externo' ) { clipe = null; ficheiro = null; }   // pelo Chat só segue texto; anexos pela ficha no CRM
		R.escrever = el( 'div', { class: 'escrever' }, el( 'div', { class: 'caixa' }, emojiB, texto, clipe, ficheiro ), enviarB );
		R.texto = texto; R.enviarB = enviarB;
		function ajustar() { texto.style.height = 'auto'; texto.style.height = Math.min( 160, texto.scrollHeight ) + 'px'; enviarB.disabled = ! texto.value.trim(); }
		texto.addEventListener( 'input', function () { rascunhos.set( c.chave, texto.value ); ajustar(); } );
		texto.addEventListener( 'keydown', function ( e ) {
			if ( e.key === 'Enter' && ! e.shiftKey && ! e.isComposing && ! pequenoToque ) { e.preventDefault(); enviar( c ); }
		} );
		texto.addEventListener( 'paste', function ( e ) {
			var fs = Array.from( ( e.clipboardData && e.clipboardData.files ) || [] );
			if ( fs.length ) { e.preventDefault(); fs.forEach( carregarAnexo ); }
		} );
		R.meio.addEventListener( 'dragover', function ( e ) { e.preventDefault(); } );
		R.meio.addEventListener( 'drop', function ( e ) { e.preventDefault(); Array.from( e.dataTransfer.files || [] ).forEach( carregarAnexo ); } );
		R.anexos = el( 'div', { class: 'anexo-a-enviar oculto' } );
		R.meio.appendChild( R.anexos );
		R.meio.appendChild( R.escrever );
		if ( dica ) { R.meio.appendChild( el( 'div', { class: 'dica', text: dica } ) ); }
		setTimeout( ajustar, 0 );
	}
	var rascunhos = new Map();
	function alternarEmojis() {
		var aberto = $( '.emojis' );
		if ( aberto ) { aberto.remove(); return; }
		var painel = el( 'div', { class: 'emojis' } );
		EMOJIS.forEach( function ( em ) {
			painel.appendChild( el( 'button', { type: 'button', text: em, onclick: function ( e ) {
				e.stopPropagation();
				var t = R.texto, i = t.selectionStart || t.value.length;
				t.value = t.value.slice( 0, i ) + em + t.value.slice( t.selectionEnd || i );
				t.dispatchEvent( new Event( 'input' ) );
				t.selectionStart = t.selectionEnd = i + em.length;
				if ( ! pequenoToque ) { t.focus(); }
			} } ) );
		} );
		R.escrever.appendChild( painel );
		setTimeout( function () { document.addEventListener( 'click', function fora( e ) { if ( ! painel.contains( e.target ) ) { painel.remove(); document.removeEventListener( 'click', fora ); } } ); }, 0 );
	}
	var anexosEmCurso = 0;
	function carregarAnexo( f ) {
		if ( ! R.texto ) { return; }
		anexosEmCurso++;
		R.anexos.textContent = 'A carregar ' + f.name + '…'; R.anexos.classList.remove( 'oculto' );
		var fd = new FormData(); fd.append( 'file', f, f.name );
		pedir( 'POST', '/json/user_uploads', fd ).then( function ( j ) {
			var url = j.url || j.uri, t = R.texto;
			t.value = ( t.value ? t.value.replace( /\s*$/, '\n' ) : '' ) + '[' + f.name.replace( /[\[\]]/g, '' ) + '](' + url + ')';
			t.dispatchEvent( new Event( 'input' ) );
		} ).catch( function ( e ) { aviso( 'O ficheiro não foi carregado: ' + e.message ); } ).then( function () {
			anexosEmCurso--; if ( ! anexosEmCurso ) { R.anexos.classList.add( 'oculto' ); }
		} );
	}
	function enviar( c ) {
		var t = R.texto, v = t.value.trim();
		if ( ! v ) { return; }
		if ( anexosEmCurso ) { aviso( 'Espere que o ficheiro acabe de carregar.' ); return; }
		t.value = ''; rascunhos.delete( c.chave ); t.dispatchEvent( new Event( 'input' ) );
		enviarTexto( c, v );
		if ( ! pequenoToque ) { t.focus(); }
	}
	function enviarTexto( c, v ) {
		var local = String( S.localId++ ) + '.01';
		var pend = { local_id: local, chave: c.chave, sender_id: S.eu, sender_full_name: S.euNome, timestamp: Date.now() / 1000, content: '<p>' + esc( v ).replace( /\n/g, '<br>' ) + '</p>', pendente: true, texto: v };
		S.pendentes.set( local, pend );
		desenharMensagens( true );
		var dados = { content: v, queue_id: S.fila, local_id: local };
		if ( c.tipo === 'dm' ) { dados.type = 'direct'; dados.to = c.ids; }
		else { dados.type = 'stream'; dados.to = c.sid; dados.topic = c.assunto; }
		pedir( 'POST', '/json/messages', dados ).then( function () {
			// a mensagem chega pelo evento; se o evento demorar, fica «a enviar…» até lá
			setTimeout( function () { if ( S.pendentes.has( local ) ) { S.pendentes.delete( local ); recarregarConversa( c ); } }, 8000 );
		} ).catch( function ( e ) {
			pend.pendente = false; pend.falhou = true;
			aviso( 'A mensagem não foi enviada: ' + e.message );
			if ( S.actual === c.chave ) { desenharMensagens( false ); }
		} );
	}
	function recarregarConversa( c ) {
		pedir( 'GET', '/json/messages', { anchor: 'newest', num_before: 20, num_after: 0, apply_markdown: true, narrow: narrowDe( c ) } ).then( function ( j ) {
			j.messages.forEach( function ( m ) { juntarMensagem( m, false ); } );
			if ( S.actual === c.chave ) { desenharMensagens( true ); }
			desenharLista();
		} ).catch( function () {} );
	}

	/* ── painel do contacto (computador) ─────────────────────────────────── */
	function desenharLado() {
		R.lado.innerHTML = '';
		var c = S.actual && S.conversas.get( S.actual );
		if ( ! c ) { return; }
		var g = c.sid ? S.grupos.get( c.sid ) : null;
		R.lado.appendChild( avatar( c, 'gr' ) );
		R.lado.appendChild( el( 'h2', { text: nomeDe( c ) } ) );
		if ( c.tipo === 'externo' ) {
			R.lado.appendChild( el( 'div', { class: 'sub', text: 'Contacto do ' + rotuloExterno( c.origem ) } ) );
			R.lado.appendChild( el( 'div', { class: 'bloco' }, el( 'b', { text: 'Contacto' } ),
				el( 'div', { class: 'par' }, el( 'span', { text: 'Origem' } ), el( 'span', { text: rotuloExterno( c.origem ) } ) ),
				el( 'div', { class: 'par' }, el( 'span', { text: 'Grupo' } ), el( 'span', { text: g ? g.name : '' } ) ),
				c.msgs.length ? el( 'div', { class: 'par' }, el( 'span', { text: 'Primeira mensagem' } ), el( 'span', { text: quando( c.msgs[ 0 ].timestamp ) } ) ) : null ) );
			R.lado.appendChild( el( 'div', { class: 'bloco' }, el( 'b', { text: 'No Orbit' } ),
				c.crm ? el( 'a', { class: 'acao', href: c.crm, target: '_blank', rel: 'noopener' }, ic( 'ficha' ), 'Abrir a ficha no CRM' )
					: el( 'div', { class: 'par' }, el( 'span', { text: 'A ficha aparece com a próxima mensagem do contacto.' } ) ) ) );
		} else if ( c.tipo === 'dm' && c.ids.length === 1 ) {
			var p = S.pessoas.get( c.ids[ 0 ] ) || {};
			R.lado.appendChild( el( 'div', { class: 'sub', text: p.is_bot ? 'Robô' : papel( p ) } ) );
			R.lado.appendChild( el( 'div', { class: 'bloco' }, el( 'b', { text: 'Contacto' } ),
				p.delivery_email || p.email ? el( 'div', { class: 'par' }, el( 'span', { text: 'Email' } ), el( 'span', {}, el( 'a', { href: 'mailto:' + ( p.delivery_email || p.email ), text: p.delivery_email || p.email } ) ) ) : null,
				p.timezone ? el( 'div', { class: 'par' }, el( 'span', { text: 'Hora local' } ), el( 'span', { text: horaLocal( p ).replace( 'Hora local ', '' ) } ) ) : null,
				p.date_joined ? el( 'div', { class: 'par' }, el( 'span', { text: 'No Chat desde' } ), el( 'span', { text: new Date( p.date_joined ).toLocaleDateString( 'pt-PT' ) } ) ) : null ) );
		} else if ( c.tipo === 'dm' ) {
			var bl = el( 'div', { class: 'bloco' }, el( 'b', { text: 'Pessoas' } ) );
			c.ids.forEach( function ( id ) { var pp = S.pessoas.get( id ) || {}; var cc = conversa( chaveDm( [ id ] ) ); bl.appendChild( el( 'div', { class: 'pessoa-mini' }, avatar( cc, 'peq' ), pp.full_name ) ); } );
			R.lado.appendChild( bl );
		} else if ( c.tipo === 'assunto' ) {
			R.lado.appendChild( el( 'div', { class: 'sub', text: 'Assunto do grupo ' + ( g ? g.name : '' ) } ) );
			var blm = el( 'div', { class: 'bloco' }, el( 'b', { text: 'Pessoas no grupo' } ) );
			R.lado.appendChild( blm );
			if ( g && g.description ) { R.lado.insertBefore( el( 'div', { class: 'bloco' }, el( 'b', { text: 'Sobre o grupo' } ), el( 'div', { style: 'font-size:13px;color:var(--ink-2);line-height:1.5', text: g.description } ) ), blm ); }
			pedir( 'GET', '/json/streams/' + c.sid + '/members' ).then( function ( j ) {
				j.subscribers.map( function ( id ) { return S.pessoas.get( id ); } ).filter( function ( p ) { return p && ! p.is_bot; } )
					.sort( function ( a, b ) { return a.full_name.localeCompare( b.full_name, 'pt' ); } )
					.forEach( function ( p ) { blm.appendChild( el( 'div', { class: 'pessoa-mini' }, avatar( conversa( chaveDm( [ p.user_id ] ) ), 'peq' ), p.full_name ) ); } );
			} ).catch( function () {} );
		}
	}

	/* ── folhas ──────────────────────────────────────────────────────────── */
	function folha( titulo, conteudo ) {
		var veu = el( 'div', { class: 'veu', onclick: function ( e ) { if ( e.target === veu ) { veu.remove(); } } } );
		var f = el( 'div', { class: 'folha', role: 'dialog', 'aria-label': titulo },
			el( 'div', { class: 'folha-topo' }, el( 'h2', { text: titulo } ), el( 'button', { class: 'ib', 'aria-label': 'Fechar', onclick: function () { veu.remove(); } }, ic( 'fechar' ) ) ) );
		conteudo.forEach( function ( x ) { if ( x ) { f.appendChild( x ); } } );
		veu.appendChild( f );
		document.body.appendChild( veu );
		document.addEventListener( 'keydown', function esc_( e ) { if ( e.key === 'Escape' ) { veu.remove(); document.removeEventListener( 'keydown', esc_ ); } } );
		return veu;
	}
	function novaConversa() {
		var q = '';
		var lista = el( 'div', { class: 'lista' } );
		var entrada = el( 'input', { type: 'search', placeholder: 'Procurar pessoa ou grupo', autocomplete: 'off', oninput: function ( e ) { q = e.target.value.toLowerCase(); preencher(); } } );
		var veu = folha( 'Nova conversa', [ el( 'div', { class: 'procura' }, ic( 'procurar' ), entrada ), lista ] );
		function preencher() {
			lista.innerHTML = '';
			var ps = Array.from( S.pessoas.values() ).filter( function ( p ) { return ! p.is_bot && p.is_active !== false && p.user_id !== S.eu && ( ! q || p.full_name.toLowerCase().indexOf( q ) >= 0 ); } )
				.sort( function ( a, b ) { return a.full_name.localeCompare( b.full_name, 'pt' ); } );
			if ( ps.length ) { lista.appendChild( el( 'div', { class: 'sec', text: 'Pessoas' } ) ); }
			ps.forEach( function ( p ) {
				var c = conversa( chaveDm( [ p.user_id ] ) );
				lista.appendChild( el( 'button', { class: 'linha', onclick: function () { veu.remove(); abrirConversa( c.chave ); } }, avatar( c ),
					el( 'div', { class: 'c' }, el( 'div', { class: 'l1' }, el( 'b', { text: p.full_name } ) ), el( 'div', { class: 'l2' }, el( 'span', { text: papel( p ) } ) ) ) ) );
			} );
			var gs = Array.from( S.grupos.values() ).filter( function ( g ) { return ! g.externo && ( ! q || g.name.toLowerCase().indexOf( q ) >= 0 ); } );
			if ( gs.length ) { lista.appendChild( el( 'div', { class: 'sec', text: 'Novo assunto num grupo' } ) ); }
			gs.forEach( function ( g ) {
				var c = conversa( 's:' + g.stream_id );
				lista.appendChild( el( 'button', { class: 'linha', onclick: function () { veu.remove(); novoAssunto( g.stream_id ); } }, avatar( c ),
					el( 'div', { class: 'c' }, el( 'div', { class: 'l1' }, el( 'b', { text: g.name } ) ), el( 'div', { class: 'l2' }, el( 'span', { text: g.description || '' } ) ) ) ) );
			} );
		}
		preencher();
		if ( ! pequenoToque ) { entrada.focus(); }
	}
	function novoAssunto( sid ) {
		var g = S.grupos.get( sid ) || { name: '' };
		var nome = el( 'input', { type: 'text', maxlength: 60, placeholder: 'Ex.: Proposta UNIPVC', required: true } );
		var form = el( 'form', { onsubmit: function ( e ) {
			e.preventDefault();
			var v = nome.value.trim();
			if ( ! v ) { return; }
			veu.remove();
			var c = conversa( chaveAssunto( sid, v ) );
			c.carregada = true; c.tudo = true;
			abrirConversa( c.chave );
		} },
			el( 'label', { text: 'Assunto' } ), nome,
			el( 'div', { class: 'botoes' }, el( 'button', { type: 'button', onclick: function () { veu.remove(); } }, 'Cancelar' ), el( 'button', { type: 'submit', class: 'nova' }, 'Criar' ) ) );
		var veu = folha( 'Novo assunto em ' + g.name, [ form ] );
		setTimeout( function () { nome.focus(); }, 50 );
	}
	function definicoes() {
		var temas = [ [ 'auto', 'Automático' ], [ 'claro', 'Claro' ], [ 'escuro', 'Escuro' ] ];
		var linhaTema = el( 'div', { class: 'filtros', style: 'padding:4px 16px 12px' } );
		temas.forEach( function ( t ) {
			linhaTema.appendChild( el( 'button', { class: S.tema === t[ 0 ] ? 'on' : '', onclick: function () {
				localStorage.setItem( 'orbit-conversas-tema', t[ 0 ] ); aplicarTema( t[ 0 ] );
				linhaTema.querySelectorAll( 'button' ).forEach( function ( b, i ) { b.classList.toggle( 'on', temas[ i ][ 0 ] === t[ 0 ] ); } );
			} }, t[ 1 ] ) );
		} );
		var itens = el( 'div', { class: 'lista', style: 'min-height:0' },
			el( 'div', { class: 'sec', text: 'Aspecto' } ), linhaTema,
			el( 'div', { class: 'sec', text: 'Conta' } ),
			el( 'a', { class: 'linha', href: '/?zulip=1#settings/profile', style: 'text-decoration:none;color:inherit' }, ic( 'pessoas' ), el( 'div', { class: 'c' }, el( 'b', { text: 'O meu perfil e avisos' } ) ) ),
			S.admin ? el( 'a', { class: 'linha', href: '/?zulip=1#organization/organization-profile', style: 'text-decoration:none;color:inherit' }, ic( 'admin' ), el( 'div', { class: 'c' }, el( 'b', { text: 'Administração da organização' } ) ) ) : null,
			S.admin ? el( 'a', { class: 'linha', href: '/?zulip=1#channels/subscribed', style: 'text-decoration:none;color:inherit' }, ic( 'grupos' ), el( 'div', { class: 'c' }, el( 'b', { text: 'Gerir grupos' } ) ) ) : null,
			el( 'button', { class: 'linha', onclick: sair }, ic( 'sair' ), el( 'div', { class: 'c' }, el( 'b', { text: 'Terminar sessão' } ) ) )
		);
		folha( 'Definições', [ itens ] );
	}
	function sair() {
		var f = el( 'form', { method: 'POST', action: '/accounts/logout/' }, el( 'input', { type: 'hidden', name: 'csrfmiddlewaretoken', value: S.csrf || '' } ) );
		document.body.appendChild( f ); f.submit();
	}
	var avisoTempo = null;
	function aviso( t ) {
		var a = $( '.aviso' ); if ( a ) { a.remove(); }
		a = el( 'div', { class: 'aviso', role: 'status', text: t } );
		document.body.appendChild( a );
		clearTimeout( avisoTempo ); avisoTempo = setTimeout( function () { a.remove(); }, 4000 );
	}

	/* ── endereços ───────────────────────────────────────────────────────── */
	/* Endereços do Zulip («#narrow/channel/23-WhatsApp/topic/F.C3.A1bio…», «#narrow/dm/8,22-…»),
	 * que vêm dos avisos e das ligações dentro das mensagens. */
	function decHash( s ) { try { return decodeURIComponent( s.replace( /\.([0-9A-Fa-f]{2})/g, '%$1' ) ); } catch ( x ) { return s; } }
	function irParaNarrow( h ) {
		var partes = h.replace( /^#narrow\//, '' ).split( '/' );
		var op = {};
		for ( var i = 0; i + 1 < partes.length; i += 2 ) { op[ partes[ i ] ] = partes[ i + 1 ]; }
		var canal = op.channel || op.stream;
		if ( canal ) {
			var sid = parseInt( canal, 10 );
			if ( op.topic !== undefined ) { abrirConversa( chaveAssunto( sid, decHash( op.topic ) ) ); return true; }
			var g = S.grupos.get( sid );
			if ( g && ! g.externo ) { abrirGrupo( sid ); return true; }
		}
		var dm = op.dm || op[ 'pm-with' ];
		if ( dm ) {
			var ids = dm.split( '-' )[ 0 ].split( ',' ).map( Number ).filter( Boolean );
			if ( ids.length ) { abrirConversa( chaveDm( ids.concat( [ S.eu ] ) ) ); return true; }
		}
		return false;
	}
	function seguirEndereco() {
		var h = location.hash || '#/';
		if ( /^#narrow\//.test( h ) ) { if ( ! irParaNarrow( h ) ) { location.replace( '#/' ); } return; }
		var m;
		if ( ( m = /^#\/c\/(.+)$/.exec( h ) ) ) { var k = decodeURIComponent( m[ 1 ] ); if ( S.actual !== k ) { abrirConversa( k, true ); } return; }
		if ( ( m = /^#\/g\/(\d+)$/.exec( h ) ) ) { if ( S.actual ) { fecharConversa(); } if ( S.grupoAberto !== Number( m[ 1 ] ) ) { abrirGrupo( Number( m[ 1 ] ) ); } return; }
		if ( S.actual ) { fecharConversa(); }
		if ( S.grupoAberto && telemovel.matches ) { S.grupoAberto = null; desenharCol(); }
	}
	window.addEventListener( 'hashchange', seguirEndereco );
	window.addEventListener( 'focus', function () { var c = S.actual && S.conversas.get( S.actual ); if ( c ) { marcarLidas( c ); } } );
	document.addEventListener( 'visibilitychange', function () { if ( document.visibilityState === 'visible' ) { var c = S.actual && S.conversas.get( S.actual ); if ( c ) { marcarLidas( c ); } } } );
	window.addEventListener( 'resize', function () { if ( R.casa && S.actual ) { var com = S.ladoAberto && window.innerWidth >= 1200; if ( com !== R.casa.classList.contains( 'com-lado' ) ) { desenharMeio(); desenharLado(); } } } );
	setInterval( function () { if ( R.lista && ! S.grupoAberto ) { desenharLista(); } }, 60000 );   // «Ontem», «Hoje» certos à meia-noite

	/* ── começar ─────────────────────────────────────────────────────────── */
	function falhaArranque( e ) {
		if ( e && e.message === 'sem sessão' ) { return; }
		var a = $( '#app' );
		a.innerHTML = '';
		a.appendChild( el( 'div', { class: 'arranque' }, el( 'div', { class: 'erro-arranque' },
			el( 'img', { src: '/static/orbit-app/icone.svg?v=3', width: 56, height: 56, alt: '', style: 'border-radius:12px' } ),
			el( 'p', { text: 'Não foi possível abrir o Chat. Verifique a ligação à internet.' } ),
			el( 'button', { onclick: function () { location.reload(); } }, 'Tentar de novo' ) ) ) );
	}
	S.avisosLigados = ! pequenoToque && 'Notification' in window && Notification.permission === 'granted';
	arrancar().then( function () {
		montar();
		desenhar();
		return carregarRecentes();
	} ).then( function () {
		desenhar();
		seguirEndereco();
		escutar();
	} ).catch( falhaArranque );
} )();
