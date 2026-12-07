/*
 * Sharing kit: the pinned comment, a YouTube community post, a WhatsApp
 * message and an Instagram caption for a katha video — basic versions made
 * from the Ekadashi's details, or ones Claude writes for this katha (with
 * short Hindi chapter titles for every scene at the same time).
 */

const MON_HI = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"];
const WD_HI = ["रविवार", "सोमवार", "मंगलवार", "बुधवार", "गुरुवार", "शुक्रवार", "शनिवार"];

/** "रविवार, 20 दिसंबर" */
export function dateHi(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${WD_HI[t.getUTCDay()]}, ${d} ${MON_HI[m - 1]}`;
}

export const PROMO_KEYS = [
  { k: "pinned", label: "Pinned comment", file: "pinned-comment.txt", hint: "Post it as the first comment under the video, then tap ⋮ → Pin." },
  { k: "community", label: "Community post", file: "community-post.txt", hint: "YouTube Studio → Create → Post. Put the video link where it says [वीडियो का लिंक]." },
  { k: "whatsapp", label: "WhatsApp message", file: "whatsapp.txt", hint: "For family and bhakti groups. Paste the video link where it says [वीडियो का लिंक]." },
  { k: "instagram", label: "Instagram caption", file: "instagram.txt", hint: "For a Reel of your Short, with the full video link in your bio." },
];

export function promoTemplates(ek, nextEk) {
  const en = String(ek.en || "").replace(/\s+/g, "").toLowerCase();
  const next = nextEk ? `अगली कथा: ${nextEk.hi} (${dateHi(nextEk.date)}) — ` : "";
  return {
    pinned: `🙏 जय श्री हरि! ${ek.hi} की कथा सुनने के लिए धन्यवाद।\nआप कहाँ से सुन रहे हैं? कमेंट में अपने शहर का नाम और “जय श्री हरि” लिखें।\n${next}चैनल को सब्सक्राइब करें और 🔔 दबाएँ, ताकि हर एकादशी की कथा समय पर मिले।`,
    community: `🌸 ${ek.hi} की पावन व्रत कथा अब चैनल पर!\n📅 ${dateHi(ek.date)}\nकथा सुनें, व्रत का पुण्य पाएँ और परिवार के साथ शेयर करें। 🙏\n▶️ [वीडियो का लिंक]`,
    whatsapp: `🙏 *${ek.hi}* — ${dateHi(ek.date)}\nइस एकादशी की पूरी व्रत कथा सुनें, सरल हिन्दी में:\n▶️ [वीडियो का लिंक]\nजय श्री हरि! 🌼 इसे अपने परिवार और ग्रुप में ज़रूर भेजें।`,
    instagram: `${ek.hi} की पावन कथा 🙏\n${ek.en} Ekadashi · ${dateHi(ek.date)}\nपूरी कथा देखें — link in bio 🌸\n.\n#ekadashi #${en}ekadashi #vratkatha #ekadashivratkatha #bhakti #vishnu #harekrishna #sanatandharma #एकादशी #जयश्रीहरि`,
  };
}

export function promoPrompt({ ek, nextEk, title, story, board }) {
  const scenes = board.map((b, i) => `${i + 1}. ${b.title || "Scene " + (i + 1)} — ${(b.hindi || "").slice(0, 140)}`).join("\n");
  return `You run the YouTube channel of a Hindi devotional (bhakti) animation series. The new video tells the ${ek.en} Ekadashi (${ek.hi}) vrat katha; the Ekadashi falls on ${dateHi(ek.date)}.

Video title: ${title}
${nextEk ? `The next Ekadashi after this one: ${nextEk.hi}, on ${dateHi(nextEk.date)}.` : ""}

The katha, in short:
"""${(story || "").slice(0, 1800)}"""

The scenes of the video (number. English title — Hindi line):
${scenes}

Write in simple, warm Hindi (Devanagari), with a few English words only where natural, devotional and respectful, no clickbait:
- "pinned": a comment to pin under the video, 2–3 short lines: thank the viewers, ask them to comment "जय श्री हरि" with their city${nextEk ? ", name the next Ekadashi and its date," : ","} and ask them to subscribe.
- "community": a YouTube community post announcing the video, 3–4 short lines, with the text [वीडियो का लिंक] where the link goes.
- "whatsapp": a WhatsApp message for family groups, 3–4 short lines, the Ekadashi name in *bold*, a few emojis, with [वीडियो का लिंक].
- "instagram": an Instagram caption, 3 short lines ending with "link in bio", then a line with 8–10 hashtags.
- "titles": for EVERY scene above, in the same order, a short Hindi chapter title of 2–4 words (exactly ${board.length} titles).

Use \\n for line breaks inside the texts. Reply with only JSON:
{"pinned":"...","community":"...","whatsapp":"...","instagram":"...","titles":["...", "..."]}`;
}

/** Checks Claude's answer: the four texts, and Hindi titles lined up with the scenes. */
export function cleanPromo(raw, n) {
  if (!raw || typeof raw !== "object") return { promo: null, titles: [] };
  const promo = {};
  for (const { k } of PROMO_KEYS) {
    const v = typeof raw[k] === "string" ? raw[k].replace(/\r/g, "").trim() : "";
    if (v) promo[k] = v.slice(0, 2000);
  }
  const titles = Array.isArray(raw.titles) ? raw.titles.slice(0, n).map((t) => String(t || "").replace(/\s+/g, " ").trim().slice(0, 60)) : [];
  return { promo: Object.keys(promo).length ? promo : null, titles };
}
