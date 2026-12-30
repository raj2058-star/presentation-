// The models the app offers and their published prices, in US dollars for one million tokens. Prices were read from the providers'
// public price pages on 30 December 2026. They are used for estimates; the provider's own bill is always the one that counts.
export const PRICES_CHECKED = '2026-12-30';
const levels = { quick: 'low', normal: 'medium', deep: 'high' };
export const CATALOG = {
  gemini: {
    name: 'Gemini', company: 'Google', secret: 'GEMINI_API_KEY', console: 'https://aistudio.google.com/', default: 'gemini-3.5-flash-lite',
    models: [
      { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', in: .3, out: 2.5, free: true, tag: 'Lowest cost', levels: { quick: 'minimal', normal: 'low', deep: 'high' } },
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', in: 1.5, out: 7.5, cached: .15, free: true, tag: 'Better reasoning', levels },
      { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', in: 1.5, out: 7.5, free: true, levels },
      { id: 'gemini-4-neon', name: 'Gemini 4 Neon', in: 3, out: 15, levels },
      { id: 'gemini-4-carbon', name: 'Gemini 4 Carbon', in: 4, out: 20, levels }
    ],
    live: { id: 'gemini-live-1', name: 'Gemini Live', audioIn: 3, audioOut: 12, in: .75, out: 4.5, voices: [['Aoede', 'Aoede', 'female'], ['Kore', 'Kore', 'female'], ['Leda', 'Leda', 'female'], ['Zephyr', 'Zephyr', 'female'], ['Puck', 'Puck', 'male'], ['Charon', 'Charon', 'male']] },
    dictate: { id: 'gemini-transcribe-live-1', name: 'Gemini Transcribe Live', audioIn: 3, audioOut: 12, in: .75, out: 4.5, assumed: true }
  },
  claude: {
    name: 'Claude', company: 'Anthropic', secret: 'ANTHROPIC_API_KEY', console: 'https://platform.claude.com/', default: 'claude-opus-5-6',
    models: [
      { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', in: 4, out: 20, cached: .2, tag: 'Most careful', levels, fallback: true },
      { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', in: 2, out: 10, cached: .1, levels, fallback: true },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', in: .1, out: .5, long: { over: 100000, in: .5, out: 2.5 }, tag: 'Lowest cost', levels }
    ]
  },
  openai: {
    name: 'ChatGPT', company: 'OpenAI', secret: 'OPENAI_API_KEY', console: 'https://platform.openai.com/', default: 'gpt-6-luna',
    models: [
      { id: 'gpt-6-luna', name: 'GPT-6 Luna', in: .1, out: .5, cached: .01, tag: 'Lowest cost', levels },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', in: 1, out: 5, cached: .05, levels },
      { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', in: 2, out: 10, cached: .1, levels },
      { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', in: 8, out: 40, cached: .4, tag: 'Most expensive', levels }
    ],
    live: { id: 'gpt-realtime-2.1-mini', name: 'GPT Realtime mini', audioIn: 10, audioOut: 20, in: .6, out: 2.4, voices: [['marin', 'Marin', 'female'], ['coral', 'Coral', 'female'], ['shimmer', 'Shimmer', 'female'], ['sage', 'Sage', 'female'], ['cedar', 'Cedar', 'male'], ['ash', 'Ash', 'male']] },
    dictate: { id: 'gpt-live-transcribe', name: 'GPT Live Transcribe', minute: .017 }
  }
};
export const modelOf = (provider, id) => { const p = CATALOG[provider]; return p && [...p.models, p.live, p.dictate].find(m => m && m.id === id); };
// Dollars for one answer. usage = { in, out, cached, audioIn, audioOut, seconds }; "in" is every input token, cached ones included.
export function costOf(provider, id, u) {
  let m = modelOf(provider, id); if (!m) m = CATALOG[provider].models.reduce((a, b) => (b.out > a.out ? b : a)); // an unlisted model is counted at the highest price, never as free
  const n = k => Math.max(0, Number(u[k]) || 0), cached = Math.min(n('cached'), n('in')), long = m.long && n('in') > m.long.over ? m.long : m;
  if (m.minute) return m.minute * n('seconds') / 60;
  return ((n('in') - cached) * long.in + cached * (m.cached ?? long.in) + n('out') * long.out + n('audioIn') * (m.audioIn || long.in) + n('audioOut') * (m.audioOut || long.out)) / 1e6;
}
