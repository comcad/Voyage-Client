/**
 * Emojis in chat. A chat line goes to the server in plain letters, one byte each, so an emoji travels as a short code
 * (":joy:", or ":u1f9a5:" for one that has no name here) and is turned back into the emoji where a line comes in. A
 * program that doesn't know the codes just shows them as text. Chat.Emojis in conf/client.conf turns all of it off.
 */
import { config } from '../app/config.js';

/** The server drops anyone whose chat line is longer than this, codes and all. */
const WIRE_MAX = 127;

/** What the list offers, by group: the code's name, then the emoji. */
export const EMOJI_GROUPS = [
  ['Faces', 'smile 😄 grin 😁 joy 😂 rofl 🤣 blush 😊 wink 😉 yum 😋 cool 😎 love 😍 kiss 😘 hug 🤗 think 🤔 smirk 😏 meh 😐 roll 🙄 tongue 😜 zany 🤪 nerd 🤓 '
    + 'party 🥳 star_eyes 🤩 halo 😇 devil 😈 shush 🤫 oops 🤭 sweat 😅 sad 😢 sob 😭 plead 🥺 angry 😠 rage 😡 swear 🤬 shock 😱 wow 😮 flush 😳 sleepy 😴 '
    + 'drool 🤤 sick 🤢 dizzy 😵 mind 🤯 cold 🥶 hot 🥵 clown 🤡 skull 💀 ghost 👻 alien 👽 robot 🤖 poop 💩'],
  ['Hands and hearts', 'up 👍 down 👎 ok 👌 clap 👏 wave 👋 pray 🙏 muscle 💪 fist 👊 peace ✌️ fingers 🤞 rock 🤘 call 🤙 left 👈 right 👉 point 👆 raise 🙌 '
    + 'shake 🤝 eyes 👀 heart ❤️ orange 🧡 yellow 💛 green 💚 blue 💙 purple 💜 black 🖤 white 🤍 broken 💔 hearts 💕 sparkheart 💖 100 💯'],
  ['Animals and nature', 'mushroom 🍄 pig 🐷 snail 🐌 slime 🟢 cat 🐱 dog 🐶 rabbit 🐰 bear 🐻 panda 🐼 fox 🦊 monkey 🐵 frog 🐸 chick 🐥 penguin 🐧 wolf 🐺 unicorn 🦄 '
    + 'dragon 🐉 snake 🐍 turtle 🐢 octopus 🐙 crab 🦀 fish 🐟 bee 🐝 butterfly 🦋 maple 🍁 leaf 🍃 clover 🍀 flower 🌸 rose 🌹 tree 🌲 sun ☀️ moon 🌙 '
    + 'star ⭐ sparkles ✨ rainbow 🌈 snow ❄️ fire 🔥 water 💧 zap ⚡'],
  ['Food', 'apple 🍎 banana 🍌 grapes 🍇 melon 🍉 berry 🍓 peach 🍑 pizza 🍕 burger 🍔 fries 🍟 taco 🌮 ramen 🍜 sushi 🍣 rice 🍚 egg 🍳 meat 🍖 '
    + 'cookie 🍪 cake 🎂 donut 🍩 icecream 🍦 candy 🍬 coffee ☕ tea 🍵 beer 🍺 potion 🧪'],
  ['Things', 'sword ⚔️ shield 🛡️ bow 🏹 dagger 🗡️ wand 🪄 bomb 💣 boom 💥 crown 👑 gem 💎 coin 🪙 money 💰 cash 💸 gift 🎁 tada 🎉 trophy 🏆 medal 🏅 target 🎯 '
    + 'dice 🎲 game 🎮 music 🎵 key 🔑 lock 🔒 scroll 📜 book 📖 map 🗺️ mail ✉️ bell 🔔 clock ⏰ hourglass ⏳ zzz 💤 check ✅ cross ❌ warn ⚠️ question ❓ exclaim ❗'],
].map(([name, list]) => {
  const parts = list.split(' ');
  return { name, list: Array.from({ length: parts.length / 2 }, (_, i) => ({ code: parts[2 * i], emoji: parts[2 * i + 1] })) };
});

const byCode = new Map(EMOJI_GROUPS.flatMap((g) => g.list.map((e) => [e.code, e.emoji])));
const plain = (s) => s.replace(/\ufe0f/g, '');
const byEmoji = new Map([...byCode].map(([code, emoji]) => [plain(emoji), code]));
const CODES = new RegExp(`:(?:(${[...byCode.keys()].join('|')})|u([0-9a-f]{2,6}(?:-[0-9a-f]{2,6}){0,9})):`, 'g');

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
/** A text's letters as they are drawn: an emoji made of several characters is one. */
export function glyphs(text) {
  if (/^[\x00-\x7f]*$/.test(text)) return text.split('');
  return segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text);
}
const isEmoji = (g) => !/^[\x00-\x7f]$/.test(g) && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(g);
/** Whether a text has an emoji in it. */
export const hasEmoji = (text) => !/^[\x00-\x7f]*$/.test(text) && glyphs(String(text)).some(isEmoji);

/** The systems' own colour emojis: asked for by name, or an older font's black and white ones can come first. */
export const EMOJI_FONTS = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
/** A canvas font for a text: with the emoji fonts after Arial when it has an emoji in it. */
export const fontFor = (text, font) => (hasEmoji(text) ? font.replace('Arial', `Arial, ${EMOJI_FONTS}`) : font);

/** A line as it goes to the server: its emojis as codes. */
export function toWire(text) {
  if (!config.chatEmojis || /^[\x00-\x7f]*$/.test(text)) return text;
  return glyphs(text).map((g) => {
    if (!isEmoji(g)) return g;
    const code = byEmoji.get(plain(g));
    return code ? `:${code}:` : `:u${Array.from(g, (c) => c.codePointAt(0).toString(16)).join('-')}:`;
  }).join('');
}
/** A line that came in, or was typed: its codes as emojis. */
export function fromWire(text) {
  if (!config.chatEmojis || !text || !text.includes(':')) return text;
  return text.replace(CODES, (all, name, hex) => {
    if (name) return byCode.get(name);
    const points = hex.split('-').map((h) => parseInt(h, 16));
    if (points.some((p) => p > 0x10ffff || (p >= 0xd800 && p < 0xe000))) return all;
    const g = String.fromCodePoint(...points);
    return glyphs(g).length === 1 && isEmoji(g) ? g : all;   // (nothing but an emoji comes in this way)
  });
}

const fits = (text) => toWire(text).length <= WIRE_MAX;
/** A typed line made ready to say: codes typed by hand become emojis, anything else the server can't carry a space. */
export function chatLine(value) {
  if (!config.chatEmojis) return value.replace(/[^\x20-\x7e]/g, ' ').trim();
  const out = glyphs(fromWire(value)).map((g) => (/^[\x20-\x7e]$/.test(g) || isEmoji(g) ? g : ' '.repeat(g.length)));
  while (!fits(out.join(''))) out.pop();
  return out.join('').trim();
}

/** Keeps a chat box's text short enough to send: what was just typed or pasted is cut where the room ends. */
export function limitField(el) {
  el.addEventListener('input', (e) => {
    if (e.isComposing || fits(el.value)) return;
    const at = el.selectionStart ?? el.value.length, after = el.value.slice(at), head = glyphs(el.value.slice(0, at));
    while (head.length && !fits(head.join('') + after)) head.pop();
    const before = head.join('');
    el.value = before + after;
    el.setSelectionRange(before.length, before.length);
  });
}
/** Puts an emoji where the cursor is in a chat box; false when there is no room left. */
export function insertEmoji(el, emoji) {
  const from = el.selectionStart ?? el.value.length, to = el.selectionEnd ?? from;
  const next = el.value.slice(0, from) + emoji + el.value.slice(to);
  if (next.length > el.maxLength || !fits(next)) return false;
  el.setRangeText(emoji, from, to, 'end');
  return true;
}
