export interface RomajiState {
  reading: string
  pending: string
}

const KANA: Record<string, string> = {
  a: 'あ',
  i: 'い',
  u: 'う',
  e: 'え',
  o: 'お',
  ka: 'か',
  ki: 'き',
  ku: 'く',
  ke: 'け',
  ko: 'こ',
  kya: 'きゃ',
  kyu: 'きゅ',
  kyo: 'きょ',
  sa: 'さ',
  si: 'し',
  shi: 'し',
  su: 'す',
  se: 'せ',
  so: 'そ',
  sha: 'しゃ',
  shu: 'しゅ',
  sho: 'しょ',
  sya: 'しゃ',
  syu: 'しゅ',
  syo: 'しょ',
  ta: 'た',
  chi: 'ち',
  ti: 'ち',
  tsu: 'つ',
  tu: 'つ',
  te: 'て',
  to: 'と',
  cha: 'ちゃ',
  chu: 'ちゅ',
  cho: 'ちょ',
  tya: 'ちゃ',
  tyu: 'ちゅ',
  tyo: 'ちょ',
  na: 'な',
  ni: 'に',
  nu: 'ぬ',
  ne: 'ね',
  no: 'の',
  nya: 'にゃ',
  nyu: 'にゅ',
  nyo: 'にょ',
  ha: 'は',
  hi: 'ひ',
  fu: 'ふ',
  hu: 'ふ',
  he: 'へ',
  ho: 'ほ',
  hya: 'ひゃ',
  hyu: 'ひゅ',
  hyo: 'ひょ',
  ma: 'ま',
  mi: 'み',
  mu: 'む',
  me: 'め',
  mo: 'も',
  mya: 'みゃ',
  myu: 'みゅ',
  myo: 'みょ',
  ya: 'や',
  yu: 'ゆ',
  yo: 'よ',
  ra: 'ら',
  ri: 'り',
  ru: 'る',
  re: 'れ',
  ro: 'ろ',
  rya: 'りゃ',
  ryu: 'りゅ',
  ryo: 'りょ',
  wa: 'わ',
  wo: 'を',
  ga: 'が',
  gi: 'ぎ',
  gu: 'ぐ',
  ge: 'げ',
  go: 'ご',
  gya: 'ぎゃ',
  gyu: 'ぎゅ',
  gyo: 'ぎょ',
  za: 'ざ',
  zi: 'じ',
  ji: 'じ',
  zu: 'ず',
  ze: 'ぜ',
  zo: 'ぞ',
  ja: 'じゃ',
  ju: 'じゅ',
  jo: 'じょ',
  jya: 'じゃ',
  jyu: 'じゅ',
  jyo: 'じょ',
  da: 'だ',
  di: 'ぢ',
  du: 'づ',
  de: 'で',
  do: 'ど',
  ba: 'ば',
  bi: 'び',
  bu: 'ぶ',
  be: 'べ',
  bo: 'ぼ',
  bya: 'びゃ',
  byu: 'びゅ',
  byo: 'びょ',
  pa: 'ぱ',
  pi: 'ぴ',
  pu: 'ぷ',
  pe: 'ぺ',
  po: 'ぽ',
  pya: 'ぴゃ',
  pyu: 'ぴゅ',
  pyo: 'ぴょ',
  xa: 'ぁ',
  xi: 'ぃ',
  xu: 'ぅ',
  xe: 'ぇ',
  xo: 'ぉ',
  la: 'ぁ',
  li: 'ぃ',
  lu: 'ぅ',
  le: 'ぇ',
  lo: 'ぉ',
  xya: 'ゃ',
  xyu: 'ゅ',
  xyo: 'ょ',
  lya: 'ゃ',
  lyu: 'ゅ',
  lyo: 'ょ',
  xtsu: 'っ',
  xtu: 'っ',
  ltsu: 'っ',
  ltu: 'っ',
}

const PREFIXES = new Set<string>()
for (const key of Object.keys(KANA)) {
  for (let length = 1; length < key.length; length += 1) PREFIXES.add(key.slice(0, length))
}

const START_CHARS = new Set<string>(['-', ...Object.keys(KANA).map(key => key[0])])

export function canStartComposition(char: string): boolean {
  if (char.length !== 1) return false
  return START_CHARS.has(char.toLowerCase())
}

export function appendRomaji(state: RomajiState, char: string): RomajiState {
  if (char.length !== 1) return state
  const lower = char.toLowerCase()
  if (lower === '-') return { reading: state.reading + 'ー', pending: state.pending }
  if (lower === "'") {
    if (state.pending === 'n') return { reading: state.reading + 'ん', pending: '' }
    return state
  }
  if (!/^[a-z]$/.test(lower)) return { reading: state.reading + char, pending: state.pending }
  return consume({ ...state }, lower)
}

function consume(state: RomajiState, char: string): RomajiState {
  if (state.pending === 'n' && char === 'n') return { reading: state.reading + 'ん', pending: '' }
  if (state.pending === 'n' && isConsonant(char) && char !== 'y') {
    return consume({ reading: state.reading + 'ん', pending: '' }, char)
  }
  if (state.pending.length === 1 && state.pending === char && isSokuonConsonant(char)) {
    return { reading: state.reading + 'っ', pending: char }
  }

  const combined = state.pending + char
  const converted = KANA[combined]
  if (converted) return { reading: state.reading + converted, pending: '' }
  if (PREFIXES.has(combined)) return { reading: state.reading, pending: combined }

  if (state.pending) {
    return consume({ reading: state.reading + state.pending, pending: '' }, char)
  }
  return { reading: state.reading, pending: char }
}

function isConsonant(char: string): boolean {
  return /^[bcdfghjklmnpqrstvwxyz]$/.test(char)
}

function isSokuonConsonant(char: string): boolean {
  return isConsonant(char) && char !== 'n'
}
