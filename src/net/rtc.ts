/** Direct connection between two browsers: one reliable line for events, one fast line for movement. */
import { CONFIG } from '../config.ts';

export interface Link { send(m: any): void; fast(b: ArrayBuffer): void; onMsg: (m: any) => void; onFast: (b: ArrayBuffer) => void; onClose: () => void; close(): void; open: boolean; rtt: number; bytes: number }

/** Test aid: ?lag=150&loss=2 slows every message down on purpose. */
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
export const FAKE = { lag: +(q?.get('lag') ?? 0), loss: +(q?.get('loss') ?? 0) };

export class RtcLink implements Link {
  pc: RTCPeerConnection; private r: RTCDataChannel; private f: RTCDataChannel; open = false; rtt = 0; bytes = 0; private dead = false; private opened = 0;
  onMsg: (m: any) => void = () => {}; onFast: (b: ArrayBuffer) => void = () => {}; onClose: () => void = () => {}; onOpen: () => void = () => {};
  private early: any[] = []; private lost = 0;
  constructor() {
    this.pc = new RTCPeerConnection({ iceServers: CONFIG.stun ? [{ urls: CONFIG.stun }] : [] });
    this.r = this.pc.createDataChannel('r', { negotiated: true, id: 0, ordered: true }); this.f = this.pc.createDataChannel('f', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 }); this.f.binaryType = 'arraybuffer';
    const up = () => { if (++this.opened === 2) { this.open = true; this.onOpen(); } }; this.r.onopen = up; this.f.onopen = up;
    this.r.onmessage = (e) => { this.bytes += e.data.length; let m: any; try { if (typeof e.data !== 'string' || e.data.length > 200000) return; m = JSON.parse(e.data); } catch { return; } if (m && typeof m.k === 'string') this.onMsg(m); };
    this.f.onmessage = (e) => { if (!(e.data instanceof ArrayBuffer) || e.data.byteLength > 1024) return; this.bytes += e.data.byteLength; this.onFast(e.data); };
    this.r.onclose = () => this.fail(); this.pc.onconnectionstatechange = () => { const s = this.pc.connectionState; if (s === 'failed' || s === 'closed') this.fail(); if (s === 'disconnected') { clearTimeout(this.lost); this.lost = setTimeout(() => { if (this.pc.connectionState !== 'connected') this.fail(); }, 6000) as any; } };
    void this.early;
  }
  private fail() { if (this.dead) return; this.dead = true; this.open = false; clearTimeout(this.lost); try { this.pc.close(); } catch { /* already closed */ } this.onClose(); }
  /** All connection details are gathered first, so one message is enough. */
  private async gathered(): Promise<string> {
    if (this.pc.iceGatheringState !== 'complete') await new Promise<void>((ok) => { const t = setTimeout(ok, 3500); this.pc.addEventListener('icegatheringstatechange', () => { if (this.pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); });
    return this.pc.localDescription.sdp;
  }
  async offer() { await this.pc.setLocalDescription(await this.pc.createOffer()); return this.gathered(); }
  async answer(offer: string) { await this.pc.setRemoteDescription({ type: 'offer', sdp: offer }); await this.pc.setLocalDescription(await this.pc.createAnswer()); return this.gathered(); }
  async accept(answer: string) { await this.pc.setRemoteDescription({ type: 'answer', sdp: answer }); }
  private later(f: () => void) { if (FAKE.lag) setTimeout(f, FAKE.lag / 2 + Math.random() * FAKE.lag * 0.12); else f(); }
  private line = 0;
  send(m: any) { const s = JSON.stringify(m), go = () => { if (this.r.readyState === 'open') try { this.r.send(s); } catch { /* closing */ } }; if (!FAKE.lag) return go(); const at = Math.max(this.line, performance.now() + FAKE.lag / 2 + (Math.random() * 100 < FAKE.loss ? FAKE.lag : 0)); this.line = at; setTimeout(go, at - performance.now()); }
  fast(b: ArrayBuffer) { if (FAKE.loss && Math.random() * 100 < FAKE.loss) return; this.later(() => { if (this.f.readyState === 'open' && this.f.bufferedAmount < 40000) try { this.f.send(b); } catch { /* closing */ } }); }
  close() { this.dead = true; this.open = false; clearTimeout(this.lost); setTimeout(() => { try { this.pc.close(); } catch { /* already closed */ } }, 500); }
}
