/* ANALISTA PRO Live — player de quem assiste (v12.18.0, 100% próprio). Carregado só quando a pessoa toca em "Assistir ao vivo".
 * Vídeo direto do transmissor (WebRTC P2P). O Firestore só faz a sinalização, em liveSinal/{dono}/espectadores/{id aleatório}:
 *   espectador cria {criadoEm, vistoV} → transmissor grava {offer, estado:'ok'|'cheia'} → espectador grava {answer}.
 *   Sem ICE trickle: oferta e resposta já vão com os candidatos (só STUN, sem TURN).
 * Economia: desconecta ao fechar e quando a aba vai para segundo plano; volta sozinho ao reabrir. */
export const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
const MSG = {
  conectando: 'Conectando…', cheia: 'Live cheia, tente em instantes.', off: 'A transmissão terminou.',
  rede: 'Sua rede não permite assistir. Tente no Wi-Fi.', caiu: 'A conexão caiu. Reconectando…',
  pausa: 'Pausado para economizar internet. Volte para esta aba para continuar.', erro: 'Não foi possível conectar. Tentando de novo…',
};
const idNovo = () => { const a = new Uint8Array(27); crypto.getRandomValues(a); return Array.from(a, (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]).join('') + 'v'; };
export function esperaIce(pc, ms = 3000) {
  return new Promise((ok) => { if (pc.iceGatheringState === 'complete') return ok(); const t = setTimeout(ok, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); });
}

export function abrir(box, { dono, titulo, fechar, db: dbOpc }) {
  const db = dbOpc || window.firebase.firestore(), FV = window.firebase.firestore.FieldValue;
  box.innerHTML = `<div class="aplv-p"><video playsinline autoplay muted></video><div class="aplv-tag"><b>● AO VIVO</b></div><div class="aplv-msg" role="status" aria-live="polite"></div></div>
<div class="aplv-c"><button type="button" class="aplv-som">🔊 Ativar som</button><button type="button" class="aplv-tela">⛶ Tela cheia</button><button type="button" class="aplv-x" aria-label="Fechar a transmissão">✕ Fechar</button></div>`;
  const v = box.querySelector('video'), msg = box.querySelector('.aplv-msg'), som = box.querySelector('.aplv-som');
  // v12.18.2: abre ocupando a tela toda (camada fixa) e tenta a tela cheia de verdade, deitada no celular
  const html = document.documentElement, ovAntes = html.style.overflow;
  box.classList.add('aplv-cheio'); html.style.overflow = 'hidden';
  const cheia = () => { const el = box; const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : null;
    if (p && p.then) p.then(() => { try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }).catch(() => {}); };
  cheia();
  v.setAttribute('aria-label', 'Transmissão ao vivo' + (titulo ? ': ' + titulo : ''));
  let pc = null, ref = null, des = null, bate = null, prazo = null, volta = null, acabou = false, ligando = false, conectou = false;
  const mostra = (t) => { msg.textContent = t || ''; msg.hidden = !t; };
  const col = () => db.collection('liveSinal').doc(dono).collection('espectadores');

  function desliga() {
    clearInterval(bate); clearTimeout(prazo); bate = prazo = null;
    if (des) { try { des(); } catch (e) {} des = null; }
    if (ref) { ref.delete().catch(() => {}); ref = null; }
    if (pc) { try { pc.close(); } catch (e) {} pc = null; }
    v.srcObject = null; ligando = false;
  }
  function depois(t, ms) { desliga(); mostra(t); clearTimeout(volta); volta = setTimeout(liga, ms); }
  async function liga() {
    if (acabou || ligando || document.hidden) return; ligando = true; conectou = false; mostra(MSG.conectando);
    try {
      ref = col().doc(idNovo());
      await ref.set({ criadoEm: FV.serverTimestamp(), vistoV: FV.serverTimestamp() });
    } catch (e) { ref = null; return depois(MSG.off, 20000); }   // a regra recusa quando a live não está no ar
    const meu = ref;
    prazo = setTimeout(() => { if (!conectou && ref === meu) depois(MSG.rede, 20000); }, 15000);   // 15 s sem conectar
    bate = setInterval(() => { if (ref === meu) meu.update({ vistoV: FV.serverTimestamp() }).catch(() => {}); }, 30000);
    let respondeu = false;
    des = meu.onSnapshot(async (d) => {
      if (ref !== meu) return;
      if (!d.exists) { if (conectou || respondeu) depois(MSG.caiu, 2000); return; }   // o transmissor limpou: reconecta
      const x = d.data();
      if (x.estado === 'cheia') return depois(MSG.cheia, 20000);
      if (!x.offer || respondeu) return; respondeu = true;
      try {
        pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
        const fluxo = new MediaStream(); v.srcObject = fluxo;
        pc.ontrack = (e) => { fluxo.addTrack(e.track); v.play().catch(() => {}); };
        pc.onconnectionstatechange = () => {
          const s = pc && pc.connectionState;
          if (s === 'connected') { conectou = true; clearTimeout(prazo); mostra(''); }
          if (s === 'failed' || (s === 'disconnected' && conectou)) depois(conectou ? MSG.caiu : MSG.rede, conectou ? 3000 : 20000);
        };
        await pc.setRemoteDescription({ type: 'offer', sdp: x.offer });
        await pc.setLocalDescription(await pc.createAnswer());
        await esperaIce(pc);
        await meu.update({ answer: pc.localDescription.sdp, vistoV: FV.serverTimestamp() });
      } catch (e) { depois(MSG.erro, 5000); }
    }, () => depois(MSG.erro, 8000));
    ligando = false;
  }
  function fim(t) { acabou = true; desliga(); mostra(t || MSG.off); }
  const oculta = () => { if (acabou) return; if (document.hidden) { clearTimeout(volta); desliga(); mostra(MSG.pausa); } else liga(); };
  const sai = () => desliga();
  document.addEventListener('visibilitychange', oculta);
  addEventListener('pagehide', sai);
  som.onclick = () => { v.muted = !v.muted; som.textContent = v.muted ? '🔊 Ativar som' : '🔇 Tirar som'; som.classList.toggle('on', !v.muted); if (!v.muted) v.play().catch(() => {}); };
  box.querySelector('.aplv-tela').onclick = () => { if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; } if (box.requestFullscreen) cheia(); else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); };
  box.querySelector('.aplv-x').onclick = () => { fechar1(); fechar && fechar(); };
  function fechar1() { box.classList.remove('aplv-cheio'); html.style.overflow = ovAntes; if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); try { screen.orientation.unlock(); } catch (e) {} acabou = true; clearTimeout(volta); desliga(); document.removeEventListener('visibilitychange', oculta); removeEventListener('pagehide', sai); }
  liga();
  return { fim: (t) => { clearTimeout(volta); fim(t); }, fechar: fechar1, _estado: () => ({ conectou, pc: pc && pc.connectionState }) };
}
